/**
 * 物理纸叶翻页数学与点击分区（2026-12-16）。
 *
 * 纸叶以书脊为原点（u=0 固定，u=1 自由边），沿宽度按弧长积分生成连续弯曲曲面：
 * 每一小段纸面长度恒为 ds，弯曲只改变方向不拉伸纸张；前后两面共享同一组脊线
 * 局部坐标，front 为 +Z 正面（右页），back 为 -Z 背面（左页）。正向翻页 pivot
 * 角度 0 → -π，反向 -π → 0，弯曲方向随之镜像，起翻快、回落缓，端点保证完全平直。
 * 纯逻辑模块，不依赖 Three/DOM。
 */

export type LeafTurnDirection = 1 | -1;

export interface LeafTurnFaces {
  /** Static page under the left half while the leaf moves. */
  backgroundLeft: number;
  /** Static page under the right half while the leaf moves. */
  backgroundRight: number;
  /** Page texture on the leaf front (+Z / right when flat). */
  leafFront: number;
  /** Page texture on the leaf back (-Z / left when flat). */
  leafBack: number;
}

export interface LeafCurvePoint {
  x: number;
  z: number;
}

export const PAGE_TAP_SPLIT = 0.5;
export const LEAF_MAX_BEND = 0.62;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Physical face mapping for a spread step.
 *
 * Forward (old spread [0,1] → [2,3]): the right leaf (page 1) lifts and lands on the
 * left showing page 2; underneath, the left static page stays 0 until the leaf lands
 * while the right static page already reveals 3.
 *
 * Backward (old spread [2,3] → [0,1]): the left leaf (page 2, seen on its back face)
 * lifts and lands on the right showing page 1; underneath, the left static page
 * reveals 0 and the right static page stays 3.
 */
export function leafTurnFaces(
  oldBase: number,
  newBase: number,
  direction: LeafTurnDirection,
): LeafTurnFaces {
  if (direction === 1) {
    return {
      backgroundLeft: oldBase,
      backgroundRight: newBase + 1,
      leafFront: oldBase + 1,
      leafBack: newBase,
    };
  }
  return {
    backgroundLeft: newBase,
    backgroundRight: oldBase + 1,
    leafFront: newBase + 1,
    leafBack: oldBase,
  };
}

/**
 * Asymmetric progress curve: zero angular velocity at both ends, quicker lift than
 * landing so the page does not feel like a rigid board rotating at constant speed.
 */
export function pageTurnEase(progress: number): number {
  const t = clamp01(progress);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const gamma = Math.pow(t, 0.85);
  return 0.5 - 0.5 * Math.cos(Math.PI * gamma);
}

/** Pivot rotation around the spine: forward 0 → -π, backward -π → 0. */
export function leafPivotAngle(progress: number, direction: LeafTurnDirection): number {
  const eased = pageTurnEase(progress);
  return direction === 1 ? -Math.PI * eased : -Math.PI * (1 - eased);
}

/**
 * Free-edge bend angle in pivot-local space. Sign matches the direction so the
 * free edge always curls toward the reader at lift and trails the turn.
 */
export function leafBendRadians(progress: number, direction: LeafTurnDirection): number {
  const t = clamp01(progress);
  if (t <= 0 || t >= 1) return 0;
  // Slightly asymmetric envelope: maximum curl occurs before the half-way mark,
  // then the sheet flattens out as it lands.
  const envelope = Math.pow(Math.sin(Math.PI * t), 1.15) * (0.78 + 0.22 * Math.cos(Math.PI * t));
  return direction * LEAF_MAX_BEND * envelope;
}

/**
 * Integrates a developable spine-origin page curve. Returns `segments + 1` points
 * whose polyline arc length is exactly `width` (up to floating point), regardless of
 * bend angle. At bend 0 this is the flat segment (0..width, z=0).
 */
export function leafCurvePoints(
  segments: number,
  width: number,
  bendRadians: number,
): LeafCurvePoint[] {
  const count = Math.max(1, Math.floor(segments));
  const substeps = 4;
  const ds = width / (count * substeps);
  const points: LeafCurvePoint[] = [{ x: 0, z: 0 }];
  let x = 0;
  let z = 0;
  for (let segment = 0; segment < count; segment += 1) {
    for (let step = 0; step < substeps; step += 1) {
      const uMid = (segment + (step + 0.5) / substeps) / count;
      const tangent = bendRadians * Math.pow(uMid, 1.45);
      x += Math.cos(tangent) * ds;
      z += Math.sin(tangent) * ds;
    }
    points.push({ x, z });
  }
  return points;
}

/** Page curve at an arbitrary normalized width coordinate (0 = spine, 1 = free edge). */
export function leafCurveAt(
  u: number,
  width: number,
  bendRadians: number,
  steps = 24,
): LeafCurvePoint {
  const clamped = clamp01(u);
  if (clamped <= 0) return { x: 0, z: 0 };
  const count = Math.max(1, Math.floor(steps));
  const ds = (width * clamped) / count;
  let x = 0;
  let z = 0;
  for (let index = 0; index < count; index += 1) {
    const at = ((index + 0.5) / count) * clamped;
    const tangent = bendRadians * Math.pow(at, 1.45);
    x += Math.cos(tangent) * ds;
    z += Math.sin(tangent) * ds;
  }
  return { x, z };
}

/** Novel-reader inline tap zones: inline-start (left half) = previous, inline-end = next. */
export function tapDirectionForFraction(fraction: number): LeafTurnDirection {
  if (!Number.isFinite(fraction)) return 1;
  return fraction < PAGE_TAP_SPLIT ? -1 : 1;
}

/** Physical page surface tapped in a spread: left page is inline-start, right is inline-end. */
export function tapDirectionForSide(side: "left" | "right"): LeafTurnDirection {
  return side === "left" ? -1 : 1;
}
