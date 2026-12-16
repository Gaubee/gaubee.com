/** 首页空间档案室能力门控与内容身份的纯函数契约。 */
import { describe, expect, test } from "vitest";

import { canEnhanceRoom, projectRoomItem, type RoomCapabilities } from "./model";

const capable: RoomCapabilities = {
  reducedMotion: false,
  forcedColors: false,
  reducedTransparency: false,
  saveData: false,
  memory: 8,
  printing: false,
};

function gate(patch: Partial<RoomCapabilities>): boolean {
  return canEnhanceRoom({ ...capable, ...patch });
}

describe("canEnhanceRoom", () => {
  test("空间能力不受视口宽度和指针类型限制", () => {
    expect(gate({})).toBe(true);
    expect(gate({ memory: 4 })).toBe(true);
    expect(gate({ memory: undefined })).toBe(true);
  });

  test("触屏、窄屏和竖屏均可进入空间", () => {
    for (const viewport of [
      { width: 390, height: 844, finePointer: false },
      { width: 744, height: 1024, finePointer: false },
      { width: 1024, height: 768, finePointer: true },
      { width: 1440, height: 900, finePointer: true },
    ]) {
      expect(gate({}), `${viewport.width}x${viewport.height}`).toBe(true);
    }
  });

  test("无障碍偏好、明确省流量或打印时降级", () => {
    expect(gate({ reducedMotion: true })).toBe(false);
    expect(gate({ forcedColors: true })).toBe(false);
    expect(gate({ reducedTransparency: true })).toBe(false);
    expect(gate({ saveData: true })).toBe(false);
    expect(gate({ printing: true })).toBe(false);
  });

  test("设备内存未知不当作低内存；明确 <4GiB 才拒绝", () => {
    expect(gate({ memory: undefined })).toBe(true);
    expect(gate({ memory: 8 })).toBe(true);
    expect(gate({ memory: 4 })).toBe(true);
    expect(gate({ memory: 3.9 })).toBe(false);
    expect(gate({ memory: 1 })).toBe(false);
    expect(gate({ memory: 0 })).toBe(false);
  });

  test("任一系统级降级偏好都不会被其它能力绕过", () => {
    expect(
      canEnhanceRoom({
        reducedMotion: true,
        forcedColors: false,
        reducedTransparency: false,
        saveData: false,
        memory: 16,
        printing: false,
      }),
    ).toBe(false);
  });
});

describe("projectRoomItem", () => {
  test("原样保留 href 身份、kind 与 CSS 像素几何", () => {
    expect(
      projectRoomItem("/pages/article/events/01492.x-archive-2024-12-19", "x-daily", {
        x: 12.5,
        y: -8,
        width: 320,
        height: 180,
      }),
    ).toEqual({
      id: "/pages/article/events/01492.x-archive-2024-12-19",
      kind: "x-daily",
      x: 12.5,
      y: -8,
      width: 320,
      height: 180,
    });
  });

  test("空 href、零或负尺寸不进入场景", () => {
    expect(projectRoomItem("", "event", { x: 0, y: 0, width: 10, height: 10 })).toBeNull();
    expect(projectRoomItem("/a", "event", { x: 0, y: 0, width: 0, height: 10 })).toBeNull();
    expect(projectRoomItem("/a", "event", { x: 0, y: 0, width: 10, height: 0 })).toBeNull();
    expect(projectRoomItem("/a", "event", { x: 0, y: 0, width: -1, height: 10 })).toBeNull();
    expect(projectRoomItem("/a", "event", { x: 0, y: 0, width: 10, height: -1 })).toBeNull();
  });

  test("任一非有限几何值都不进入场景", () => {
    const base = { x: 1, y: 2, width: 3, height: 4 };
    for (const key of ["x", "y", "width", "height"] as const) {
      for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        expect(
          projectRoomItem("/a", "event", { ...base, [key]: value }),
          `${key}=${value} 不应生成物件`,
        ).toBeNull();
      }
    }
  });

  test("视口外负坐标与亚像素尺寸均可保留", () => {
    expect(projectRoomItem("/a", "date", { x: -120, y: -40, width: 10, height: 10 })).toEqual({
      id: "/a",
      kind: "date",
      x: -120,
      y: -40,
      width: 10,
      height: 10,
    });
    expect(projectRoomItem("/a", "article", { x: 0.25, y: 0.5, width: 0.75, height: 1.5 })).toEqual(
      {
        id: "/a",
        kind: "article",
        x: 0.25,
        y: 0.5,
        width: 0.75,
        height: 1.5,
      },
    );
  });

  test("不复制 DOMRect 的额外字段，也不修改输入矩形", () => {
    const rect = { x: 1, y: 2, width: 3, height: 4, top: 2, left: 1, bottom: 6, right: 4 };
    const item = projectRoomItem("/a", "article", rect);

    expect(item).toEqual({ id: "/a", kind: "article", x: 1, y: 2, width: 3, height: 4 });
    expect(rect).toEqual({ x: 1, y: 2, width: 3, height: 4, top: 2, left: 1, bottom: 6, right: 4 });
  });
});
