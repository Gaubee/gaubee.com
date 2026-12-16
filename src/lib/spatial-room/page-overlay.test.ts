import { describe, expect, it } from "vitest";

import { nativeHtmlCanvasSupport, overlayMatrix3d } from "./page-overlay";

function applyMatrix3d(transform: string, x: number, y: number): [number, number] {
  const match = /^matrix3d\(([^)]+)\)$/.exec(transform);
  expect(match).not.toBeNull();
  const m = match![1]!.split(",").map(Number);
  expect(m).toHaveLength(16);
  const nx = m[0]! * x + m[4]! * y + m[12]!;
  const ny = m[1]! * x + m[5]! * y + m[13]!;
  const w = m[3]! * x + m[7]! * y + m[15]!;
  return [nx / w, ny / w];
}

describe("page overlay", () => {
  it("maps the 720x980 page rectangle onto an affine screen quad", () => {
    const targets: Array<[number, number]> = [
      [80, 50],
      [440, 50],
      [440, 540],
      [80, 540],
    ];
    const matrix = overlayMatrix3d(720, 980, targets);
    expect(matrix).not.toBeNull();
    for (let index = 0; index < 4; index += 1) {
      const [x, y] = [
        [0, 0],
        [720, 0],
        [720, 980],
        [0, 980],
      ][index]!;
      const [px, py] = applyMatrix3d(matrix!, x!, y!);
      expect(px).toBeCloseTo(targets[index]![0], 5);
      expect(py).toBeCloseTo(targets[index]![1], 5);
    }
  });

  it("preserves a perspective quad for tilted 3D pages", () => {
    const targets: Array<[number, number]> = [
      [41.6, 174.7],
      [351.2, 157.7],
      [325.2, 568.5],
      [15.5, 585.5],
    ];
    const matrix = overlayMatrix3d(720, 980, targets);
    expect(matrix).not.toBeNull();
    const corners: Array<[number, number]> = [
      [0, 0],
      [720, 0],
      [720, 980],
      [0, 980],
    ];
    corners.forEach(([x, y], index) => {
      const [px, py] = applyMatrix3d(matrix!, x, y);
      expect(px).toBeCloseTo(targets[index]![0], 2);
      expect(py).toBeCloseTo(targets[index]![1], 2);
    });
    const mid = applyMatrix3d(matrix!, 360, 490);
    expect(Number.isFinite(mid[0])).toBe(true);
    expect(Number.isFinite(mid[1])).toBe(true);
  });

  it("returns null for degenerate or non-finite target quads", () => {
    expect(
      overlayMatrix3d(720, 980, [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ]),
    ).toBeNull();
    expect(
      overlayMatrix3d(720, 980, [
        [0, 0],
        [Number.NaN, 0],
        [720, 980],
        [0, 980],
      ]),
    ).toBeNull();
  });

  it("reports unsupported native HTML-in-canvas outside a browser", () => {
    const support = nativeHtmlCanvasSupport();
    expect(typeof support.requestPaint).toBe("boolean");
    expect(typeof support.drawElementImage).toBe("boolean");
  });
});
