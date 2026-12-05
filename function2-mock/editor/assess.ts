// TRUTHFUL ASSESSMENT-ONLY ADAPTER for EDITED arrangements.
//
// The baseline `assess` reads {id, catalogItemId, catalogItemHash, pose} of each item and never reads `origin`. Edited poses are neither generator output
// (the integrated adapter's `assessGenerated` stamps `generated`) nor manual placements (the baseline's `addItem` stamps `human_manual`), so this module builds its
// own frozen, in-memory, assessment-only state whose items carry the REAL origin `edited_from_generated`, solely so the unmodified baseline validator can read
// the geometry. The object has its own schema id, is never saved or shown as a manual placement or a generated candidate, and the single structural cast to the
// baseline type is below. tests/assess.test.ts proves that the verdict/signature equals the existing generated-origin path for identical poses (origin is not read).
import {assess, currentBindings, type Ctx} from '../core/placement.ts';
import {itemHash} from '../core/catalog.ts';
import type {Assessment, PlacementState} from '../core/types.ts';
import type {Pose} from '../core/geom.ts';
import {EditError} from './errors.ts';
import {finite, type InstancePose} from './types.ts';

export const EDITED_ASSESSMENT_ONLY_SCHEMA = 'layoutai.stage2-edited-assessment-only/v1';
export const EDITED_ORIGIN_KIND = 'edited_from_generated' as const;
export const EDIT_METHOD = 'numeric_bounded_edit_v1' as const;

interface EditedAssessmentItem { id: string; catalogItemId: string; catalogItemHash: string; pose: Pose; origin: { kind: typeof EDITED_ORIGIN_KIND; method: typeof EDIT_METHOD; note: string } }
export interface EditedAssessmentOnlyState {
  readonly schema: typeof EDITED_ASSESSMENT_ONLY_SCHEMA; readonly assessmentOnly: true;
  readonly id: string; readonly label: string; readonly revision: 0; readonly savedAt: null;
  readonly bindings: PlacementState['bindings']; readonly items: readonly EditedAssessmentItem[]; readonly tradeoffs: readonly []; readonly lastAssessment: null;
}

export function toEditedAssessmentState(poses: readonly InstancePose[], ctx: Ctx, label = 'edited arrangement (assessment only)'): EditedAssessmentOnlyState {
  const ids = new Set<string>();
  const items = poses.map(p => {
    if (!p.instanceId || ids.has(p.instanceId)) throw new EditError('duplicate_instance_id', `instance id "${p.instanceId}" is empty or repeated`);
    ids.add(p.instanceId);
    if (!finite(p.pose?.x) || !finite(p.pose?.y) || !finite(p.pose?.rotationDeg)) throw new EditError('pose_invalid', `${p.instanceId}: pose must be finite numbers`);
    const cat = ctx.catalog.items.find(c => c.id === p.catalogItemId);
    // a missing catalog item is reported by the baseline as a stale assessment; bind a deliberately wrong hash instead of throwing
    return { id: p.instanceId, catalogItemId: p.catalogItemId, catalogItemHash: cat ? itemHash(cat) : 'missing-catalog-item', pose: { x: p.pose.x, y: p.pose.y, rotationDeg: p.pose.rotationDeg },
      origin: { kind: EDITED_ORIGIN_KIND, method: EDIT_METHOD, note: 'Edited pose used only for a geometry assessment; neither a generated candidate nor a manual placement.' } };
  });
  return Object.freeze({ schema: EDITED_ASSESSMENT_ONLY_SCHEMA, assessmentOnly: true as const, id: 'edited-assessment', label, revision: 0 as const, savedAt: null, bindings: currentBindings(ctx), items: Object.freeze(items), tradeoffs: Object.freeze([]) as readonly [], lastAssessment: null });
}

/** The UNMODIFIED baseline `assess` on the WHOLE edited arrangement. No tradeoff is ever supplied: comfort violations stay visible and unaccepted. */
export function assessEdited(poses: readonly InstancePose[], ctx: Ctx): Assessment {
  return assess(toEditedAssessmentState(poses, ctx) as unknown as PlacementState, ctx); // the one structural cast (see header)
}

/** compact, display-oriented summary of an assessment (never a substitute for it) */
export interface AssessmentSummary {
  verdict: Assessment['verdict']; signature: string;
  hardSatisfied: number; hardUnresolved: { id: string; label: string; reasons: string[] }[]; hardViolated: { id: string; label: string; reasons: string[] }[];
  comfortViolated: { id: string; label: string; reasons: string[] }[]; comfortUnresolved: { id: string; label: string }[];
  circulation: { status: string; legs: { label: string; status: string; bottleneckLoMm: number; bottleneckHiMm: number; requiredMm: number }[] } | null;
  refusals: string[];
}
export function summarizeAssessment(a: Assessment): AssessmentSummary {
  const hard = a.checks.filter(c => c.severity === 'hard'), neg = a.checks.filter(c => c.severity === 'negotiable');
  const pick = (c: { id: string; label: string; reasons: string[] }) => ({ id: c.id, label: c.label, reasons: c.reasons });
  return {
    verdict: a.verdict, signature: a.signature, refusals: a.refusals,
    hardSatisfied: hard.filter(c => c.status === 'satisfied').length,
    hardUnresolved: hard.filter(c => c.status === 'unresolved').map(pick), hardViolated: hard.filter(c => c.status === 'violated').map(pick),
    comfortViolated: neg.filter(c => c.status === 'violated').map(pick), comfortUnresolved: neg.filter(c => c.status === 'unresolved').map(c => ({ id: c.id, label: c.label })),
    circulation: a.circulation ? { status: a.circulation.status, legs: a.circulation.legs.map(l => ({ label: l.label, status: l.status, bottleneckLoMm: l.bottleneckLoMm, bottleneckHiMm: l.bottleneckHiMm, requiredMm: l.requiredMm })) } : null,
  };
}
