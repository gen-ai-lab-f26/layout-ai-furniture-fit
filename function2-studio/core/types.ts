import type {Poly, Pose, Pt} from './geom.ts';
export type {Poly, Pose, Pt};

// ---------- catalog (replaceable port) ----------
export interface CatalogProvenance { kind: 'authored_sample' | 'customer_supplied'; measuredSource: boolean; note: string }
export interface AccessZone { id: string; purpose: string; requirement: 'hard' | 'comfort'; polygonMm: Poly }
export type AllowedRotations = { kind: 'discrete'; degrees: number[] } | { kind: 'free' };
export interface CatalogItem {
  id: string; name: string; category: string;
  /** external footprint polygon in item-local millimetres; (0,0) is the item origin that a pose positions */
  footprintMm: Poly;
  allowedRotations: AllowedRotations;
  zones: AccessZone[];
  provenance: CatalogProvenance;
}
export interface Catalog { schema: 'layoutai.furniture-catalog/v1'; id: string; version: string; unit: 'mm'; provenance: CatalogProvenance; items: CatalogItem[] }

// ---------- policy ----------
export interface NamedAssumption { value: number; unit: 'mm'; label: string; source: string }
export interface ComfortPreference { id: 'window_front_clear' | 'comfort_access_zones' | 'comfort_passage_width'; label: string; negotiable: boolean }
export interface Policy {
  schema: 'layoutai.stage2-placement-policy/v1'; id: string; version: string; label: string;
  provenance: { kind: 'authored_fixture_assumption' | 'owner_supplied'; note: string };
  assumptions: Record<'geometryToleranceMm' | 'minPassageWidthMm' | 'comfortPassageWidthMm' | 'entryClearDepthMm' | 'windowClearDepthMm' | 'unverifiedEnvelopeGrowMm' | 'circulationStepMm', NamedAssumption>;
  maxCirculationCells: number;
  comfortPreferences: ComfortPreference[];
}

// ---------- planning input ----------
export type ScaleClueKind = 'authored_exact' | 'printed_dimension_verified_extent' | 'user_measurement_unverified_span' | 'area_hint' | 'typical_object_size_hint';
export interface ScaleClue { id: string; kind: ScaleClueKind; mmPerUnit: number | null; relTolerance: number; verified: boolean; note: string }
export interface ScaleEvidence { clues: ScaleClue[]; notToScaleStatement: string | null }
export type ScaleStatus = 'known' | 'unknown' | 'unverified' | 'conflicting' | 'not_to_scale';
export interface DerivedScale { status: ScaleStatus; mmPerUnit: number | null; relTolerance: number; reasons: string[] }

export type BoundaryStatus = 'closed_declared' | 'closed_unverified' | 'open' | 'approximated';
export type ObstacleStatus = 'declared_solid' | 'unverified_envelope' | 'unlocated';
export interface Obstacle { id: string; label: string; kind: string; polygon: Poly | null; status: ObstacleStatus; note?: string }
export interface Opening { id: string; label: string; kind: 'door' | 'window' | 'threshold'; a: Pt; b: Pt; traversable: boolean | null; extent: 'declared' | 'unverified'; hostWallId?: string | null }
export interface UnresolvedFeature { id: string; description: string; effect: 'blocks_physical' | 'caps_to_unresolved' | 'informational' }
export interface PlanningInput {
  schema: 'layoutai.stage2-planning-input/v1';
  id: string; label: string;
  origin: { kind: 'authored_fixture' | 'saved_draft_adapter'; note: string; syntheticGeometry: boolean };
  source: { sha256: string; filename?: string };
  frame: { id: string; rasterSha256?: string; widthPx?: number; heightPx?: number };
  runBinding?: { runId: string; outcomeSha256: string; runCanonicalSha256?: never } | { runId: string; runCanonicalSha256: string; outcomeSha256?: never };
  frameUnit: 'mm' | 'px';
  scaleEvidence: ScaleEvidence;
  room: { id: string; label: string; polygon: Poly; boundary: { status: BoundaryStatus; note: string } };
  obstacles: Obstacle[];
  openings: Opening[];
  walls: { id: string; a: Pt; b: Pt; thickness?: number }[];
  unresolved: UnresolvedFeature[];
  reviewFindings: { id: string; text: string }[];
  /** display-only context (other rooms / shell outline); never used by checks */
  /** reviewer annotations carried from Module 1 draft-review logs (display + hash binding; never owner-confirmed) */
  reviewAnnotations?: { id: string; kind: 'operator_opening' | 'retained_obstacle' | 'rejected_fixture'; text: string; by: string; reason: string; ownerConfirmed: false }[];
  /** scale-review log rows carried verbatim as unverified (display + hash binding) */
  scaleReviewRows?: { id: string; text: string; verified: false; ownerConfirmed: false }[];
  displayContext?: { shell: Poly | null; rooms: { id: string; label: string; polygon: Poly | null }[] };
}

// ---------- placement state ----------
export interface Bindings { planningInputId: string; planningInputHash: string; sourceSha256: string; frameId: string; catalogId: string; catalogVersion: string; catalogHash: string; policyId: string; policyHash: string }
export interface PlacedItem {
  id: string; catalogItemId: string; catalogItemHash: string; pose: Pose;
  /** honest origin: this module never produces 'generated' poses */
  origin: { kind: 'human_manual'; method: 'numeric_controls'; note: string };
}
export interface TradeoffRecord { id: string; checkId: string; constraintId: string; itemId: string | null; relaxed: string; consequence: string; findingSignature: string; acceptedBy: 'user'; acceptedAt: string }
export interface PlacementState {
  schema: 'layoutai.stage2-placement-state/v1';
  id: string; label: string; revision: number; savedAt: string | null;
  bindings: Bindings;
  items: PlacedItem[];
  tradeoffs: TradeoffRecord[];
  lastAssessment: { verdict: Verdict; signature: string; bindings: Bindings; checkedAt: string } | null;
}

// ---------- results ----------
export type Verdict = 'refused' | 'stale' | 'no_items' | 'violated' | 'unresolved' | 'conditional_fit';
export type CheckStatus = 'satisfied' | 'violated' | 'unresolved' | 'relaxed';
export interface Check { id: string; constraintId: string; scope: 'room' | 'item'; itemId: string | null; label: string; severity: 'hard' | 'negotiable'; status: CheckStatus; reasons: string[]; consequence?: string; signature: string }
export interface RouteLeg { targetId: string; label: string; status: 'route_found' | 'blocked_proven' | 'unresolved'; bottleneckLoMm: number; bottleneckHiMm: number; requiredMm: number; path: Pt[] | null; reason: string }
export interface CirculationReport {
  method: string; stepMm: number; toleranceMm: number; cells: number; requiredPassageMm: number; coverage: string[];
  legs: RouteLeg[]; status: 'satisfied' | 'violated' | 'unresolved'; reasons: string[];
}
export interface Assessment {
  verdict: Verdict; verdictLabel: string; physicallyVerified: false; disclaimer: string;
  refusals: string[]; checks: Check[]; circulation: CirculationReport | null; comfortCirculation: CirculationReport | null;
  bindings: Bindings; signature: string;
  zones: { entry: { id: string; poly: Poly }[]; window: { id: string; poly: Poly }[]; items: { itemId: string; footprint: Poly; zones: { id: string; requirement: 'hard' | 'comfort'; poly: Poly }[] }[] };
}
