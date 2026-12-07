export interface Pt { x: number; y: number }
export interface ViewBox { x: number; y: number; w: number; h: number }
export interface RectLike { left: number; top: number; width: number; height: number }

export function parseViewBox(s: string | null | undefined): ViewBox | null {
  const n = (s ?? '').trim().split(/[\s,]+/).map(Number);
  return n.length === 4 && n.every(Number.isFinite) && n[2]! > 0 && n[3]! > 0 ? { x: n[0]!, y: n[1]!, w: n[2]!, h: n[3]! } : null;
}
/**
 * client (CSS px) -> viewBox units for an SVG drawn with preserveAspectRatio="xMidYMid meet" inside `rect` (its content box): uniform scale = min(width/w, height/h),
 * centred (letterboxed) on the unused axis. Valid for any CSS scaling / window resize because the rect is read at event time. Null for a degenerate rect.
 */
export function rectToViewBox(rect: RectLike, vb: ViewBox, clientX: number, clientY: number): Pt | null {
  if (!(rect.width > 0) || !(rect.height > 0)) return null;
  const s = Math.min(rect.width / vb.w, rect.height / vb.h), padX = (rect.width - vb.w * s) / 2, padY = (rect.height - vb.h * s) / 2;
  return { x: vb.x + (clientX - rect.left - padX) / s, y: vb.y + (clientY - rect.top - padY) / s };
}
/** browser mapper: the SVG's own screen matrix (accounts for border, CSS scale, letterboxing); falls back to the tested pure mapping */
export function svgMapper(svg: SVGSVGElement): (clientX: number, clientY: number) => Pt | null {
  return (cx, cy) => {
    const m = svg.getScreenCTM?.();
    if (m) { const p = new DOMPoint(cx, cy).matrixTransform(m.inverse()); return Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: p.x, y: p.y } : null; }
    const vb = parseViewBox(svg.getAttribute('viewBox'));
    return vb ? rectToViewBox(svg.getBoundingClientRect(), vb, cx, cy) : null;
  };
}

/** one drag: remembers where inside the piece it was grabbed (frame units) so the piece never jumps to the cursor */
export class DragSession {
  readonly grab: Pt;
  constructor(readonly instanceId: string, readonly startPose: Pt, startPointer: Pt, readonly mmPerUnit: number) { this.grab = { x: startPointer.x - startPose.x, y: startPointer.y - startPose.y }; }
  /** target pose origin in frame units for the current pointer (viewBox units == frame units) */
  at(pointer: Pt): Pt { return { x: pointer.x - this.grab.x, y: pointer.y - this.grab.y }; }
  /** absolute target in millimetres (what `proposeMm` takes) */
  mmAt(pointer: Pt): { xMm: number; yMm: number } { const p = this.at(pointer); return { xMm: p.x * this.mmPerUnit, yMm: p.y * this.mmPerUnit }; }
  /** displacement from the start pose, in frame units and millimetres */
  deltaAt(pointer: Pt): { dx: number; dy: number; dxMm: number; dyMm: number } { const p = this.at(pointer), dx = p.x - this.startPose.x, dy = p.y - this.startPose.y; return { dx, dy, dxMm: dx * this.mmPerUnit, dyMm: dy * this.mmPerUnit }; }
}
