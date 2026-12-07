// Small pure polygon toolkit for the placement core. Units are whatever the caller uses (frame units); no module-global tolerances except
// FLOAT_EPS, which is floating-point round-off only (not an architectural tolerance).
//
// Attribution / reuse: the *soundness idea* (a witness point strictly inside both regions proves overlap; failing to find one only means
// "not proven") and the three-way clear / collide / within-tolerance split come from the legacy prototype
// ../room-placement-prototype-v1/lib/placement.mjs (witness, checkRoom, separated). The code here is a fresh, dependency-free TypeScript
// implementation; nothing is imported from the stale absolute-path legacy modules or the main checkout.
export type Pt = [number, number];
export type Poly = Pt[];
export const FLOAT_EPS = 1e-7;

export const signedArea = (p: Poly) => p.reduce((s, v, i) => { const w = p[(i + 1) % p.length]!; return s + (v[0] * w[1] - w[0] * v[1]); }, 0) / 2;
export const area = (p: Poly) => Math.abs(signedArea(p));
export function centroid(p: Poly): Pt {
  const a = signedArea(p);
  if (Math.abs(a) < 1e-12) return [p.reduce((s, v) => s + v[0], 0) / p.length, p.reduce((s, v) => s + v[1], 0) / p.length];
  let cx = 0, cy = 0;
  p.forEach((v, i) => { const w = p[(i + 1) % p.length]!, c = v[0] * w[1] - w[0] * v[1]; cx += (v[0] + w[0]) * c; cy += (v[1] + w[1]) * c; });
  return [cx / (6 * a), cy / (6 * a)];
}
export const bbox = (p: Poly) => ({ minX: Math.min(...p.map(v => v[0])), maxX: Math.max(...p.map(v => v[0])), minY: Math.min(...p.map(v => v[1])), maxY: Math.max(...p.map(v => v[1])) });

export interface Pose { x: number; y: number; rotationDeg: number }
/** Rotate (counter-clockwise in math axes; with y pointing down in the SVG this reads clockwise on screen) then translate. */
export function transformPoly(local: Poly, pose: Pose, scale = 1): Poly {
  const t = (pose.rotationDeg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  return local.map(([x, y]) => [pose.x + (c * x - s * y) * scale, pose.y + (s * x + c * y) * scale] as Pt);
}

export function distPointSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
export function distToBoundary(p: Pt, poly: Poly): number {
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) m = Math.min(m, distPointSeg(p, poly[i]!, poly[(i + 1) % poly.length]!));
  return m;
}
/** 'inside' = strictly interior (further than eps from the boundary), 'boundary' = within eps of an edge, else 'outside'. */
export function locate(p: Pt, poly: Poly, eps = FLOAT_EPS): 'inside' | 'boundary' | 'outside' {
  if (distToBoundary(p, poly) <= eps) return 'boundary';
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!, b = poly[i]!;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside ? 'inside' : 'outside';
}
/** Signed distance: positive inside, negative outside (zero on the boundary). */
export const signedDist = (p: Pt, poly: Poly) => (locate(p, poly, 0) === 'outside' ? -distToBoundary(p, poly) : distToBoundary(p, poly));

const cross = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Transversal crossing only: the open segments cross at a single interior point of both (touching/collinear contact is NOT a crossing). */
export function properCross(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
  const scale = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(d[0] - c[0], d[1] - c[1]);
  const e = 1e-9 * scale;
  if (((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e))) {
    const s = d3 / (d3 - d4); // parameter along a→b where it meets line c–d
    return [a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])];
  }
  return null;
}
const segSegDist = (a: Pt, b: Pt, c: Pt, d: Pt) => (properCross(a, b, c, d) ? 0 : Math.min(distPointSeg(a, c, d), distPointSeg(b, c, d), distPointSeg(c, a, b), distPointSeg(d, a, b)));
export function polyDist(P: Poly, Q: Poly): number {
  let m = Infinity;
  for (let i = 0; i < P.length; i++) for (let j = 0; j < Q.length; j++) m = Math.min(m, segSegDist(P[i]!, P[(i + 1) % P.length]!, Q[j]!, Q[(j + 1) % Q.length]!));
  return m;
}

/** Simple (non self-intersecting), no duplicate/zero-length edges, positive area, finite. */
export function simplePolygon(p: unknown): p is Poly {
  if (!Array.isArray(p) || p.length < 3) return false;
  if (!p.every(v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite))) return false;
  const q = p as Poly, n = q.length;
  for (let i = 0; i < n; i++) if (Math.hypot(q[i]![0] - q[(i + 1) % n]![0], q[i]![1] - q[(i + 1) % n]![1]) < 1e-9) return false;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const adjacent = j === i + 1 || (i === 0 && j === n - 1);
    const a = q[i]!, b = q[(i + 1) % n]!, c = q[j]!, d = q[(j + 1) % n]!;
    if (properCross(a, b, c, d)) return false;
    if (!adjacent && segSegDist(a, b, c, d) < 1e-9) return false; // non-adjacent edges touching
  }
  return area(q) > 1e-9;
}

const gridInside = (P: Poly, n: number): Pt[] => {
  const b = bbox(P), out: Pt[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const p: Pt = [b.minX + ((i + 0.5) / n) * (b.maxX - b.minX), b.minY + ((j + 0.5) / n) * (b.maxY - b.minY)];
    if (locate(p, P) === 'inside') out.push(p);
  }
  return out;
};
const edgeMids = (P: Poly): Pt[] => P.map((v, i) => { const w = P[(i + 1) % P.length]!; return [(v[0] + w[0]) / 2, (v[1] + w[1]) / 2] as Pt; });
export function crossings(P: Poly, Q: Poly): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < P.length; i++) for (let j = 0; j < Q.length; j++) {
    const x = properCross(P[i]!, P[(i + 1) % P.length]!, Q[j]!, Q[(j + 1) % Q.length]!);
    if (x) out.push(x);
  }
  return out;
}

/** Parameters t in [0,1] along a→b where polygon Q's boundary meets it (crossings, touches, collinear-overlap endpoints). */
function breakParams(a: Pt, b: Pt, Q: Poly): number[] {
  const out = [0, 1], rx = b[0] - a[0], ry = b[1] - a[1], len2 = rx * rx + ry * ry, len = Math.sqrt(len2);
  for (let j = 0; j < Q.length; j++) {
    const c = Q[j]!, d = Q[(j + 1) % Q.length]!, sx = d[0] - c[0], sy = d[1] - c[1], den = rx * sy - ry * sx;
    if (Math.abs(den) > 1e-12 * len * Math.hypot(sx, sy)) {
      const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
      if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) out.push(t);
    }
    for (const v of [c, d]) { const t = ((v[0] - a[0]) * rx + (v[1] - a[1]) * ry) / len2; if (t > 0 && t < 1 && distPointSeg(v, a, b) <= 1e-9 * Math.max(1, len)) out.push(t); }
  }
  return out.sort((x, y) => x - y);
}
const INWARD = 1e-3;
/**
 * Witness points hugging P's boundary pieces that lie inside Q: each piece of a P edge between consecutive break points has its midpoint
 * pushed INWARD of P by a tiny step. This is what exposes thin slivers whose boundaries are collinear with Q's edges (no vertex or crossing
 * lies inside the sliver, and a grid would step over it).
 */
function edgeHugWitnesses(P: Poly, Q: Poly): Pt[] {
  const sign = signedArea(P) >= 0 ? 1 : -1, out: Pt[] = [];
  for (let i = 0; i < P.length; i++) {
    const a = P[i]!, b = P[(i + 1) % P.length]!, dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy), nx = (-dy / len) * sign, ny = (dx / len) * sign, ts = breakParams(a, b, Q);
    for (let k = 0; k + 1 < ts.length; k++) {
      if (ts[k + 1]! - ts[k]! < 1e-12) continue;
      const t = (ts[k]! + ts[k + 1]!) / 2, m: Pt = [a[0] + dx * t, a[1] + dy * t];
      if (locate(m, Q, 0) !== 'outside') out.push([m[0] + nx * INWARD, m[1] + ny * INWARD]);
    }
  }
  return out;
}

export interface Overlap { overlaps: boolean; /** largest inscribed-radius witness inside both regions (a LOWER bound of the true penetration) */ depth: number; /** boundary separation when not overlapping (0 = touching) */ distance: number }
/**
 * Interior overlap of two simple polygons. Exact contact (shared edge/point) is NOT an overlap. `depth` is the largest min(distance to either
 * boundary) over witness points strictly inside both: a sound lower bound of penetration depth, so classifying `2*depth > tol` as a collision is
 * sound, while 0 < 2*depth <= tol stays "within drawing tolerance". Witnesses: vertices, edge midpoints, centroids, boundary crossings and their
 * pairwise midpoints, a 24x24 interior grid of each polygon, and inward-offset edge pieces (thin slivers).
 */
export function overlap(A: Poly, B: Poly, grid = 24): Overlap {
  const x = crossings(A, B);
  const cand: Pt[] = [...A, ...B, ...edgeMids(A), ...edgeMids(B), centroid(A), centroid(B), ...x, ...gridInside(A, grid), ...gridInside(B, grid), ...edgeHugWitnesses(A, B), ...edgeHugWitnesses(B, A)];
  for (let i = 0; i < Math.min(x.length, 60); i++) for (let j = i + 1; j < Math.min(x.length, 60); j++) cand.push([(x[i]![0] + x[j]![0]) / 2, (x[i]![1] + x[j]![1]) / 2]);
  let depth = 0, found = false;
  for (const p of cand) {
    if (locate(p, A) !== 'inside' || locate(p, B) !== 'inside') continue;
    found = true; depth = Math.max(depth, Math.min(distToBoundary(p, A), distToBoundary(p, B)));
  }
  if (!found && x.length) { found = true; }
  return { overlaps: found, depth, distance: found ? 0 : polyDist(A, B) };
}

export interface Containment { within: boolean; /** deepest sampled protrusion outside the container (lower bound) */ protrusion: number }
/** Whole-footprint containment in a (possibly concave) room: vertices alone are not enough, so boundary and interior are sampled and edge crossings checked. */
export function containment(A: Poly, room: Poly, step: number): Containment {
  let protrusion = 0, within = true;
  const pts: Pt[] = [...A, ...edgeMids(A), ...gridInside(A, 32)];
  for (let i = 0; i < A.length; i++) {
    const a = A[i]!, b = A[(i + 1) % A.length]!, len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k < n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  for (const p of pts) if (locate(p, room) === 'outside') { within = false; protrusion = Math.max(protrusion, distToBoundary(p, room)); }
  if (crossings(A, room).length) within = false;
  if (room.some(v => locate(v, A) === 'inside')) within = false;
  return { within, protrusion };
}

export const rectPoly = (x0: number, y0: number, x1: number, y1: number): Poly => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
