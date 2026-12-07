import type {Arc, Rect} from './brief.ts';

const intersection = (a: Rect, b: Rect): Rect => [Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])];
const positive = ([x,y,a,b]: Rect) => x < a && y < b;
export const overlaps = (a: Rect, b: Rect) => positive(intersection(a,b));

export function hitsArc(rect: Rect, arc: Arc) {
  const [x,y,a,b] = intersection(rect, arc.bbox);
  if (!positive([x,y,a,b])) return false;
  const [cx,cy] = arc.center;
  const dx = Math.max(x-cx, 0, cx-a), dy = Math.max(y-cy, 0, cy-b);
  return dx*dx + dy*dy < arc.r*arc.r;
}
