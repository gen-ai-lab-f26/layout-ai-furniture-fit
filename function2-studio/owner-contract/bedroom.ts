import {coveredBy, type Diagnostic, type Front, type PlanBrief, type Rect} from './brief.ts';
import type {ResolvedItem} from './evaluate.ts';
import {hitsArc, overlaps} from './evaluate-geometry.ts';

type Room = PlanBrief['rooms'][number];
export type WallBacks = ReadonlyMap<string,string>;
const opposite:Record<Front,Front>={N:'S',E:'W',S:'N',W:'E'};
const sides:Record<Front,[Front,Front]>={N:['W','E'],S:['W','E'],E:['N','S'],W:['N','S']};

function frontStrip([x,y,a,b]:Rect, front:Front, depth:number):Rect {
  if (front==='N') return [x,y-depth,a,y];
  if (front==='S') return [x,b,a,b+depth];
  if (front==='W') return [x-depth,y,x,b];
  return [a,y,a+depth,b];
}

export function checkBedroom(brief:PlanBrief, room:Room, items:ResolvedItem[], backs:WallBacks) {
  const diagnostics:Diagnostic[]=[], findings:string[]=[];
  const useSides=new Map<string,Front[]>();
  const fail=(code:string,detail:string)=>diagnostics.push({code,detail});
  const placed=items.filter(i=>i.roomId===room.id);
  const bed=placed.find(i=>i.class==='bed');
  if (!bed?.rect || !bed.front || !backs.has(bed.id) ||
      placed.some(i=>!['bed','nightstand','desk','wardrobe'].includes(i.class) || !i.rect || !i.front || !backs.has(i.id))) {
    fail('bedroom_scope_unsupported',`${room.id}: place a catalog bed with its headboard on a verified wall; supported optional pieces are same-wall nightstands, a wall-backed desk without a chair, and a wall-backed sliding wardrobe.`);
    return {diagnostics,findings,useSides};
  }
  const [x,y,a,b]=bed.rect;
  const floorItems = placed.filter(i=>i.rect);
  const arcs=brief.rooms.flatMap(r=>r.doors.flatMap(d=>d.arcs));
  const stripClear=(item:ResolvedItem, depth:number) => {
    const strip=frontStrip(item.rect!,item.front!,depth);
    return coveredBy(strip,room.usable_rects) &&
      room.obstacles.every(o=>!overlaps(strip,o.rect)) &&
      floorItems.every(other=>other.id===item.id || !overlaps(strip,other.rect!)) &&
      arcs.every(arc=>!hitsArc(strip,arc));
  };
  // The supported bedroom reserves a usable witness on both long sides. A real bed
  // with a long side against a wall requires a separate verified side exemption.
  useSides.set(bed.id,sides[bed.front]);
  for (const item of placed.filter(i=>i.class==='nightstand')) {
    const [nx,ny,na,nb]=item.rect!;
    const horizontal=bed.front==='N'||bed.front==='S';
    const gap=horizontal ? Math.max(x-na,nx-a) : Math.max(y-nb,ny-b);
    const head=opposite[bed.front];
    const edge=(r:Rect)=>({N:r[1],E:r[2],S:r[3],W:r[0]})[head];
    if (item.parent!==bed.id || backs.get(item.id)!==backs.get(bed.id) || item.front!==bed.front ||
        edge(item.rect!)!==edge(bed.rect) || gap<0 || gap>100)
      fail('nightstand_headboard_relation',`${item.id}: must sit beside its bed’s headboard on the same wall with a 0–100 mm side gap.`);
  }

  for (const item of placed.filter(i=>i.class==='wardrobe')) {
    if (item.variant!=='sliding_wide') {
      fail('wardrobe_operation_unverified',`${item.id}: hinged leaf widths and swing geometry are absent from this catalog input.`);
    } else if (!stripClear(item,600)) {
      fail('wardrobe_operation_blocked',`${item.id}: the full 600 mm sliding-door operation strip is obstructed or outside usable floor.`);
    } else {
      findings.push(`${item.id}: 600 mm operation strip clear; 750 mm preferred clearance ${stripClear(item,750) ? 'met' : 'not met (-2)'}.`);
    }
  }
  for (const item of [bed,...placed.filter(i=>i.class==='desk')]) {
    const min=item.class==='bed' ? 600 : 750;
    findings.push(`${item.id}: front clearance ${stripClear(item,900) ? 'meets 900 mm preferred' :
      stripClear(item,min) ? `meets ${min} mm minimum (-2)` : `below ${min} mm minimum (-6)`}.`);
  }
  findings.push(`${bed.id}: headboard anchored to ${backs.get(bed.id)}; both long sides require a reachable 450 mm witness.`);
  return {diagnostics,findings,useSides};
}
