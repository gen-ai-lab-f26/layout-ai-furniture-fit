import {hashOf} from './hash.ts';
import {simplePolygon, rectPoly} from './geom.ts';
import type {Catalog, CatalogItem} from './types.ts';

export class CatalogError extends Error { code: string; constructor(code: string, msg: string) { super(msg); this.code = code; this.name = 'CatalogError'; } }

/** Hash of exactly what affects geometry/constraints for one item. A change to any dimension, orientation rule or zone changes it. */
export const itemHash = (i: CatalogItem) => hashOf({ id: i.id, footprintMm: i.footprintMm, allowedRotations: i.allowedRotations, zones: i.zones });
export const catalogHash = (c: Catalog) => hashOf({ id: c.id, version: c.version, unit: c.unit, items: c.items.map(i => ({ id: i.id, h: itemHash(i) })) });

export function validateCatalog(c: Catalog): Catalog {
  if (!c || c.schema !== 'layoutai.furniture-catalog/v1') throw new CatalogError('schema', 'unknown catalog schema');
  if (typeof c.id !== 'string' || !c.id || typeof c.version !== 'string' || !c.version || !Array.isArray(c.items)) throw new CatalogError('shape', 'catalog needs string id, string version and an items array');
  if (c.unit !== 'mm') throw new CatalogError('unit', 'catalog footprints must be in millimetres');
  if (!c.provenance?.note) throw new CatalogError('provenance', 'catalog needs provenance');
  const seen = new Set<string>();
  for (const i of c.items) {
    if (typeof i?.id !== 'string' || !i.id || typeof i.name !== 'string' || typeof i.category !== 'string') throw new CatalogError('shape', 'each item needs string id, name and category');
    if (seen.has(i.id)) throw new CatalogError('duplicate_id', `duplicate item id ${i.id}`);
    seen.add(i.id);
    if (!simplePolygon(i.footprintMm)) throw new CatalogError('footprint', `${i.id}: footprint must be a simple polygon with positive area`);
    if (!i.provenance?.note) throw new CatalogError('provenance', `${i.id}: item needs provenance`);
    if (i.provenance.kind === 'authored_sample' && i.provenance.measuredSource) throw new CatalogError('provenance', `${i.id}: an authored sample cannot claim to be measured source furniture`);
    const ar = i.allowedRotations as { kind?: unknown; degrees?: unknown } | undefined;
    if (!ar || (ar.kind !== 'discrete' && ar.kind !== 'free')) throw new CatalogError('rotation', `${i.id}: allowedRotations.kind must be "discrete" or "free"`);
    if (ar.kind === 'discrete' && (!Array.isArray(ar.degrees) || !ar.degrees.length || !ar.degrees.every(d => typeof d === 'number' && Number.isFinite(d)))) throw new CatalogError('rotation', `${i.id}: discrete rotations must be a non-empty array of finite numbers`);
    if (!['authored_sample', 'customer_supplied'].includes(i.provenance.kind) || typeof i.provenance.measuredSource !== 'boolean') throw new CatalogError('provenance', `${i.id}: provenance needs a known kind and a boolean measuredSource`);
    if (!Array.isArray(i.zones)) throw new CatalogError('zone', `${i.id}: zones must be an array`);
    const zones = new Set<string>();
    for (const z of i.zones) {
      if (typeof z?.id !== 'string' || !z.id || typeof z.purpose !== 'string' || (z.requirement !== 'hard' && z.requirement !== 'comfort')) throw new CatalogError('zone', `${i.id}: each zone needs string id, purpose and requirement "hard" or "comfort"`);
      if (zones.has(z.id)) throw new CatalogError('duplicate_zone', `${i.id}: duplicate zone ${z.id}`);
      zones.add(z.id);
      if (!simplePolygon(z.polygonMm)) throw new CatalogError('zone', `${i.id}/${z.id}: zone must be a simple polygon`);
    }
  }
  return c;
}

/** Centre the footprint rectangle on the item origin; front of the item is +y in local coordinates (rotation 0 faces +y). */
const centred = (w: number, d: number) => rectPoly(-w / 2, -d / 2, w / 2, d / 2);
const AUTHORED = { kind: 'authored_sample' as const, measuredSource: false, note: 'Authored development sample. Dimensions are illustrative inputs, NOT measured from any real furniture and NOT a customer catalog.' };

/** Clearly labelled authored sample catalog for development. Replace with a customer catalog by supplying any object that validates. */
export const SAMPLE_CATALOG: Catalog = {
  schema: 'layoutai.furniture-catalog/v1', id: 'authored-sample-catalog', version: '0.1.0', unit: 'mm',
  provenance: { kind: 'authored_sample', measuredSource: false, note: 'AUTHORED SAMPLE ITEMS for development of the placement core. No customer catalog has been supplied; sizes are not measured source furniture.' },
  items: [
    { id: 'sample-double-bed', name: 'Sample double bed (authored)', category: 'bed', footprintMm: centred(1500, 2000), allowedRotations: { kind: 'discrete', degrees: [0, 90, 180, 270] },
      zones: [
        { id: 'foot', purpose: 'walk to the foot of the bed', requirement: 'hard', polygonMm: rectPoly(-750, 1000, 750, 1500) },
        { id: 'side-left', purpose: 'get in/out on the left', requirement: 'hard', polygonMm: rectPoly(-1250, -600, -750, 400) },
        { id: 'side-right', purpose: 'comfort access on the right', requirement: 'comfort', polygonMm: rectPoly(750, -600, 1250, 400) }], provenance: AUTHORED },
    { id: 'sample-wardrobe', name: 'Sample wardrobe (authored)', category: 'storage', footprintMm: centred(1200, 600), allowedRotations: { kind: 'discrete', degrees: [0, 90, 180, 270] },
      zones: [{ id: 'doors', purpose: 'open doors / reach inside', requirement: 'hard', polygonMm: rectPoly(-600, 300, 600, 1000) }], provenance: AUTHORED },
    { id: 'sample-desk', name: 'Sample desk (authored)', category: 'desk', footprintMm: centred(1400, 700), allowedRotations: { kind: 'discrete', degrees: [0, 90, 180, 270] },
      zones: [{ id: 'chair', purpose: 'chair pulled out', requirement: 'comfort', polygonMm: rectPoly(-500, 350, 500, 1050) }], provenance: AUTHORED },
    { id: 'sample-bedside', name: 'Sample bedside table (authored)', category: 'table', footprintMm: centred(450, 400), allowedRotations: { kind: 'free' }, zones: [], provenance: AUTHORED },
    // L-shaped (concave) footprint: tests that whole footprints, not boxes, are checked. Local (0,0) is near the inner corner.
    { id: 'sample-corner-desk', name: 'Sample L-shaped corner desk (authored)', category: 'desk', footprintMm: [[-800, -800], [800, -800], [800, -300], [-300, -300], [-300, 800], [-800, 800]], allowedRotations: { kind: 'discrete', degrees: [0, 90, 180, 270] },
      zones: [{ id: 'chair', purpose: 'chair pulled out', requirement: 'comfort', polygonMm: rectPoly(-300, -300, 500, 400) }], provenance: AUTHORED },
  ],
};
