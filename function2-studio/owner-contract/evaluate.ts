import {z} from 'zod';
import {coveredBy, deriveBrief, type Diagnostic, type Front, type PlanBrief, type Rect, type VerifiedApartment, assembleOwnerRequest} from './brief.ts';
import {hitsArc, overlaps} from './evaluate-geometry.ts';
import {checkAccess} from './access.ts';
import {checkSupportedLayout} from './supported.ts';
import {loadOwnerContract} from './config.ts';

const id = z.string().regex(/^[a-zA-Z0-9_.-]{1,100}$/);
const message = z.string().min(1).max(2000);
const mm = z.number().finite().min(-1e7).max(1e7);
const fronts = ['N', 'E', 'S', 'W'] as const;
const anchor = z.discriminatedUnion('type', [
  z.object({type: z.literal('wall'), wall_id: id, offset_mm: mm.nonnegative(), gap_mm: mm.nonnegative(), rotate: z.enum(['cw', 'ccw']).optional()}).strict(),
  z.object({type: z.literal('rect'), x0: mm, y0: mm, x1: mm, y1: mm, front_faces: z.enum(fronts)}).strict(),
  z.object({type: z.literal('mounted_on'), parent: id}).strict(),
]);
const item = z.object({id, class: id, variant: id, room_id: id, parent: id.optional(), anchor}).strict();
const candidate = z.object({
  id, summary: message, tradeoffs: message, items: z.array(item).max(150),
  omissions: z.array(z.object({room_id: id, entry_id: id, reason_code: id, note: message}).strict()).max(150),
}).strict();
export const ownerResponseSchema = z.object({
  candidates: z.array(candidate).max(4),
  issues: z.array(z.object({type: id, detail: message}).strict()).max(100),
}).strict();

type Item = z.infer<typeof item>;
type Candidate = z.infer<typeof candidate>;
type Room = PlanBrief['rooms'][number];
type Library = ReturnType<typeof loadOwnerContract>['library'];
type Entry = Library['profiles'][string]['entries'][number];
export type ResolvedItem = {id: string; roomId: string; parent: string | null; front: Front | null; rect: Rect | null; dimensions: [number, number, number]; class: string; variant: string};
const own = <T>(record: Record<string, T>, key: string) => Object.hasOwn(record, key) ? record[key] : undefined;

function resolveFloor(i: Item, room: Room, w: number, d: number, h: number): {front: Front; rect: Rect} {
  const a = i.anchor;
  if (a.type === 'mounted_on') throw Error('Mounted items have no floor anchor.');
  if (a.type === 'rect') {
    const rect: Rect = [a.x0, a.y0, a.x1, a.y1];
    const sideways = a.front_faces === 'E' || a.front_faces === 'W';
    if (a.x1 - a.x0 !== (sideways ? d : w) || a.y1 - a.y0 !== (sideways ? w : d))
      throw Error(`${i.id}: rect must match the variant dimensions exactly.`);
    return {front: a.front_faces, rect};
  }
  const wall = room.walls.find(w => w.id === a.wall_id);
  if (!wall) throw Error(`${i.id}: wall does not belong to its room.`);
  const [[x,y],[x1,y1]] = wall.line;
  const horizontal = wall.face === 'N' || wall.face === 'S';
  const axisStart = horizontal ? x : y, axisEnd = horizontal ? x1 : y1;
  if (axisStart >= axisEnd || (horizontal ? y !== y1 : x !== x1)) throw Error(`${i.id}: wall face does not match its line.`);
  const along = a.rotate ? d : w, depth = a.rotate ? w : d;
  const from = axisStart + a.offset_mm, to = from + along;
  if (from < axisStart || to > axisEnd || !wall.free.some(([lo,hi]) => lo <= from && to <= hi))
    throw Error(`${i.id}: placement exceeds a free wall span.`);
  if (h > 900 && wall.no_tall.some(([lo,hi]) => lo < to && from < hi))
    throw Error(`${i.id}: wall no_tall span has no supported height clearance.`);
  const inward = wall.face === 'N' || wall.face === 'W' ? -1 : 1;
  const back = (horizontal ? y : x) + inward*a.gap_mm;
  const outer = back + inward*depth;
  const low = Math.min(back, outer), high = Math.max(back, outer);
  const turn = a.rotate === 'cw' ? 1 : a.rotate === 'ccw' ? -1 : 0;
  return {front: fronts[(fronts.indexOf(wall.face) + turn + fronts.length) % fronts.length]!,
    rect: horizontal ? [from, low, to, high] : [low, from, high, to]};
}

function profile(room: Room, library: Library) {
  const mapping = own(library.room_types, room.type);
  return room.usable && mapping ? {entries: own(library.profiles, mapping[0])!.entries, required: mapping[1]} : {entries: [], required: []};
}

function resolve(candidate: Candidate, brief: PlanBrief, library: Library): ResolvedItem[] {
  const rooms = new Map(brief.rooms.map(r => [r.id, r]));
  const items = new Map(candidate.items.map(i => [i.id, i]));
  if (items.size !== candidate.items.length) throw Error('Duplicate item ID.');
  const selections = new Map<string, {entry: Entry; parent: string | null; dimensions: [number, number, number, string?]}>();
  for (const i of candidate.items) {
    const room = rooms.get(i.room_id);
    if (!room) throw Error(`${i.id}: unknown room.`);
    const prefix = i.id.slice(0, i.id.lastIndexOf('.')), ordinal = i.id.slice(prefix.length + 1);
    const entry = profile(room, library).entries.find(e => prefix === `${room.id}.${e.entry_id}`);
    if (!entry || (entry.class ?? entry.entry_id) !== i.class || !entry.allowed_variants.includes(i.variant) || !/^[1-9][0-9]*$/.test(ordinal))
      throw Error(`${i.id}: unknown profile entry, class, variant or instance number.`);
    const dimensions = own(own(library.dimensions, i.class)!.v, i.variant)!;
    if (i.anchor.type === 'mounted_on' && i.parent !== undefined) throw Error(`${i.id}: mounted parent belongs only in the anchor.`);
    const parent = (i.anchor.type === 'mounted_on' ? i.anchor.parent : i.parent) ?? null;
    if ((parent && !entry.parent) || (!parent && entry.parent && !entry.parent.optional))
      throw Error(`${i.id}: parent does not match entry requirements.`);
    if (parent && entry.parent?.relation === 'mounted_on' && i.anchor.type !== 'mounted_on')
      throw Error(`${i.id}: console attachment requires mounted_on.`);
    selections.set(i.id, {entry, parent, dimensions});
  }

  const omissions = new Set<string>();
  for (const o of candidate.omissions) {
    const room = rooms.get(o.room_id), key = JSON.stringify([o.room_id, o.entry_id]);
    if (!room || !profile(room, library).required.includes(o.entry_id) || !library.rules.omission_reason_codes.includes(o.reason_code) || omissions.has(key))
      throw Error('Invalid or duplicate required-core omission.');
    omissions.add(key);
  }
  for (const room of brief.rooms) {
    const {entries, required} = profile(room, library);
    const inRoom = candidate.items.filter(i => i.room_id === room.id);
    for (const entry of entries) {
      const matches = inRoom.filter(i => selections.get(i.id)!.entry === entry);
      const count = matches.length, omitted = omissions.has(JSON.stringify([room.id, entry.entry_id]));
      if ((omitted && count > 0) || (count < Math.max(entry.min_count, Number(required.includes(entry.entry_id))) && !omitted) ||
          count > entry.max_count || !Array.from({length: count}, (_, n) => `${room.id}.${entry.entry_id}.${n+1}`).every(id => items.has(id)))
        throw Error(`${room.id}.${entry.entry_id}: invalid instance count, numbering or omission.`);
      if (entry.gate && count > 1 && (entry.entry_id !== 'lounge_chair' || room.area_m2 < 20))
        throw Error(`${room.id}.${entry.entry_id}: profile gate failed or unsupported.`);
      if (!entry.parent) continue;
      for (const parent of inRoom.filter(i => entry.parent!.of.includes(selections.get(i.id)!.entry.entry_id))) {
        const n = matches.filter(i => selections.get(i.id)!.parent === parent.id).length;
        const bound = entry.parent.per_by_variant?.[parent.variant];
        if (n < (bound?.min ?? entry.parent.per[0]) || n > (bound?.max ?? entry.parent.per[1]))
          throw Error(`${parent.id}: per-parent capacity exceeded or minimum missing.`);
      }
    }
  }

  return candidate.items.map(i => {
    const {entry, parent, dimensions: [w,d,h,shape]} = selections.get(i.id)!;
    const chain = new Set([i.id]);
    for (let cursor = parent; cursor; cursor = selections.get(cursor)!.parent) {
      if (chain.has(cursor)) throw Error(`${i.id}: cyclic parent chain.`);
      const ancestor = items.get(cursor);
      if (!ancestor || ancestor.room_id !== i.room_id) throw Error(`${i.id}: parent must exist in the same room.`);
      chain.add(cursor);
    }
    if (parent && !entry.parent?.of.includes(selections.get(parent)!.entry.entry_id))
      throw Error(`${i.id}: invalid parent entry.`);
    const base = {id: i.id, roomId: i.room_id, parent, class: i.class, variant: i.variant, dimensions: [w,d,h] as [number,number,number]};
    if (i.anchor.type === 'mounted_on') {
      if (i.class !== 'freestanding_tv' || !parent || items.get(parent)?.class !== 'media_console' || w > selections.get(parent)!.dimensions[0])
        throw Error(`${i.id}: mounted TV requires a media console at least as wide.`);
      return {...base, front: null, rect: null};
    }
    if (shape) throw Error(`${i.id}: unsupported catalog footprint shape (${shape}).`);
    return {...base, ...resolveFloor(i, rooms.get(i.room_id)!, w, d, h)};
  });
}

function floorChecks(items: ResolvedItem[], brief: PlanBrief): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const fail = (code: string, detail: string) => diagnostics.push({code, detail});
  for (const [index, item] of items.entries()) {
    const rect = item.rect;
    if (!rect) continue;
    const room = brief.rooms.find(r => r.id === item.roomId)!;
    if (!coveredBy(rect, room.usable_rects)) fail('outside_usable_floor', item.id);
    for (const obstacle of room.obstacles) {
      if (obstacle.kind === 'window_strip' && item.dimensions[2] <= (obstacle.sill_mm ?? 900)) continue;
      if (overlaps(rect, obstacle.rect)) fail('obstacle_conflict', `${item.id} overlaps ${obstacle.id}`);
    }
    for (const otherRoom of brief.rooms) {
      for (const door of otherRoom.doors) if (door.arcs.some(arc => hitsArc(rect, arc)))
        fail('door_swing_blocked', `${item.id} overlaps ${otherRoom.id}.${door.id}`);
    }
    for (const other of items.slice(index+1)) {
      if (!other.rect || !overlaps(rect, other.rect)) continue;
      const ownChair = (child: ResolvedItem, table: ResolvedItem) =>
        ['desk_chair', 'dining_chair'].includes(child.class) && child.parent === table.id;
      if (ownChair(item, other) || ownChair(other, item)) continue; // Full tucked posture and pull-out validation remains a showability gate.
      fail('furniture_collision', `${item.id} overlaps ${other.id}`);
    }
  }
  return diagnostics;
}

export type OfflineExchange = (wireRequest: string) => Promise<string>;


export async function runOwnerContract(geometry: VerifiedApartment, exchange: OfflineExchange) {
  const result = emptyResult();
  const {diagnostics} = result;
  let request: ReturnType<typeof assembleOwnerRequest>, brief: PlanBrief, config: ReturnType<typeof loadOwnerContract>;
  try {
    config = loadOwnerContract();
    request = assembleOwnerRequest(geometry, config);
    brief = deriveBrief(geometry);
  } catch (error) {
    diagnostics.push({code: 'source_or_geometry_blocked', detail: (error as Error).message});
    return result;
  }
  let raw: string;
  try { raw = await exchange(JSON.stringify(request)); }
  catch { diagnostics.push({code: 'fixture_exchange_failed', detail: 'The offline exchange failed.'}); return result; }
  return evaluateOwnerResponse(brief, raw, config.library);
}

type Layout = {id: string; items: ResolvedItem[]; summary: string; tradeoffs: string; findings?: string[]};
function emptyResult() {
  return {
    contract: 'layoutai.function2-owner/v1',
    showable: [] as Layout[],
    geometryPassed: [] as Layout[],
    diagnostics: [] as Diagnostic[],
    issues: [] as z.infer<typeof ownerResponseSchema>['issues'],
  };
}

export function evaluateOwnerResponse(brief: PlanBrief, raw: string, library: Library) {
  const result = emptyResult();
  const {diagnostics, issues, geometryPassed} = result;
  let parsed: z.infer<typeof ownerResponseSchema>;
  try {
    if (typeof raw !== 'string' || raw.length > 256_000) throw Error('response size');
    parsed = ownerResponseSchema.parse(JSON.parse(raw));
  } catch {
    diagnostics.push({code: 'invalid_response', detail: 'Expected a strict JSON object in the owner response format.'});
    return result;
  }
  issues.push(...parsed.issues);
  for (const room of brief.rooms.filter(r => !Object.hasOwn(library.room_types, r.type))) {
    if (!issues.some(i => i.type === 'unknown_room_type' && i.detail.includes(room.id)))
      issues.push({type: 'unknown_room_type', detail: `${room.id}: ${room.type}`});
  }
  const sourceConflict = parsed.issues.some(i => i.type === 'data_conflict');
  if (sourceConflict)
    diagnostics.push({code: 'provider_data_conflict', detail: 'The response reported a visual/brief conflict. The code-derived brief retains authority.'});
  if (!parsed.candidates.length) diagnostics.push({code: 'zero_candidates', detail: 'The offline response contained zero proposals.'});
  const livingTypes = new Set(Object.entries(library.room_types).filter(([,mapping])=>mapping?.[0]==='living').map(([type])=>type));
  const bedroomTypes = new Set(Object.entries(library.room_types).filter(([,mapping])=>mapping?.[0]==='bedroom').map(([type])=>type));
  const noFurnitureTypes = new Set(Object.entries(library.room_types).filter(([,mapping])=>mapping===null).map(([type])=>type));
  const seen = new Set<string>();
  for (const c of parsed.candidates) {
    try {
      if (parsed.candidates.filter(x => x.id === c.id).length > 1) throw Error('Duplicate candidate ID.');
      const items = resolve(c, brief, library);
      const key = JSON.stringify(items.map(i => [i.id,i.variant,i.parent,i.rect,i.front]).sort((a,b) => String(a[0]).localeCompare(String(b[0]))));
      if (seen.has(key)) throw Error('Repeated arrangement.');
      seen.add(key);
      const violations = floorChecks(items, brief);
      diagnostics.push(...violations.map(v => ({...v, candidateId: c.id})));
      if (violations.length) continue;
      const layout = {id:c.id,items,summary:c.summary,tradeoffs:c.tradeoffs};
      geometryPassed.push(layout);
      if (sourceConflict) continue;
      const wallBacked = new Map(c.items.flatMap(i=>i.anchor.type==='wall' && !i.anchor.rotate && i.anchor.gap_mm===0 ? [[i.id,i.anchor.wall_id] as const] : []));
      const scope = checkSupportedLayout(brief,items,wallBacked,livingTypes,bedroomTypes,noFurnitureTypes);
      const findings = scope.diagnostics.length ? scope.diagnostics : checkAccess(brief,items,scope.useSides);
      diagnostics.push(...findings.map(d=>({...d,candidateId:c.id})));
      if (!findings.length) result.showable.push({...layout,findings:scope.findings});
    } catch (error) { diagnostics.push({candidateId: c.id, code: 'invalid_candidate', detail: (error as Error).message}); }
  }
  if (result.showable.length) diagnostics.push({code:'ranking_partial',detail:'Accepted layouts passed the supported hard checks. Soft findings are partial and layouts are shown in proposal order.'});
  return result;
}
