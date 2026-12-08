// Placement state operations and the constraint assessment.
//
// Result vocabulary (never "placement-ready", never "physically verified"):
//   refused          physical evaluation not possible from this input (scale not known, boundary not closed/declared, blocking unresolved feature,
//                    wrong source/frame). The draft can still be displayed; no placement verdict is produced.
//   stale            a bound input (planning input, catalog dimensions, policy) changed since the state was bound; old checks are invalidated until
//                    the user explicitly rebinds.
//   violated         at least one HARD requirement is violated under the stated inputs.
//   unresolved       no hard violation is proven, but at least one hard requirement is not established (evidence caps, tolerance band, resolution).
//   conditional_fit  every hard requirement is satisfied CONDITIONAL on the stated inputs, scale and assumptions (not verified physical fit).
import {hashOf} from './hash.ts';
import {transformPoly, overlap, containment, polyDist} from './geom.ts';
import type {Poly, Pt, Pose} from './geom.ts';
import {itemHash, catalogHash, validateCatalog} from './catalog.ts';
import {policyHash, validatePolicy} from './policy.ts';
import {deriveScale, roomSideNormal} from './planning-input.ts';
import {evaluateCirculation} from './circulation.ts';
import type {CircTarget} from './circulation.ts';
import type {Assessment, Bindings, Catalog, CatalogItem, Check, CheckStatus, CirculationReport, PlacedItem, PlacementState, PlanningInput, Policy, TradeoffRecord} from './types.ts';

export class PlacementError extends Error { code: string; constructor(code: string, msg: string) { super(msg); this.code = code; this.name = 'PlacementError'; } }
export class HardConstraintRelaxationRefused extends PlacementError { constructor(msg: string) { super('hard_constraint_not_relaxable', msg); } }

export interface Ctx { planning: PlanningInput; planningHash: string; catalog: Catalog; policy: Policy }

export const currentBindings = (c: Ctx): Bindings => ({
  planningInputId: c.planning.id, planningInputHash: c.planningHash, sourceSha256: c.planning.source.sha256, frameId: c.planning.frame.id,
  catalogId: c.catalog.id, catalogVersion: c.catalog.version, catalogHash: catalogHash(c.catalog), policyId: c.policy.id, policyHash: policyHash(c.policy),
});

// ---------------- state operations (pure; each returns a new state) ----------------
export function newState(c: Ctx, id: string, label: string): PlacementState {
  validatePolicy(c.policy);
  return { schema: 'layoutai.stage2-placement-state/v1', id, label, revision: 0, savedAt: null, bindings: currentBindings(c), items: [], tradeoffs: [], lastAssessment: null };
}
const clone = <T>(x: T): T => structuredClone(x);
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const findItem = (c: Catalog, id: string): CatalogItem => { const i = c.items.find(x => x.id === id); if (!i) throw new PlacementError('catalog_item_missing', `catalog has no item ${id}`); return i; };

export function addItem(s: PlacementState, c: Ctx, catalogItemId: string, pose: Pose, itemId?: string): PlacementState {
  if (![pose?.x, pose?.y, pose?.rotationDeg].every(finite)) throw new PlacementError('pose_invalid', 'pose x, y, rotationDeg must be finite numbers');
  const cat = findItem(c.catalog, catalogItemId), n = clone(s);
  let id = itemId ?? ''; if (!id) { let k = 1; while (n.items.some(i => i.id === `item-${k}`)) k++; id = `item-${k}`; }
  if (n.items.some(i => i.id === id)) throw new PlacementError('duplicate_item', `item id ${id} already placed`);
  n.items.push({ id, catalogItemId, catalogItemHash: itemHash(cat), pose: { ...pose }, origin: { kind: 'human_manual', method: 'numeric_controls', note: 'Pose entered by a person; not generated or recommended.' } });
  return invalidate(n);
}
export function movePose(s: PlacementState, itemId: string, pose: Partial<Pose>): PlacementState {
  const n = clone(s), it = n.items.find(i => i.id === itemId); if (!it) throw new PlacementError('item_unknown', `no placed item ${itemId}`);
  const next = { ...it.pose, ...pose }; if (![next.x, next.y, next.rotationDeg].every(finite)) throw new PlacementError('pose_invalid', 'pose must be finite numbers');
  it.pose = next; return invalidate(n);
}
export function removeItem(s: PlacementState, itemId: string): PlacementState {
  const n = clone(s); if (!n.items.some(i => i.id === itemId)) throw new PlacementError('item_unknown', `no placed item ${itemId}`);
  n.items = n.items.filter(i => i.id !== itemId); n.tradeoffs = n.tradeoffs.filter(t => t.itemId !== itemId); return invalidate(n);
}
/** Any edit invalidates the stored assessment snapshot (a moved item never inherits an old verdict). */
const invalidate = (n: PlacementState): PlacementState => { n.lastAssessment = null; return n; };

/** Explicit user action: accept updated planning input / catalog / policy. Source or frame can never be rebound. Keeps poses, drops old checks, keeps tradeoffs only if unchanged findings re-match (signatures are re-verified at assess time). */
export function rebind(s: PlacementState, c: Ctx): PlacementState {
  const cur = currentBindings(c);
  if (s.bindings.sourceSha256 !== cur.sourceSha256 || s.bindings.frameId !== cur.frameId) throw new PlacementError('wrong_source_frame', 'the state belongs to a different source/frame and cannot be rebound');
  const n = clone(s); n.bindings = cur; n.lastAssessment = null;
  for (const it of n.items) { const cat = findItem(c.catalog, it.catalogItemId); it.catalogItemHash = itemHash(cat); }
  return n;
}

export function staleReasons(s: PlacementState, c: Ctx): string[] {
  const cur = currentBindings(c), b = s.bindings, r: string[] = [];
  if (b.planningInputId !== cur.planningInputId || b.planningInputHash !== cur.planningInputHash) r.push('planning input changed since this state was bound (clean plan / scale / room evidence differs)');
  if (b.catalogId !== cur.catalogId || b.catalogVersion !== cur.catalogVersion || b.catalogHash !== cur.catalogHash) r.push(`catalog changed (bound ${b.catalogId}@${b.catalogVersion}, now ${cur.catalogId}@${cur.catalogVersion}${b.catalogHash !== cur.catalogHash && b.catalogVersion === cur.catalogVersion ? ', same version but different content' : ''})`);
  if (b.policyId !== cur.policyId || b.policyHash !== cur.policyHash) r.push('policy/assumptions changed since this state was bound');
  for (const it of s.items) {
    const cat = c.catalog.items.find(x => x.id === it.catalogItemId);
    if (!cat) r.push(`catalog item ${it.catalogItemId} (placed as ${it.id}) no longer exists`);
    else if (itemHash(cat) !== it.catalogItemHash) r.push(`catalog dimensions/zones of ${it.catalogItemId} (placed as ${it.id}) changed`);
  }
  return r;
}

// ---------------- assessment ----------------
const rank: Record<CheckStatus, number> = { satisfied: 0, relaxed: 0, unresolved: 1, violated: 2 };
const worst = (a: CheckStatus, b: CheckStatus): CheckStatus => (rank[b] > rank[a] ? b : a);
const r1 = (n: number) => Math.round(n);

export function acceptTradeoff(s: PlacementState, a: Assessment, checkId: string, now: string): PlacementState {
  if (a.verdict === 'refused' || a.verdict === 'stale') throw new PlacementError('no_assessment', `cannot accept a tradeoff while the assessment is ${a.verdict}`);
  const chk = a.checks.find(k => k.id === checkId);
  if (!chk) throw new PlacementError('check_unknown', `no check ${checkId}`);
  if (chk.severity === 'hard') throw new HardConstraintRelaxationRefused(`"${chk.label}" is a hard requirement; it cannot be relaxed, waived or traded off.`);
  if (chk.status === 'relaxed') throw new PlacementError('already_relaxed', 'this tradeoff is already recorded');
  if (chk.status !== 'violated') throw new PlacementError('nothing_to_relax', `only a violated comfort preference can be traded off (this one is ${chk.status})`);
  const n = clone(s);
  n.tradeoffs = n.tradeoffs.filter(t => t.checkId !== checkId);
  const rec: TradeoffRecord = { id: `tradeoff-${n.tradeoffs.length + 1}-${chk.signature.slice(0, 8)}`, checkId, constraintId: chk.constraintId, itemId: chk.itemId, relaxed: chk.label, consequence: chk.consequence ?? chk.reasons.join('; '), findingSignature: chk.signature, acceptedBy: 'user', acceptedAt: now };
  n.tradeoffs.push(rec); n.lastAssessment = null; return n;
}
export function revokeTradeoff(s: PlacementState, tradeoffId: string): PlacementState { const n = clone(s); n.tradeoffs = n.tradeoffs.filter(t => t.id !== tradeoffId); n.lastAssessment = null; return n; }

const emptyAssessment = (verdict: Assessment['verdict'], label: string, refusals: string[], bindings: Bindings): Assessment =>
  ({ verdict, verdictLabel: label, physicallyVerified: false, disclaimer: DISCLAIMER, refusals, checks: [], circulation: null, comfortCirculation: null, bindings, signature: hashOf({ verdict, refusals }), zones: { entry: [], window: [], items: [] } });
export const DISCLAIMER = 'Conditional on the stated planning input, scale evidence, catalog dimensions and named policy assumptions. Not verified physical fit, not planning approval, not placement-ready.';

export function assess(s: PlacementState, c: Ctx): Assessment {
  // an invalid policy or catalog (non-finite numbers, bad enums, zero/negative cell cap …) is refused before anything is hashed or evaluated
  try { validatePolicy(c.policy); validateCatalog(c.catalog); } catch (e) { return emptyAssessment('refused', 'Refused: the policy or catalog is invalid', [`invalid policy/catalog: ${(e as Error).message}`], s.bindings); }
  const bindings = currentBindings(c), pol = c.policy, P = pol.assumptions;
  if (s.bindings.sourceSha256 !== bindings.sourceSha256 || s.bindings.frameId !== bindings.frameId)
    return emptyAssessment('refused', 'Refused: the saved state is bound to a different source/frame than this planning input', ['wrong source or frame: bound ' + s.bindings.sourceSha256.slice(0, 12) + '…/' + s.bindings.frameId + ', planning input is ' + bindings.sourceSha256.slice(0, 12) + '…/' + bindings.frameId], bindings);
  const stale = staleReasons(s, c);
  if (stale.length) return emptyAssessment('stale', 'Stale: bound inputs changed — previous checks are invalidated until you rebind', stale, bindings);

  const scale = deriveScale(c.planning.scaleEvidence), refusals: string[] = [];
  if (scale.status !== 'known') refusals.push(`scale ${scale.status}: ${scale.reasons.join('; ')}`);
  if (c.planning.room.boundary.status !== 'closed_declared') refusals.push(`room boundary is "${c.planning.room.boundary.status}", not a declared closed boundary: ${c.planning.room.boundary.note}`);
  for (const u of c.planning.unresolved) if (u.effect === 'blocks_physical') refusals.push(`unresolved feature blocks physical evaluation: ${u.description}`);
  if (refusals.length) return emptyAssessment('refused', 'Refused: physical evaluation is not supported by this input (draft can still be displayed)', refusals, bindings);

  const k = scale.mmPerUnit!, mm = (p: Pt): Pt => [p[0] * k, p[1] * k], mmP = (p: Poly): Poly => p.map(mm), back = (p: Pt): Pt => [p[0] / k, p[1] / k], backP = (p: Poly): Poly => p.map(back);
  const room = mmP(c.planning.room.polygon);
  const roomDim = Math.max(...room.map(p => p[0])) - Math.min(...room.map(p => p[0])), roomDimY = Math.max(...room.map(p => p[1])) - Math.min(...room.map(p => p[1]));
  const tol = P.geometryToleranceMm.value + scale.relTolerance * Math.max(roomDim, roomDimY);
  const grow = P.unverifiedEnvelopeGrowMm.value;
  const solids = c.planning.obstacles.filter(o => o.status === 'declared_solid').map(o => ({ id: o.id, label: o.label, poly: mmP(o.polygon!) }));
  const unver = c.planning.obstacles.filter(o => o.status === 'unverified_envelope').map(o => ({ id: o.id, label: o.label, poly: mmP(o.polygon!) }));
  const unlocated = c.planning.obstacles.filter(o => o.status === 'unlocated');

  const checks: Check[] = [];
  const hardOrPref = (id: 'window_front_clear' | 'comfort_access_zones' | 'comfort_passage_width') => { const p = pol.comfortPreferences.find(x => x.id === id); return p ? (p.negotiable ? 'negotiable' as const : 'hard' as const) : null; };
  // v1 limitation: a nonzero scale tolerance only widens the geometry tolerance; nominal "within"/"disjoint" results do not propagate it. Positives are therefore capped at unresolved.
  const scaleCap = scale.relTolerance > 0 ? `scale relative tolerance ±${(scale.relTolerance * 100).toFixed(2)}% is not propagated through nominal geometry in v1: a nominal pass could fail at another scale in the range, so it is capped at unresolved` : null;
  const push = (id: string, constraintId: string, itemId: string | null, label: string, severity: 'hard' | 'negotiable', status: CheckStatus, reasons: string[], consequence?: string) => {
    if (scaleCap && status === 'satisfied' && constraintId !== 'orientation' && constraintId !== 'evidence') { status = 'unresolved'; reasons = [...reasons, scaleCap]; }
    const signature = hashOf({ id, status, reasons });
    let st = status, cons = consequence;
    if (severity === 'negotiable' && status === 'violated') {
      const t = s.tradeoffs.find(x => x.checkId === id);
      if (t && t.findingSignature === signature) { st = 'relaxed'; cons = t.consequence; }
      else if (t) reasons = [...reasons, 'an earlier accepted tradeoff no longer matches this finding (it changed); not applied'];
    }
    checks.push({ id, constraintId, scope: itemId ? 'item' : 'room', itemId, label, severity, status: st, reasons, ...(cons ? { consequence: cons } : {}), signature });
  };

  // --- evidence (hard): anything that caps a positive at "unresolved"
  const ev: string[] = [];
  for (const o of unver) ev.push(`obstacle ${o.label} (${o.id}) has an unverified, drawn-only envelope: its true occupied extent is unknown`);
  for (const o of unlocated) ev.push(`obstacle ${o.label} (${o.id}) is unlocated: it can occupy any route or item position`);
  for (const u of c.planning.unresolved) if (u.effect === 'caps_to_unresolved') ev.push(u.description);
  if (c.planning.walls.length) ev.push(`${c.planning.walls.length} wall segment(s) were supplied but are NOT used by collision or circulation in v1 (the room polygon is the only boundary and wall thickness is not represented): positives are capped at unresolved`);
  if (scaleCap) ev.push(scaleCap);
  push('evidence', 'evidence', null, 'Evidence complete for a physical positive', 'hard', ev.length ? 'unresolved' : 'satisfied', ev.length ? ev : ['scale known, boundary declared closed, obstacles declared solid, no capping unresolved features']);

  // --- openings: entry and window zones
  const step = P.circulationStepMm.value;
  const entryZones: { id: string; label: string; poly: Poly; extent: 'declared' | 'unverified' }[] = [], windowZones: { id: string; label: string; poly: Poly }[] = [], entryTargets: CircTarget[] = [];
  const entryCaps: string[] = [];
  for (const o of c.planning.openings) {
    const a = mm(o.a), b = mm(o.b), n = roomSideNormal({ a, b }, room, Math.max(2 * tol, 20));
    if (o.kind === 'window') {
      if (!n) { entryCaps.push(`window ${o.id}: room side ambiguous`); continue; }
      const d = P.windowClearDepthMm.value; windowZones.push({ id: o.id, label: o.label, poly: [a, b, [b[0] + n[0] * d, b[1] + n[1] * d], [a[0] + n[0] * d, a[1] + n[1] * d]] });
      continue;
    }
    if (o.traversable === null) { entryCaps.push(`${o.label} (${o.id}): traversability unknown — not treated as an entry`); continue; }
    if (o.traversable === false) continue;
    if (!n) { entryCaps.push(`${o.label} (${o.id}): room side ambiguous — entry zone not established`); continue; }
    const d = P.entryClearDepthMm.value;
    entryZones.push({ id: o.id, label: o.label, poly: [a, b, [b[0] + n[0] * d, b[1] + n[1] * d], [a[0] + n[0] * d, a[1] + n[1] * d]], extent: o.extent });
    entryTargets.push({ id: o.id, label: o.label, kind: 'entry', poly: entryZones[entryZones.length - 1]!.poly, aperture: { a, b, inward: n, widthMm: o.extent === 'declared' ? Math.hypot(b[0] - a[0], b[1] - a[1]) : null } });
    if (o.extent === 'unverified') entryCaps.push(`${o.label} (${o.id}): opening extent unverified — protected zone and passage width cannot be certified`);
  }
  if (entryCaps.length) push('evidence.openings', 'evidence', null, 'Opening evidence complete', 'hard', 'unresolved', entryCaps);

  // --- items
  const placed = s.items.map(it => {
    const cat = findItem(c.catalog, it.catalogItemId), pose: Pose = { x: it.pose.x * k, y: it.pose.y * k, rotationDeg: it.pose.rotationDeg };
    return { it, cat, footprint: transformPoly(cat.footprintMm, pose), zones: cat.zones.map(z => ({ z, poly: transformPoly(z.polygonMm, pose) })) };
  });
  const collideStatus = (A: Poly, B: Poly): { status: CheckStatus; thickness: number } => {
    const ov = overlap(A, B), th = 2 * ov.depth;
    if (!ov.overlaps) return { status: 'satisfied', thickness: 0 };
    return { status: th > tol ? 'violated' : 'unresolved', thickness: th };
  };
  const against = (A: Poly, label: string): { status: CheckStatus; reasons: string[]; thickness: number } => {
    let st: CheckStatus = 'satisfied', th = 0; const rs: string[] = [];
    for (const o of solids) { const x = collideStatus(A, o.poly); st = worst(st, x.status); th = Math.max(th, x.thickness); if (x.status === 'violated') rs.push(`${label} overlaps ${o.label} (${o.id}) by at least ${r1(x.thickness)} mm`); else if (x.status === 'unresolved') rs.push(`${label} overlaps ${o.label} (${o.id}) by at most the ${r1(tol)} mm tolerance: touching/within tolerance, not verified clear`); }
    return { status: st, reasons: rs, thickness: th };
  };
  const againstUnverified = (A: Poly, label: string): { status: CheckStatus; reasons: string[] } => {
    let st: CheckStatus = 'satisfied'; const rs: string[] = [];
    for (const o of unver) {
      const ov = overlap(A, o.poly), d = ov.overlaps ? 0 : polyDist(A, o.poly);
      if (ov.overlaps || d < grow) { st = worst(st, 'unresolved'); rs.push(`${label} ${ov.overlaps ? 'overlaps' : `is within ${grow} mm of`} the unverified envelope of ${o.label} (${o.id}); true extent unknown`); }
    }
    return { status: st, reasons: rs };
  };

  // --- entries: the opening span and the whole protected zone are checked against KNOWN solids (not only placed items)
  const minPass = P.minPassageWidthMm.value;
  for (const z of entryZones) {
    const op = c.planning.openings.find(x => x.id === z.id)!, span = Math.hypot(mm(op.b)[0] - mm(op.a)[0], mm(op.b)[1] - mm(op.a)[1]);
    const declared = z.extent === 'declared';
    push(`entry.aperture:${z.id}`, 'protected.entries', null, `${z.label}: opening span at least the ${minPass} mm minimum passage`, 'hard',
      !declared ? 'unresolved' : span >= minPass ? 'satisfied' : 'violated',
      [!declared ? `opening span ${r1(span)} mm is drawn but unverified: not usable as a certified passage width` : span >= minPass ? `opening span ${r1(span)} mm ≥ ${minPass} mm (named assumption, not a legal minimum)` : `opening span ${r1(span)} mm is narrower than the ${minPass} mm minimum passage width (named assumption)`]);
    let st: CheckStatus = 'satisfied'; const rs: string[] = [];
    for (const o of solids) { const x = collideStatus(z.poly, o.poly); st = worst(st, x.status); if (x.status !== 'satisfied') rs.push(`${o.label} (${o.id}) occupies the protected zone of ${z.label} by at least ${r1(x.thickness)} mm${x.status === 'unresolved' ? ' (within tolerance, not verified clear)' : ''}`); }
    for (const o of unver) { const ov = overlap(z.poly, o.poly), d = ov.overlaps ? 0 : polyDist(z.poly, o.poly); if (ov.overlaps || d < grow) { st = worst(st, 'unresolved'); rs.push(`unverified envelope of ${o.label} (${o.id}) ${ov.overlaps ? 'overlaps' : `is within ${grow} mm of`} the protected zone of ${z.label}`); } }
    if (!declared && st === 'violated') st = 'unresolved';
    push(`entry.zone:${z.id}`, 'protected.entries', null, `${z.label}: protected entry zone free of known solids`, 'hard', st, rs.length ? rs : [`no declared solid or unverified envelope meets the ${P.entryClearDepthMm.value} mm deep zone`]);
  }
  for (let i = 0; i < placed.length; i++) {
    const { it, cat, footprint, zones } = placed[i]!, tag = `${cat.name} [${it.id}]`;
    // orientation
    const rot = ((it.pose.rotationDeg % 360) + 360) % 360, okRot = cat.allowedRotations.kind === 'free' || cat.allowedRotations.degrees.some(d => Math.abs((((d % 360) + 360) % 360) - rot) < 1e-9);
    push(`orientation:${it.id}`, 'orientation', it.id, `${tag}: orientation allowed by catalog`, 'hard', okRot ? 'satisfied' : 'violated', [okRot ? `rotation ${rot}° is allowed` : `rotation ${rot}° is not among the allowed rotations (${cat.allowedRotations.kind === 'discrete' ? cat.allowedRotations.degrees.join(', ') : 'free'})`]);
    // containment
    const ct = containment(footprint, room, 25);
    push(`containment:${it.id}`, 'containment', it.id, `${tag}: whole footprint inside the room`, 'hard',
      ct.within ? 'satisfied' : ct.protrusion > tol ? 'violated' : 'unresolved',
      [ct.within ? 'whole footprint (not just its centre or corners) lies inside the room boundary' : ct.protrusion > tol ? `footprint protrudes outside the room boundary by at least ${r1(ct.protrusion)} mm` : `footprint crosses the boundary by at most the ${r1(tol)} mm tolerance: not verified inside`]);
    // collisions with declared solids
    const cs = against(footprint, 'footprint');
    push(`collision.solid:${it.id}`, 'collision.solid', it.id, `${tag}: no collision with declared fixtures/solids`, 'hard', cs.status, cs.reasons.length ? cs.reasons : [`clear of ${solids.length} declared solid(s)`]);
    if (unver.length) { const cu = againstUnverified(footprint, 'footprint'); push(`collision.unverified:${it.id}`, 'collision.unverified', it.id, `${tag}: clear of unverified envelopes`, 'hard', cu.status, cu.reasons.length ? cu.reasons : [`clear of ${unver.length} unverified envelope(s) by ≥ ${grow} mm (assumes true extent stays within drawn + ${grow} mm)`]); }
    // other items (pair attached to the lower index)
    for (let j = i + 1; j < placed.length; j++) {
      const o = placed[j]!, x = collideStatus(footprint, o.footprint);
      push(`collision.items:${it.id}:${o.it.id}`, 'collision.items', it.id, `${tag} × ${o.cat.name} [${o.it.id}]: footprints do not overlap`, 'hard', x.status, [x.status === 'satisfied' ? 'footprints are disjoint (touching allowed)' : x.status === 'violated' ? `footprints overlap by at least ${r1(x.thickness)} mm` : `footprints overlap by at most the ${r1(tol)} mm tolerance`]);
    }
    // protected entries
    if (entryZones.length) {
      let st: CheckStatus = 'satisfied'; const rs: string[] = [];
      for (const z of entryZones) { const x = collideStatus(footprint, z.poly); let xs = x.status; if (xs === 'violated' && z.extent === 'unverified') xs = 'unresolved'; st = worst(st, xs); if (x.status !== 'satisfied') rs.push(`footprint intrudes into the protected zone of ${z.label} (${z.id}) by at least ${r1(x.thickness)} mm${xs === 'unresolved' && x.status === 'violated' ? ' (opening extent unverified → unresolved)' : ''}`); }
      push(`protected.entries:${it.id}`, 'protected.entries', it.id, `${tag}: protected entry zones kept clear`, 'hard', st, rs.length ? rs : [`${entryZones.length} protected entry zone(s) (${P.entryClearDepthMm.value} mm deep, named assumption) not intruded`]);
    }
    // access zones
    for (const { z, poly } of zones) {
      const comfort = z.requirement === 'comfort', pref = comfort ? hardOrPref('comfort_access_zones') : 'hard' as const;
      if (!pref) continue;
      let st: CheckStatus = 'satisfied'; const rs: string[] = []; let th = 0;
      const inRoom = containment(poly, room, 25);
      if (!inRoom.within) { const s2: CheckStatus = inRoom.protrusion > tol ? 'violated' : 'unresolved'; st = worst(st, s2); rs.push(`zone "${z.purpose}" leaves the room boundary by at least ${r1(inRoom.protrusion)} mm`); }
      const sol = against(poly, `zone "${z.purpose}"`); st = worst(st, sol.status); rs.push(...sol.reasons); th = Math.max(th, sol.thickness);
      const uv = againstUnverified(poly, `zone "${z.purpose}"`); st = worst(st, uv.status); rs.push(...uv.reasons);
      for (let j = 0; j < placed.length; j++) { if (j === i) continue; const x = collideStatus(poly, placed[j]!.footprint); st = worst(st, x.status); th = Math.max(th, x.thickness); if (x.status !== 'satisfied') rs.push(`zone "${z.purpose}" is occupied by ${placed[j]!.cat.name} [${placed[j]!.it.id}] (at least ${r1(x.thickness)} mm${x.status === 'unresolved' ? ', within tolerance' : ''})`); }
      push(`${comfort ? 'comfort.access' : 'access.hard'}:${it.id}:${z.id}`, comfort ? 'comfort_access_zones' : 'access.hard', it.id, `${tag}: ${comfort ? 'comfort' : 'required'} access zone "${z.purpose}" free`, pref, st, rs.length ? rs : [`zone "${z.purpose}" is inside the room and free of solids and other items`],
        `${comfort ? 'Comfort' : 'Required'} zone "${z.purpose}" of ${cat.name} is intruded by at least ${r1(th)} mm: ${z.purpose} will be cramped.`);
    }
    // window comfort
    const wp = hardOrPref('window_front_clear');
    if (wp && windowZones.length) {
      let st: CheckStatus = 'satisfied'; const rs: string[] = []; let th = 0;
      for (const w of windowZones) { const x = collideStatus(footprint, w.poly); st = worst(st, x.status); th = Math.max(th, x.thickness); if (x.status !== 'satisfied') rs.push(`footprint stands in the ${P.windowClearDepthMm.value} mm zone in front of ${w.label} (${w.id}) by at least ${r1(x.thickness)} mm`); }
      push(`comfort.window:${it.id}`, 'window_front_clear', it.id, `${tag}: area in front of windows unobstructed`, wp, st, rs.length ? rs : ['window-front zone(s) not intruded'], `Light, view and ventilation access in front of the window are reduced by ${cat.name} (intrusion at least ${r1(th)} mm into the ${P.windowClearDepthMm.value} mm zone).`);
    }
  }

  // --- connected circulation (room level)
  const hardZoneTargets: CircTarget[] = placed.flatMap(p => p.zones.filter(z => z.z.requirement === 'hard').map(z => ({ id: `${p.it.id}:${z.z.id}`, label: `${p.cat.name} [${p.it.id}] ${z.z.purpose}`, kind: 'zone' as const, poly: z.poly })));
  const comfortW = P.comfortPassageWidthMm.value, minW = P.minPassageWidthMm.value;
  const [hardRep, comfRep] = evaluateCirculation({
    room, solids: [...solids.map(o => o.poly), ...placed.map(p => p.footprint)], unverified: unver.map(o => o.poly), growMm: grow, unlocated: unlocated.length > 0,
    entries: entryTargets, zones: hardZoneTargets, stepMm: step, toleranceMm: tol, maxCells: pol.maxCirculationCells,
  }, [minW, comfortW]) as [CirculationReport, CirculationReport];
  const circReasons = hardRep.status === 'satisfied' ? [`${hardRep.legs.length} route leg(s) found at ≥ ${minW} mm clear width (named assumption, not a legal minimum)`] : hardRep.reasons;
  push('circulation.connected', 'circulation.connected', null, `Connected circulation at ≥ ${minW} mm between entries and required access zones`, 'hard', hardRep.status, circReasons);
  const cp = hardOrPref('comfort_passage_width');
  if (cp) push('comfort.passage', 'comfort_passage_width', null, `Walking passages at the preferred ${comfortW} mm`, cp, comfRep.status === 'satisfied' ? 'satisfied' : comfRep.status, comfRep.status === 'satisfied' ? [`routes found at ≥ ${comfortW} mm`] : comfRep.reasons,
    `Some route is narrower than the preferred ${comfortW} mm (best available about ${Math.min(...comfRep.legs.filter(l => l.status !== 'route_found').map(l => l.bottleneckHiMm), comfortW)} mm upper bound) but the hard minimum of ${minW} mm is evaluated separately.`);

  const hard = checks.filter(x => x.severity === 'hard');
  let verdict: Assessment['verdict'], label: string;
  if (!s.items.length) { verdict = 'no_items'; label = 'No items placed: room-only checks shown (entries, circulation of the empty room)'; }
  else if (hard.some(x => x.status === 'violated')) { verdict = 'violated'; label = 'Violated: at least one hard requirement fails under the stated inputs'; }
  else if (hard.some(x => x.status === 'unresolved')) { verdict = 'unresolved'; label = 'Unresolved: no hard violation proven, but at least one hard requirement is not established'; }
  else { verdict = 'conditional_fit'; label = 'Conditional fit: all hard requirements satisfied under the stated inputs and assumptions (not verified physical fit)'; }
  const toFrameLeg = (rep: CirculationReport): CirculationReport => ({ ...rep, legs: rep.legs.map(l => ({ ...l, path: l.path ? l.path.map(back) : null })) });
  const out: Assessment = {
    verdict, verdictLabel: label, physicallyVerified: false, disclaimer: DISCLAIMER, refusals: [], checks, circulation: toFrameLeg(hardRep), comfortCirculation: toFrameLeg(comfRep), bindings,
    signature: hashOf({ verdict, checks: checks.map(x => [x.id, x.status, x.signature]), bindings }),
    zones: { entry: entryZones.map(z => ({ id: z.id, poly: backP(z.poly) })), window: windowZones.map(z => ({ id: z.id, poly: backP(z.poly) })), items: placed.map(p => ({ itemId: p.it.id, footprint: backP(p.footprint), zones: p.zones.map(z => ({ id: z.z.id, requirement: z.z.requirement, poly: backP(z.poly) })) })) },
  };
  return out;
}

/** Stamp a fresh assessment snapshot into a state (for save/export). The snapshot lets reopen detect that a stored verdict is no longer current. */
export function withSnapshot(s: PlacementState, a: Assessment, checkedAt: string): PlacementState {
  const n = clone(s); n.lastAssessment = { verdict: a.verdict, signature: a.signature, bindings: a.bindings, checkedAt }; return n;
}
export type {PlacedItem};
