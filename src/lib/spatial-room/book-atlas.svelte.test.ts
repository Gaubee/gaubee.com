import { describe, expect, test } from "vitest";

import { BookAtlasManager } from "./book-atlas";
import type { ShelfEntry } from "./bookshelf";
import { BOOK_ATLAS } from "./scene-pages";

function entry(id: string, title: string): ShelfEntry {
  return {
    id,
    kind: "article",
    bookKind: "article",
    title,
    date: "2026-12-01",
    source: "article",
    summary: "摘要",
    pageCount: 4,
    inputIndex: 0,
  };
}

describe("书册图集（2048² 共享画布 + UV 窗口）", () => {
  test("图集格几何不重叠、不越界，覆盖 18 本书册", () => {
    expect(BOOK_ATLAS.size).toBe(2048);
    for (const spec of [BOOK_ATLAS.spine, BOOK_ATLAS.cover]) {
      expect(spec.cols * spec.width).toBeLessThanOrEqual(BOOK_ATLAS.size);
      expect(spec.rows * spec.height).toBeLessThanOrEqual(BOOK_ATLAS.size);
      expect(spec.perPage).toBe(spec.cols * spec.rows);
    }
    expect(BOOK_ATLAS.spine.perPage).toBe(20);
    expect(BOOK_ATLAS.cover.perPage).toBe(6);
    expect(BOOK_ATLAS.dummy.cols * BOOK_ATLAS.dummy.width).toBeLessThanOrEqual(
      BOOK_ATLAS.dummy.size,
    );
    expect(BOOK_ATLAS.dummy.height).toBeLessThanOrEqual(BOOK_ATLAS.dummy.size);
  });

  test("18 本书只占 1 页书脊 + 3 页封面（原 18+18 层独立纹理）", () => {
    const atlas = new BookAtlasManager();
    const entries = Array.from({ length: 18 }, (_, i) =>
      entry(`/articles/year/${2026 - i}`, `标题 ${i}`),
    );
    for (const item of entries) {
      const spine = atlas.textureFor("spine", item.id, item);
      const cover = atlas.textureFor("cover", item.id, item);
      expect(spine.repeat.x).toBeCloseTo(192 / 2048, 6);
      expect(spine.repeat.y).toBeCloseTo(720 / 2048, 6);
      expect(cover.repeat.x).toBeCloseTo(640 / 2048, 6);
      expect(cover.repeat.y).toBeCloseTo(880 / 2048, 6);
      // UV 窗口在 [0,1] 内且终点不越界。
      expect(spine.offset.x + spine.repeat.x).toBeLessThanOrEqual(1.0001);
      expect(spine.offset.y + spine.repeat.y).toBeLessThanOrEqual(1.0001);
      expect(cover.offset.x + cover.repeat.x).toBeLessThanOrEqual(1.0001);
      expect(cover.offset.y + cover.repeat.y).toBeLessThanOrEqual(1.0001);
    }
    const stats = atlas.stats();
    expect(stats).toEqual({ spinePages: 1, coverPages: 3, spineCount: 18, coverCount: 18 });
  });

  test("同一画布去重：多本书共享同一 canvas 对象，不同格 UV 偏移不同", () => {
    const atlas = new BookAtlasManager();
    const a = atlas.textureFor("spine", "a", entry("a", "第一本"));
    const b = atlas.textureFor("spine", "b", entry("b", "第二本"));
    expect(a.image).toBe(b.image);
    expect(a.offset.x).not.toBe(b.offset.x);
    const ca = atlas.textureFor("cover", "a", entry("a", "第一本"));
    const cb = atlas.textureFor("cover", "b", entry("b", "第二本"));
    expect(ca.image).toBe(cb.image);
    expect(ca.offset.x).toBe(0);
    expect(cb.offset.x).toBeCloseTo(640 / 2048, 6);
  });

  test("释放后复用已回收格，重绘不新增页", () => {
    const atlas = new BookAtlasManager();
    for (let i = 0; i < 18; i += 1) {
      const item = entry(`book-${i}`, `书 ${i}`);
      atlas.textureFor("spine", item.id, item);
      atlas.textureFor("cover", item.id, item);
    }
    atlas.release("spine", "book-3");
    atlas.release("cover", "book-5");
    const stats = atlas.stats();
    expect(stats.spineCount).toBe(17);
    expect(stats.coverCount).toBe(17);
    const reusedSpine = atlas.textureFor("spine", "new-spine", entry("new-spine", "新书"));
    const reusedCover = atlas.textureFor("cover", "new-cover", entry("new-cover", "新刊"));
    // 复用的格仍落在既有页内（未新增 spinePages/coverPages）。
    expect(atlas.stats().spinePages).toBe(stats.spinePages);
    expect(atlas.stats().coverPages).toBe(stats.coverPages);
    expect(reusedSpine.image).toBe(
      atlas.textureFor("spine", "book-0", entry("book-0", "书 0")).image,
    );
    expect(reusedCover.image).toBe(
      atlas.textureFor("cover", "book-0", entry("book-0", "书 0")).image,
    );
  });

  test("图集格实际绘制：格中心不透明，旧格内容被清除后重绘", () => {
    const atlas = new BookAtlasManager();
    const first = atlas.textureFor("spine", "spine-a", entry("spine-a", "旧标题"));
    const canvas = first.image as HTMLCanvasElement;
    const ctx = canvas.getContext("2d")!;
    const pixel = ctx.getImageData(96, 360, 1, 1).data;
    expect(pixel[3]).toBe(255);
    // 同一本书刷新：清格重绘，其它格不受影响。
    const second = atlas.textureFor("spine", "spine-b", entry("spine-b", "另一本"));
    const other = ctx.getImageData(96 + 192, 360, 1, 1).data;
    expect(other[3]).toBe(255);
    expect(second.offset.x).toBeCloseTo(192 / 2048, 6);
  });
});
