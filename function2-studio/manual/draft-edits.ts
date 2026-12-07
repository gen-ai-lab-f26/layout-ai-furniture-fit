import {z} from 'zod';
import {coveredBy,unknownArcs,type PlanBrief,type Rect} from '../owner-contract/brief.ts';
import {projectDraftGeometry} from './draft-geometry.ts';
import {readDrafts} from '../ui/provider-drafts.ts';

export const draftMoveSchema=z.object({
  candidate:z.number().int().min(0).max(149),
  item:z.string().min(1).max(100),
  dx:z.number().int().min(-10_000).max(10_000),
  dy:z.number().int().min(-10_000).max(10_000),
  free:z.literal(true).optional(),
}).strict();
type Move=z.infer<typeof draftMoveSchema>;
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const array=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const overlap=(a:Rect,b:Rect)=>Math.max(a[0],b[0])<Math.min(a[2],b[2])&&Math.max(a[1],b[1])<Math.min(a[3],b[3]);

// The rectangle's interior must not cross an outline edge (including concave
// notches). Then an inside midpoint establishes which side the interior lies on.
// Merely touching an outline is allowed. Same even-odd fill as the SVG.
export function insideOutline([x,y,X,Y]:Rect, outline:[number,number][]) {
  const cx=(x+X)/2, cy=(y+Y)/2;
  let inside=false;
  for (const [i,[ax,ay]] of outline.entries()) {
    const [bx,by]=outline[(i+1)%outline.length]!;
    const bounds=(a:number,b:number,low:number,high:number):[number,number]=>{
      if(a===b) return a>low&&a<high?[-Infinity,Infinity]:[Infinity,-Infinity];
      const t=(low-a)/(b-a), u=(high-a)/(b-a);
      return [Math.min(t,u),Math.max(t,u)];
    };
    const [l,r]=bounds(ax,bx,x,X), [t,b]=bounds(ay,by,y,Y);
    if(Math.max(l,t,0)<Math.min(r,b,1)) return false;
    if((ay>cy)!==(by>cy)&&cx<(bx-ax)*(cy-ay)/(by-ay)+ax) inside=!inside;
  }
  return inside;
}

// These are placement guards for unverified drafts. They do not establish
// route clearance, exact envelope shape, operation clearance, or source truth.
export function applyDraftMove(reply:string, plan:unknown, move:Move, validated:PlanBrief|null=null) {
  if(!move.dx&&!move.dy)throw Error('Move the furniture to a different position.');
  const original=object(JSON.parse(reply));
  const candidate=object(array(original.candidates)[move.candidate]);
  const matching=array(candidate.items).map(object).filter(i=>i.id===move.item);
  if(matching.length!==1)throw Error('This item does not have a unique placement.');
  const item=matching[0]!, anchor=object(item.anchor);
  const {rooms}=projectDraftGeometry(plan);
  const source=object(array(object(plan).rooms).find(r=>object(r).id===item.room_id));
  const room=rooms.find(r=>r.id===item.room_id);
  const outline=room&&'outline' in room&&Array.isArray(room.outline) ? room.outline as [number,number][] : null;
  if(!room||(!outline&&(!room.usable||room.boundingBox||!room.usable_rects.length)))throw Error('This room has no editable floor outline.');
  // Old archives replay their original wall-constrained edit history. New moves
  // use the projected footprint, not the agent's placement preference.
  if(anchor.type==='wall' && move.free){
    const wall=room.walls.find(w=>w.id===anchor.wall_id);
    const rect=readDrafts(reply,rooms).drafts[move.candidate]?.items.find(i=>i.id===move.item)?.rect;
    const fronts=['N','E','S','W'];
    const face=wall?fronts.indexOf(wall.face):-1;
    if(!rect||face<0)throw Error('This wall anchor could not be resolved.');
    const turn=anchor.rotate==='cw'?1:anchor.rotate==='ccw'?-1:0;
    item.anchor={type:'rect',x0:rect[0]+move.dx,y0:rect[1]+move.dy,
      x1:rect[2]+move.dx,y1:rect[3]+move.dy,front_faces:fronts[(face+turn+4)%4]};
  } else if(anchor.type==='wall'){
    const wall=room.walls.find(w=>w.id===anchor.wall_id);
    const measured=object(array(source.walls).find(w=>object(w).id===anchor.wall_id));
    if(!wall||typeof anchor.offset_mm!=='number')throw Error('This wall anchor could not be resolved.');
    const horizontal=wall.line[0][1]===wall.line[1][1];
    if(horizontal?move.dy!==0:move.dx!==0)throw Error('This item slides along its wall only.');
    anchor.offset_mm+=horizontal?move.dx:move.dy;
    const shifted=readDrafts(JSON.stringify(original),rooms).drafts[move.candidate]?.items.find(i=>i.id===move.item)?.rect;
    const axis=horizontal?0:1;
    if(!shifted||!array(measured.free).some(span=>Array.isArray(span)&&typeof span[0]==='number'&&typeof span[1]==='number'&&span[0]<=shifted[axis]&&shifted[axis+2]!<=span[1]))
      throw Error('The furniture extends beyond the supplied free wall span.');
  } else if(anchor.type==='rect'){
    for(const [key,delta] of [['x0',move.dx],['x1',move.dx],['y0',move.dy],['y1',move.dy]] as const){
      if(typeof anchor[key]!=='number')throw Error('This furniture has no editable rectangle.');
      anchor[key]+=delta;
    }
  } else throw Error('This item has no editable floor anchor.');
  const updated=JSON.stringify(original);
  const draft=readDrafts(updated,rooms).drafts[move.candidate]!;
  const rect=draft.items.find(i=>i.id===move.item)?.rect;
  if(!rect||!(outline?insideOutline(rect,outline):coveredBy(rect,room.usable_rects)))throw Error('The furniture must stay inside the supplied room outline.');
  const doorZones=array(source.doors).flatMap(value=>array(object(value).arcs).flatMap(value=>{
    const box=object(value).bbox;
    return Array.isArray(box)&&box.length===4&&box.every(n=>typeof n==='number'&&Number.isFinite(n))?[box as Rect]:[];
  }));
  const unknownZones=validated?.rooms.find(r=>r.id===room.id)?.doors
    .flatMap(door=>door.swing==='unknown'?unknownArcs(door.line).map(arc=>arc.bbox):[])??[];
  if([...doorZones,...unknownZones].some(zone=>overlap(rect,zone)))throw Error('The move overlaps a supplied door swing zone.');
  if(room.obstacles.some(o=>overlap(rect,o.rect)))throw Error('The move overlaps a supplied obstacle or clearance zone.');
  if(draft.items.some(i=>i.id!==move.item&&i.rect&&overlap(rect,i.rect)))throw Error('The move overlaps another furniture footprint.');
  return updated;
}
