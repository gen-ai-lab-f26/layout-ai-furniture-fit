import {SAMPLE_CATALOG} from './core/catalog.ts';
import {FIXTURE_POLICY} from './core/policy.ts';
import type {Catalog, Policy} from './core/types.ts';

export interface CatalogPort {
  /** stable identity stored in saved sessions */
  id: string;
  label: string;
  /** honest authorship statement shown next to every use */
  authorship: string;
  catalog: Catalog;
  policy: Policy;
}
export interface PortBinding { portId: string; catalogId: string; catalogVersion: string; catalogHash: string; policyId: string; policyHash: string }

export const AUTHORED_SAMPLE_PORT: CatalogPort = {
  id: 'authored-sample-port-v1',
  label: 'Authored sample catalog + authored fixture policy',
  authorship: 'AUTHORED development data: furniture sizes and named policy assumptions were made up for development; they are not measured furniture, not a customer catalog, not a legal or code minimum.',
  catalog: SAMPLE_CATALOG,
  policy: FIXTURE_POLICY,
};
export interface RequestedFurniture { catalogItemId: string; /** optional rotation samples; discrete items default to all their allowed rotations, free-rotation items MUST list a sample */ rotationsDeg?: number[] }
export interface RequestSpec { instances: RequestedFurniture[]; gridMm: number; maxResults: number; maxEvaluations: number }
export const DEFAULT_SPEC: RequestSpec = { instances: [{ catalogItemId: 'sample-desk' }, { catalogItemId: 'sample-wardrobe' }], gridMm: 300, maxResults: 20, maxEvaluations: 600 };

/** Deterministic, human-readable instance ids: the catalog id without the "sample-" prefix plus a per-item counter (repeated identical items stay distinct instances). */
export function instanceIds(spec: RequestSpec): string[] {
  const count = new Map<string, number>();
  return spec.instances.map(i => { const n = (count.get(i.catalogItemId) ?? 0) + 1; count.set(i.catalogItemId, n); return `${i.catalogItemId.replace(/^sample-/, '').slice(0, 52)}-${n}`; });
}


export const DEFAULT_PORTS: readonly CatalogPort[] = [AUTHORED_SAMPLE_PORT];
