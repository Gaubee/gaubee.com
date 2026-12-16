/**
 * Collision-free book travel paths for the seaside study (2026-12-15).
 *
 * Taking a volume off the shelf, carrying it to the reading chair and returning it must never
 * cut through the bookcase, the magazine rack or the furniture. `planPath` runs an A* search
 * over a coarse 3D grid of the room, then greedily smooths the result with swept-sphere line
 * tests. `samplePath` feeds the engine's motion timeline with metre-accurate positions.
 *
 * Pure maths only: the node `server` vitest project drives it with synthetic rooms.
 */

import {
  type Aabb,
  type Vec3,
  addVec3,
  distanceVec3,
  isSphereFree,
  lengthVec3,
  normalizeVec3,
  scaleVec3,
  subVec3,
  sweepSphereAabb,
} from "./camera-collision";

export interface PathPlanOptions {
  /** Book half-thickness / safety radius. */
  radius: number;
  boxes: readonly Aabb[];
  /** Movement bounds; the path is kept inside. */
  bounds: Aabb;
  /** Grid cell size in metres. Default `max(0.16, radius * 1.6)`. */
  grid?: number;
  /** Safety cap for explored nodes. Default 30_000. */
  maxNodes?: number;
}

export interface PathPlanResult {
  /** Start, intermediate and end points. At least `[start, end]` when still connected. */
  points: Vec3[];
  /** False when no collision-free route exists inside the grid budget. */
  complete: boolean;
  visited: number;
}

export interface PathSample {
  position: Vec3;
  /** Cumulative distance at `t`; useful for motion pacing. */
  distance: number;
  /** Index of the segment containing the sample. */
  segment: number;
}

const EPSILON = 1e-6;

/** True when every segment of a polyline is clear of the boxes. */
export function isPathClear(
  points: readonly Vec3[],
  radius: number,
  boxes: readonly Aabb[],
): boolean {
  if (points.length < 2) return isSphereFree(points[0] ?? { x: 0, y: 0, z: 0 }, radius, boxes);
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]!;
    const to = points[index]!;
    if (!isSphereFree(from, radius, boxes)) return false;
    const hit = firstHit(from, radius, subVec3(to, from), boxes);
    if (hit !== null) return false;
  }
  return true;
}

function firstHit(from: Vec3, radius: number, delta: Vec3, boxes: readonly Aabb[]): number | null {
  let hit: number | null = null;
  for (const box of boxes) {
    const sweep = sweepSphereAabb(from, radius, delta, box);
    if (!sweep) continue;
    if (sweep.t < 1 - 1e-5) {
      if (hit === null || sweep.t < hit) hit = sweep.t;
    }
  }
  return hit;
}

/** Total polyline length. */
export function pathLength(points: readonly Vec3[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += distanceVec3(points[index - 1]!, points[index]!);
  }
  return total;
}

/** Samples a polyline by eased progress `t` in `[0, 1]`. */
export function samplePath(points: readonly Vec3[], t: number): PathSample | null {
  if (points.length === 0) return null;
  if (points.length === 1) return { position: { ...points[0]! }, distance: 0, segment: 0 };
  const total = pathLength(points);
  if (total < EPSILON) return { position: { ...points[0]! }, distance: 0, segment: 0 };
  const target = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * total;
  let walked = 0;
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]!;
    const to = points[index]!;
    const length = distanceVec3(from, to);
    if (walked + length >= target || index === points.length - 1) {
      const local = length < EPSILON ? 0 : (target - walked) / length;
      return {
        position: {
          x: from.x + (to.x - from.x) * local,
          y: from.y + (to.y - from.y) * local,
          z: from.z + (to.z - from.z) * local,
        },
        distance: target,
        segment: index - 1,
      };
    }
    walked += length;
  }
  return {
    position: { ...points[points.length - 1]! },
    distance: total,
    segment: points.length - 2,
  };
}

function keyOf(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pointForCell(index: Vec3, origin: Vec3, grid: number): Vec3 {
  return {
    x: origin.x + (index.x + 0.5) * grid,
    y: origin.y + (index.y + 0.5) * grid,
    z: origin.z + (index.z + 0.5) * grid,
  };
}

function cellForPoint(point: Vec3, origin: Vec3, grid: number): Vec3 {
  return {
    x: Math.floor((point.x - origin.x) / grid),
    y: Math.floor((point.y - origin.y) / grid),
    z: Math.floor((point.z - origin.z) / grid),
  };
}

function nearestFreeCell(
  point: Vec3,
  origin: Vec3,
  grid: number,
  counts: Vec3,
  startCell: Vec3,
  radius: number,
  boxes: readonly Aabb[],
): Vec3 | null {
  const maxRing = 6;
  for (let ring = 0; ring <= maxRing; ring += 1) {
    let best: Vec3 | null = null;
    let bestDistance = Infinity;
    for (let dx = -ring; dx <= ring; dx += 1) {
      for (let dy = -ring; dy <= ring; dy += 1) {
        for (let dz = -ring; dz <= ring; dz += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== ring) continue;
          const cell = {
            x: startCell.x + dx,
            y: startCell.y + dy,
            z: startCell.z + dz,
          };
          if (
            cell.x < 0 ||
            cell.y < 0 ||
            cell.z < 0 ||
            cell.x >= counts.x ||
            cell.y >= counts.y ||
            cell.z >= counts.z
          )
            continue;
          const candidate = pointForCell(cell, origin, grid);
          if (!isSphereFree(candidate, radius, boxes)) continue;
          const distance = distanceVec3(candidate, point);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = cell;
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

interface OpenNode {
  cell: Vec3;
  key: string;
  f: number;
  g: number;
}

function heuristic(a: Vec3, b: Vec3, grid: number): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) * grid;
}

const NEIGHBOURS: readonly Vec3[] = (() => {
  const values: Vec3[] = [];
  for (let x = -1; x <= 1; x += 1) {
    for (let y = -1; y <= 1; y += 1) {
      for (let z = -1; z <= 1; z += 1) {
        if (x === 0 && y === 0 && z === 0) continue;
        values.push({ x, y, z });
      }
    }
  }
  return values;
})();

/**
 * Plans a collision-free polyline.
 *
 * A direct line is used when it is already clear. Otherwise the room is sampled on a grid
 * (out-of-range and blocked cells stay closed), A* finds the cheapest route and greedy
 * line-of-sight smoothing removes grid stair-steps without ever cutting a corner.
 */
export function planPath(start: Vec3, end: Vec3, options: PathPlanOptions): PathPlanResult {
  const radius = Math.max(0, options.radius);
  const boxes = options.boxes;
  if (isPathClear([start, end], radius, boxes)) {
    return { points: [{ ...start }, { ...end }], complete: true, visited: 0 };
  }

  const grid = Math.max(0.1, options.grid ?? Math.max(0.16, radius * 1.6));
  const min = {
    x: options.bounds.min.x + radius,
    y: options.bounds.min.y + radius,
    z: options.bounds.min.z + radius,
  };
  const max = {
    x: options.bounds.max.x - radius,
    y: options.bounds.max.y - radius,
    z: options.bounds.max.z - radius,
  };
  const counts = {
    x: Math.max(1, Math.floor((max.x - min.x) / grid)),
    y: Math.max(1, Math.floor((max.y - min.y) / grid)),
    z: Math.max(1, Math.floor((max.z - min.z) / grid)),
  };
  const startCell = cellForPoint(start, min, grid);
  const endCell = cellForPoint(end, min, grid);
  const freeStart = isSphereFree(start, radius, boxes)
    ? clampCell(startCell, counts)
    : nearestFreeCell(start, min, grid, counts, startCell, radius, boxes);
  const freeEnd = isSphereFree(end, radius, boxes)
    ? clampCell(endCell, counts)
    : nearestFreeCell(end, min, grid, counts, endCell, radius, boxes);
  if (!freeStart || !freeEnd) {
    return { points: [{ ...start }, { ...end }], complete: false, visited: 0 };
  }

  const startKey = keyOf(freeStart.x, freeStart.y, freeStart.z);
  const endKey = keyOf(freeEnd.x, freeEnd.y, freeEnd.z);
  const open: OpenNode[] = [
    { cell: freeStart, key: startKey, f: heuristic(freeStart, freeEnd, grid), g: 0 },
  ];
  const bestG = new Map<string, number>([[startKey, 0]]);
  const cameFrom = new Map<string, string>();
  const cells = new Map<string, Vec3>([[startKey, freeStart]]);
  const closed = new Set<string>();
  const maxNodes = Math.max(100, options.maxNodes ?? 30_000);
  let visited = 0;
  let found = false;

  while (open.length > 0 && visited < maxNodes) {
    let bestIndex = 0;
    for (let index = 1; index < open.length; index += 1) {
      if (open[index]!.f < open[bestIndex]!.f) bestIndex = index;
    }
    const current = open.splice(bestIndex, 1)[0]!;
    if (closed.has(current.key)) continue;
    closed.add(current.key);
    visited += 1;
    if (current.key === endKey) {
      found = true;
      break;
    }

    for (const direction of NEIGHBOURS) {
      const next = {
        x: current.cell.x + direction.x,
        y: current.cell.y + direction.y,
        z: current.cell.z + direction.z,
      };
      if (
        next.x < 0 ||
        next.y < 0 ||
        next.z < 0 ||
        next.x >= counts.x ||
        next.y >= counts.y ||
        next.z >= counts.z
      )
        continue;
      const key = keyOf(next.x, next.y, next.z);
      if (closed.has(key)) continue;
      const nextPoint = pointForCell(next, min, grid);
      if (!isSphereFree(nextPoint, radius, boxes)) continue;
      const currentPoint = pointForCell(current.cell, min, grid);
      if (!isPathClear([currentPoint, nextPoint], radius, boxes)) continue;
      const step = lengthVec3({
        x: direction.x * grid,
        y: direction.y * grid,
        z: direction.z * grid,
      });
      const g = current.g + step;
      const previous = bestG.get(key);
      if (previous !== undefined && previous <= g + EPSILON) continue;
      bestG.set(key, g);
      cameFrom.set(key, current.key);
      cells.set(key, next);
      open.push({
        cell: next,
        key,
        g,
        f: g + heuristic(next, freeEnd, grid),
      });
    }
  }

  if (!found) {
    return { points: [{ ...start }, { ...end }], complete: false, visited };
  }

  const route: Vec3[] = [];
  let cursor = endKey;
  for (let guard = 0; guard < visited + 2; guard += 1) {
    const cell = cells.get(cursor);
    if (cell) route.push(pointForCell(cell, min, grid));
    if (cursor === startKey) break;
    const previous = cameFrom.get(cursor);
    if (!previous) break;
    cursor = previous;
  }
  route.reverse();
  if (route.length === 0) route.push(freeEnd);

  const points: Vec3[] = [{ ...start }];
  let anchor = start;
  let index = 0;
  while (index < route.length) {
    let furthest = index;
    for (let probe = route.length - 1; probe > index; probe -= 1) {
      if (isPathClear([anchor, route[probe]!], radius, boxes)) {
        furthest = probe;
        break;
      }
    }
    points.push(route[furthest]!);
    anchor = route[furthest]!;
    index = furthest + 1;
  }
  if (distanceVec3(anchor, end) > EPSILON) {
    if (isPathClear([anchor, end], radius, boxes)) points.push({ ...end });
    else return { points: [{ ...start }, { ...end }], complete: false, visited };
  }
  return { points, complete: true, visited };
}

function clampCell(cell: Vec3, counts: Vec3): Vec3 {
  return {
    x: clamp(cell.x, 0, counts.x - 1),
    y: clamp(cell.y, 0, counts.y - 1),
    z: clamp(cell.z, 0, counts.z - 1),
  };
}

/**
 * Builds an anti-clipping pickup path: straight out of the shelf slot first, then a planned
 * route to the reading pose. The outward step avoids neighbouring books and the shelf lip.
 */
export function planPickupPath(
  slot: Vec3,
  outward: Vec3,
  destination: Vec3,
  options: PathPlanOptions & { clearance?: number },
): PathPlanResult {
  const clearance = Math.max(0.05, options.clearance ?? 0.34);
  const direction = normalizeVec3(outward);
  const pullOut = addVec3(slot, scaleVec3(direction, clearance));
  const route = planPath(pullOut, destination, options);
  if (!route.complete) return { ...route, points: [{ ...slot }, ...route.points] };
  return {
    points: [{ ...slot }, ...route.points],
    complete: true,
    visited: route.visited,
  };
}
