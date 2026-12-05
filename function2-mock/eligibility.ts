import {deriveScale} from './core/planning-input.ts';
import {FIXTURE_POLICY} from './core/policy.ts';
import {SAMPLE_CATALOG} from './core/catalog.ts';
import {assess, newState, type Ctx} from './core/placement.ts';
import type {DerivedScale, PlanningInput} from './core/types.ts';

type Missing = {requirement: string; detail: string};

export function planningEligibility(planning: PlanningInput, planningHash: string): {eligible: true; coreVerdict: string; scale: DerivedScale} | {eligible: false; coreVerdict: string; missing: Missing[]} {
  const ctx: Ctx = {planning, planningHash, catalog: SAMPLE_CATALOG, policy: FIXTURE_POLICY};
  const verdict = assess(newState(ctx, 'consumer-probe', 'consumer probe'), ctx); // existing decision; an empty state asks only whether evaluation is allowed
  const scale = deriveScale(planning.scaleEvidence);
  if (verdict.verdict === 'refused') {
    const missing: Missing[] = [];
    if (scale.status !== 'known') missing.push({requirement: 'scale_known', detail: `scale ${scale.status}: ${scale.reasons.join('; ')}`});
    if (planning.room.boundary.status !== 'closed_declared') missing.push({requirement: 'boundary_closed_declared', detail: `boundary is "${planning.room.boundary.status}": ${planning.room.boundary.note}`});
    for (const u of planning.unresolved) if (u.effect === 'blocks_physical') missing.push({requirement: 'no_blocking_unresolved', detail: `${u.id}: ${u.description}`});
    if (!missing.length) missing.push({requirement: 'core_refusal_other', detail: verdict.refusals.join('; ')});
    return {eligible: false, coreVerdict: verdict.verdict, missing};
  }
  if (verdict.verdict !== 'no_items') return {eligible: false, coreVerdict: verdict.verdict, missing: [{requirement: 'core_refusal_other', detail: `unexpected core verdict ${verdict.verdict}`}]};
  return {eligible: true, coreVerdict: verdict.verdict, scale};
}
