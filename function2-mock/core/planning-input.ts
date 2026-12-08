import {hashOf, deepFreeze} from './hash.ts';
import {simplePolygon, locate, area} from './geom.ts';
import type {PlanningInput, ScaleEvidence, DerivedScale, ScaleClue} from './types.ts';

export class PlanningInputError extends Error { code: string; constructor(code: string, msg: string) { super(msg); this.code = code; this.name = 'PlanningInputError'; } }

export const planningInputHash = (p: PlanningInput) => hashOf(p);

/**
 * Scale status is DERIVED from evidence here; a record's own claim of "known" is never trusted.
 *  - a not-to-scale statement is never cleared;
 *  - only authored-exact or printed-dimension-with-verified-extent clues may be a basis;
 *  - unverified single measurements / area / typical-size hints are never a basis (the failed room-placement-scale-policy-v1 lesson: a valid
 *    id pair does not prove which span a number measures, so one unverified measurement could silently make a wrong scale "known");
 *  - any clue that disagrees with a usable basis beyond the summed tolerances makes the status conflicting (no averaging).
 */
export function deriveScale(ev: ScaleEvidence): DerivedScale {
  const reasons: string[] = [];
  if (ev.notToScaleStatement) return { status: 'not_to_scale', mmPerUnit: null, relTolerance: 0, reasons: ['the source states the drawing is not to scale (never cleared by other clues)'] };
  // defensive: malformed clues (non-finite numbers, non-boolean flags) are never a basis, even if a caller skipped validatePlanningInput
  const wellFormed = (c: ScaleClue) => typeof c.mmPerUnit === 'number' && Number.isFinite(c.mmPerUnit) && c.mmPerUnit > 0 && typeof c.relTolerance === 'number' && Number.isFinite(c.relTolerance) && c.relTolerance >= 0 && c.relTolerance < 1;
  const malformed = ev.clues.filter(c => c.mmPerUnit !== null && !wellFormed(c));
  if (malformed.length) return { status: 'unknown', mmPerUnit: null, relTolerance: 0, reasons: [`malformed scale clue(s) ${malformed.map(c => String(c.id)).join(', ')} (non-finite or out-of-range numbers); no scale basis`] };
  const valued = ev.clues.filter(c => c.mmPerUnit !== null && wellFormed(c));
  const basis = valued.filter(c => (c.kind === 'authored_exact' || c.kind === 'printed_dimension_verified_extent') && c.verified === true);
  const others = valued.filter(c => !basis.includes(c));
  const disagree = (x: ScaleClue, y: ScaleClue) => Math.abs(x.mmPerUnit! - y.mmPerUnit!) / Math.min(x.mmPerUnit!, y.mmPerUnit!) > x.relTolerance + y.relTolerance + 1e-9;
  for (let i = 0; i < basis.length; i++) for (let j = i + 1; j < basis.length; j++) if (disagree(basis[i]!, basis[j]!)) reasons.push(`scale clues ${basis[i]!.id} and ${basis[j]!.id} disagree (${basis[i]!.mmPerUnit} vs ${basis[j]!.mmPerUnit} mm/unit)`);
  for (const o of others) for (const b of basis) if (disagree(o, b)) reasons.push(`${o.kind} clue ${o.id} (${o.mmPerUnit} mm/unit) conflicts with verified clue ${b.id} (${b.mmPerUnit} mm/unit); not averaged, not overridden`);
  if (reasons.length) return { status: 'conflicting', mmPerUnit: null, relTolerance: 0, reasons };
  if (!basis.length) {
    if (others.length) return { status: 'unverified', mmPerUnit: null, relTolerance: 0, reasons: [`only unverified evidence (${others.map(o => `${o.kind}:${o.id}`).join(', ')}); a measurement without a verified span, an area or a typical-size hint is not a scale basis`] };
    return { status: 'unknown', mmPerUnit: null, relTolerance: 0, reasons: ['no scale evidence'] };
  }
  const lo = Math.min(...basis.map(c => c.mmPerUnit! * (1 - c.relTolerance))), hi = Math.max(...basis.map(c => c.mmPerUnit! * (1 + c.relTolerance)));
  const mid = (lo + hi) / 2;
  return { status: 'known', mmPerUnit: mid, relTolerance: (hi - lo) / 2 / mid, reasons: [`from ${basis.map(c => `${c.kind}:${c.id}`).join(', ')}`] };
}

const isPt = (p: unknown) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

/** Strict structural validation. Returns a deep-frozen copy (the clean plan is read-only after this point) and its hash. */
export function validatePlanningInput(raw: unknown): { input: PlanningInput; hash: string } {
  const p = structuredClone(raw) as PlanningInput;
  const fail = (code: string, msg: string): never => { throw new PlanningInputError(code, msg); };
  if (!p || p.schema !== 'layoutai.stage2-planning-input/v1') fail('schema', 'unknown planning-input schema');
  for (const k of ['id', 'label'] as const) if (typeof p[k] !== 'string' || !p[k]) fail('field', `missing ${k}`);
  if (!p.source?.sha256 || !/^[0-9a-f]{64}$/.test(p.source.sha256)) fail('source', 'source.sha256 must be a 64-hex digest');
  if (p.runBinding !== undefined) {
    const b = p.runBinding;
    const hasOutcome = Object.prototype.hasOwnProperty.call(b ?? {}, 'outcomeSha256'), hasCanonical = Object.prototype.hasOwnProperty.call(b ?? {}, 'runCanonicalSha256');
    if (!b || typeof b.runId !== 'string' || !b.runId || hasOutcome === hasCanonical || !/^[0-9a-f]{64}$/.test((hasOutcome ? b.outcomeSha256 : b.runCanonicalSha256) ?? '')) fail('run_binding', 'run binding needs exactly one explicit raw-outcome or canonical-run digest');
  }
  if (!p.frame?.id) fail('frame', 'frame.id required');
  if (p.frameUnit !== 'mm' && p.frameUnit !== 'px') fail('frame_unit', 'frameUnit must be mm or px');
  if (!p.scaleEvidence || !Array.isArray(p.scaleEvidence.clues)) fail('scale', 'scaleEvidence required');
  if (p.scaleEvidence.notToScaleStatement !== null && typeof p.scaleEvidence.notToScaleStatement !== 'string') fail('scale', 'notToScaleStatement must be a string or null');
  const KINDS = ['authored_exact', 'printed_dimension_verified_extent', 'user_measurement_unverified_span', 'area_hint', 'typical_object_size_hint'], clueIds = new Set<string>();
  for (const c of p.scaleEvidence.clues as unknown[]) {
    const k = c as Partial<ScaleClue>;
    if (!k || typeof k !== 'object' || typeof k.id !== 'string' || !k.id || clueIds.has(k.id)) fail('scale_clue', 'each scale clue needs a unique string id');
    clueIds.add(k.id!);
    if (typeof k.kind !== 'string' || !KINDS.includes(k.kind)) fail('scale_clue', `${k.id}: unknown clue kind`);
    if (k.mmPerUnit !== null && !(typeof k.mmPerUnit === 'number' && Number.isFinite(k.mmPerUnit) && k.mmPerUnit > 0)) fail('scale_clue', `${k.id}: mmPerUnit must be null or a finite positive number`);
    if (!(typeof k.relTolerance === 'number' && Number.isFinite(k.relTolerance) && k.relTolerance >= 0 && k.relTolerance < 1)) fail('scale_clue', `${k.id}: relTolerance must be a finite number in [0, 1)`);
    if (typeof k.verified !== 'boolean') fail('scale_clue', `${k.id}: verified must be a boolean`);
    if (typeof k.note !== 'string') fail('scale_clue', `${k.id}: note must be a string`);
  }
  if (!simplePolygon(p.room?.polygon)) fail('room_polygon', 'room polygon must be simple with positive area');
  if (!['closed_declared', 'closed_unverified', 'open', 'approximated'].includes(p.room.boundary?.status)) fail('boundary', 'room.boundary.status invalid');
  const ids = new Set<string>([p.room.id]);
  const uniq = (id: string) => { if (ids.has(id)) fail('duplicate_id', `duplicate id ${id}`); ids.add(id); };
  for (const o of p.obstacles) {
    uniq(o.id);
    if (!['declared_solid', 'unverified_envelope', 'unlocated'].includes(o.status)) fail('obstacle', `${o.id}: bad status`);
    if (o.status === 'unlocated' ? o.polygon !== null : !simplePolygon(o.polygon)) fail('obstacle', `${o.id}: polygon must be ${o.status === 'unlocated' ? 'null (unlocated)' : 'simple'}`);
  }
  for (const o of p.openings) {
    uniq(o.id);
    if (!isPt(o.a) || !isPt(o.b) || (o.a[0] === o.b[0] && o.a[1] === o.b[1])) fail('opening', `${o.id}: endpoints invalid`);
    if (!['door', 'window', 'threshold'].includes(o.kind)) fail('opening', `${o.id}: bad kind`);
    if (o.traversable !== null && typeof o.traversable !== 'boolean') fail('opening', `${o.id}: traversable must be boolean or null`);
    if (o.extent !== 'declared' && o.extent !== 'unverified') fail('opening', `${o.id}: extent must be declared or unverified`);
  }
  for (const w of p.walls) { uniq(w.id); if (!isPt(w.a) || !isPt(w.b)) fail('wall', `${w.id}: endpoints invalid`); }
  for (const u of p.unresolved) { uniq(u.id); if (!['blocks_physical', 'caps_to_unresolved', 'informational'].includes(u.effect) || typeof u.description !== 'string') fail('unresolved', `${u.id}: invalid unresolved feature`); }
  if (area(p.room.polygon) <= 0) fail('room_polygon', 'zero area');
  return { input: deepFreeze(p), hash: planningInputHash(p) };
}

/** Which way is "into the room" for an opening, or null if ambiguous (never guessed). */
export function roomSideNormal(o: { a: [number, number]; b: [number, number] }, room: [number, number][], probe: number): [number, number] | null {
  const dx = o.b[0] - o.a[0], dy = o.b[1] - o.a[1], len = Math.hypot(dx, dy), n: [number, number] = [-dy / len, dx / len];
  const mid: [number, number] = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
  const pos = locate([mid[0] + n[0] * probe, mid[1] + n[1] * probe], room, 0) === 'inside', neg = locate([mid[0] - n[0] * probe, mid[1] - n[1] * probe], room, 0) === 'inside';
  if (pos === neg) return null;
  return pos ? n : [-n[0], -n[1]];
}
