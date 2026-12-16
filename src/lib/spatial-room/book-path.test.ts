/** 取阅/归位路径：直线、绕墙、角落与采样。 */
import { describe, expect, test } from "vitest";

import { isPathClear, pathLength, planPath, planPickupPath, samplePath } from "./book-path";
import { aabbFromCenterSize, vec3 } from "./camera-collision";

const bounds = {
  min: vec3(-2.5, -0.2, -2.5),
  max: vec3(2.5, 1.8, 2.5),
};

describe("planPath", () => {
  test("无遮挡时输出两点直线", () => {
    const result = planPath(vec3(-1.5, 0.8, 0), vec3(1.5, 0.8, 0), {
      radius: 0.1,
      boxes: [],
      bounds,
    });
    expect(result.complete).toBe(true);
    expect(result.points).toHaveLength(2);
    expect(pathLength(result.points)).toBeCloseTo(3, 4);
  });

  test("墙挡住直线时绕行且每段都无穿透", () => {
    const wall = aabbFromCenterSize(vec3(0, 0.8, 0), vec3(0.4, 1.8, 3.6));
    const result = planPath(vec3(-1.6, 0.8, 0), vec3(1.6, 0.8, 0), {
      radius: 0.09,
      boxes: [wall],
      bounds,
      grid: 0.22,
    });
    expect(result.complete).toBe(true);
    expect(result.points.length).toBeGreaterThan(2);
    expect(isPathClear(result.points, 0.09, [wall])).toBe(true);
    for (const point of result.points) {
      expect(Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)).toBe(
        true,
      );
    }
  });

  test("角落障碍仍能找到无穿透路线", () => {
    const cornerX = aabbFromCenterSize(vec3(0.3, 0.8, 0.1), vec3(0.5, 1.8, 0.9));
    const cornerZ = aabbFromCenterSize(vec3(-0.1, 0.8, 0.9), vec3(1.0, 1.8, 0.4));
    const result = planPath(vec3(-1.4, 0.8, -1.2), vec3(1.4, 0.8, 1.4), {
      radius: 0.08,
      boxes: [cornerX, cornerZ],
      bounds,
      grid: 0.18,
    });
    expect(result.complete).toBe(true);
    expect(isPathClear(result.points, 0.08, [cornerX, cornerZ])).toBe(true);
  });

  test("终点被实体包围时明确失败而非假装可达", () => {
    const cage = aabbFromCenterSize(vec3(1.4, 0.8, 0), vec3(1.2, 1.8, 1.2));
    const result = planPath(vec3(-1.4, 0.8, 0), vec3(1.4, 0.8, 0), {
      radius: 0.1,
      boxes: [cage],
      bounds,
      grid: 0.2,
      maxNodes: 4000,
    });
    expect(result.complete).toBe(false);
  });
});

describe("planPickupPath", () => {
  test("先沿外向法线抽出一段再规划，起点仍是书槽", () => {
    const result = planPickupPath(vec3(0, 1, -1), vec3(0, 0, 1), vec3(0, 1, 1), {
      radius: 0.08,
      boxes: [],
      bounds,
      clearance: 0.4,
    });
    expect(result.complete).toBe(true);
    expect(result.points[0]).toEqual({ x: 0, y: 1, z: -1 });
    expect(result.points[1]).toEqual({ x: 0, y: 1, z: -0.6 });
    expect(result.points[result.points.length - 1]).toEqual({ x: 0, y: 1, z: 1 });
  });
});

describe("samplePath", () => {
  test("端点精确、累计距离单调", () => {
    const points = [vec3(0, 0, 0), vec3(1, 0, 0), vec3(1, 0, 1)];
    const start = samplePath(points, 0);
    const middle = samplePath(points, 0.5);
    const end = samplePath(points, 1);
    expect(start?.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(middle?.position.x).toBeCloseTo(1, 5);
    expect(middle?.position.z).toBeCloseTo(0, 5);
    expect(end?.position).toEqual({ x: 1, y: 0, z: 1 });
    expect(pathLength(points)).toBeCloseTo(2, 5);
    expect((middle?.distance ?? 0) > (start?.distance ?? 0)).toBe(true);
    expect((end?.distance ?? 0) > (middle?.distance ?? 0)).toBe(true);
  });

  test("空路径返回 null", () => {
    expect(samplePath([], 0.5)).toBeNull();
  });
});
