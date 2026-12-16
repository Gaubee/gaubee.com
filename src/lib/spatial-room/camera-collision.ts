/**
 * Swept-sphere collision for the first-person seaside study (2026-12-15).
 *
 * The camera is not a point: it is a sphere that must not cut through the bookcase, the
 * magazine rack, the desk or the low tables. Movement uses a swept sphere against expanded
 * axis-aligned boxes and slides along the first hit plane, so a wall stops forward motion
 * while strafing still works. The same primitives drive automatic book pickup/return paths
 * (`book-path.ts`) and keep a presented volume from passing through furniture.
 *
 * Pure maths only: no Pixi, no DOM. The node `server` vitest project tests the corner,
 * penetration and sliding cases directly.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Aabb {
  min: Vec3;
  max: Vec3;
}

export interface SweepHit {
  /** Fraction of the requested motion in `[0, 1]`. */
  t: number;
  /** Surface normal pointing away from the box, toward the sphere centre. */
  normal: Vec3;
  /** Contact point at the sphere centre when the hit happens. */
  point: Vec3;
}

export interface SphereMotionResult {
  position: Vec3;
  /** True when at least one surface was touched. */
  collided: boolean;
  hits: SweepHit[];
  /** Number of slide iterations actually executed. */
  iterations: number;
}

const EPSILON = 1e-6;
const SKIN = 0.0005;

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function cloneVec3(value: Vec3): Vec3 {
  return { x: value.x, y: value.y, z: value.z };
}

export function addVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function subVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scaleVec3(value: Vec3, scale: number): Vec3 {
  return { x: value.x * scale, y: value.y * scale, z: value.z * scale };
}

export function dotVec3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function lengthVec3(value: Vec3): number {
  return Math.hypot(value.x, value.y, value.z);
}

export function normalizeVec3(value: Vec3): Vec3 {
  const length = lengthVec3(value);
  if (length < EPSILON) return { x: 0, y: 0, z: 0 };
  return { x: value.x / length, y: value.y / length, z: value.z / length };
}

export function distanceVec3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Builds an AABB from a centre and full extents. */
export function aabbFromCenterSize(center: Vec3, size: Vec3): Aabb {
  const half = { x: Math.abs(size.x) / 2, y: Math.abs(size.y) / 2, z: Math.abs(size.z) / 2 };
  return {
    min: { x: center.x - half.x, y: center.y - half.y, z: center.z - half.z },
    max: { x: center.x + half.x, y: center.y + half.y, z: center.z + half.z },
  };
}

export function expandAabb(box: Aabb, radius: number): Aabb {
  const amount = Math.max(0, radius);
  return {
    min: { x: box.min.x - amount, y: box.min.y - amount, z: box.min.z - amount },
    max: { x: box.max.x + amount, y: box.max.y + amount, z: box.max.z + amount },
  };
}

export function aabbCenter(box: Aabb): Vec3 {
  return {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    z: (box.min.z + box.max.z) / 2,
  };
}

export function aabbSize(box: Aabb): Vec3 {
  return {
    x: box.max.x - box.min.x,
    y: box.max.y - box.min.y,
    z: box.max.z - box.min.z,
  };
}

/** Conservative AABB for an oriented box given its half extents and rotation. */
export function rotatedBoxAabb(center: Vec3, size: Vec3, rotation: Vec3): Aabb {
  const half = { x: Math.abs(size.x) / 2, y: Math.abs(size.y) / 2, z: Math.abs(size.z) / 2 };
  const cx = Math.cos(rotation.x);
  const sx = Math.sin(rotation.x);
  const cy = Math.cos(rotation.y);
  const sy = Math.sin(rotation.y);
  const cz = Math.cos(rotation.z);
  const sz = Math.sin(rotation.z);

  // Rotation matrix R = Rz * Ry * Rx (same order Pixi applies Euler angles).
  const m00 = cz * cy;
  const m01 = cz * sy * sx - sz * cx;
  const m02 = cz * sy * cx + sz * sx;
  const m10 = sz * cy;
  const m11 = sz * sy * sx + cz * cx;
  const m12 = sz * sy * cx - cz * sx;
  const m20 = -sy;
  const m21 = cy * sx;
  const m22 = cy * cx;

  const extentX = Math.abs(m00) * half.x + Math.abs(m01) * half.y + Math.abs(m02) * half.z;
  const extentY = Math.abs(m10) * half.x + Math.abs(m11) * half.y + Math.abs(m12) * half.z;
  const extentZ = Math.abs(m20) * half.x + Math.abs(m21) * half.y + Math.abs(m22) * half.z;
  return {
    min: { x: center.x - extentX, y: center.y - extentY, z: center.z - extentZ },
    max: { x: center.x + extentX, y: center.y + extentY, z: center.z + extentZ },
  };
}

export function pointInAabb(point: Vec3, box: Aabb): boolean {
  return (
    point.x >= box.min.x &&
    point.x <= box.max.x &&
    point.y >= box.min.y &&
    point.y <= box.max.y &&
    point.z >= box.min.z &&
    point.z <= box.max.z
  );
}

/** True when a sphere overlaps the box (touching counts). */
export function sphereIntersectsAabb(center: Vec3, radius: number, box: Aabb): boolean {
  const dx = Math.max(box.min.x - center.x, 0, center.x - box.max.x);
  const dy = Math.max(box.min.y - center.y, 0, center.y - box.max.y);
  const dz = Math.max(box.min.z - center.z, 0, center.z - box.max.z);
  return dx * dx + dy * dy + dz * dz <= radius * radius + EPSILON;
}

function penetrationNormal(center: Vec3, expanded: Aabb): Vec3 {
  const distances = [
    { axis: "x" as const, sign: -1, value: center.x - expanded.min.x },
    { axis: "x" as const, sign: 1, value: expanded.max.x - center.x },
    { axis: "y" as const, sign: -1, value: center.y - expanded.min.y },
    { axis: "y" as const, sign: 1, value: expanded.max.y - center.y },
    { axis: "z" as const, sign: -1, value: center.z - expanded.min.z },
    { axis: "z" as const, sign: 1, value: expanded.max.z - center.z },
  ];
  distances.sort((a, b) => a.value - b.value);
  const first = distances[0]!;
  const second = distances[1]!;
  // Near a corner the two smallest penetrations are close; use the diagonal normal so the
  // slide step pushes the sphere out of both faces instead of jittering between them.
  if (second.value - first.value < 0.002) {
    const normal = vec3();
    normal[first.axis] += first.sign;
    normal[second.axis] += second.sign;
    return normalizeVec3(normal);
  }
  return normalizeVec3({
    x: first.axis === "x" ? first.sign : 0,
    y: first.axis === "y" ? first.sign : 0,
    z: first.axis === "z" ? first.sign : 0,
  });
}

/**
 * Sweeps a sphere from `center` along `delta` against one box.
 *
 * Returns the earliest contact in `[0, 1]`, or `null` when the path is clear. A start inside
 * the expanded box reports `t = 0` with a normal that pushes the sphere out.
 */
export function sweepSphereAabb(
  center: Vec3,
  radius: number,
  delta: Vec3,
  box: Aabb,
): SweepHit | null {
  const expanded = expandAabb(box, Math.max(0, radius));
  if (pointInAabb(center, expanded)) {
    const normal = penetrationNormal(center, expanded);
    return { t: 0, normal, point: cloneVec3(center) };
  }

  let tEnter = 0;
  let tExit = 1;
  let normal = vec3();
  const axes = [
    { axis: "x" as const, p: center.x, d: delta.x, min: expanded.min.x, max: expanded.max.x },
    { axis: "y" as const, p: center.y, d: delta.y, min: expanded.min.y, max: expanded.max.y },
    { axis: "z" as const, p: center.z, d: delta.z, min: expanded.min.z, max: expanded.max.z },
  ];

  let enterAxis: "x" | "y" | "z" | null = null;
  for (const entry of axes) {
    if (Math.abs(entry.d) < EPSILON) {
      if (entry.p < entry.min || entry.p > entry.max) return null;
      continue;
    }
    let t1 = (entry.min - entry.p) / entry.d;
    let t2 = (entry.max - entry.p) / entry.d;
    let sign = -1;
    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
      sign = 1;
    }
    if (t1 > tEnter) {
      tEnter = t1;
      enterAxis = entry.axis;
      normal = {
        x: entry.axis === "x" ? sign : 0,
        y: entry.axis === "y" ? sign : 0,
        z: entry.axis === "z" ? sign : 0,
      };
    }
    if (t2 < tExit) tExit = t2;
    if (tEnter > tExit + EPSILON) return null;
  }

  if (enterAxis === null || tEnter > 1 + EPSILON) return null;
  const t = Math.max(0, Math.min(1, tEnter));
  return {
    t,
    normal,
    point: addVec3(center, scaleVec3(delta, t)),
  };
}

function earliestHit(
  center: Vec3,
  radius: number,
  remaining: Vec3,
  boxes: readonly Aabb[],
): SweepHit | null {
  let best: SweepHit | null = null;
  for (const box of boxes) {
    const hit = sweepSphereAabb(center, radius, remaining, box);
    if (!hit) continue;
    if (!best || hit.t < best.t - EPSILON) best = hit;
  }
  return best;
}

function penetration(center: Vec3, expanded: Aabb): { normal: Vec3; depth: number } {
  const distances = [
    { axis: "x" as const, sign: -1, value: center.x - expanded.min.x },
    { axis: "x" as const, sign: 1, value: expanded.max.x - center.x },
    { axis: "y" as const, sign: -1, value: center.y - expanded.min.y },
    { axis: "y" as const, sign: 1, value: expanded.max.y - center.y },
    { axis: "z" as const, sign: -1, value: center.z - expanded.min.z },
    { axis: "z" as const, sign: 1, value: expanded.max.z - center.z },
  ];
  distances.sort((a, b) => a.value - b.value);
  const first = distances[0]!;
  return {
    normal: {
      x: first.axis === "x" ? first.sign : 0,
      y: first.axis === "y" ? first.sign : 0,
      z: first.axis === "z" ? first.sign : 0,
    },
    depth: Math.max(0, first.value),
  };
}

/** Pushes a sphere fully out of every box it currently overlaps. */
export function depenetrateSphere(
  center: Vec3,
  radius: number,
  boxes: readonly Aabb[],
  iterations = 6,
): Vec3 {
  let position = cloneVec3(center);
  for (let step = 0; step < Math.max(1, iterations); step += 1) {
    let moved = false;
    for (const box of boxes) {
      const expanded = expandAabb(box, Math.max(0, radius));
      if (!pointInAabb(position, expanded)) continue;
      const push = penetration(position, expanded);
      position = addVec3(position, scaleVec3(push.normal, push.depth + SKIN));
      moved = true;
    }
    if (!moved) break;
  }
  return position;
}

/** Moves a sphere through a set of boxes with slide response.
 *
 * The sphere is advanced to the first contact, the remaining motion is projected onto the
 * contact plane, and the process repeats. A small skin offset prevents re-hitting the same
 * surface. A start inside a box is pushed fully out before the sweep, so a deep overlap can
 * never leave the camera or a book stuck inside furniture.
 */
export function resolveSphereMotion(
  center: Vec3,
  radius: number,
  delta: Vec3,
  boxes: readonly Aabb[],
  iterations = 4,
): SphereMotionResult {
  let position = depenetrateSphere(center, radius, boxes);
  let remaining = cloneVec3(delta);
  const hits: SweepHit[] = [];
  let steps = 0;

  for (let step = 0; step < Math.max(1, iterations); step += 1) {
    if (lengthVec3(remaining) < EPSILON) break;
    steps += 1;
    const hit = earliestHit(position, radius, remaining, boxes);
    if (!hit) {
      position = addVec3(position, remaining);
      remaining = vec3();
      break;
    }
    hits.push(hit);
    if (hit.t <= EPSILON) {
      position = depenetrateSphere(position, radius, boxes);
      const into = dotVec3(remaining, hit.normal);
      if (into < 0) remaining = subVec3(remaining, scaleVec3(hit.normal, into));
      continue;
    }
    const travel = Math.max(0, hit.t - SKIN / Math.max(EPSILON, lengthVec3(remaining)));
    position = addVec3(position, scaleVec3(remaining, travel));
    // Push out along the normal a touch to avoid an immediate t=0 re-hit.
    position = addVec3(position, scaleVec3(hit.normal, SKIN));
    // Only the portion of the motion after the contact still needs sliding.
    const afterContact = scaleVec3(remaining, Math.max(0, 1 - hit.t));
    const into = dotVec3(afterContact, hit.normal);
    remaining = into < 0 ? subVec3(afterContact, scaleVec3(hit.normal, into)) : afterContact;
  }

  return { position, collided: hits.length > 0, hits, iterations: steps };
}

/** Clamps a sphere centre inside a room box, keeping the radius clear of every face. */
export function clampSphereToBounds(center: Vec3, radius: number, bounds: Aabb): Vec3 {
  return {
    x: Math.min(Math.max(center.x, bounds.min.x + radius), bounds.max.x - radius),
    y: Math.min(Math.max(center.y, bounds.min.y + radius), bounds.max.y - radius),
    z: Math.min(Math.max(center.z, bounds.min.z + radius), bounds.max.z - radius),
  };
}

/** True when the sphere is clear of every box. */
export function isSphereFree(center: Vec3, radius: number, boxes: readonly Aabb[]): boolean {
  return boxes.every((box) => !sphereIntersectsAabb(center, radius, box));
}
