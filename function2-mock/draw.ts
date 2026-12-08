// SVG drawing of a room, its evidence and (optionally) one assessed arrangement. Drawn in the planning input's FRAME UNITS: millimetres for an authored mm frame,
// source-image PIXELS for a Module 1 frame whose scale is unknown (not a physical size). Drawing is for inspection only: it is not pixel truth.
import type {Assessment, PlanningInput} from './core/types.ts';
import type {Poly} from './core/geom.ts';

export const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const pts = (p: Poly) => p.map(v => `${v[0].toFixed(1)},${v[1].toFixed(1)}`).join(' ');
const PALETTE = ['#2563eb', '#d97706', '#7c3aed'];

export function planSvg(pl: PlanningInput, opts: { assessment?: Assessment | null; instanceIds?: string[]; label: string }): string {
  const room = pl.room.polygon, a = opts.assessment ?? null;
  const extra: [number, number][] = [...room, ...pl.obstacles.flatMap(o => o.polygon ?? []), ...pl.openings.flatMap(o => [o.a, o.b])];
  const x0 = Math.min(...extra.map(p => p[0])), x1 = Math.max(...extra.map(p => p[0])), y0 = Math.min(...extra.map(p => p[1])), y1 = Math.max(...extra.map(p => p[1])), m = Math.max(x1 - x0, y1 - y0) * 0.04 || 1;
  const parts: string[] = [];
  for (const r of pl.displayContext?.rooms ?? []) if (r.polygon && r.id !== pl.room.id) parts.push(`<polygon points="${pts(r.polygon)}" fill="none" stroke="var(--muted)" stroke-opacity=".5" stroke-width="${m / 8}" stroke-dasharray="${m / 2} ${m / 2}"><title>other room (display only): ${esc(r.label)}</title></polygon>`);
  parts.push(`<polygon points="${pts(room)}" fill="var(--room)" stroke="var(--ink)" stroke-width="${m / 6}"><title>${esc(pl.room.label)} · boundary ${esc(pl.room.boundary.status)}</title></polygon>`);
  for (const o of pl.obstacles) if (o.polygon) parts.push(`<polygon points="${pts(o.polygon)}" fill="${o.status === 'declared_solid' ? '#6b7280' : 'none'}" stroke="#6b7280" stroke-dasharray="${m / 2} ${m / 3}" stroke-width="${m / 8}"><title>${esc(o.label)} — ${esc(o.status)}</title></polygon>`);
  for (const o of pl.openings) parts.push(`<line x1="${o.a[0]}" y1="${o.a[1]}" x2="${o.b[0]}" y2="${o.b[1]}" stroke="${o.kind === 'window' ? '#0ea5e9' : '#16a34a'}" stroke-width="${m / 2.2}" ${o.extent === 'unverified' ? `stroke-dasharray="${m / 1.5} ${m / 2}"` : ''}><title>${esc(o.label)} (${esc(o.kind)}, extent ${esc(o.extent)}, traversable ${esc(o.traversable)})</title></line>`);
  if (a) {
    const color = (id: string) => PALETTE[Math.max(0, (opts.instanceIds ?? []).indexOf(id)) % PALETTE.length]!;
    for (const z of a.zones.entry) parts.push(`<polygon points="${pts(z.poly)}" fill="#16a34a" fill-opacity=".12" stroke="#16a34a" stroke-dasharray="${m / 3} ${m / 3}" stroke-width="${m / 10}"><title>protected entry zone</title></polygon>`);
    for (const z of a.zones.window) parts.push(`<polygon points="${pts(z.poly)}" fill="#0ea5e9" fill-opacity=".08" stroke="#0ea5e9" stroke-dasharray="${m / 3} ${m / 3}" stroke-width="${m / 12}"><title>window-front zone (comfort)</title></polygon>`);
    for (const it of a.zones.items) {
      for (const z of it.zones) parts.push(`<polygon points="${pts(z.poly)}" fill="${z.requirement === 'hard' ? '#dc2626' : '#f59e0b'}" fill-opacity=".14" stroke="${z.requirement === 'hard' ? '#dc2626' : '#f59e0b'}" stroke-width="${m / 10}" stroke-dasharray="${m / 4} ${m / 4}"><title>${z.requirement} access zone ${esc(z.id)}</title></polygon>`);
      parts.push(`<polygon points="${pts(it.footprint)}" fill="${color(it.itemId)}" fill-opacity=".55" stroke="${color(it.itemId)}" stroke-width="${m / 6}"><title>${esc(it.itemId)}</title></polygon>`);
      const mid = it.footprint.reduce((acc, p) => [acc[0] + p[0] / it.footprint.length, acc[1] + p[1] / it.footprint.length], [0, 0]);
      parts.push(`<text x="${mid[0]}" y="${mid[1]}" font-size="${m * 1.4}" text-anchor="middle" fill="var(--ink)">${esc(it.itemId)}</text>`);
    }
    for (const leg of a.circulation?.legs ?? []) if (leg.path) parts.push(`<polyline points="${pts(leg.path)}" fill="none" stroke="#059669" stroke-width="${m / 4}" stroke-linejoin="round"><title>${esc(leg.label)}</title></polyline>`);
  }
  return `<svg viewBox="${x0 - m} ${y0 - m} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}" role="img" aria-label="${esc(opts.label)}" preserveAspectRatio="xMidYMid meet">${parts.join('')}</svg>`;
}
