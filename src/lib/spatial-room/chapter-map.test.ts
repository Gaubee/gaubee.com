/** 月刊章节 → 页码映射：显式页、block 区间、标题与比例回退。 */
import { describe, expect, test } from "vitest";

import { chapterAtBlock, pageForChapterTarget, resolveChapterPages } from "./chapter-map";

const chapters = [
  { id: "intro", title: "导语", startBlock: 0 },
  { id: "a", title: "第一篇", startBlock: 12 },
  { id: "b", title: "第二篇", startBlock: 30 },
];

describe("resolveChapterPages", () => {
  test("显式 startPage 优先", () => {
    const targets = resolveChapterPages([{ ...chapters[0]!, startPage: 3 }], { pageCount: 6 });
    expect(targets[0]).toMatchObject({ pageIndex: 3, source: "explicit" });
  });

  test("pageBlocks 区间映射", () => {
    const targets = resolveChapterPages(
      [
        { id: "intro", title: "导语", startBlock: 0 },
        { id: "a", title: "第一篇", startBlock: 8 },
        { id: "b", title: "第二篇", startBlock: 11 },
      ],
      {
        pageCount: 5,
        pageBlocks: [
          [0, 1],
          [2, 3, 4],
          [5, 6, 7],
          [8, 9, 10],
          [11, 12],
        ],
        pageText: [["导语"], ["第一篇"], ["第二篇"], ["附录"], ["尾页"]],
        totalBlocks: 40,
      },
    );
    expect(targets.map((entry) => entry.pageIndex)).toEqual([0, 3, 4]);
    expect(targets.every((entry) => entry.source === "blocks")).toBe(true);
  });

  test("标题匹配 compat 页文本", () => {
    const targets = resolveChapterPages(chapters, {
      pageCount: 3,
      pageText: [["封面"], ["第 一 篇", "正文"], ["第二篇"]],
      totalBlocks: 40,
    });
    expect(targets[1]?.pageIndex).toBe(1);
    expect(targets[1]?.source).toBe("title");
  });

  test("标题匹配不被空页/短行反向包含误命中", () => {
    const targets = resolveChapterPages(
      [
        { id: "empty", title: "找不到的标题", startBlock: 0 },
        { id: "short", title: "封面导语", startBlock: 10 },
        { id: "full", title: "封面导语", startBlock: 20 },
      ],
      {
        pageCount: 4,
        pageText: [[], ["封面"], ["封面导语"], ["其他"]],
        totalBlocks: 40,
      },
    );
    expect(targets[0]?.source).toBe("proportional");
    expect(targets[1]?.pageIndex).toBe(2);
    expect(targets[1]?.source).toBe("title");
    expect(targets[2]?.pageIndex).toBe(2);
  });

  test("无映射时按 block 比例回退且页码不倒退", () => {
    const targets = resolveChapterPages(chapters, {
      pageCount: 4,
      totalBlocks: 40,
    });
    expect(targets[0]?.pageIndex).toBe(0);
    expect(targets[1]?.pageIndex).toBe(1);
    expect(targets[2]?.pageIndex).toBe(3);
    const indices = targets.map((entry) => entry.pageIndex);
    expect([...indices].sort((a, b) => a - b)).toEqual(indices);
  });

  test("pageCount 为 0 时稳定返回第 0 页", () => {
    const targets = resolveChapterPages(chapters, { pageCount: 0 });
    expect(targets.every((entry) => entry.pageIndex === 0)).toBe(true);
  });
});

describe("chapterAtBlock / pageForChapterTarget", () => {
  const targets = resolveChapterPages(chapters, { pageCount: 4, totalBlocks: 40 });

  test("按 block 落入最近章节", () => {
    expect(chapterAtBlock(targets, 0)?.id).toBe("intro");
    expect(chapterAtBlock(targets, 20)?.id).toBe("a");
    expect(chapterAtBlock(targets, 99)?.id).toBe("b");
  });

  test("支持 chapterId / blockIndex / pageIndex", () => {
    expect(pageForChapterTarget(targets, { chapterId: "b" })).toBe(targets[2]?.pageIndex);
    expect(pageForChapterTarget(targets, { blockIndex: 20 })).toBe(targets[1]?.pageIndex);
    expect(pageForChapterTarget(targets, { pageIndex: 2 })).toBe(2);
  });
});
