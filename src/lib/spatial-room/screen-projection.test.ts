import { describe, expect, it } from "vitest";

import { screenProjection } from "./screen-projection";

describe("电脑世界屏幕投影", () => {
  it("四角完全映射而不是轴对齐包围盒", () => {
    const corners = [
      { x: 100, y: 120 },
      { x: 600, y: 140 },
      { x: 570, y: 480 },
      { x: 120, y: 450 },
    ];
    const value = screenProjection(corners, 800, 500)!;
    const m = value.slice(9, -1).split(",").map(Number);
    for (const [index, [x, y]] of [
      [0, 0],
      [800, 0],
      [800, 500],
      [0, 500],
    ].entries()) {
      const w = m[3] * x + m[7] * y + m[15];
      expect((m[0] * x + m[4] * y + m[12]) / w).toBeCloseTo(corners[index].x, 6);
      expect((m[1] * x + m[5] * y + m[13]) / w).toBeCloseTo(corners[index].y, 6);
    }
  });
  it("退化屏幕不产生无穷变换", () => {
    expect(
      screenProjection(
        Array.from({ length: 4 }, () => ({ x: 1, y: 1 })),
        800,
        500,
      ),
    ).toBeNull();
    expect(screenProjection([], 0, 500)).toBeNull();
  });
});
