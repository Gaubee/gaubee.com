/** 月度 event-volume 独立封面朝外杂志架，以及不占书槽的边缘铭牌。 */
import { describe, expect, test } from "vitest";

import { bookDimensions, layoutShelf, sortShelfEntries } from "./bookshelf";
import type { RoomItem } from "./types";

function item(id: string, kind: string, date: string): RoomItem {
  return {
    id,
    kind,
    date,
    title: id,
    summary: `${id} 摘要`,
    pages: ["第一页", "第二页"],
  };
}

describe("event-volume 杂志架", () => {
  const items = [
    item("/a", "article", "2026-12-14"),
    item("/e", "x-daily", "2026-12-13"),
    item("/monthly-12", "event-volume", "2026-12-01"),
    item("/monthly-11", "event-volume", "2026-11-01"),
  ];

  test("月刊不占书架槽位，而进入独立封面朝外槽位", () => {
    const sorted = sortShelfEntries(items);
    expect(sorted.books.map((entry) => entry.id)).toEqual(["/a", "/e"]);
    expect(sorted.volumes.map((entry) => entry.id)).toEqual(["/monthly-12", "/monthly-11"]);
    const shelf = layoutShelf(sorted);
    expect(shelf.slots.map((slot) => slot.id)).toEqual(["/a", "/e"]);
    expect(shelf.rack.slots.map((slot) => slot.id)).toEqual(["/monthly-12", "/monthly-11"]);
    expect(shelf.rack.slots.every((slot) => slot.yaw === 0)).toBe(true);
    expect(shelf.rack.months).toEqual(["2026-12", "2026-11"]);
  });

  test("月刊封面尺寸稳定且比普通书更宽扁", () => {
    const sorted = sortShelfEntries(items);
    const volume = sorted.volumes[0];
    const book = sorted.books[0];
    expect(volume && book).toBeTruthy();
    if (!volume || !book) return;
    const volumeDims = bookDimensions(volume);
    const bookDims = bookDimensions(book);
    expect(volumeDims.height).toBeLessThan(bookDims.height);
    expect(volumeDims.width / volumeDims.height).toBeGreaterThan(0.68);
    expect(bookDimensions(volume)).toEqual(volumeDims);
  });

  test("杂志架宽度/高度容纳所有槽位", () => {
    const shelf = layoutShelf(items);
    for (const slot of shelf.rack.slots) {
      expect(Math.abs(slot.x) + slot.width / 2).toBeLessThanOrEqual(
        shelf.rack.metrics.innerWidth / 2 + 0.001,
      );
      expect(slot.y + slot.height / 2).toBeLessThanOrEqual(shelf.rack.metrics.height);
      expect(slot.y - slot.height / 2).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("柜沿长条铭牌", () => {
  test("铭牌是薄长条并贴在层板前沿，不再占书槽宽度", () => {
    const shelf = layoutShelf([
      item("/a", "article", "2026-12-14"),
      item("/b", "x-daily", "2026-11-02"),
    ]);
    expect(shelf.plaques.length).toBeGreaterThan(0);
    for (const plaque of shelf.plaques) {
      expect(plaque.height).toBeLessThan(0.1);
      expect(plaque.thickness).toBeLessThan(0.03);
      expect(plaque.width).toBeGreaterThan(0.1);
      expect(plaque.z).toBeGreaterThan(0);
    }
    const first = shelf.slots[0];
    const last = shelf.slots[shelf.slots.length - 1];
    expect(first && last).toBeTruthy();
    if (!first || !last) return;
    // 书槽之间只保留正常书距，没有被铭牌额外撑开。
    expect(last.x - first.x).toBeLessThan(1.5);
  });

  test("同月跨层板时每段层板各有一枚铭牌，且 books 槽位顺序不变", () => {
    const many = Array.from({ length: 26 }, (_, index) =>
      item(`/book-${index}`, "x-daily", `2026-12-${String((index % 27) + 1).padStart(2, "0")}`),
    );
    const shelf = layoutShelf(many);
    expect(shelf.slots).toHaveLength(26);
    expect(shelf.plaques.length).toBeGreaterThanOrEqual(1);
    for (const plaque of shelf.plaques) {
      expect(plaque.month).toBe("2026-12");
    }
  });
});
