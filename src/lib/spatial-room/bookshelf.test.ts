/** 层板书架排序/年月分组/槽位的纯函数契约。 */
import { describe, expect, test } from "vitest";

import {
  bookDimensions,
  layoutShelf,
  monthKeyOf,
  monthLabelOf,
  parseShelfDate,
  sortShelfEntries,
} from "./bookshelf";
import type { RoomItem } from "./types";

function item(id: string, kind: string, date: string, pages?: number): RoomItem {
  return {
    id,
    kind,
    date,
    title: id,
    summary: `${id} 摘要`,
    pages: pages ? Array.from({ length: pages }, (_, index) => `第 ${index + 1} 页`) : undefined,
  };
}

describe("sortShelfEntries", () => {
  test("日期新→旧；同日保持调用方（服务端）顺序", () => {
    const sorted = sortShelfEntries([
      item("/old", "x-daily", "2026-12-10"),
      item("/same-a", "x-daily", "2026-12-14"),
      item("/new", "article", "2026-12-14"),
      item("/same-b", "github-daily", "2026-12-14"),
      item("/mid", "weekly", "2026-12-12"),
    ]);
    expect(sorted.books.map((entry) => entry.id)).toEqual([
      "/same-a",
      "/new",
      "/same-b",
      "/mid",
      "/old",
    ]);
    expect(sorted.order).toEqual(["/same-a", "/new", "/same-b", "/mid", "/old"]);
  });

  test("缺失/非法日期排在有日期之后，并保持输入顺序", () => {
    const sorted = sortShelfEntries([
      item("/none-a", "note", ""),
      item("/dated", "note", "2026-01-02"),
      item("/invalid", "note", "not-a-date"),
      item("/none-b", "note", ""),
    ]);
    expect(sorted.books.map((entry) => entry.id)).toEqual([
      "/dated",
      "/none-a",
      "/invalid",
      "/none-b",
    ]);
  });

  test("去重 id，首条保留；date kind 单独投影为日期纸张", () => {
    const sorted = sortShelfEntries([
      item("/a", "article", "2026-12-14"),
      item("/a", "article", "2026-12-01"),
      item("/date", "date", "2026-12-14"),
    ]);
    expect(sorted.books.map((entry) => entry.id)).toEqual(["/a"]);
    expect(sorted.dates.map((entry) => entry.id)).toEqual(["/date"]);
  });
});

describe("日期分组", () => {
  test("UTC 日序与年月键", () => {
    expect(parseShelfDate("2026-12-14")).toBe(Date.UTC(2026, 11, 14));
    expect(parseShelfDate("2026-12")).toBe(Date.UTC(2026, 11, 1));
    expect(parseShelfDate("2026")).toBe(Date.UTC(2026, 0, 1));
    expect(parseShelfDate("")).toBeNull();
    expect(parseShelfDate("2026-13-01")).toBeNull();
    expect(parseShelfDate("2026-02-31")).toBeNull();
    expect(parseShelfDate("2026-02-29")).toBeNull();
    expect(parseShelfDate("2024-02-29")).toBe(Date.UTC(2024, 1, 29));
    expect(monthKeyOf("2026-12-14")).toBe("2026-12");
    expect(monthKeyOf("2026")).toBe("2026-01");
    expect(monthKeyOf("")).toBe("unknown");
    expect(monthLabelOf("2026-12")).toBe("2026 年 12 月");
    expect(monthLabelOf("unknown")).toBe("日期未标注");
  });
});

describe("bookDimensions", () => {
  test("文章比事件更高更厚，且同 id 稳定", () => {
    const article = sortShelfEntries([item("/a", "article", "2026-12-14", 30)]).books[0]!;
    const event = sortShelfEntries([item("/e", "x-daily", "2026-12-14", 3)]).books[0]!;
    const a = bookDimensions(article);
    const e = bookDimensions(event);
    expect(a.height).toBeGreaterThan(e.height);
    expect(a.thickness).toBeGreaterThan(e.thickness);
    expect(a.width).toBeCloseTo(a.height * 0.7, 5);
    expect(bookDimensions(article)).toEqual(a);
  });
});

describe("layoutShelf", () => {
  const items = [
    item("/a", "article", "2026-12-14", 24),
    item("/b", "x-daily", "2026-12-14", 2),
    item("/c", "github-daily", "2026-12-13", 1),
    item("/d", "x-daily", "2026-11-30", 2),
    item("/e", "weekly", "2026-11-02", 8),
    item("/f", "article", "2026-10-01", 30),
    item("/g", "note", "2025-12-31", 1),
  ];

  test("每本书都落位、顺序稳定、月份牌只在组首出现", () => {
    const sorted = sortShelfEntries(items);
    const shelf = layoutShelf(sorted);
    expect(shelf.slots.map((slot) => slot.id)).toEqual(sorted.books.map((entry) => entry.id));
    expect(shelf.months).toEqual(["2026-12", "2026-11", "2026-10", "2025-12"]);
    expect(shelf.plaques.map((plaque) => plaque.month)).toEqual([
      "2026-12",
      "2026-11",
      "2026-10",
      "2025-12",
    ]);
    for (const plaque of shelf.plaques) {
      expect(plaque.label).toMatch(/^\d{4} 年 \d{1,2} 月$|^日期未标注$/);
    }
  });

  test("同一层板内书籍不重叠并在内宽内", () => {
    const shelf = layoutShelf(items);
    const byTier = new Map<number, typeof shelf.slots>();
    for (const slot of shelf.slots) {
      const tier = byTier.get(slot.tier) ?? [];
      tier.push(slot);
      byTier.set(slot.tier, tier);
    }
    for (const slots of byTier.values()) {
      const sorted = [...slots].sort((a, b) => a.x - b.x);
      for (let index = 1; index < sorted.length; index += 1) {
        const previous = sorted[index - 1]!;
        const current = sorted[index]!;
        expect(current.x - current.thickness / 2).toBeGreaterThanOrEqual(
          previous.x + previous.thickness / 2 - 0.002,
        );
      }
      for (const slot of sorted) {
        expect(slot.x - slot.thickness / 2).toBeGreaterThanOrEqual(-shelf.metrics.innerWidth / 2);
        expect(slot.x + slot.thickness / 2).toBeLessThanOrEqual(shelf.metrics.innerWidth / 2);
      }
    }
  });

  test("层板数量和高度自洽，书本站在板面之上", () => {
    const shelf = layoutShelf(items);
    expect(shelf.metrics.tiers).toBeGreaterThanOrEqual(1);
    expect(shelf.metrics.boards).toHaveLength(shelf.metrics.tiers);
    for (const slot of shelf.slots) {
      const board = shelf.metrics.boards[slot.tier]!;
      expect(slot.y - slot.height / 2).toBeCloseTo(board.y, 5);
      expect(slot.y + slot.height / 2).toBeLessThan(shelf.metrics.height);
    }
    expect(shelf.metrics.depth).toBeGreaterThan(shelf.metrics.maxBookWidth);
  });

  test("空书架也返回稳定的最小几何", () => {
    const shelf = layoutShelf([]);
    expect(shelf.slots).toEqual([]);
    expect(shelf.months).toEqual([]);
    expect(shelf.metrics.tiers).toBe(1);
    expect(shelf.metrics.height).toBeGreaterThan(0);
  });
});
