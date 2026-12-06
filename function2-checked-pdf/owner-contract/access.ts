import {coveredBy, type Diagnostic, type Front, type PlanBrief, type Point, type Rect} from './brief.ts';
import type {ResolvedItem} from './evaluate.ts';

type Room = PlanBrief['rooms'][number];
type Line = [Point, Point];
const STEP = 100;
const MAX_NODES = 32_000;
const overlap = (a:Rect,b:Rect) => Math.max(a[0],b[0]) < Math.min(a[2],b[2]) && Math.max(a[1],b[1]) < Math.min(a[3],b[3]);
const sweep = (a:Point,b:Point,r:number):Rect => [Math.min(a[0],b[0])-r,Math.min(a[1],b[1])-r,Math.max(a[0],b[0])+r,Math.max(a[1],b[1])+r];
const sameLine = (a:Line,b:Line) => a.every((p,i)=>p[0]===b[i]![0] && p[1]===b[i]![1]);
const collinearOverlap = (a:Line,b:Line) => {
  const axis = a[0][0]===a[1][0] ? 1 : 0, orth = 1-axis as 0|1;
  return a[0][orth]===b[0][orth] && a[0][orth]===b[1][orth] &&
    Math.max(a[0][axis],b[0][axis]) < Math.min(a[1][axis],b[1][axis]);
};
const measure = (line:Line) => {
  const axis = line[0][0] === line[1][0] ? 1 : 0;
  return {axis, at:line[0][1-axis]!, lo:line[0][axis], hi:line[1][axis]};
};
const xy = (axis:number, along:number, across:number):Point => axis === 0 ? [along,across] : [across,along];
const strip = (line:Line, offset:number, depth:number) => {
  const {axis, at, lo, hi} = measure(line);
  const a=xy(axis,lo,at+offset), b=xy(axis,hi,at+offset+depth);
  return sweep(a,b,0);
};
interface Aperture {room:Room; id:string; kind:'door'|'open'; line:Line; inward:-1|1}
function topology(brief:PlanBrief) {
  const apertures: Aperture[] = [];
  for (const room of brief.rooms) {
    // A rectangle seam may join floor only within a declared room. Even then require positive edge contact.
    const joined = new Set([room.usable_rects[0]]);
    for (let previous = 0; previous < joined.size;) {
      previous = joined.size;
      for (const a of room.usable_rects) if (!joined.has(a) && [...joined].some(b => b && (
        ((a[2]===b[0] || a[0]===b[2]) && Math.max(a[1],b[1]) < Math.min(a[3],b[3])) ||
        ((a[3]===b[1] || a[1]===b[3]) && Math.max(a[0],b[0]) < Math.min(a[2],b[2]))
      ))) joined.add(a);
    }
    if (joined.size !== room.usable_rects.length) throw Error(`${room.id}: disconnected or corner-only floor rectangles.`);

    for (const opening of [
      ...room.doors.map(d=>({id:d.id,line:d.line,kind:'door' as const})),
      ...room.open_edges.map((line,i)=>({id:`open-edge-${i+1}`,line,kind:'open' as const})),
    ]) {
      const {line,kind,id}=opening, e=.01;
      const plus=strip(line,0,e), minus=strip(line,-e,e);
      const fitsPlus=coveredBy(plus,room.usable_rects) && !room.usable_rects.some(f=>overlap(f,minus));
      const fitsMinus=coveredBy(minus,room.usable_rects) && !room.usable_rects.some(f=>overlap(f,plus));
      if (fitsPlus===fitsMinus) throw Error(`${room.id}.${id}: aperture lacks a definite inside boundary.`);
      const {lo,hi}=measure(line);
      for (const wall of room.walls.filter(w=>collinearOverlap(w.line,line))) {
        const w=measure(wall.line);
        if (kind==='open' || w.lo>lo || w.hi<hi || wall.free.some(([a,b])=>a<hi && lo<b) ||
            wall.windows.some(([a,b])=>a<hi && lo<b))
          throw Error(`${room.id}.${id}: aperture conflicts with a wall or window span.`);
      }
      apertures.push({...opening,room,inward:fitsPlus ? 1 : -1});
    }
  }
  const entry=apertures.find(a=>a.kind==='door' && a.room.id===brief.entry_door.room_id && a.id===brief.entry_door.door_id);
  if (!entry) throw Error('Entry aperture is missing.');
  const exterior = entry.inward===1 ? strip(entry.line,-.01,.01) : strip(entry.line,0,.01);
  if (brief.rooms.some(r=>r!==entry.room && r.usable_rects.some(f=>overlap(f,exterior))))
    throw Error('Declared entry opens directly into another modeled room.');
  const portals: [Aperture,Aperture][]=[];
  const paired = new Set<Aperture>([entry]);
  for (const a of apertures) {
    const overlaps=apertures.filter(b=>b!==a && collinearOverlap(a.line,b.line));
    if (a===entry) {
      if (overlaps.length) throw Error('Entry aperture overlaps another declared aperture.');
      continue;
    }
    const b=overlaps[0];
    if (overlaps.length!==1 || !b || a.room===b.room || a.inward===b.inward || a.kind!==b.kind || !sameLine(a.line,b.line))
      throw Error(`${a.room.id}.${a.id}: need one matching aperture on the opposite room boundary.`);
    if (!paired.has(a)) { portals.push([a,b]); paired.add(a); paired.add(b); }
  }
  return {entry,portals};
}

type Contact = {room:Room; side:Front; rect:Rect};
function contact(port:Contact,r:number) {
  const {rect:[x,y,a,b],side,room}=port;
  const axis = side==='N'||side==='S' ? 0 : 1;
  const along = axis===0 ? [x,a] : [y,b];
  const edge = {N:y,S:b,E:a,W:x}[side], normal = side==='N'||side==='W' ? -1 : 1;
  return {room,axis,lo:along[0]!+r,hi:along[1]!-r,at:edge+normal*r};
}
const key = ([x,y]:Point) => `${x},${y}`;
type Location = {room:Room; point:Point};
type Link = [Location,Location];
function laneSamples(lo:number,hi:number) {
  if (lo>hi) return [];
  const values = [lo,hi,lo+(hi-lo)/2];
  for (let v = Math.ceil(lo/STEP)*STEP; v < hi; v+=STEP) values.push(v);
  return [...new Set(values)];
}
function apertureLocations(a:Aperture,r:number) {
  const {axis,at,lo,hi}=measure(a.line);
  return laneSamples(lo+r,hi-r).map(v=>({room:a.room,point:xy(axis,v,at+a.inward*r)}));
}

function findConnected(brief:PlanBrief, items:ResolvedItem[], width:number, portals:[Aperture,Aperture][],
                       seeds:Location[], destinations:Location[]) {
  const r=width/2;
  const links:Link[]=portals.flatMap(([a,b])=>{
    const {axis,at}=measure(b.line);
    return apertureLocations(a,r).map(from=>[from,{room:b.room,point:xy(axis,from.point[axis]!,at+b.inward*r)}] as Link);
  });
  const special = [...seeds,...destinations,...links.flat()];
  const states = new Map<string,{points:Point[]; index:Map<string,number>; edges:Map<number,number[]>; component:Map<number,number>}>();
  const blocker = new Map(brief.rooms.map(room=>[room.id,[
    ...room.obstacles.filter(o=>o.kind==='wall'||o.kind==='fixture').map(o=>o.rect),
    ...items.filter(i=>i.roomId===room.id && i.rect).map(i=>i.rect!),
    ...(room.access_target.approach_only ? [room.access_target.rect] : []),
  ]]));
  const free = (room:Room,footprint:Rect) => coveredBy(footprint,room.usable_rects) &&
    blocker.get(room.id)!.every(o=>!overlap(o,footprint));

  let budget = MAX_NODES;
  for (const room of brief.rooms) {
    const points:Point[]=[], index=new Map<string,number>(), edges=new Map<number,number[]>();
    const locations=special.filter(s=>s.room===room);
    const axes = ([0,1] as const).map(axis=>{
      const low=Math.min(...room.usable_rects.map(f=>f[axis]))+r;
      const high=Math.max(...room.usable_rects.map(f=>f[axis+2]!))-r;
      return [...new Set([...laneSamples(low,high),...locations.map(s=>s.point[axis])]
        .filter(x=>low<=x && x<=high))].sort((a,b)=>a-b);
    });
    const [xs,ys]=axes as [number[],number[]];
    budget-=xs.length*ys.length;
    if (budget<0) throw Error(`The ${width} mm witness search exceeds its node budget.`);
    const connect=(a:number,b:number)=>{
      edges.get(a)!.push(b);
      edges.get(b)!.push(a);
    };
    for (const [j,y] of ys.entries()) for (const [i,x] of xs.entries()) {
      const p:Point=[x,y];
      if (!free(room,sweep(p,p,r))) continue;
      const n=points.length;
      points.push(p); index.set(key(p),n); edges.set(n,[]);
      for (const q of [[xs[i-1],y],[x,ys[j-1]]]) {
        if (q[0]===undefined || q[1]===undefined) continue;
        const neighbor=q as Point, m=index.get(key(neighbor));
        if (m!==undefined && free(room,sweep(p,neighbor,r))) connect(n,m);
      }
    }
    states.set(room.id,{points,index,edges,component:new Map()});
  }
  // Portals are the only inter-room edges. The two half corridors must each be
  // completely clear, and their shared face is exactly within the aperture.
  const across = new Map<string,Location[]>();
  const locationKey = (l:Location) => JSON.stringify([l.room.id,...l.point]);
  for (const [a,b] of links) {
    if (![a,b].every(l=>states.get(l.room.id)!.index.has(key(l.point)))) continue;
    // The endpoint squares meet along the room boundary and equal the entire straight sweep.
    for (const [from,to] of [[a,b],[b,a]] as Link[]) {
      const k=locationKey(from); across.set(k,[...(across.get(k)??[]),to]);
    }
  }
  function component(loc:Location) {
    const state=states.get(loc.room.id)!;
    const idx=state.index.get(key(loc.point));
    return idx===undefined ? undefined : state.component.get(idx);
  }
  const components: number[]=[];
  for (const seed of seeds) {
    if (component(seed)!==undefined) continue;
    const label=components.length;
    const pending:Location[]=[];
    const enqueue=(loc:Location)=>{
      const state=states.get(loc.room.id)!, n=state.index.get(key(loc.point));
      if (n===undefined || state.component.has(n)) return;
      state.component.set(n,label); pending.push(loc);
    };
    enqueue(seed);
    if (!pending.length) continue;
    components.push(label);
    for (let i=0;i<pending.length;i++) {
      const loc=pending[i]!, state=states.get(loc.room.id)!;
      for (const n of state.edges.get(state.index.get(key(loc.point))!)!) enqueue({room:loc.room,point:state.points[n]!});
      for (const next of across.get(locationKey(loc))??[]) enqueue(next);
    }
  }
  return {component,components};
}

export function checkAccess(brief:PlanBrief, items:ResolvedItem[], useSides = new Map<string, Front[]>()): Diagnostic[] {
  try {
    for (const room of brief.rooms) {
      const bounds = ([0,1] as const).map(axis=>
        Math.max(...room.usable_rects.map(f=>f[axis+2]!))-Math.min(...room.usable_rects.map(f=>f[axis])));
      if (bounds.some(span=>span>20_000)) throw Error(`${room.id}: room span exceeds the supported 20,000 mm search bounds.`);
    }
    const {entry,portals}=topology(brief);
    const diagnostics: Diagnostic[]=[];
    const contactLocations=(destination:Contact,r:number)=>{
      const {room,axis,lo,hi,at}=contact(destination,r);
      return laneSamples(lo,hi).map(v=>({room,point:xy(axis,v,at)}));
    };
    const targets=brief.rooms.map(room=>{
      const target=room.access_target, [x,y,a,b]=target.rect;
      if (target.approach_only) {
        if (!target.front_faces) throw Error(`${room.id}: approach-only target requires a declared front_faces.`);
        return {room,points:contactLocations({room,side:target.front_faces,rect:target.rect},400)};
      }
      const sample = (lo:number,hi:number) => lo<=hi ? [...new Set([lo,lo+(hi-lo)/2,hi])] : [];
      const points=sample(x+400,a-400).flatMap(x=>sample(y+400,b-400).map(y=>({room,point:[x,y] as Point})));
      return {room,points};
    });
    const entry800=apertureLocations(entry,400);
    const main=findConnected(brief,items,800,portals,entry800,targets.flatMap(t=>t.points));
    if (!main.components.length) diagnostics.push({code:'entry_clearance_unverified',detail:`${entry.room.id}.${entry.id}: no clear 800 mm entry witness.`});
    const connected = main.components.filter(c=>targets.every(t=>t.points.some(p=>main.component(p)===c)));
    if (!connected.length) {
      const largest = [...main.components].sort((a,b)=>
        targets.filter(t=>t.points.some(p=>main.component(p)===b)).length -
        targets.filter(t=>t.points.some(p=>main.component(p)===a)).length)[0];
      for (const {room,points} of targets) if (largest===undefined || !points.some(p=>main.component(p)===largest))
        diagnostics.push({code:'target_route_unverified',detail:`${room.id}.access_target: no verified 800 mm route in the common entry component.`});
      return diagnostics;
    }

    const useTargets=items.filter(i=>i.rect && i.front).flatMap(item=>{
      const room=brief.rooms.find(r=>r.id===item.roomId)!;
      return (useSides.get(item.id) ?? [item.front!]).map(side=>({item,side,points:contactLocations({room,side,rect:item.rect!},225)}));
    });
    // Try one shared 800 mm component at a time. Its entry witness also fits the narrower graph.
    let missing = useTargets;
    for (const c of connected.slice(0,4)) {
      const reach=findConnected(brief,items,450,portals,entry800.filter(p=>main.component(p)===c),useTargets.flatMap(t=>t.points));
      const absent=useTargets.filter(t=>!t.points.some(p=>reach.component(p)!==undefined));
      if (absent.length<missing.length) missing=absent;
      if (!missing.length) break;
    }
    for (const {item,side} of missing)
      diagnostics.push({code:'item_reach_unverified',detail:`${item.id}: no verified 450 mm reach to use side ${side}.`});
    return diagnostics;
  } catch (error) {
    return [{code:'access_topology_unsupported',detail:(error as Error).message}];
  }
}
