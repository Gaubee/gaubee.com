/**
 * Safe-area camera fit for the reading seat (2026-12-15).
 *
 * The old fit multiplied a nominal page size by a vertical safe scale; on phones that shrank
 * the spread instead of framing the focused single page, and desktop pages could still project
 * past the bottom edge. This module projects the real page corners under a candidate camera,
 * grows the distance until the whole quad fits inside the safe rectangle, then shifts the look
 * target so the quad is centred in the usable area.
 *
 * Pure maths only: the engine feeds world-space page corners and camera parameters, tests feed
 * synthetic quads at phone/desktop sizes.
 */

import { type Vec3, dotVec3, lengthVec3, normalizeVec3, subVec3 } from "./camera-collision";

export interface ViewportSize {
  width: number;
  height: number;
}

export interface SafeInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface ReadingFitOptions {
  /** World-space corners of the page(s) that must stay visible. */
  points: readonly Vec3[];
  /** Seated eye anchor; the camera stays on the line from the page centre toward this eye. */
  eye: Vec3;
  fovDegrees: number;
  aspect: number;
  viewport: ViewportSize;
  safe: SafeInsets;
  minDistance?: number;
  maxDistance?: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  depth: number;
}

export interface ReadingFit {
  position: Vec3;
  target: Vec3;
  yaw: number;
  pitch: number;
  distance: number;
  /** Projected bounds under the returned camera. */
  bounds: { x: number; y: number; width: number; height: number };
  /** True when every projected point landed inside the safe rectangle. */
  safe: boolean;
}

const EPSILON = 1e-6;
const UP: Vec3 = { x: 0, y: 1, z: 0 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function addScaled(value: Vec3, direction: Vec3, scale: number): Vec3 {
  return {
    x: value.x + direction.x * scale,
    y: value.y + direction.y * scale,
    z: value.z + direction.z * scale,
  };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

interface CameraBasis {
  forward: Vec3;
  right: Vec3;
  up: Vec3;
}

function basisFor(position: Vec3, target: Vec3): CameraBasis {
  const forward = normalizeVec3(subVec3(target, position));
  let right = normalizeVec3(cross(forward, UP));
  if (lengthVec3(right) < EPSILON) right = { x: 1, y: 0, z: 0 };
  const up = normalizeVec3(cross(right, forward));
  return { forward, right, up };
}

/** Projects one world point with the same pinhole camera used by the scene. */
export function projectWorldPoint(
  point: Vec3,
  position: Vec3,
  target: Vec3,
  fovDegrees: number,
  aspect: number,
  viewport: ViewportSize,
): ProjectedPoint | null {
  const basis = basisFor(position, target);
  const delta = subVec3(point, position);
  const depth = dotVec3(delta, basis.forward);
  if (depth <= EPSILON) return null;
  const tanHalf = Math.tan((fovDegrees * Math.PI) / 360);
  const xNdc = dotVec3(delta, basis.right) / (depth * tanHalf * Math.max(0.01, aspect));
  const yNdc = dotVec3(delta, basis.up) / (depth * tanHalf);
  return {
    x: viewport.width / 2 + (xNdc * viewport.width) / 2,
    y: viewport.height / 2 - (yNdc * viewport.height) / 2,
    depth,
  };
}

function centerOf(points: readonly Vec3[]): Vec3 {
  const total = points.reduce(
    (sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y, z: sum.z + point.z }),
    { x: 0, y: 0, z: 0 },
  );
  const count = Math.max(1, points.length);
  return { x: total.x / count, y: total.y / count, z: total.z / count };
}

function boundsOf(projected: readonly ProjectedPoint[]): ReadingFit["bounds"] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of projected) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Fits all page corners into the safe rectangle.
 *
 * The camera is constrained to the line through the page centre and the seated eye, so the
 * reader stays in the chair. It first increases distance until the projected quad fits, then
 * nudges the look target until the quad is centred in the usable area.
 */
export function fitReadingCamera(options: ReadingFitOptions): ReadingFit {
  const viewport = {
    width: Math.max(1, options.viewport.width),
    height: Math.max(1, options.viewport.height),
  };
  const safeWidth = Math.max(
    1,
    viewport.width - Math.max(0, options.safe.left) - Math.max(0, options.safe.right),
  );
  const safeHeight = Math.max(
    1,
    viewport.height - Math.max(0, options.safe.top) - Math.max(0, options.safe.bottom),
  );
  const safeCenter = {
    x: Math.max(0, options.safe.left) + safeWidth / 2,
    y: Math.max(0, options.safe.top) + safeHeight / 2,
  };
  const points = options.points.filter(
    (point) => Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z),
  );
  const center = points.length > 0 ? centerOf(points) : options.eye;
  let back = normalizeVec3(subVec3(options.eye, center));
  if (lengthVec3(back) < EPSILON) back = { x: 0, y: 0, z: -1 };
  const maxDistance = Math.max(0.2, options.maxDistance ?? 1.6);
  const minDistance = Math.max(0.15, Math.min(maxDistance, options.minDistance ?? 0.28));
  const tanHalf = Math.tan((options.fovDegrees * Math.PI) / 360);
  const radius = points.reduce(
    (max, point) => Math.max(max, lengthVec3(subVec3(point, center))),
    0.2,
  );
  let distance = clamp(
    radius / Math.max(0.1, tanHalf * Math.min(1, options.aspect)),
    minDistance,
    maxDistance,
  );
  let target = { ...center };
  let position = addScaled(center, back, distance);
  let projected: ProjectedPoint[] = [];
  let bounds = { x: 0, y: 0, width: 0, height: 0 };
  let safe = false;

  for (let step = 0; step < 20; step += 1) {
    position = addScaled(center, back, distance);
    projected = [];
    for (const point of points) {
      const screen = projectWorldPoint(
        point,
        position,
        target,
        options.fovDegrees,
        options.aspect,
        viewport,
      );
      if (!screen) break;
      projected.push(screen);
    }
    if (projected.length !== points.length || points.length === 0) {
      distance = Math.min(maxDistance, distance * 1.35);
      continue;
    }
    bounds = boundsOf(projected);
    const scale = Math.max(bounds.width / safeWidth, bounds.height / safeHeight);
    if (scale > 1.002 && distance < maxDistance - EPSILON) {
      distance = Math.min(maxDistance, distance * scale * 1.02);
      continue;
    }
    // 包围球只是保守初值；也要向前收紧，否则手机单页只占约 3/4 可用宽度。
    if (scale < 0.975 && distance > minDistance + EPSILON) {
      distance = Math.max(minDistance, distance * Math.max(0.65, scale / 0.985));
      continue;
    }
    const currentCenter = {
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
    };
    const dx = safeCenter.x - currentCenter.x;
    const dy = safeCenter.y - currentCenter.y;
    if (Math.abs(dx) < 0.45 && Math.abs(dy) < 0.45) {
      safe =
        bounds.x >= Math.max(0, options.safe.left) - 0.5 &&
        bounds.y >= Math.max(0, options.safe.top) - 0.5 &&
        bounds.x + bounds.width <= viewport.width - Math.max(0, options.safe.right) + 0.5 &&
        bounds.y + bounds.height <= viewport.height - Math.max(0, options.safe.bottom) + 0.5;
      break;
    }
    const basis = basisFor(position, target);
    const perPixelX = (2 * distance * tanHalf * Math.max(0.01, options.aspect)) / viewport.width;
    const perPixelY = (2 * distance * tanHalf) / viewport.height;
    // Moving the look target right/up shifts the rendered page left/down.
    target = addScaled(target, basis.right, -dx * perPixelX);
    target = addScaled(target, basis.up, dy * perPixelY);
  }

  const delta = subVec3(target, position);
  const horizontal = Math.hypot(delta.x, delta.z);
  const yaw = Math.atan2(delta.x, -delta.z);
  const pitch = Math.atan2(delta.y, horizontal);
  return {
    position,
    target,
    yaw,
    pitch,
    distance,
    bounds,
    safe,
  };
}
