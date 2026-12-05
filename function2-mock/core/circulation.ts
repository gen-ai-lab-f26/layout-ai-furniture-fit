// Connected circulation: is there actually a walkable route of the required width between the declared entries and to each required access
// zone, in the free floor that remains after the placed items? Local clearance around a door is NOT circulation.
//
// Method (all in millimetres): a regular grid over the room's bounding box, clearance c(p) = signed distance from cell centre p to the nearest
// blocker (room boundary, declared solids, placed items; negative inside a blocker or outside the room). c is 1-Lipschitz.
// A widest-path (maximin bottleneck) search over 8-connected cells gives, for each target, the largest B such that a cell path exists whose
// cells all have c >= B. Because a straight step between 8-neighbour centres has half-length h = step*sqrt(2)/2 and c is 1-Lipschitz:
//   PROOF OF A ROUTE : conservative field (unverified envelopes grown, solids and items blocking) gives B_cons. Every point of the cell path then has
//                      c >= B_cons - h, so a walker of radius r = required/2 fits wherever B_cons - h - tol >= r  → route_found.
//   PROOF OF ABSENCE : optimistic field (unverified envelopes ignored — they may be smaller or absent; declared solids/items/room still block).
//                      Any real route with clearance >= r passes through cells whose centres are within h of it, so those cells have c >= r - h and
//                      are 8-connected; if the optimistic search cannot connect them, no such route exists within the stated inputs:
//                      B_opt + h + tol < r → blocked_proven.
//   otherwise        : unresolved (narrow within the tolerance band, or depends on unverified geometry). Never promoted to a certain answer.
// "tol" is the named geometry tolerance. Targets: a traversable entry is its protected entry zone (any cell inside it is a start/arrival
// cell); an access zone is reached from any cell whose centre lies within r of the zone (cons) / r + h (opt).
// Unproven things: an unlocated unknown obstacle can occupy any route, so a found route is capped at unresolved. This is a bounded
// raster search, not a continuous-space proof; completeness is limited by the stated step, tolerance and the supplied geometry.
import {distPointSeg, bbox, simplePolygon} from './geom.ts';
import type {Poly, Pt} from './geom.ts';
import type {CirculationReport, RouteLeg} from './types.ts';

/** An entry target is its protected zone plus the opening aperture it belongs to; `widthMm` is the aperture span only when its extent is declared (null = unverified, never used to certify). */
export interface CircTarget { id: string; label: string; kind: 'entry' | 'zone'; poly: Poly; aperture?: { a: Pt; b: Pt; /** unit vector pointing from the aperture into the room */ inward: Pt; widthMm: number | null } }
export interface CircInput {
  room: Poly; solids: Poly[]; unverified: Poly[]; growMm: number; unlocated: boolean;
  entries: CircTarget[]; zones: CircTarget[];
  stepMm: number; toleranceMm: number; maxCells: number;
}

function sd(p: Pt, poly: Poly): number { // signed distance, positive inside
  let m = Infinity, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!, b = poly[i]!;
    const d = distPointSeg(p, a, b); if (d < m) m = d;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside ? m : -m;
}
const distToPoly = (p: Pt, poly: Poly) => { const s = sd(p, poly); return s > 0 ? 0 : -s; };

class MaxHeap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p]! >= key) break; k[i] = k[p]!; v[i] = v[p]!; i = p; } k[i] = key; v[i] = val; }
  pop(): [number, number] {
    const k = this.k, v = this.v, top: [number, number] = [k[0]!, v[0]!], lk = k.pop()!, lv = v.pop()!;
    if (k.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= k.length) break; if (c + 1 < k.length && k[c + 1]! > k[c]!) c++; if (k[c]! <= lk) break; k[i] = k[c]!; v[i] = v[c]!; i = c; } k[i] = lk; v[i] = lv; }
    return top;
  }
}

function widest(c: Float64Array, nx: number, ny: number, sources: number[]) {
  const best = new Float64Array(c.length).fill(-Infinity), parent = new Int32Array(c.length).fill(-1);
  const heap = new MaxHeap(); for (const start of sources) { best[start] = c[start]!; heap.push(c[start]!, start); }
  while (heap.size) {
    const [key, u] = heap.pop(); if (key < best[u]!) continue;
    const ux = u % nx, uy = (u / nx) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const x = ux + dx, y = uy + dy; if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
      const v = y * nx + x, val = Math.min(key, c[v]!);
      if (val > best[v]!) { best[v] = val; parent[v] = u; heap.push(val, v); }
    }
  }
  return { best, parent };
}

/**
 * Simplify a certified cell path WITHOUT creating unchecked chords: a chord a→b is accepted only if `ok(a, b)` certifies it (the caller samples exact
 * clearance along it); otherwise the path is split (at the farthest point, else the middle) until pieces are single certified cell steps.
 */
export function certifiedSimplify(path: Pt[], ok: (a: Pt, b: Pt) => boolean): Pt[] {
  if (path.length <= 2) return path;
  const a = path[0]!, b = path[path.length - 1]!;
  if (ok(a, b)) return [a, b];
  let idx = 0, md = 0;
  for (let i = 1; i < path.length - 1; i++) { const d = distPointSeg(path[i]!, a, b); if (d > md) { md = d; idx = i; } }
  if (idx === 0 || md < 1e-9) idx = path.length >> 1;
  return [...certifiedSimplify(path.slice(0, idx + 1), ok).slice(0, -1), ...certifiedSimplify(path.slice(idx), ok)];
}

export function evaluateCirculation(inp: CircInput, requiredWidthsMm: number[]): CirculationReport[] {
  const reasonsBase: string[] = [];
  if (!Number.isFinite(inp.stepMm) || inp.stepMm <= 0 || !Number.isSafeInteger(inp.maxCells) || inp.maxCells < 1 || !Number.isFinite(inp.toleranceMm) || inp.toleranceMm < 0) return requiredWidthsMm.map(req => emptyReport(inp, req, 'unresolved', ['invalid circulation parameters (step, cell cap or tolerance); nothing evaluated'], inp.stepMm));
  if (!simplePolygon(inp.room)) return requiredWidthsMm.map(req => emptyReport(inp, req, 'unresolved', ['room polygon invalid'], inp.stepMm));
  const b = bbox(inp.room);
  let step = inp.stepMm, nx = Math.ceil((b.maxX - b.minX) / step), ny = Math.ceil((b.maxY - b.minY) / step);
  if (nx * ny > inp.maxCells) { step *= Math.ceil(Math.sqrt((nx * ny) / inp.maxCells)); nx = Math.ceil((b.maxX - b.minX) / step); ny = Math.ceil((b.maxY - b.minY) / step); reasonsBase.push(`resolution coarsened from ${inp.stepMm} mm to ${step} mm to stay within ${inp.maxCells} cells`); }
  const h = (step * Math.SQRT2) / 2, tol = inp.toleranceMm, N = nx * ny;
  const cOpt = new Float64Array(N), cCons = new Float64Array(N);
  const cx = (i: number) => b.minX + (i + 0.5) * step, cy = (j: number) => b.minY + (j + 0.5) * step;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p: Pt = [cx(i), cy(j)];
    let o = sd(p, inp.room);
    for (const s of inp.solids) o = Math.min(o, -sd(p, s));
    let c = o;
    for (const u of inp.unverified) c = Math.min(c, -sd(p, u) - inp.growMm);
    cOpt[j * nx + i] = o; cCons[j * nx + i] = c;
  }
  const centreOf = (k: number): Pt => [cx(k % nx), cy((k / nx) | 0)];
  /** exact conservative clearance at a point; `room: false` leaves the room boundary out (used only for the aperture connector, which starts ON the room boundary) */
  const clearAt = (p: Pt, withRoom: boolean) => { let c = withRoom ? sd(p, inp.room) : Infinity; for (const q of inp.solids) c = Math.min(c, -sd(p, q)); for (const u of inp.unverified) c = Math.min(c, -sd(p, u) - inp.growMm); return c; };
  /** a chord is certified if every sample (spacing s) has exact clearance >= r + s/2 + tol, so by the 1-Lipschitz property the whole chord has clearance >= r + tol */
  const chordOk = (p: Pt, q: Pt, r: number, withRoom: boolean) => {
    const s = step / 4, len = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(len / s)), need = r + len / n / 2 + tol;
    for (let i = 0; i <= n; i++) if (clearAt([p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n], withRoom) < need) return false;
    return true;
  };
  /** index of the single room edge that carries the aperture (both ends within 1 mm of it), or -1 if the aperture geometry is not that simple */
  const hostEdge = (ap: { a: Pt; b: Pt }) => { for (let i = 0; i < inp.room.length; i++) { const e0 = inp.room[i]!, e1 = inp.room[(i + 1) % inp.room.length]!; if (distPointSeg(ap.a, e0, e1) <= 1 && distPointSeg(ap.b, e0, e1) <= 1) return i; } return -1; };
  /**
   * Aperture connector = a perpendicular lead-in from the aperture midpoint to a standing point S = mid + inward·(r + step), then an ordinary
   * full-room chord S → first/last walkable cell. The room boundary is NOT ignored for the lead-in: the host edge is split at the aperture
   * endpoints and the two portions OUTSIDE the aperture (the jambs / host wall) stay obstacles that must be at least r away (exactly: along the
   * perpendicular their distance is sqrt((span/2)² + t²) ≥ span/2, so no sampling margin is needed, and a connector narrower than the walker is
   * refused); every other room edge, solid and (grown) unverified envelope must clear r + sampling margin + tol, and every sample after the
   * aperture itself must lie inside the room. Returns S, or null if the lead-in is not certified.
   */
  const leadIn = (ap: { a: Pt; b: Pt; inward: Pt }, host: number, r: number): Pt | null => {
    const m: Pt = [(ap.a[0] + ap.b[0]) / 2, (ap.a[1] + ap.b[1]) / 2], L = r + step, S: Pt = [m[0] + ap.inward[0] * L, m[1] + ap.inward[1] * L];
    const e0 = inp.room[host]!, e1 = inp.room[(host + 1) % inp.room.length]!, dx = e1[0] - e0[0], dy = e1[1] - e0[1];
    const ta = (ap.a[0] - e0[0]) * dx + (ap.a[1] - e0[1]) * dy, tb = (ap.b[0] - e0[0]) * dx + (ap.b[1] - e0[1]) * dy;
    const [pLo, pHi] = ta <= tb ? [ap.a, ap.b] : [ap.b, ap.a], jambs: [Pt, Pt][] = [[e0, pLo], [pHi, e1]];
    const others: [Pt, Pt][] = []; for (let e = 0; e < inp.room.length; e++) if (e !== host) others.push([inp.room[e]!, inp.room[(e + 1) % inp.room.length]!]);
    const n = Math.max(1, Math.ceil(L / (step / 4))), need = r + L / n / 2 + tol;
    for (let i = 0; i <= n; i++) {
      const x: Pt = [m[0] + ((S[0] - m[0]) * i) / n, m[1] + ((S[1] - m[1]) * i) / n];
      for (const [u, v] of jambs) if (distPointSeg(x, u, v) < r - 1e-9) return null;
      if (i > 0 && sd(x, inp.room) <= 0) return null;
      let cl = Infinity; for (const [u, v] of others) cl = Math.min(cl, distPointSeg(x, u, v));
      for (const sol of inp.solids) cl = Math.min(cl, -sd(x, sol)); for (const u of inp.unverified) cl = Math.min(cl, -sd(x, u) - inp.growMm);
      if (cl < need) return null;
    }
    return S;
  };
  const entries = inp.entries, root = entries[0];
  const coverage = [`grid ${nx}×${ny} = ${N} cells at ${step} mm over the room bounding box`, `half-step bound h = ${h.toFixed(1)} mm, geometry tolerance ${tol} mm`, `blockers: room boundary, ${inp.solids.length} declared solid/item polygon(s); ${inp.unverified.length} unverified envelope(s) ${inp.unverified.length ? `(ignored for proof of absence, grown ${inp.growMm} mm for proof of a route)` : ''}`.trim(), `${entries.length} traversable entr${entries.length === 1 ? 'y' : 'ies'} (each a protected entry zone), ${inp.zones.length} access zone target(s)`];
  if (!root) return requiredWidthsMm.map(req => ({ ...emptyReport(inp, req, 'unresolved', [...reasonsBase, 'no traversable entry opening is declared, so no route can be evaluated'], step), cells: N, coverage }));
  const cellsWithin = (poly: Poly, pad: number) => { const out: number[] = []; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (distToPoly([cx(i), cy(j)], poly) <= pad) out.push(j * nx + i); return out; };
  const wOpt = widest(cOpt, nx, ny, cellsWithin(root.poly, h)), wCons = widest(cCons, nx, ny, cellsWithin(root.poly, 0));
  const bestOver = (cells: number[], w: { best: Float64Array }) => { let v = -Infinity, at = -1; for (const k of cells) if (w.best[k]! > v) { v = w.best[k]!; at = k; } return { v, at }; };

  const targets: { t: CircTarget }[] = [];
  for (const e of entries) targets.push({ t: e }); // the first entry is also checked against itself: someone must be able to stand in its zone at the required width
  const reachR = (req: number) => req / 2;
  return requiredWidthsMm.map(req => {
    const r = reachR(req), legs: RouteLeg[] = [];
    for (const { t } of targets) {
      const o = bestOver(cellsWithin(t.poly, h), wOpt), c2 = bestOver(cellsWithin(t.poly, 0), wCons);
      legs.push(leg(t, o.at, c2.at, req, o.v, c2.v, wCons.parent));
    }
    for (const z of inp.zones) {
      let bo = -Infinity, bc = -Infinity, co = -1, cc = -1;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, p: Pt = [cx(i), cy(j)], d = distToPoly(p, z.poly!);
        if (d <= r + h && wOpt.best[k]! > bo) { bo = wOpt.best[k]!; co = k; }
        if (d <= r && wCons.best[k]! > bc) { bc = wCons.best[k]!; cc = k; }
      }
      legs.push(leg(z, co, cc, req, bo, bc, wCons.parent));
    }
    function leg(t: CircTarget, optCell: number, consCell: number, reqMm: number, Bopt: number, Bcons: number, parent: Int32Array): RouteLeg {
      void optCell;
      const lo = Math.max(0, 2 * (Bcons - h - tol)), hi = Math.max(0, 2 * (Bopt + h + tol));
      let hiOk = Number.isFinite(Bopt) ? hi : 0, loOk = Number.isFinite(Bcons) ? lo : 0;
      // the opening itself is part of every route that uses this entry: its declared span caps the passage width (an unverified span certifies nothing)
      const apW = t.aperture?.widthMm ?? null, apNote = apW !== null && apW < reqMm ? ` (the opening span itself is ${Math.round(apW)} mm)` : '';
      if (apW !== null) { hiOk = Math.min(hiOk, apW); loOk = Math.min(loOk, apW); }
      const base = { targetId: t.id, label: t.id === root!.id ? `standing room inside the protected zone of ${t.label}` : `${root!.label} → ${t.label}`, bottleneckLoMm: Math.round(loOk), bottleneckHiMm: Math.round(hiOk), requiredMm: reqMm };
      if (!Number.isFinite(Bopt) || hiOk < reqMm) {
        // Only what is supported is stated: an upper bound on the achievable width at this resolution. Bopt <= 0 is NOT read as "zero-width
        // disconnection": a corridor narrower than the grid step may be missed, but any route of the REQUIRED width would have been found.
        return { ...base, status: 'blocked_proven', path: null, reason: `no route of the required ${reqMm} mm exists in the supplied geometry: the supported upper bound on the achievable passage width is ${Math.round(hiOk)} mm (grid step ${step} mm, tolerance ${tol} mm)${apNote}` };
      }
      if (loOk >= reqMm && consCell >= 0) {
        if (inp.unlocated) return { ...base, status: 'unresolved', path: null, reason: 'a route of the required width exists on the represented geometry, but an unlocated unknown obstacle could occupy it' };
        const cells: Pt[] = []; for (let k = consCell; k >= 0 && cells.length < N + 1; k = parent[k]!) cells.push(centreOf(k));
        cells.reverse();
        // every returned segment is re-certified at the full walker width, including the connectors from each aperture to its first/last cell
        const mid = (ap: { a: Pt; b: Pt }): Pt => [(ap.a[0] + ap.b[0]) / 2, (ap.a[1] + ap.b[1]) / 2];
        let head: Pt[] = [];
        if (root!.aperture) {
          const m = mid(root!.aperture), host = hostEdge(root!.aperture); if (host < 0) return { ...base, status: 'unresolved', path: null, reason: 'unsupported aperture geometry: the opening does not lie on a single room boundary edge, so its connector cannot be certified' };
          const S = leadIn(root!.aperture, host, r); if (!S || !chordOk(S, cells[0]!, r, true)) return { ...base, status: 'unresolved', path: null, reason: 'connector from the entry aperture to the first walkable cell is not certified at the full walker width (jamb/host wall, another boundary edge, notch or solid is in the way or too close)' };
          head = [m, S];
        }
        let tail: Pt[] = [];
        if (t.kind === 'entry' && t.id !== root!.id && t.aperture) {
          const m = mid(t.aperture), host = hostEdge(t.aperture); if (host < 0) return { ...base, status: 'unresolved', path: null, reason: 'unsupported aperture geometry: the opening does not lie on a single room boundary edge, so its connector cannot be certified' };
          const S = leadIn(t.aperture, host, r); if (!S || !chordOk(cells[cells.length - 1]!, S, r, true)) return { ...base, status: 'unresolved', path: null, reason: 'connector from the last walkable cell to the entry aperture is not certified at the full walker width (jamb/host wall, another boundary edge, notch or solid is in the way or too close)' };
          tail = [S, m];
        }
        const path = [...head.slice(0, 1), ...certifiedSimplify([...head.slice(1), ...cells, ...tail.slice(0, 1)], (p, q) => chordOk(p, q, r, true)), ...tail.slice(1)];
        return { ...base, status: 'route_found', path, reason: `route of at least ${Math.round(loOk)} mm clear width found (required ${reqMm} mm)` };
      }
      return { ...base, status: 'unresolved', path: null, reason: `passage width is between ${Math.round(loOk)} and ${Math.round(hiOk)} mm — the tolerance band straddles the required ${reqMm} mm${inp.unverified.length ? ', or depends on unverified envelopes' : ''}` };
    }
    const status = legs.some(l => l.status === 'blocked_proven') ? 'violated' : legs.every(l => l.status === 'route_found') ? 'satisfied' : 'unresolved';
    const reasons = [...reasonsBase, ...legs.filter(l => l.status !== 'route_found').map(l => `${l.label}: ${l.reason}`)];
    return { method: 'grid widest-path (maximin clearance), conservative + optimistic fields', stepMm: step, toleranceMm: tol, cells: N, requiredPassageMm: req, coverage, legs, status, reasons };
  });
}

function emptyReport(inp: CircInput, req: number, status: CirculationReport['status'], reasons: string[], step: number): CirculationReport {
  return { method: 'grid widest-path (maximin clearance), conservative + optimistic fields', stepMm: step, toleranceMm: inp.toleranceMm, cells: 0, requiredPassageMm: req, coverage: [], legs: [], status, reasons };
}
