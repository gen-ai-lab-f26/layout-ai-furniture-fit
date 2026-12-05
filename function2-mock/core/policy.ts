import {hashOf} from './hash.ts';
import type {Policy, ComfortPreference} from './types.ts';

export class PolicyError extends Error { code: string; constructor(code: string, msg: string) { super(msg); this.code = code; this.name = 'PolicyError'; } }

const SRC = 'authored fixture assumption — NOT a legal or code minimum; replace with an owner/jurisdiction-supplied policy';
const a = (value: number, label: string) => ({ value, unit: 'mm' as const, label, source: SRC });

/**
 * Hard constraints are fixed by the core and cannot be declared negotiable by any policy:
 * evidence/scale integrity, footprint inside the room, no collision with solids/other items/unverified envelopes, protected entry zones,
 * declared hard access zones, allowed orientation, and connected circulation at the minimum passage width.
 * Only the comfort preferences below can be marked negotiable, and only by the policy owner.
 */
export const HARD_CONSTRAINT_IDS = ['evidence', 'orientation', 'containment', 'collision.solid', 'collision.unverified', 'collision.items', 'protected.entries', 'access.hard', 'circulation.connected'] as const;
export const COMFORT_IDS = ['window_front_clear', 'comfort_access_zones', 'comfort_passage_width'] as const;

export const FIXTURE_POLICY: Policy = {
  schema: 'layoutai.stage2-placement-policy/v1', id: 'authored-fixture-policy', version: '0.1.0', label: 'Authored fixture policy (development assumptions)',
  provenance: { kind: 'authored_fixture_assumption', note: 'Every number below is a named, configurable development assumption chosen for the authored fixtures. None is a legal minimum, accessibility standard or product rule.' },
  assumptions: {
    geometryToleranceMm: a(5, 'Drawing/geometry tolerance: penetration up to this depth is "within tolerance" (unresolved), not a verified collision'),
    minPassageWidthMm: a(800, 'Minimum clear walking passage width required for connected circulation (hard)'),
    comfortPassageWidthMm: a(900, 'Preferred walking passage width (comfort, negotiable if the policy says so)'),
    entryClearDepthMm: a(900, 'Depth of the protected zone kept clear in front of each traversable entry opening'),
    windowClearDepthMm: a(600, 'Depth of the zone in front of a window that comfort prefers to keep unobstructed'),
    unverifiedEnvelopeGrowMm: a(100, 'Margin by which an unverified (drawn-only) obstacle envelope is grown before an item may be called clear of it'),
    circulationStepMm: a(50, 'Circulation search grid step (resolution). Larger steps widen the tolerance band and yield more "unresolved"'),
  },
  maxCirculationCells: 160000,
  comfortPreferences: [
    { id: 'window_front_clear', label: 'Keep the area in front of windows unobstructed', negotiable: true },
    { id: 'comfort_access_zones', label: 'Keep declared comfort access zones clear', negotiable: true },
    { id: 'comfort_passage_width', label: 'Keep walking passages at the preferred (comfort) width', negotiable: true },
  ],
};

export const policyHash = (p: Policy) => hashOf(p);

export function validatePolicy(p: Policy): Policy {
  if (p.schema !== 'layoutai.stage2-placement-policy/v1') throw new PolicyError('schema', 'unknown policy schema');
  const KEYS = ['geometryToleranceMm', 'minPassageWidthMm', 'comfortPassageWidthMm', 'entryClearDepthMm', 'windowClearDepthMm', 'unverifiedEnvelopeGrowMm', 'circulationStepMm'];
  for (const k of KEYS) if (!p.assumptions || typeof p.assumptions[k as keyof Policy['assumptions']] !== 'object') throw new PolicyError('assumption', `assumption ${k} is missing`);
  for (const [k, v] of Object.entries(p.assumptions)) if (typeof v?.value !== 'number' || !Number.isFinite(v.value) || v.value < 0 || v.unit !== 'mm' || typeof v.label !== 'string' || !v.label || typeof v.source !== 'string' || !v.source) throw new PolicyError('assumption', `assumption ${k} needs a finite non-negative number (mm), label and source`);
  if (!Number.isSafeInteger(p.maxCirculationCells) || p.maxCirculationCells < 1 || p.maxCirculationCells > 4_000_000) throw new PolicyError('max_cells', 'maxCirculationCells must be a positive integer (at most 4 000 000)');
  if (!Array.isArray(p.comfortPreferences)) throw new PolicyError('comfort', 'comfortPreferences must be an array');
  if (!(p.assumptions.minPassageWidthMm.value > 0)) throw new PolicyError('assumption', 'minPassageWidthMm must be positive');
  if (p.assumptions.comfortPassageWidthMm.value < p.assumptions.minPassageWidthMm.value) throw new PolicyError('assumption', 'comfort passage width must be >= the hard minimum');
  if (!(p.assumptions.circulationStepMm.value > 0)) throw new PolicyError('assumption', 'circulationStepMm must be positive');
  const seen = new Set<string>();
  for (const c of p.comfortPreferences as ComfortPreference[]) {
    if (typeof c?.negotiable !== 'boolean' || typeof c.label !== 'string') throw new PolicyError('comfort', 'each comfort preference needs a label and a boolean negotiable flag');
    if (!(COMFORT_IDS as readonly string[]).includes(c.id)) throw new PolicyError('hard_not_negotiable', `"${c.id}" is not a comfort preference; hard constraints (${HARD_CONSTRAINT_IDS.join(', ')}) cannot be listed or relaxed by policy`);
    if (seen.has(c.id)) throw new PolicyError('duplicate', `duplicate comfort preference ${c.id}`);
    seen.add(c.id);
  }
  return p;
}
