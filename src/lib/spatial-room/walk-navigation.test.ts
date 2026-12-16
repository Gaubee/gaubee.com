/** 地板点击 A* 寻路：绕障、最近可走目标、边界与不可达。 */
import { describe, expect, test } from "vitest";

import { vec3 } from "./camera-collision";
import {
  planWalkPath,
  walkPointFree,
  walkSegmentClear,
  type WalkPathOptions,
} from "./walk-navigation";

const bounds = { min: vec3(-3, 0, -3), max: vec3(3, 2.8, 3) };

function options(colliders: WalkPathOptions["colliders"], radius = 0.2): WalkPathOptions {
  return { bounds, colliders, radius, grid: 0.16 };
}

describe("planWalkPath", () => {
  test("无障碍时直接返回起终点直线", () => {
    const result = planWalkPath({ x: -2, z: 0 }, { x: 2, z: 0 }, options([]));
    expect(result.complete).toBe(true);
    expect(result.points).toEqual([
      { x: -2, z: 0 },
      { x: 2, z: 0 },
    ]);
    expect(result.target).toEqual({ x: 2, z: 0 });
  });

  test("墙挡住直线时用 A* 绕行，且平滑后每段都不穿障碍", () => {
    const wall = {
      min: vec3(-0.3, 0, -1.5),
      max: vec3(0.3, 2, 1.5),
    };
    const opts = options([wall]);
    const result = planWalkPath({ x: -2, z: 0 }, { x: 2, z: 0 }, opts);
    expect(result.complete).toBe(true);
    expect(result.points.length).toBeGreaterThan(2);
    expect(result.points[0]).toEqual({ x: -2, z: 0 });
    expect(result.points.at(-1)).toEqual({ x: 2, z: 0 });
    for (const point of result.points) {
      expect(walkPointFree(point, opts)).toBe(true);
    }
    for (let index = 1; index < result.points.length; index += 1) {
      expect(
        walkSegmentClear(result.points[index - 1]!, result.points[index]!, opts),
        `segment ${index} must stay clear`,
      ).toBe(true);
    }
    expect(result.points.some((point) => Math.abs(point.z) > 1.6)).toBe(true);
  });

  test("拐角障碍不会切角穿模", () => {
    const right = { min: vec3(0.2, 0, -1.4), max: vec3(1, 2, 1.4) };
    const top = { min: vec3(-1.4, 0, -1), max: vec3(0.2, 2, -0.2) };
    const opts = options([right, top], 0.18);
    const result = planWalkPath({ x: -1.8, z: 1.8 }, { x: 1.8, z: 1.8 }, opts);
    expect(result.complete).toBe(true);
    for (let index = 1; index < result.points.length; index += 1) {
      expect(walkSegmentClear(result.points[index - 1]!, result.points[index]!, opts)).toBe(true);
    }
  });

  test("目标落在障碍内时落到最近可走点", () => {
    const sofa = { min: vec3(0.4, 0, 0.4), max: vec3(1.8, 1, 1.8) };
    const opts = options([sofa]);
    const result = planWalkPath({ x: -1.5, z: -1.5 }, { x: 1.1, z: 1.1 }, opts);
    expect(result.complete).toBe(true);
    expect(result.target).not.toBeNull();
    expect(result.target!.x === 1.1 && result.target!.z === 1.1).toBe(false);
    expect(walkPointFree(result.target!, opts)).toBe(true);
    expect(result.points.at(-1)).toEqual(result.target);
    expect(walkPointFree(result.points.at(-1)!, opts)).toBe(true);
  });

  test("目标越界时收拢到房间可走边界", () => {
    const opts = options([]);
    const result = planWalkPath({ x: 0, z: 0 }, { x: 99, z: -99 }, opts);
    expect(result.complete).toBe(true);
    expect(result.target!.x).toBeCloseTo(2.8, 5);
    expect(result.target!.z).toBeCloseTo(-2.8, 5);
  });

  test("完全封死的路线返回 complete=false 而不是假可达", () => {
    const fullWall = { min: vec3(-0.2, 0, -10), max: vec3(0.2, 2, 10) };
    const result = planWalkPath({ x: -2, z: 0 }, { x: 2, z: 0 }, options([fullWall]));
    expect(result.complete).toBe(false);
    expect(result.points).toEqual([]);
  });

  test("起点在障碍内时从最近可走格出发", () => {
    const box = { min: vec3(-0.5, 0, -0.5), max: vec3(0.5, 1, 0.5) };
    const opts = options([box]);
    const result = planWalkPath({ x: 0, z: 0 }, { x: 2, z: 2 }, opts);
    expect(result.complete).toBe(true);
    expect(walkPointFree(result.points[0]!, opts)).toBe(true);
    expect(result.points.at(-1)).toEqual({ x: 2, z: 2 });
  });
});
