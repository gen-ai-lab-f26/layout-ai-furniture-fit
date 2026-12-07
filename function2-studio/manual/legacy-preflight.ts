import {z} from 'zod';
import {area, coveredBy, type Rect} from '../owner-contract/brief.ts';
import {digest} from '../owner-contract/config.ts';

const mm = z.number().finite().min(-100_000).max(100_000);
const id = z.string().regex(/^[\w.-]{1,100}$/);
const point = z.tuple([mm, mm]);
const line = z.tuple([point, point]).refine(([[x,y],[a,b]]) => (x===a)!==(y===b));
const rect = z.tuple([mm,mm,mm,mm]).refine(([x,y,a,b]) => x<a && y<b);
const span = z.tuple([mm,mm]).refine(([a,b]) => a<b);
const door = z.object({id,type:id,line,width:mm.positive()}).passthrough();
const wall = z.object({
  id,face:z.enum(['N','E','S','W']),line,free:z.array(span).max(100),
  windows:z.array(z.tuple([id,mm,mm,id])).max(100).optional(),
  no_tall:z.array(span).max(100).optional(),
}).passthrough();
const obstacle = z.object({
  id,kind:id,bbox:rect,window:id.optional(),door:id.optional(),
  arc:z.object({center:point,r:mm.positive(),quadrant:z.enum(['NE','NW','SE','SW'])}).optional(),
}).passthrough();
const room = z.object({
  id,type:id,usable:z.boolean(),area_m2:mm.nonnegative().optional(),
  rects:z.array(rect).max(100).optional(),bbox:rect.optional(),
  access:z.object({line,mode:z.enum(['pass','approach']).optional(),plan_width:mm.positive().optional()}).passthrough().optional(),
  walls:z.array(z.union([id,wall])).max(100).optional(),doors:z.array(z.union([id,door])).max(100).optional(),
  fixtures:z.array(id).max(100).optional(),obstacles:z.array(obstacle).max(100).optional(),
}).passthrough();
const legacy = z.object({
  brief_version:z.literal('0.1'),plan_data_version:z.literal('0.3'),plan_id:id,
  units:z.literal('mm; origin outer top-left; x east, y south (down); N is up'),
  entry:z.object({door:id,zone:id,line}).passthrough(),
  rooms:z.array(room).min(1).max(30),notes:z.array(z.string().max(2000)).max(100),
}).passthrough();
type Legacy = z.infer<typeof legacy>;
type Door = z.infer<typeof door>;
type Line = z.infer<typeof line>;
type Finding = {code:string; detail:string};
const isObject = <T>(x:T|string):x is T=>typeof x!=='string';
const axisOf = (v:Line)=>v[0][0]===v[1][0] ? 1 : 0;

export interface LegacyPreflightReceipt {
  schema:'layoutai.function2-legacy-preflight/v1';
  status:'blocked';
  sha256:string;
  planId?:string;
  roomCount?:number;
  findings:Finding[];
}
export class LegacyPreflightBlocked extends Error {
  constructor(readonly receipt:LegacyPreflightReceipt) {
    super('Legacy geometry is blocked before provider exchange. The original file was preserved.');
  }
}

/** Diagnosis only. The source linework and declarations never become a showable v1 brief here. */
export function inspectLegacyBrief(raw:string, value:unknown):LegacyPreflightReceipt|null {
  if (!value || typeof value!=='object' || !Object.hasOwn(value,'brief_version') || Object.hasOwn(value,'schema')) return null;
  const receipt:LegacyPreflightReceipt={schema:'layoutai.function2-legacy-preflight/v1',status:'blocked',sha256:digest(raw),findings:[]};
  const parsed=legacy.safeParse(value);
  const add=(code:string,detail:string)=>receipt.findings.push({code,detail});
  if (!parsed.success) {
    const issue=parsed.error.issues[0]!;
    add('legacy_schema_unrecognized',`Expected legacy brief 0.1 / plan data 0.3 in the declared mm frame. Check ${issue.path.join('.') || 'root'}: ${issue.message}.`);
    return receipt;
  }
  const p:Legacy=parsed.data;
  receipt.planId=p.plan_id;receipt.roomCount=p.rooms.length;
  add('legacy_not_admitted','Legacy briefs are inspected without promotion to a placement contract.');
  const doors=new Map<string,{roomId:string;door:Door}[]>();
  for (const r of p.rooms) for (const d of (r.doors??[]).filter(isObject))
    doors.set(d.id,[...(doors.get(d.id)??[]),{roomId:r.id,door:d}]);
  const entry=p.rooms.find(r=>r.id===p.entry.zone);
  if (!entry?.rects?.length || !doors.get(p.entry.door)?.some(d=>d.roomId===entry.id))
    add('entry_geometry_missing',`${p.entry.zone} / ${p.entry.door}: entry needs actual traversable floor and a resolved door face, rather than a bbox or ID reference.`);

  for (const r of p.rooms) {
    const refs=[...(r.walls??[]),...(r.doors??[])].filter((v):v is string=>typeof v==='string');
    if (!r.rects?.length || refs.length || r.fixtures?.length)
      add('referenced_zone_geometry',`${r.id}: ${r.rects?.length ? 'floor rectangles declared' : 'no traversable floor rectangles'}; ${refs.length} wall/door ID references and ${r.fixtures?.length??0} fixture ID references lack resolved geometry in this room.`);
    if ((r.rects??[...(r.bbox ? [r.bbox] : [])]).some(v=>v[0]<0 || v[1]<0))
      add('legacy_frame_conflict',`${r.id}: coordinates extend outside the declared outer top-left frame; verify registration before mapping.`);
    if (r.access?.mode)
      add('access_target_evidence_missing',`${r.id}: ${r.access.mode} access is a line${r.access.plan_width ? ` with nominal width ${r.access.plan_width} mm` : ''}. A placement-ready target needs a located approach region${r.access.mode==='approach' ? ' and verified front side' : ''}.`);
    if (r.rects?.length && r.area_m2!==undefined) {
      const total=r.rects.reduce((sum,box)=>sum+area(box),0)/1e6;
      if (Math.abs(total-r.area_m2)>1e-6)
        add('legacy_area_summary',`${r.id}: reported area ${r.area_m2} m²; declared rectangles total ${total.toFixed(6)} m². Preserve the reported number separately from geometric area.`);
    }
    for (const o of r.obstacles??[]) {
      if (r.rects?.length && o.kind==='operation_zone' && !coveredBy(o.bbox as Rect,r.rects))
        add('cross_zone_operation_extent',`${r.id} / ${o.id}: operation rectangle extends outside the declared room floor. Verify the crossing extent and its fixture; do not clip it.`);
      if (o.kind==='window_strip') add('window_operation_unverified',`${r.id} / ${o.window??o.id}: preserve the strip, its blocking rule and sill declaration; operability and clearance evidence are required before showability.`);
      if (o.kind==='door_arc' && o.arc && o.door) {
        const arc=o.arc, own=doors.get(o.door)?.find(d=>d.roomId===r.id)?.door;
        if (!own || !own.line.some(([x,y])=>x===arc.center[0] && y===arc.center[1]))
          add('swing_hinge_unbound',`${r.id} / ${o.door}: arc center (${arc.center.join(', ')}) and radius ${arc.r} mm do not bind to a declared jamb in that room. Preserve the arc and verify the leaf and hinge geometry.`);
      }
    }
  }
  for (const [id, faces] of doors) {
    if (faces.length!==2) continue;
    const [a,b]=faces as [typeof faces[number],typeof faces[number]], axis=axisOf(a.door.line);
    if (axis!==axisOf(b.door.line)) continue;
    const x=a.door.line[0][1-axis]!, y=b.door.line[0][1-axis]!;
    if (x!==y) add('offset_doorway_throat_unverified',`${id}: ${a.roomId} and ${b.roomId} faces at ${axis===1 ? 'x' : 'y'}=${x} and ${y} mm are ${Math.abs(y-x)} mm apart. Provide the measured clear connector, both jambs, obstacle coverage and source binding. The offset is not a traversable region.`);
  }
  for (const note of p.notes) if (/infer|taken at|unknown operation/i.test(note))
    add('retained_source_uncertainty',note);
  return receipt;
}
