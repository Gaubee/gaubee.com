import { describe, expect, it } from "vitest";

import { boundsFromPositions, extractFrustumPlanes, frustumIntersectsAabb } from "./frustum";
import { Matrix4, Vector3 } from "./gelatin-math";
import { PerspectiveCamera } from "./gelatin-scene";

function cameraViewProjection(
  eye: [number, number, number],
  target: [number, number, number],
  fov = 60,
  aspect = 16 / 9,
  near = 0.05,
  far = 200,
): Float32Array {
  const camera = new PerspectiveCamera(fov, aspect, near, far);
  camera.position.set(eye[0], eye[1], eye[2]);
  camera.lookAt(new Vector3(target[0], target[1], target[2]));
  camera.updateMatrixWorld(true);
  const vp = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return new Float32Array(vp.elements);
}

describe("CPU 视锥裁剪", () => {
  it("提取 6 个归一化平面并判定相机前后/两侧的 AABB", () => {
    const vp = cameraViewProjection([0, 0, 0], [0, 0, -10]);
    const planes = extractFrustumPlanes(vp);
    for (let p = 0; p < 24; p += 4) {
      expect(Math.hypot(planes[p]!, planes[p + 1]!, planes[p + 2]!)).toBeCloseTo(1, 5);
    }
    const front = {
      min: { x: -1, y: -1, z: -20 },
      max: { x: 1, y: 1, z: -18 },
    };
    const behind = {
      min: { x: -1, y: -1, z: 5 },
      max: { x: 1, y: 1, z: 7 },
    };
    const farSide = {
      min: { x: 80, y: -1, z: -20 },
      max: { x: 82, y: 1, z: -18 },
    };
    const outsideFar = {
      min: { x: -1, y: -1, z: -260 },
      max: { x: 1, y: 1, z: -250 },
    };
    expect(frustumIntersectsAabb(planes, front)).toBe(true);
    expect(frustumIntersectsAabb(planes, behind)).toBe(false);
    expect(frustumIntersectsAabb(planes, farSide)).toBe(false);
    expect(frustumIntersectsAabb(planes, outsideFar)).toBe(false);
  });

  it("margin 让相机背后的物体进入剔除集合，用于阴影安全边距", () => {
    const vp = cameraViewProjection([0, 0, 0], [0, 0, -10]);
    const planes = extractFrustumPlanes(vp);
    const behindButNear = {
      min: { x: -2, y: 0, z: 2 },
      max: { x: 2, y: 2, z: 6 },
    };
    expect(frustumIntersectsAabb(planes, behindButNear, 0)).toBe(false);
    expect(frustumIntersectsAabb(planes, behindButNear, 12)).toBe(true);
    const farBehind = {
      min: { x: -2, y: 0, z: 40 },
      max: { x: 2, y: 2, z: 44 },
    };
    expect(frustumIntersectsAabb(planes, farBehind, 12)).toBe(false);
  });

  it("boundsFromPositions 计算包围盒并处理空输入", () => {
    const box = boundsFromPositions(new Float32Array([1, 2, 3, -4, 5, 6]));
    expect(box.min).toEqual({ x: -4, y: 2, z: 3 });
    expect(box.max).toEqual({ x: 1, y: 5, z: 6 });
    expect(boundsFromPositions([])).toEqual({
      min: { x: 0, y: 0, z: 0 },
      max: { x: 0, y: 0, z: 0 },
    });
  });
});
