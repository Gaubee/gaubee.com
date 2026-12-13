/**
 * 正交意图：
 * 1. 原始需求（2026-07-21）：TOC 必须在长文中定位到真实标题。
 * 2. 锁定 Markdown 渲染和 TOC 共用的 GFM 标题 ID 契约。
 * 3. 原始需求（2026-12-08 复核 P2）：正文 h1 已降级为 h2，目录必须把源 h1 也收进来，
 *    否则「整篇只有 `#` 标题」的文章（如 0002）目录会是空的。
 */
import { describe, expect, it } from "vitest";

import { extractMarkdownHeadings } from "./headings";

describe("extractMarkdownHeadings", () => {
  it("使用 GFM 规则处理中文与重复标题；h1 归一为 h2", () => {
    const headings = extractMarkdownHeadings(
      "# 标题\n\n## 第一节\n\n### 细节 *with emphasis*\n\n## 第一节",
    );

    expect(headings).toEqual([
      // 源 h1 在正文里被降为 h2，目录层级同步归一
      { level: 2, text: "标题", id: "标题" },
      { level: 2, text: "第一节", id: "第一节" },
      { level: 3, text: "细节 with emphasis", id: "细节-with-emphasis" },
      { level: 2, text: "第一节", id: "第一节-1" },
    ]);
  });

  it("只有 h1 的文章也有非空目录（0002 场景）", () => {
    const headings = extractMarkdownHeadings("# 雅安地震\n\n正文段落。\n\n# 视频\n\n更多正文。\n");
    expect(headings.length).toBe(2);
    expect(headings.every((heading) => heading.level === 2)).toBe(true);
    expect(headings.map((heading) => heading.id)).toEqual(["雅安地震", "视频"]);
  });

  it("h4+ 不进目录（保持目录长度可控）", () => {
    const headings = extractMarkdownHeadings("# 一\n\n## 二\n\n### 三\n\n#### 四\n");
    expect(headings.map((heading) => heading.level)).toEqual([2, 2, 3]);
  });
});
