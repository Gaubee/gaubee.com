/** 阅读相机安全区拟合：手机单页与桌面对开都必须全部落在可用区域内。 */
import { describe, expect, test } from "vitest";

import type { Vec3 } from "./camera-collision";
import { fitReadingCamera, projectWorldPoint, type ReadingFitOptions } from "./reading-fit";

function quad(center: Vec3, right: Vec3, up: Vec3, width: number, height: number): Vec3[] {
  const hw = width / 2;
  const hh = height / 2;
  const corner = (sx: number, sy: number): Vec3 => ({
    x: center.x + right.x * hw * sx + up.x * hh * sy,
    y: center.y + right.y * hw * sx + up.y * hh * sy,
    z: center.z + right.z * hw * sx + up.z * hh * sy,
  });
  return [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)];
}

function assertSafe(
  points: Vec3[],
  fit: ReturnType<typeof fitReadingCamera>,
  options: ReadingFitOptions,
) {
  expect(fit.safe).toBe(true);
  for (const point of points) {
    const screen = projectWorldPoint(
      point,
      fit.position,
      fit.target,
      options.fovDegrees,
      options.aspect,
      options.viewport,
    );
    expect(screen).not.toBeNull();
    if (!screen) continue;
    expect(screen.x).toBeGreaterThanOrEqual(options.safe.left - 0.5);
    expect(screen.x).toBeLessThanOrEqual(options.viewport.width - options.safe.right + 0.5);
    expect(screen.y).toBeGreaterThanOrEqual(options.safe.top - 0.5);
    expect(screen.y).toBeLessThanOrEqual(options.viewport.height - options.safe.bottom + 0.5);
  }
}

const tiltedUp = { x: 0, y: 0.95, z: -0.31 };
const right = { x: 1, y: 0, z: 0 };

describe("fitReadingCamera", () => {
  test("390x844 竖屏只拟合当前单页且四角进入安全区", () => {
    const points = quad({ x: 0, y: 1, z: 0.65 }, right, tiltedUp, 0.4, 0.56);
    const options: ReadingFitOptions = {
      points,
      eye: { x: 0, y: 1.18, z: 0 },
      fovDegrees: 82,
      aspect: 390 / 844,
      viewport: { width: 390, height: 844 },
      safe: { top: 48, bottom: 76, left: 16, right: 16 },
      minDistance: 0.28,
      maxDistance: 1.6,
    };
    const fit = fitReadingCamera(options);
    assertSafe(points, fit, options);
    expect(fit.bounds.width).toBeGreaterThanOrEqual((390 - 32) * 0.96);
    expect((36 * fit.bounds.width) / 720).toBeGreaterThanOrEqual(17);
    expect(fit.distance).toBeGreaterThan(0.3);
    expect(fit.position.z).toBeGreaterThan(-0.3);
  });

  test("1440x900 桌面拟合对开且不越过底部安全线", () => {
    const points = [
      ...quad({ x: -0.22, y: 1, z: 0.65 }, right, tiltedUp, 0.44, 0.56),
      ...quad({ x: 0.22, y: 1, z: 0.65 }, right, tiltedUp, 0.44, 0.56),
    ];
    const options: ReadingFitOptions = {
      points,
      eye: { x: 0, y: 1.18, z: 0 },
      fovDegrees: 56,
      aspect: 1440 / 900,
      viewport: { width: 1440, height: 900 },
      safe: { top: 48, bottom: 76, left: 16, right: 16 },
      minDistance: 0.3,
      maxDistance: 1.8,
    };
    const fit = fitReadingCamera(options);
    assertSafe(points, fit, options);
    expect(fit.bounds.y + fit.bounds.height).toBeLessThanOrEqual(900 - 76 + 0.5);
  });

  test("手机对开若误传两页，拟合仍保证整体可见（不会横向裁切）", () => {
    const points = [
      ...quad({ x: -0.21, y: 1, z: 0.65 }, right, tiltedUp, 0.42, 0.56),
      ...quad({ x: 0.21, y: 1, z: 0.65 }, right, tiltedUp, 0.42, 0.56),
    ];
    const options: ReadingFitOptions = {
      points,
      eye: { x: 0, y: 1.18, z: 0 },
      fovDegrees: 82,
      aspect: 390 / 844,
      viewport: { width: 390, height: 844 },
      safe: { top: 48, bottom: 76, left: 16, right: 16 },
      minDistance: 0.28,
      maxDistance: 2,
    };
    const fit = fitReadingCamera(options);
    assertSafe(points, fit, options);
  });
});
