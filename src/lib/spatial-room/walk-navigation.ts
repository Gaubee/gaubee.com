/**
 * 地板点击 A* 寻路（2026-12-16）。
 *
 * 只处理 X/Z 平面上的可行走区域：把家具碰撞盒按角色半径外扩为障碍，在房间边界内
 * 栅格化后用 8 邻域 A*（octile 启发）搜索，再以 2D 线段通视做贪心路径平滑。
 * 纯逻辑，不依赖 Three/DOM，可在 node 单测里验证绕障、贴边与不可达。
 */

import type { Aabb } from "./camera-collision";

export interface WalkPoint {
  x: number;
  z: number;
}

export interface WalkPathOptions {
  bounds: Aabb;
  colliders: readonly Aabb[];
  /** Character/camera clearance radius in metres. */
  radius: number;
  /** Grid cell size; default `max(0.12, radius * 0.62)`. */
  grid?: number;
  maxNodes?: number;
}

export interface WalkPathResult {
  /** Planned polyline from start to the actual walkable end point. */
  points: WalkPoint[];
  complete: boolean;
  visited: number;
  /** The nearest walkable point to the requested goal. */
  target: WalkPoint | null;
}

const EPSILON = 1e-6;
const SQRT2 = Math.SQRT2;

interface WalkSpace {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  obstacles: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function buildSpace(options: WalkPathOptions): WalkSpace {
  const radius = Math.max(0, options.radius);
  const minX = options.bounds.min.x + radius;
  const maxX = options.bounds.max.x - radius;
  const minZ = options.bounds.min.z + radius;
  const maxZ = options.bounds.max.z - radius;
  const obstacles = options.colliders.map((box) => ({
    minX: box.min.x - radius,
    maxX: box.max.x + radius,
    minZ: box.min.z - radius,
    maxZ: box.max.z + radius,
  }));
  return {
    minX: Math.min(minX, maxX),
    maxX: Math.max(minX, maxX),
    minZ: Math.min(minZ, maxZ),
    maxZ: Math.max(minZ, maxZ),
    obstacles,
  };
}

function pointFreeInSpace(point: WalkPoint, space: WalkSpace): boolean {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return false;
  if (
    point.x < space.minX - EPSILON ||
    point.x > space.maxX + EPSILON ||
    point.z < space.minZ - EPSILON ||
    point.z > space.maxZ + EPSILON
  ) {
    return false;
  }
  for (const obstacle of space.obstacles) {
    if (
      point.x > obstacle.minX + EPSILON &&
      point.x < obstacle.maxX - EPSILON &&
      point.z > obstacle.minZ + EPSILON &&
      point.z < obstacle.maxZ - EPSILON
    ) {
      return false;
    }
  }
  return true;
}

export function walkPointFree(point: WalkPoint, options: WalkPathOptions): boolean {
  return pointFreeInSpace(point, buildSpace(options));
}

function segmentHitsRect(
  from: WalkPoint,
  to: WalkPoint,
  rect: { minX: number; maxX: number; minZ: number; maxZ: number },
): boolean {
  // Liang–Barsky against the interior of an expanded obstacle.
  const minX = rect.minX + EPSILON;
  const maxX = rect.maxX - EPSILON;
  const minZ = rect.minZ + EPSILON;
  const maxZ = rect.maxZ - EPSILON;
  if (minX >= maxX || minZ >= maxZ) return false;
  let tMin = 0;
  let tMax = 1;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < EPSILON) return q >= -EPSILON;
    const r = q / p;
    if (p < 0) {
      if (r > tMax) return false;
      if (r > tMin) tMin = r;
    } else {
      if (r < tMin) return false;
      if (r < tMax) tMax = r;
    }
    return true;
  };
  if (!clip(-dx, from.x - minX)) return false;
  if (!clip(dx, maxX - from.x)) return false;
  if (!clip(-dz, from.z - minZ)) return false;
  if (!clip(dz, maxZ - from.z)) return false;
  return tMin <= tMax + EPSILON;
}

function segmentClearInSpace(from: WalkPoint, to: WalkPoint, space: WalkSpace): boolean {
  if (!pointFreeInSpace(from, space) || !pointFreeInSpace(to, space)) return false;
  for (const obstacle of space.obstacles) {
    if (segmentHitsRect(from, to, obstacle)) return false;
  }
  return true;
}

export function walkSegmentClear(
  from: WalkPoint,
  to: WalkPoint,
  options: WalkPathOptions,
): boolean {
  return segmentClearInSpace(from, to, buildSpace(options));
}

function nearestFreePoint(
  point: WalkPoint,
  space: WalkSpace,
  grid: number,
  options: WalkPathOptions,
  maxRing = 14,
): WalkPoint | null {
  const clamped = {
    x: clamp(point.x, space.minX, space.maxX),
    z: clamp(point.z, space.minZ, space.maxZ),
  };
  if (pointFreeInSpace(clamped, space)) return clamped;
  const cellX = Math.floor((clamped.x - space.minX) / grid);
  const cellZ = Math.floor((clamped.z - space.minZ) / grid);
  for (let ring = 1; ring <= maxRing; ring += 1) {
    let best: WalkPoint | null = null;
    let bestDistance = Infinity;
    for (let dz = -ring; dz <= ring; dz += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
        const center = {
          x: space.minX + (cellX + dx + 0.5) * grid,
          z: space.minZ + (cellZ + dz + 0.5) * grid,
        };
        if (!pointFreeInSpace(center, space)) continue;
        const distance = Math.hypot(center.x - clamped.x, center.z - clamped.z);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = center;
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/**
 * A* path over the walkable floor. `start`/`target` are exact when walkable; otherwise the
 * nearest free grid point is used. The returned polyline is always clear of obstacles.
 */
export function planWalkPath(
  startInput: WalkPoint,
  goalInput: WalkPoint,
  options: WalkPathOptions,
): WalkPathResult {
  const space = buildSpace(options);
  const grid = Math.max(0.08, options.grid ?? Math.max(0.12, options.radius * 0.62));
  const start = {
    x: clamp(startInput.x, space.minX, space.maxX),
    z: clamp(startInput.z, space.minZ, space.maxZ),
  };
  const goal = {
    x: clamp(goalInput.x, space.minX, space.maxX),
    z: clamp(goalInput.z, space.minZ, space.maxZ),
  };
  const freeStart = pointFreeInSpace(start, space)
    ? start
    : nearestFreePoint(start, space, grid, options);
  const freeGoal = pointFreeInSpace(goal, space)
    ? goal
    : nearestFreePoint(goal, space, grid, options);
  if (!freeStart || !freeGoal) {
    return { points: [], complete: false, visited: 0, target: null };
  }
  if (Math.hypot(freeStart.x - freeGoal.x, freeStart.z - freeGoal.z) < 0.02) {
    return { points: [{ ...freeStart }], complete: true, visited: 0, target: { ...freeGoal } };
  }
  if (segmentClearInSpace(freeStart, freeGoal, space)) {
    return {
      points: [{ ...freeStart }, { ...freeGoal }],
      complete: true,
      visited: 0,
      target: { ...freeGoal },
    };
  }

  const countsX = Math.max(1, Math.floor((space.maxX - space.minX) / grid));
  const countsZ = Math.max(1, Math.floor((space.maxZ - space.minZ) / grid));
  const size = countsX * countsZ;
  const centerOf = (index: number): WalkPoint => ({
    x: space.minX + ((index % countsX) + 0.5) * grid,
    z: space.minZ + (Math.floor(index / countsX) + 0.5) * grid,
  });
  const free = new Uint8Array(size);
  for (let iz = 0; iz < countsZ; iz += 1) {
    for (let ix = 0; ix < countsX; ix += 1) {
      const index = iz * countsX + ix;
      const point = centerOf(index);
      if (pointFreeInSpace(point, space)) free[index] = 1;
    }
  }
  const nearestCell = (point: WalkPoint): number | null => {
    const cx = clamp(Math.floor((point.x - space.minX) / grid), 0, countsX - 1);
    const cz = clamp(Math.floor((point.z - space.minZ) / grid), 0, countsZ - 1);
    const center = cz * countsX + cx;
    if (free[center]) return center;
    for (let ring = 1; ring <= 10; ring += 1) {
      let best: number | null = null;
      let bestDistance = Infinity;
      for (let dz = -ring; dz <= ring; dz += 1) {
        for (let dx = -ring; dx <= ring; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const x = cx + dx;
          const z = cz + dz;
          if (x < 0 || z < 0 || x >= countsX || z >= countsZ) continue;
          const index = z * countsX + x;
          if (!free[index]) continue;
          const candidate = centerOf(index);
          const distance = Math.hypot(candidate.x - point.x, candidate.z - point.z);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = index;
          }
        }
      }
      if (best !== null) return best;
    }
    return null;
  };

  const startCell = nearestCell(freeStart);
  const goalCell = nearestCell(freeGoal);
  if (startCell === null || goalCell === null) {
    return { points: [], complete: false, visited: 0, target: null };
  }

  const goalX = goalCell % countsX;
  const goalZ = Math.floor(goalCell / countsX);
  const heuristic = (index: number): number => {
    const dx = Math.abs((index % countsX) - goalX);
    const dz = Math.abs(Math.floor(index / countsX) - goalZ);
    return dx + dz + (SQRT2 - 2) * Math.min(dx, dz);
  };
  const gScore = new Float64Array(size).fill(Infinity);
  const cameFrom = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);
  const heap: Array<{ node: number; f: number }> = [];
  const push = (entry: { node: number; f: number }): void => {
    heap.push(entry);
    let index = heap.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (heap[parent]!.f <= entry.f) break;
      heap[index] = heap[parent]!;
      index = parent;
    }
    heap[index] = entry;
  };
  const pop = (): { node: number; f: number } | undefined => {
    if (heap.length === 0) return undefined;
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length === 0) return top;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      if (left >= heap.length) break;
      const right = left + 1;
      const child = right < heap.length && heap[right]!.f < heap[left]!.f ? right : left;
      if (heap[child]!.f >= last.f) break;
      heap[index] = heap[child]!;
      index = child;
    }
    heap[index] = last;
    return top;
  };
  gScore[startCell] = 0;
  push({ node: startCell, f: heuristic(startCell) });
  const maxNodes = Math.max(100, options.maxNodes ?? 12_000);
  let visited = 0;
  let found = false;
  const neighbors: Array<[number, number, number]> = [];
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dz === 0) continue;
      neighbors.push([dx, dz, dx !== 0 && dz !== 0 ? SQRT2 : 1]);
    }
  }
  while (heap.length > 0 && visited < maxNodes) {
    const current = pop()!;
    if (closed[current.node]) continue;
    closed[current.node] = 1;
    visited += 1;
    if (current.node === goalCell) {
      found = true;
      break;
    }
    const cx = current.node % countsX;
    const cz = Math.floor(current.node / countsX);
    for (const [dx, dz, cost] of neighbors) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= countsX || nz >= countsZ) continue;
      const next = nz * countsX + nx;
      if (!free[next] || closed[next]) continue;
      if (dx !== 0 && dz !== 0) {
        // 禁止穿角：两个正交邻格都必须可走。
        if (!free[cz * countsX + nx] || !free[nz * countsX + cx]) continue;
      }
      const currentPoint = centerOf(current.node);
      const nextPoint = centerOf(next);
      if (!segmentClearInSpace(currentPoint, nextPoint, space)) continue;
      const tentative = gScore[current.node]! + cost * grid;
      if (tentative + EPSILON >= gScore[next]!) continue;
      gScore[next] = tentative;
      cameFrom[next] = current.node;
      push({ node: next, f: tentative + heuristic(next) });
    }
  }
  if (!found) {
    return { points: [], complete: false, visited, target: null };
  }

  const route: WalkPoint[] = [];
  let cursor = goalCell;
  for (let guard = 0; guard < visited + 2; guard += 1) {
    const cell = centerOf(cursor);
    route.push(cell);
    if (cursor === startCell) break;
    const previous = cameFrom[cursor]!;
    if (previous < 0) break;
    cursor = previous;
  }
  route.reverse();
  const routeWithExact: WalkPoint[] = [{ ...freeStart }, ...route];
  let resolvedGoal = freeGoal;
  const routeTail = routeWithExact[routeWithExact.length - 1]!;
  if (Math.hypot(routeTail.x - freeGoal.x, routeTail.z - freeGoal.z) > 0.02) {
    if (segmentClearInSpace(routeTail, freeGoal, space)) {
      routeWithExact.push({ ...freeGoal });
    } else {
      resolvedGoal = routeTail;
    }
  }

  // Greedy line-of-sight smoothing over the A* cells.
  const points: WalkPoint[] = [];
  let anchor = routeWithExact[0]!;
  points.push(anchor);
  let index = 1;
  while (index < routeWithExact.length) {
    let furthest = index;
    for (let probe = routeWithExact.length - 1; probe > index; probe -= 1) {
      if (segmentClearInSpace(anchor, routeWithExact[probe]!, space)) {
        furthest = probe;
        break;
      }
    }
    anchor = routeWithExact[furthest]!;
    if (
      Math.hypot(anchor.x - points[points.length - 1]!.x, anchor.z - points[points.length - 1]!.z) >
      EPSILON
    ) {
      points.push(anchor);
    }
    index = furthest + 1;
  }
  return {
    points: points.map((point) => ({ x: point.x, z: point.z })),
    complete: points.length > 0,
    visited,
    target: { ...resolvedGoal },
  };
}
