// Shared small types of the editor. Poses are in the planning input's FRAME UNITS (exactly like the baseline validator and the generator); millimetre
// conversions use the validator's own derived scale (`deriveScale`) and are never invented.
export interface PoseXY { x: number; y: number; rotationDeg: number }
export interface InstancePose { instanceId: string; catalogItemId: string; pose: PoseXY }
export const round6 = (n: number): number => { const r = Math.round(n * 1e6) / 1e6; return Object.is(r, -0) ? 0 : r; };
export const poseEqual = (a: PoseXY, b: PoseXY): boolean => a.x === b.x && a.y === b.y && a.rotationDeg === b.rotationDeg;
export const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export const clonePoses = (p: readonly InstancePose[]): InstancePose[] => p.map(q => ({ instanceId: q.instanceId, catalogItemId: q.catalogItemId, pose: { x: q.pose.x, y: q.pose.y, rotationDeg: q.pose.rotationDeg } }));
