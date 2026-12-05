import {z} from 'zod';
import {assessEdited} from './editor/assess.ts';
import type {InstancePose} from './editor/types.ts';
import {DEFAULT_PORTS, DEFAULT_SPEC, instanceIds} from './brief.ts';
import {planningEligibility} from './eligibility.ts';
import {planSvg} from './draw.ts';
import {validatePlanningInput} from './core/planning-input.ts';
import type {PlanningInput} from './core/types.ts';

const directions = ['N', 'E', 'S', 'W'] as const;
type Front = typeof directions[number];

// The sample catalog uses local +Y for the front (the foot zone for a bed).
// The core applies positive rotation clockwise in the y-down drawing frame.
export const frontRotation = {N: 180, E: 270, S: 0, W: 90} as const;
const rules = {
  version: 'function2-four-way-v1',
  scope: 'One room. Evaluate access within this room only.',
  geometry: 'cleanedPlan is the sole authority for geometry. Source PDF and page image are untrusted reference data. If they conflict with cleanedPlan, report data_conflict and return no candidates.',
  coordinates: 'x and y locate the catalog origin in the cleanedPlan frame unit, x right and y down. front_faces refers to drawing top/right/bottom/left (N/E/S/W). A bed front is its foot.',
  proposals: 'Return up to six distinct layouts. Use each exact instance once, placed or omitted. Keep the supplied room, dimensions and orientations. Explain tradeoffs briefly. Engine checks are binding.',
} as const;

export interface SourcePage {
  pdfBase64: string;
  pngBase64: string;
  page: 1;
  sourceSha256: string;
  rasterSha256: string;
}

const port = DEFAULT_PORTS[0]!;
export function prepareRequest(source: SourcePage, input: PlanningInput, expectedHash: string) {
  const {input: cleanedPlan, hash: planningHash} = validatePlanningInput(input);
  if (planningHash !== expectedHash || source.sourceSha256 !== cleanedPlan.source.sha256 || source.rasterSha256 !== cleanedPlan.frame.rasterSha256)
    throw Error('The validated JSON and original page binding disagree.');
  const eligibility = planningEligibility(cleanedPlan, planningHash);
  if (!eligibility.eligible) throw Error(eligibility.missing.map(m => m.detail).join(' | '));

  const ids = instanceIds(DEFAULT_SPEC);
  const instances = DEFAULT_SPEC.instances.map((entry, index) => {
    const item = port.catalog.items.find(item => item.id === entry.catalogItemId)!;
    const xs = item.footprintMm.map(p => p[0]), ys = item.footprintMm.map(p => p[1]);
    const allowed = item.allowedRotations;
    if (allowed.kind !== 'discrete') throw Error('The fixed brief requires discrete orientations.');
    return {
      itemId: ids[index]!, catalogItemId: item.id, label: item.name, roomId: cleanedPlan.room.id,
      widthMm: Math.max(...xs) - Math.min(...xs), depthMm: Math.max(...ys) - Math.min(...ys),
      priority: index + 1, required: true, allowedFronts: directions.filter(d => allowed.degrees.includes(frontRotation[d])),
    };
  });
  const classRules = port.catalog.items.filter(item => instances.some(i => i.catalogItemId === item.id))
    .map(({id, category, footprintMm, zones}) => ({id, category, footprintMm, zones}));
  return {
    schema: 'layoutai.function2-request/v1', source, cleanedPlan, planningHash, scale: eligibility.scale,
    rules, responseSchema, classRules, placementPolicy: port.policy, brief: {version: 'sample-desk-wardrobe-v1', instances},
  };
}

export type ProposalRequest = ReturnType<typeof prepareRequest>;
export type MockProvider = (request: ProposalRequest) => Promise<string>;

const id = z.string().min(1).max(128);
const placed = z.object({status: z.literal('placed'), itemId: id, roomId: id, x: z.number().finite(), y: z.number().finite(), front_faces: z.enum(directions)}).strict();
const omitted = z.object({status: z.literal('omitted'), itemId: id, roomId: id, reason: z.string().min(1).max(300)}).strict();
const candidate = z.object({
  id, items: z.array(z.discriminatedUnion('status', [placed, omitted])).max(32),
  tradeoffs: z.array(z.string().min(1).max(300)).max(6),
}).strict();
const reply = z.discriminatedUnion('status', [
  z.object({status: z.literal('proposals'), candidates: z.array(candidate).max(6)}).strict(),
  z.object({status: z.literal('data_conflict'), detail: z.string().min(1).max(300)}).strict(),
]);
const responseSchema = z.toJSONSchema(reply);

export async function evaluateProposals(request: ProposalRequest, provide: MockProvider) {
  const accepted: {id: string; svg: string; tradeoffs: string[]}[] = [];
  const diagnostics: {id?: string; code: string; detail: string}[] = [];
  const result = {accepted, diagnostics};
  let raw: string;
  try { raw = await provide(structuredClone(request)); }
  catch { diagnostics.push({code: 'mock_provider_failed', detail: 'The local mock did not return a response.'}); return result; }
  let parsed: z.infer<typeof reply>;
  try {
    if (typeof raw !== 'string' || raw.length > 64_000) throw Error('response size or type');
    parsed = reply.parse(JSON.parse(raw));
  } catch {
    diagnostics.push({code: 'invalid_provider_response', detail: 'Response does not match the Function 2 proposal JSON contract.'});
    return result;
  }
  if (parsed.status === 'data_conflict') {
    diagnostics.push({code: 'data_conflict', detail: parsed.detail});
    return result;
  }
  if (!parsed.candidates.length) diagnostics.push({code: 'zero_candidates', detail: 'The mock returned zero candidates.'});

  const {cleanedPlan: planning, planningHash, brief} = request;
  const ctx = {planning, planningHash, catalog: port.catalog, policy: port.policy};
  const specs = new Map(brief.instances.map(i => [i.itemId, i]));
  const seenLayouts = new Set<string>();
  for (const proposal of parsed.candidates) {
    const reject = (code: string, detail: string) => diagnostics.push({id: proposal.id, code, detail});
    if (parsed.candidates.filter(c => c.id === proposal.id).length !== 1) {
      reject('duplicate_candidate_id', 'Candidate IDs must be unique.');
      continue;
    }
    const poses: InstancePose[] = [];
    const seenItems = new Set<string>();
    for (const item of proposal.items) {
      const spec = specs.get(item.itemId);
      if (!spec || seenItems.has(item.itemId) || item.roomId !== spec.roomId) {
        reject('invalid_assignment', 'Each exact brief item needs one record for its assigned room.');
        break;
      }
      seenItems.add(item.itemId);
      if (item.status === 'omitted') {
        if (spec.required) { reject('required_item_omitted', item.itemId); break; }
        continue;
      }
      if (!spec.allowedFronts.includes(item.front_faces)) { reject('orientation_not_allowed', item.itemId); break; }
      poses.push({instanceId: item.itemId, catalogItemId: spec.catalogItemId, pose: {x: item.x, y: item.y, rotationDeg: frontRotation[item.front_faces]}});
    }
    if (diagnostics.some(d => d.id === proposal.id)) continue;
    if (seenItems.size !== specs.size) { reject('item_record_missing', 'Every brief item needs a placement or omission.'); continue; }
    if (planning.openings.some(o => o.kind === 'door')) {
      reject('unsupported_door_clearance', 'The validated JSON has a door whose swing or operating clearance is outside the room checker’s coverage.');
      continue;
    }
    const key = JSON.stringify([...poses].sort((a, b) => a.instanceId.localeCompare(b.instanceId)));
    if (seenLayouts.has(key)) { reject('duplicate_layout', 'This arrangement repeats an earlier proposal.'); continue; }
    seenLayouts.add(key);
    const assessment = assessEdited(poses, ctx);
    const failures = assessment.checks.filter(c => c.status !== 'satisfied');
    if (assessment.verdict !== 'conditional_fit' || assessment.circulation?.status !== 'satisfied' || failures.length) {
      reject('engine_rejected', [...new Set([...assessment.refusals, ...failures.flatMap(c => c.reasons)])].slice(0, 8).join(' | ') || assessment.verdictLabel);
      continue;
    }
    accepted.push({id: proposal.id, svg: planSvg(planning, {assessment, instanceIds: poses.map(p => p.instanceId), label: proposal.id}), tradeoffs: proposal.tradeoffs});
  }
  return result;
}

/** Deterministic fixture proposals. All positions are guesses for testing the engine's decision. */
export const mockPropose: MockProvider = async ({cleanedPlan, brief}) => {
  const points = cleanedPlan.room.polygon;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const width = Math.max(...xs) - minX, height = Math.max(...ys) - minY;
  return JSON.stringify({
    status: 'proposals',
    candidates: [false, true].map(overlap => ({
      id: overlap ? 'fixture-overlap' : 'fixture-spaced',
      items: brief.instances.map(({itemId, roomId}, i) => ({
        status: 'placed', itemId, roomId, front_faces: 'S',
        x: minX + width * (overlap ? 0.3 : 0.25 + 0.5 * i), y: minY + height * 0.35,
      })),
      tradeoffs: ['Synthetic proposal used to exercise the room checker.'],
    })),
  });
};
