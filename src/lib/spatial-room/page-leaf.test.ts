import { describe, expect, test } from "vitest";

import {
  LEAF_MAX_BEND,
  leafBendRadians,
  leafCurveAt,
  leafCurvePoints,
  leafPivotAngle,
  leafTurnFaces,
  pageTurnEase,
  tapDirectionForFraction,
  tapDirectionForSide,
} from "./page-leaf";

describe("leaf turn faces", () => {
  test("forward: upright right page is front, target left page is back", () => {
    expect(leafTurnFaces(0, 2, 1)).toEqual({
      backgroundLeft: 0,
      backgroundRight: 3,
      leafFront: 1,
      leafBack: 2,
    });
  });

  test("reverse: target right page is front, current left page is back", () => {
    expect(leafTurnFaces(2, 0, -1)).toEqual({
      backgroundLeft: 0,
      backgroundRight: 3,
      leafFront: 1,
      leafBack: 2,
    });
  });

  test("portrait spread crossing keeps the same physical mapping", () => {
    expect(leafTurnFaces(4, 2, -1)).toEqual({
      backgroundLeft: 2,
      backgroundRight: 5,
      leafFront: 3,
      leafBack: 4,
    });
  });
});

describe("leaf turn math", () => {
  test("ease has exact endpoints and is monotonic", () => {
    expect(pageTurnEase(0)).toBe(0);
    expect(pageTurnEase(1)).toBe(1);
    let previous = -1;
    for (let index = 0; index <= 100; index += 1) {
      const value = pageTurnEase(index / 100);
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
  });

  test("forward and reverse pivot angles are mirrored", () => {
    expect(leafPivotAngle(0, 1)).toBeCloseTo(0, 8);
    expect(leafPivotAngle(1, 1)).toBeCloseTo(-Math.PI, 8);
    expect(leafPivotAngle(0, -1)).toBeCloseTo(-Math.PI, 8);
    expect(leafPivotAngle(1, -1)).toBeCloseTo(0, 8);
    for (const t of [0.2, 0.5, 0.8]) {
      expect(leafPivotAngle(t, 1) + leafPivotAngle(t, -1)).toBeCloseTo(-Math.PI, 8);
    }
  });

  test("bend is flat at endpoints and mirrored by direction", () => {
    expect(leafBendRadians(0, 1)).toBe(0);
    expect(leafBendRadians(1, 1)).toBe(0);
    expect(leafBendRadians(0, -1)).toBe(0);
    expect(leafBendRadians(1, -1)).toBe(0);
    for (const t of [0.15, 0.4, 0.7, 0.9]) {
      const forward = leafBendRadians(t, 1);
      expect(forward).toBeGreaterThan(0);
      expect(forward).toBeLessThanOrEqual(LEAF_MAX_BEND + 1e-9);
      expect(leafBendRadians(t, -1)).toBeCloseTo(-forward, 8);
    }
  });

  test("curve preserves arc length and stays flat when bend is zero", () => {
    const width = 0.21;
    const flat = leafCurvePoints(24, width, 0);
    expect(flat[flat.length - 1]?.x).toBeCloseTo(width, 6);
    expect(flat[flat.length - 1]?.z).toBeCloseTo(0, 6);

    for (const bend of [0.25, 0.62, -0.5]) {
      const points = leafCurvePoints(24, width, bend);
      let length = 0;
      for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1]!;
        const b = points[index]!;
        length += Math.hypot(b.x - a.x, b.z - a.z);
      }
      expect(length).toBeCloseTo(width, 4);
      const end = points[points.length - 1]!;
      expect(Math.sign(end.z)).toBe(Math.sign(bend));
      expect(end.x).toBeLessThan(width);
      expect(leafCurveAt(1, width, bend, 48).x).toBeCloseTo(end.x, 2);
    }
  });
});

describe("inline tap zones", () => {
  test("left half is previous, right half is next", () => {
    expect(tapDirectionForFraction(0.1)).toBe(-1);
    expect(tapDirectionForFraction(0.49)).toBe(-1);
    expect(tapDirectionForFraction(0.5)).toBe(1);
    expect(tapDirectionForFraction(0.9)).toBe(1);
  });

  test("spread pages follow inline-start/inline-end", () => {
    expect(tapDirectionForSide("left")).toBe(-1);
    expect(tapDirectionForSide("right")).toBe(1);
  });
});
