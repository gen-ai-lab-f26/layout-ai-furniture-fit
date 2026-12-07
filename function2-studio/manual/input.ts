import {inspectLegacyBrief, LegacyPreflightBlocked} from './legacy-preflight.ts';
import {rasterizeVisualPdf} from './pdf-visual.ts';
import {loadImage} from '@napi-rs/canvas';
import {z} from 'zod';
import {area, coveredBy, unknownArcs, type PlanBrief, type Rect} from '../owner-contract/brief.ts';
import {apertureTopology} from '../owner-contract/access.ts';
import {digest} from '../owner-contract/config.ts';
import {pngInfo, jpegInfo} from '../image-header.ts';

const id = z.string().regex(/^[\w.-]{1,100}$/);
const mm = z.number().finite().min(-1e5).max(1e5);
const point = z.tuple([mm, mm]);
const span = z.tuple([mm, mm]).refine(([a,b]) => a < b);
const line = z.tuple([point, point]).refine(([[x,y],[a,b]]) => (x === a && y < b) || (y === b && x < a));
const rect = z.tuple([mm, mm, mm, mm]).refine(([x,y,a,b]) => x < a && y < b);
const wall = z.object({id, face:z.enum(['N','E','S','W']), line, free:z.array(span).max(50), windows:z.array(span).max(50), no_tall:z.array(span).max(50)}).strict();
const arc = z.object({center:point,r:mm.positive(),quadrant:z.enum(['NE','NW','SE','SW']),bbox:rect}).strict();
const door = z.object({id,line,swing:z.enum(['known','unknown','none']),arcs:z.array(arc).max(4)}).strict();
const obstacle = z.discriminatedUnion('kind', [
  z.object({id,rect,kind:z.literal('fixture')}).strict(),
  z.object({id,rect,kind:z.literal('wall')}).strict(),
  z.object({id,rect,kind:z.literal('operation_zone')}).strict(),
  z.object({id,rect,kind:z.literal('window_strip'),sill_mm:mm.nonnegative().nullable()}).strict(),
]);
const thresholdFace = z.object({room_id:id,door_id:id,line}).strict();
const threshold = z.object({
  id,rect,
  source:z.object({sha256:z.string().regex(/^[a-f0-9]{64}$/),aperture_id:id,faces:z.tuple([thresholdFace,thresholdFace])}).strict(),
  solids:z.array(z.object({id,rect}).strict()).max(50),
}).strict();
const notes = z.array(z.string().max(1000)).max(40);
const briefSchema = z.object({
  schema:z.literal('layoutai.function2-plan-brief/v1'), unit:z.literal('mm'), origin:z.literal('outer_top_left'),
  rooms:z.array(z.object({
    id,type:id,usable:z.boolean(),area_m2:z.number().positive(),usable_rects:z.array(rect).min(1).max(40),
    walls:z.array(wall).max(100),doors:z.array(door).max(30),open_edges:z.array(line).max(40),
    access_target:z.object({rect,approach_only:z.boolean(),front_faces:z.enum(['N','E','S','W']).optional()}).strict(),obstacles:z.array(obstacle).max(100),
  }).strict()).min(1).max(20),
  thresholds:z.array(threshold).max(30).optional(),
  entry_door:z.object({room_id:id,door_id:id}).strict(),route_notes:notes,notes,
}).strict();

const unique = (rows: {id:string}[]) => new Set(rows.map(r => r.id)).size === rows.length;
const overlap = (a:Rect,b:Rect) => Math.max(a[0],b[0]) < Math.min(a[2],b[2]) && Math.max(a[1],b[1]) < Math.min(a[3],b[3]);
const signature = (v:unknown) => JSON.stringify(v);
type Line = z.infer<typeof line>;
function aligned(a: Line, b: Line) {
  const [[x,y],[p,q]] = a, [[s,t],[u,v]] = b;
  return (x === p && s === u && x === s && y <= t && v <= q) ||
    (y === q && t === v && y === t && x <= s && u <= p);
}
function boundary(line: Line, floors: Rect[], face?: 'N'|'E'|'S'|'W') {
  const [[x,y],[a,b]] = line, e = 0.01;
  const sides: [Rect,Rect] = x === a ? [[x-e,y,x,b],[x,y,x+e,b]] : [[x,y-e,a,y],[x,y,a,y+e]];
  const inside = sides.map(r => coveredBy(r, floors));
  const outside = sides.map(r => floors.every(f => !overlap(f,r)));
  if (face) {
    const inward = face === 'N' || face === 'W' ? 0 : 1;
    return inside[inward] && outside[1-inward];
  }
  return (inside[0] && outside[1]) || (inside[1] && outside[0]);
}

// Split each possible outer edge at every rectangle and declared-segment endpoint.
// Interior seams disappear; a missing exterior span cannot be silently treated as solid.
function missingPerimeter(floors: Rect[], declared: Line[]) {
  const xs = [...new Set(floors.flatMap(r=>[r[0],r[2]]))].sort((a,b)=>a-b);
  const ys = [...new Set(floors.flatMap(r=>[r[1],r[3]]))].sort((a,b)=>a-b);
  const missing = (vertical:boolean, fixed:number, positions:number[]) => {
    const onAxis = declared.filter(([[x,y],[a,b]]) => vertical ? x===fixed && a===fixed : y===fixed && b===fixed);
    const cuts = [...new Set([...positions,...onAxis.flatMap(l=>l.map(p=>p[vertical ? 1 : 0]))])].sort((a,b)=>a-b);
    return cuts.slice(1).some((hi,i) => {
      const lo = cuts[i]!;
      const edge:Line = vertical ? [[fixed,lo],[fixed,hi]] : [[lo,fixed],[hi,fixed]];
      return boundary(edge,floors) && !onAxis.some(l=>aligned(l,edge));
    });
  };
  return xs.some(x=>missing(true,x,ys)) || ys.some(y=>missing(false,y,xs));
}

export function parseManualBrief(raw:string): PlanBrief {
  let json:unknown;
  try { json = JSON.parse(raw); } catch { throw Error('Geometry JSON is malformed. Choose a valid 3_plan_brief.json.'); }
  const preflight = inspectLegacyBrief(raw,json);
  if (preflight) throw new LegacyPreflightBlocked(preflight);
  const checked = briefSchema.safeParse(json);
  if (!checked.success) {
    const issue = checked.error.issues[0]!;
    throw Error(`Geometry schema at ${issue.path.join('.') || 'root'}: ${issue.message}. Expected layoutai.function2-plan-brief/v1 in mm.`);
  }
  const brief = checked.data;
  if (!unique(brief.rooms)) throw Error('Geometry contains duplicate room IDs.');
  const allFloors = brief.rooms.flatMap(r => r.usable_rects);
  if (allFloors.some((a,i) => a[0] < 0 || a[1] < 0 || allFloors.slice(i+1).some(b => overlap(a,b))))
    throw Error('Room rectangles must share one positive mm frame and have disjoint interiors.');
  const entryRoom = brief.rooms.find(r => r.id === brief.entry_door.room_id);
  if (!entryRoom?.doors.some(d => d.id === brief.entry_door.door_id)) throw Error('Entry must identify a room and a door defined in that room.');
  for (const r of brief.rooms) {
    const bad = (detail:string):never => { throw Error(`${r.id}: ${detail}`); };
    const floors = r.usable_rects;
    if (Math.abs(floors.reduce((sum,rec) => sum+area(rec),0)/1e6-r.area_m2) > 1e-6)
      bad('area_m2 disagrees with usable_rects.');
    if (!unique(r.walls) || !unique(r.doors) || !unique(r.obstacles)) bad('duplicate wall, door or obstacle ID.');
    if (!coveredBy(r.access_target.rect,floors)) bad('access target must lie in usable floor.');
    for (const w of r.walls) {
      const [[x,y],[a,b]] = w.line, vertical = x === a;
      if ((w.face === 'E' || w.face === 'W') !== vertical || !boundary(w.line,floors,w.face))
        bad(`wall ${w.id} is not a room-boundary face with its stated inward direction.`);
      const start = vertical ? y : x, end = vertical ? b : a;
      if ([...w.free,...w.windows,...w.no_tall].some(([lo,hi]) => lo < start || hi > end)) bad(`wall ${w.id} has a span outside its line.`);
      if (w.windows.length && !r.obstacles.some(o => o.kind === 'window_strip')) bad(`wall ${w.id} needs explicit window access strips and sill heights.`);
      for (const d of r.doors.filter(d => aligned(w.line,d.line))) {
        const [p,q] = d.line, lo = p[vertical ? 1 : 0], hi = q[vertical ? 1 : 0];
        if (w.free.some(([a,b]) => a < hi && lo < b)) bad(`wall ${w.id} free span overlaps door ${d.id}.`);
      }
    }
    for (const d of r.doors) {
      if (!boundary(d.line,floors)) bad(`door ${d.id} is not on the room boundary.`);
      const plausible = unknownArcs(d.line);
      if (d.swing === 'unknown') {
        if (d.arcs.length && (d.arcs.length !== plausible.length || plausible.some(a => !d.arcs.some(b => signature(a) === signature(b)))))
          bad(`door ${d.id} must reserve every plausible swing, or leave its arcs empty for derivation.`);
        d.arcs = plausible;
      } else if (d.swing === 'known') {
        if (d.arcs.length !== 1 || !plausible.some(a => signature(a) === signature(d.arcs[0]))) bad(`door ${d.id} swing must match the single-leaf aperture, hinge and quarter-disc bounds.`);
      } else if (d.arcs.length) bad(`door ${d.id} marked no swing cannot include arcs.`);
      // The manual visual references do not verify the declared hinge or swing, so preserve the supplied
      // semantics in the wire brief and gate showability independently.
    }
    for (const edge of r.open_edges) if (!boundary(edge,floors) || r.walls.some(w => aligned(w.line,edge)))
      bad('open edge must lie on the room boundary without a wall.');
    if (missingPerimeter(floors,[...r.walls.map(w=>w.line),...r.doors.map(d=>d.line),...r.open_edges]))
      bad('room perimeter has an unverified span. Declare its measured wall face, door, or open edge.');
    for (const o of r.obstacles) if (!coveredBy(o.rect,floors)) bad(`obstacle ${o.id} must have a located rectangle inside the room.`);
  }
  if (brief.thresholds?.length) apertureTopology(brief);
  return brief;
}

const MAX_IMAGE = 8 * 1024 * 1024;
async function image(value:string, label:string) {
  if (!value || value.length > Math.ceil(MAX_IMAGE/3)*4) throw Error(`${label}: choose a PNG, JPEG or single-page PDF up to 8 MiB.`);
  const bytes = Buffer.from(value,'base64');
  if (bytes.toString('base64') !== value || bytes.length > MAX_IMAGE) throw Error(`${label}: invalid image encoding or file exceeds 8 MiB.`);
  const sha256=digest(bytes);
  if (bytes.subarray(0,5).toString()==='%PDF-') {
    const rendered=await rasterizeVisualPdf(bytes,label);
    return {base64:rendered.png.toString('base64'),mediaType:'image/png',sha256,sourceType:'application/pdf',
      rasterSha256:digest(rendered.png),page:1,widthPx:rendered.widthPx,heightPx:rendered.heightPx};
  }
  const png = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg = bytes[0] === 255 && bytes[1] === 216;
  if (!png && !jpeg) throw Error(`${label}: supported formats are PNG, JPEG and single-page PDF.`);
  let info;
  try { info = png ? pngInfo(bytes) : jpegInfo(bytes); }
  catch { throw Error(`${label}: malformed image header.`); }
  if (info.widthPx < 1 || info.heightPx < 1 || info.widthPx > 4096 || info.heightPx > 4096)
    throw Error(`${label}: image dimensions must be within 4096 × 4096 pixels.`);
  try { await loadImage(bytes); } catch { throw Error(`${label}: image bytes could not be decoded.`); }
  const mediaType=png ? 'image/png' : 'image/jpeg';
  return {base64:value, mediaType, sha256,sourceType:mediaType,rasterSha256:sha256,page:null,widthPx:info.widthPx,heightPx:info.heightPx};
}

export const manualFields = z.object({
  original:z.string().min(1), dimensioned:z.string().min(1), brief:z.string().min(1).max(512_000),
  scenario:z.enum(['success','malformed','failure','timeout','zero']).default('success'),
  mode:z.enum(['mock','live']).default('mock'),
  authorizeLive:z.boolean().default(false),
  sameFrame:z.boolean().default(false),
}).strict();

export async function readManualSources(input: Pick<z.infer<typeof manualFields>, 'brief'|'original'|'dimensioned'>) {
  if (Buffer.byteLength(input.brief) > 512_000) throw Error('Geometry JSON exceeds 512 KB.');
  let json: unknown;
  try { json = JSON.parse(input.brief); } catch { throw Error('Geometry JSON is malformed. Upload the matching geometry JSON.'); }
  const [original,dimensioned] = await Promise.all([image(input.original,'Original plan'),image(input.dimensioned,'Dimensioned plan')]);
  return {json, original, dimensioned};
}

export async function validateManual(input:z.infer<typeof manualFields>) {
  const {original, dimensioned} = await readManualSources(input);
  const brief = parseManualBrief(input.brief);
  if (brief.thresholds?.some(t=>t.source.sha256!==original.sha256 && t.source.sha256!==dimensioned.sha256))
    throw Error('A threshold source hash does not match either uploaded visual source. Supply the referenced measured source before exchange.');
  return {brief, original, dimensioned, inputBriefSha256:digest(input.brief), briefSha256:digest(JSON.stringify(brief))};
}
