import {draftFootprints} from './provider-draft-footprints.ts';

type Rect = [number, number, number, number];
type Wall = {id: string; face: string; line: [[number, number], [number, number]]};
type Room = {id: string; walls: Wall[]};
type DraftItem = {id: string; class: string; variant: string; roomId: string; rect: Rect | null; dragAxis?: 'x'|'y'|'both'; envelope: boolean; note: string};
type Draft = {id: string; summary: string; tradeoffs: string; items: DraftItem[]; omissions: string[]};
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const list = (value: unknown) => Array.isArray(value) ? value as unknown[] : [];
const str = (value: unknown) => typeof value === 'string' ? value : '';
const own = <T>(values: Record<string, T>, key: string) => Object.hasOwn(values, key) ? values[key] : undefined;
const mm = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e7;
const rectangle = (coords: unknown[]): coords is Rect =>
  coords.length === 4 && coords.every(mm) && coords[0]! < coords[2]! && coords[1]! < coords[3]!;

function project(value: unknown, rooms: Room[]): DraftItem {
  const i = record(value), a = record(i.anchor);
  const item: DraftItem = {id: str(i.id), class: str(i.class), variant: str(i.variant), roomId: str(i.room_id), rect: null, envelope: false, note: ''};
  const room = rooms.find(r => r.id === item.roomId);
  const variants = own(draftFootprints, item.class);
  const footprint = variants && own(variants, item.variant);
  if (!room) return {...item, note: 'Unknown room. See the raw anchor in the response.'};
  if (a.type === 'mounted_on') return {...item, note: 'Mounted on ' + (str(a.parent) || 'unspecified parent') + '. No floor footprint displayed.' + (footprint ? '' : ' Unknown catalog item or variant.')};

  const notes: string[] = [];
  if (!footprint) notes.push('Unknown catalog item or variant.');
  if (a.type === 'rect') {
    const coords = [a.x0, a.y0, a.x1, a.y1];
    if (!rectangle(coords)) return {...item, note: [...notes, 'Invalid rectangle coordinates.'].join(' ')};
    item.rect = coords;
    item.dragAxis = 'both';
    notes.push('Rectangle in mm: ' + coords.join(', ') + '.');
    if (footprint) {
      const [w, d] = a.front_faces === 'E' || a.front_faces === 'W' ? [footprint[1], footprint[0]] : footprint;
      if (coords[2] - coords[0] !== w || coords[3] - coords[1] !== d) {
        notes.push('Size differs from catalog (' + w + ' × ' + d + ' mm).');
      }
    }
  } else if (a.type === 'wall') {
    const wall = room.walls.find(w => w.id === a.wall_id);
    if (!wall || !footprint || !mm(a.offset_mm) || !mm(a.gap_mm) || a.offset_mm < 0 || a.gap_mm < 0 ||
      (a.rotate !== undefined && a.rotate !== 'cw' && a.rotate !== 'ccw'))
      return {...item, note: [...notes, 'Wall anchor cannot be projected.'].join(' ')};
    const [[x, y], [endX, endY]] = wall.line;
    const horizontal = wall.face === 'N' || wall.face === 'S';
    if (horizontal ? x >= endX || y !== endY : (wall.face !== 'E' && wall.face !== 'W') || y >= endY || x !== endX)
      return {...item, note: 'Wall direction and line do not agree.'};
    const along = a.rotate ? footprint[1] : footprint[0], depth = a.rotate ? footprint[0] : footprint[1];
    const sign = wall.face === 'N' || wall.face === 'W' ? -1 : 1;
    const start = (horizontal ? x : y) + a.offset_mm, end = start + along;
    const back = (horizontal ? y : x) + sign * a.gap_mm, outer = back + sign * depth;
    const low = Math.min(back, outer), high = Math.max(back, outer);
    const coords = horizontal ? [start, low, end, high] : [low, start, high, end];
    if (!rectangle(coords)) return {...item, note: 'Wall projection is outside the supported drawing range.'};
    item.rect = coords;
    item.dragAxis = 'both';
    notes.push('Projected from wall ' + wall.id + ' and catalog dimensions.');
  } else {
    return {...item, note: [...notes, 'Unsupported anchor.'].join(' ')};
  }
  const shape = footprint?.[2];
  item.envelope = !!shape;
  if (shape) notes.push(shape === 'rect_bounding_of_L' ? 'L-shaped item shown as a bounding envelope.' : 'Shown as a bounding envelope.');
  item.note = notes.join(' ');
  return item;
}

export function readDrafts(raw: string, rooms: Room[]) {
  let json: unknown;
  try { json = JSON.parse(raw); } catch { return {drafts: [], issues: []}; }
  const response = record(json);
  const drafts: Draft[] = list(response.candidates).map(value => {
    const c = record(value);
    return {
      id: str(c.id), summary: str(c.summary), tradeoffs: str(c.tradeoffs),
      items: list(c.items).map(item => project(item, rooms)),
      omissions: list(c.omissions).map(value => {
        const o = record(value);
        return [str(o.room_id), str(o.entry_id), str(o.reason_code), str(o.note)].filter(Boolean).join(' · ');
      }),
    };
  });
  return {drafts, issues: list(response.issues).map(value => str(record(value).detail)).filter(Boolean)};
}
