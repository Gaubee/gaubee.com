/** 相机扫掠球：穿透、角落与沿墙滑动。 */
import { describe, expect, test } from "vitest";

import {
  aabbFromCenterSize,
  isSphereFree,
  resolveSphereMotion,
  sphereIntersectsAabb,
  sweepSphereAabb,
  vec3,
} from "./camera-collision";

const wall = aabbFromCenterSize(vec3(1, 0, 0), vec3(0.2, 2, 6));

describe("sweepSphereAabb", () => {
  test("正面扫掠返回最早接触与法线", () => {
    const hit = sweepSphereAabb(vec3(0, 0, 0), 0.1, vec3(2, 0, 0), wall);
    expect(hit).not.toBeNull();
    if (!hit) return;
    expect(hit.t).toBeCloseTo(0.4, 5);
    expect(hit.normal.x).toBeCloseTo(-1, 5);
    expect(hit.point.x).toBeCloseTo(0.8, 5);
  });

  test("起点已在膨胀盒内时 t=0 并给出推出法线", () => {
    const hit = sweepSphereAabb(vec3(0.95, 0, 0), 0.1, vec3(0, 0, 0), wall);
    expect(hit).not.toBeNull();
    if (!hit) return;
    expect(hit.t).toBe(0);
    expect(hit.normal.x).toBeLessThan(0);
  });

  test("未相交或远离时返回 null", () => {
    expect(sweepSphereAabb(vec3(0, 3, 0), 0.1, vec3(2, 0, 0), wall)).toBeNull();
    expect(sweepSphereAabb(vec3(0.7, 0, 0), 0.1, vec3(-1, 0, 0), wall)).toBeNull();
  });
});

describe("resolveSphereMotion", () => {
  test("斜向撞墙后沿墙滑动，不穿透", () => {
    const result = resolveSphereMotion(vec3(0, 0, 0), 0.1, vec3(2, 1, 0), [wall], 5);
    expect(result.collided).toBe(true);
    expect(result.position.x).toBeLessThanOrEqual(0.8001);
    expect(result.position.y).toBeCloseTo(1, 3);
    expect(isSphereFree(result.position, 0.1, [wall])).toBe(true);
  });

  test("角落滑动把两个面都推开", () => {
    const corner = aabbFromCenterSize(vec3(0.8, 0.8, 0), vec3(0.4, 0.4, 2));
    const result = resolveSphereMotion(vec3(0, 0, 0), 0.12, vec3(1.2, 1.2, 0), [corner], 6);
    expect(isSphereFree(result.position, 0.12, [corner])).toBe(true);
    expect(result.position.x + result.position.y).toBeGreaterThan(1.2);
  });

  test("起点穿透时先推出再继续", () => {
    const box = aabbFromCenterSize(vec3(0, 0, 0), vec3(1, 1, 1));
    const result = resolveSphereMotion(vec3(0.1, 0, 0), 0.2, vec3(0.3, 0, 0), [box], 5);
    expect(isSphereFree(result.position, 0.2, [box])).toBe(true);
    expect(result.iterations).toBeGreaterThan(0);
  });

  test("无障碍时直接到达终点", () => {
    const result = resolveSphereMotion(vec3(0, 0, 0), 0.1, vec3(0.5, 0.2, -0.3), [], 3);
    expect(result.position.x).toBeCloseTo(0.5, 5);
    expect(result.position.y).toBeCloseTo(0.2, 5);
    expect(result.position.z).toBeCloseTo(-0.3, 5);
    expect(result.collided).toBe(false);
  });

  test("接触判定包含表面", () => {
    const box = aabbFromCenterSize(vec3(0, 0, 0), vec3(1, 1, 1));
    expect(sphereIntersectsAabb(vec3(0.6, 0, 0), 0.1, box)).toBe(true);
    expect(sphereIntersectsAabb(vec3(0.61, 0, 0), 0.1, box)).toBe(false);
  });
});
