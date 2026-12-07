import {createCanvas} from '@napi-rs/canvas';
import {deriveScale, validatePlanningInput} from '../core/planning-input.ts';
import {simplePolygon} from '../core/geom.ts';
import type {PlanningInput} from '../core/types.ts';
import {digest, loadOwnerContract} from './config.ts';

export type Front = 'N' | 'E' | 'S' | 'W';
export type Point = [number, number];
export type Rect = [number, number, number, number];
type Span = [number, number];
export type Arc = {center: Point; r: number; quadrant: 'NE' | 'NW' | 'SE' | 'SW'; bbox: Rect};
export type Door = {id: string; line: [Point, Point]; swing: 'known' | 'unknown' | 'none'; arcs: Arc[]};
type Wall = {id: string; face: Front; line: [Point, Point]; free: Span[]; windows: Span[]; no_tall: Span[]};
type Obstacle = {id: string; rect: Rect; kind: 'fixture' | 'wall' | 'operation_zone'} |
  {id: string; rect: Rect; kind: 'window_strip'; sill_mm: number | null};

export type Diagnostic = {code: string; detail: string; candidateId?: string};
interface RoomGeometry {
  planning: PlanningInput;
  planningHash: string;
  type: string;
  usable: boolean;
  walls: Wall[];
  doors: Door[];
  open_edges: [Point, Point][];
  access_target: {rect: Rect; approach_only: boolean; front_faces?: Front};
  obstacles: Obstacle[];
}

// Only a trusted, verified geometry adapter may produce this input. The offline route uses the bundled fixture.
export interface VerifiedApartment {
  origin: Point;
  raw: {png: Uint8Array; sha256: string; frameId: string; page: 1};
  rooms: RoomGeometry[];
  entry_door: {room_id: string; door_id: string};
}
const contains = ([x0, y0, x1, y1]: Rect, x: number, y: number) => x > x0 && x < x1 && y > y0 && y < y1;
export const area = ([x0, y0, x1, y1]: Rect) => (x1 - x0) * (y1 - y0);
export function rectangulate(polygon: Point[]): Rect[] {
  if (!simplePolygon(polygon) || polygon.some(([x, y], i) => {
    const [a, b] = polygon[(i + 1) % polygon.length]!;
    return (x === a) === (y === b);
  })) throw Error('Only simple orthogonal room polygons are supported.');
  const xs = [...new Set(polygon.map(p => p[0]))].sort((a, b) => a - b);
  return xs.slice(1).flatMap((right, i) => {
    const left = xs[i]!, mid = left + (right - left) / 2;
    const cuts = polygon.flatMap(([x, y], j) => {
      const [a, b] = polygon[(j + 1) % polygon.length]!;
      return y === b && Math.min(x, a) < mid && mid < Math.max(x, a) ? [y] : [];
    }).sort((a, b) => a - b);
    return cuts.flatMap((y, j) => j % 2 ? [] : [[left, y, right, cuts[j + 1]!] as Rect]);
  });
}

export function coveredBy(rect: Rect, usable: Rect[]) {
  const [x0, y0, x1, y1] = rect;
  const xs = [x0, x1, ...usable.flatMap(r => [r[0], r[2]]).filter(x => x0 < x && x < x1)].sort((a,b) => a-b);
  const ys = [y0, y1, ...usable.flatMap(r => [r[1], r[3]]).filter(y => y0 < y && y < y1)].sort((a,b) => a-b);
  return xs.slice(1).every((x, i) => ys.slice(1).every((y, j) =>
    xs[i] === x || ys[j] === y || usable.some(r => contains(r, (xs[i]! + x) / 2, (ys[j]! + y) / 2))));
}

export function makeArc(center: Point, r: number, quadrant: Arc['quadrant']): Arc {
  const [x, y] = center;
  return {center, r, quadrant, bbox: [x - (quadrant[1] === 'W' ? r : 0), y - (quadrant[0] === 'N' ? r : 0),
    x + (quadrant[1] === 'E' ? r : 0), y + (quadrant[0] === 'S' ? r : 0)]};
}

/** One fully located, single-leaf doorway with both hinge jambs and both swing sides still possible. */
export function unknownArcs(line: Door['line']): Arc[] {
  const [[x, y], [a, b]] = line;
  if ((x === a) === (y === b) || x > a || y > b) throw Error('Unknown swing needs a verified, ordered straight aperture.');
  const r = Math.hypot(a - x, b - y);
  return (x === a ? ['SE', 'SW', 'NE', 'NW'] : ['NE', 'SE', 'NW', 'SW']).map((q, i) =>
    makeArc(line[i < 2 ? 0 : 1], r, q as Arc['quadrant']));
}

export function deriveBrief(data: VerifiedApartment) {
  const sha = digest(data.raw.png);
  if (sha !== data.raw.sha256 || !data.rooms.length) throw Error('Source conflict or missing verified rooms.');
  if (new Set(data.rooms.map(r => r.planning.room.id)).size !== data.rooms.length) throw Error('Duplicate room ID.');
  const rooms = data.rooms.map(({planning, planningHash, type, usable, walls, doors, open_edges, access_target, obstacles}) => {
    const {input, hash} = validatePlanningInput(planning);
    const scale = deriveScale(input.scaleEvidence);
    if (hash !== planningHash || input.frame.id !== data.raw.frameId || input.frame.rasterSha256 !== sha || input.source.sha256 !== sha)
      throw Error('Verified room and source image are from different frames or revisions.');
    if (input.frameUnit !== 'mm' || scale.status !== 'known' || scale.mmPerUnit !== 1 || scale.relTolerance !== 0 ||
        input.room.boundary.status !== 'closed_declared' || input.unresolved.some(f => f.effect !== 'informational'))
      throw Error('Exact mm scale and resolved geometry are required by this adapter.');
    // v1 verified adapter accepts coordinates already registered to the outer top-left.
    if (data.origin[0] !== 0 || data.origin[1] !== 0 || input.room.polygon.some(p => p[0] < 0 || p[1] < 0))
      throw Error('Verified outer top-left registration is required.');
    const usable_rects = rectangulate(input.room.polygon);
    if (!coveredBy(access_target.rect, usable_rects)) throw Error('Access target is outside room geometry.');
    if (new Set(walls.map(w => w.id)).size !== walls.length || new Set(doors.map(d => d.id)).size !== doors.length)
      throw Error('Duplicate wall or door ID.');
    if (input.walls.length !== walls.length || walls.some(w => !input.walls.some(s =>
        s.id === w.id && JSON.stringify([s.a, s.b]) === JSON.stringify(w.line))))
      throw Error('Wall faces are not bound to verified lines.');
    if (input.openings.length !== doors.length || doors.some(d => !input.openings.some(o =>
        o.id === d.id && o.kind === 'door' && o.extent === 'declared' && o.traversable === true &&
        JSON.stringify([o.a, o.b]) === JSON.stringify(d.line))))
      throw Error('Opening topology or extent is unsupported by this adapter.');
    if (input.obstacles.some(o => !o.polygon || o.status !== 'declared_solid' ||
        !obstacles.some(b => b.id === o.id && JSON.stringify(rectangulate(o.polygon!)) === JSON.stringify([b.rect]))))
      throw Error('A validated obstacle is missing or lacks a supported shape.');
    const resolvedDoors = doors.map(d => {
      if (d.swing === 'known' && !d.arcs.length) throw Error('Swing evidence is missing.');
      return {...d, arcs: d.swing === 'unknown' ? unknownArcs(d.line) : d.arcs};
    });
    return {id: input.room.id, type, usable, area_m2: usable_rects.reduce((sum, r) => sum + area(r), 0) / 1e6,
      usable_rects, walls, doors: resolvedDoors, open_edges, access_target, obstacles};
  });
  if (!rooms.some(r => r.id === data.entry_door.room_id && r.doors.some(d => d.id === data.entry_door.door_id)))
    throw Error('Entry door is missing from the verified topology.');
  return {schema: 'layoutai.function2-plan-brief/v1', unit: 'mm', origin: 'outer_top_left', rooms, entry_door: data.entry_door,
    route_notes: ['Entry to every access target requires 800 mm clearance.'] as string[],
    notes: ['Geometry and dimensions are authoritative here. Images are visual references.'] as string[]} as const;
}

// Explicit source witness for two modeled faces of a single measured opening.
export interface ThresholdConnector {
  id: string;
  rect: Rect;
  source: {
    sha256: string;
    aperture_id: string;
    faces: [{room_id: string; door_id: string; line: [Point,Point]}, {room_id: string; door_id: string; line: [Point,Point]}];
  };
  solids: {id: string; rect: Rect}[];
}
export type PlanBrief = ReturnType<typeof deriveBrief> & {thresholds?: ThresholdConnector[]};
function renderClean(brief: PlanBrief) {
  const all = brief.rooms.flatMap(r => r.usable_rects);
  const width = Math.max(...all.map(r => r[2])), height = Math.max(...all.map(r => r[3]));
  const m = 45, k = 760 / Math.max(width, height);
  const canvas = createCanvas(Math.ceil(width * k + 2 * m), Math.ceil(height * k + 2 * m));
  const ctx = canvas.getContext('2d');
  const draw = ([x0,y0,x1,y1]: Rect) => ctx.fillRect(m + x0*k, m + y0*k, (x1-x0)*k, (y1-y0)*k);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = '13px sans-serif';
  for (const r of brief.rooms) {
    ctx.fillStyle = '#e5edf8'; r.usable_rects.forEach(draw);
    ctx.fillStyle = '#adb8c8'; r.obstacles.forEach(o => draw(o.rect));
    ctx.fillStyle = '#b4e2d3'; draw(r.access_target.rect);
    ctx.strokeStyle = '#182b42'; ctx.lineWidth = 2;
    for (const w of r.walls) {
      ctx.beginPath();
      const [[x,y],[a,b]] = w.line;
      ctx.moveTo(m+x*k,m+y*k); ctx.lineTo(m+a*k,m+b*k); ctx.stroke();
      ctx.fillStyle = '#182b42';
      ctx.fillText(`${Math.hypot(a-x,b-y)} mm`, m + (a+x)/2*k + 4, m + (b+y)/2*k - 4);
    }
  }
  ctx.strokeStyle='#398495'; ctx.lineWidth=3;
  for (const r of brief.rooms) for (const [[x,y],[a,b]] of [...r.doors.map(d=>d.line),...r.open_edges]) {
    ctx.beginPath(); ctx.moveTo(m+x*k,m+y*k); ctx.lineTo(m+a*k,m+b*k); ctx.stroke();
  }
  return canvas.toBuffer('image/png');
}

export function assembleOwnerRequest(data: VerifiedApartment, config = loadOwnerContract()) {
  const brief = deriveBrief(data);
  const dimensioned = renderClean(brief);
  return {
    contract: config.version,
    prompt: config.prompt,
    attachments: [
      {name: '1_raw_floor_plan.png', mediaType: 'image/png', base64: Buffer.from(data.raw.png).toString('base64')},
      {name: '2_dimensioned_floor_plan.png', mediaType: 'image/png', base64: dimensioned.toString('base64')},
      {name: '3_plan_brief.json', mediaType: 'application/json', text: JSON.stringify(brief)},
      {name: '4_furniture_library.json', mediaType: 'application/json', text: config.libraryJson},
    ],
    provenance: {page: data.raw.page, frameId: data.raw.frameId, originalSha256: data.raw.sha256,
      dimensionedSha256: digest(dimensioned), briefSha256: digest(JSON.stringify(brief)),
      promptSha256: config.promptSha256, librarySha256: config.librarySha256},
  } as const;
}
