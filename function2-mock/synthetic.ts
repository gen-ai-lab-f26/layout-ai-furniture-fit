import {validatePlanningInput} from './core/planning-input.ts';
import type {PlanningInput} from './core/types.ts';
import {prepareRequest} from './proposals.ts';

const source = {pdfBase64: 'test-pdf', pngBase64: 'test-png', page: 1 as const, sourceSha256: 'a'.repeat(64), rasterSha256: 'b'.repeat(64)};
export const room: PlanningInput = {
  schema: 'layoutai.stage2-planning-input/v1', id: 'synthetic',
  label: 'Synthetic test room', origin: {kind: 'authored_fixture', note: 'Synthetic millimetre room', syntheticGeometry: true},
  source: {sha256: source.sourceSha256}, frame: {id: 'frame', rasterSha256: source.rasterSha256}, frameUnit: 'mm',
  scaleEvidence: {clues: [{id: 'exact', kind: 'authored_exact', mmPerUnit: 1, relTolerance: 0, verified: true, note: 'Exact synthetic mm'}], notToScaleStatement: null},
  room: {id: 'room-1', label: 'Room', polygon: [[0, 0], [6400, 0], [6400, 5000], [0, 5000]], boundary: {status: 'closed_declared', note: 'Synthetic boundary'}},
  openings: [{id: 'entry', label: 'Open threshold', kind: 'threshold', a: [2400, 0], b: [3900, 0], extent: 'declared', traversable: true}],
  obstacles: [], walls: [], reviewFindings: [], unresolved: [],
};
export const prepare = (input = room) => prepareRequest(source, input, validatePlanningInput(input).hash);
