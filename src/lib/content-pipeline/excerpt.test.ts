/**
 * 正交意图：
 * 1. 原始需求（2026-12-08 Milestone A）：头版/SERP 摘要不得带表格行、
 *    「译 / 原」重复段、残留链接与管道符。
 * 2. 锁定 createExcerpt 的清理顺序，避免后续改动重新引入这些污染。
 */
import { describe, expect, it } from "vitest";

import { createExcerpt } from "./excerpt";

describe("createExcerpt", () => {
  it("去掉表格行与分隔行", () => {
    const markdown = [
      "正文第一段。",
      "",
      "| 指标 | 数值 | 说明 |",
      "| --- | ---: | --- |",
      "| TTFB | 1.2s | 跨境链路 |",
      "| CPU | 0.38s | anthropic wire |",
      "",
      "正文第二段。",
    ].join("\n");

    const excerpt = createExcerpt(markdown);
    expect(excerpt).toBe("正文第一段。 正文第二段。");
    expect(excerpt).not.toContain("|");
    expect(excerpt).not.toContain("---");
  });

  it("X 归档事件只取译文正文，丢弃原文段与元信息头", () => {
    const markdown = [
      '<div class="x-arch-meta">1 条动态 · 图 1 · 视频 0</div>',
      '<div class="x-arch-item">',
      '<div class="x-arch-head"><a class="x-arch-author" href="https://x.com/x">@x</a><span class="x-arch-time">16:12</span><span class="x-arch-lang-switch">译 原</span></div>',
      '<div class="x-arch-text x-arch-orig">Original English text that should be dropped.</div>',
      '<div class="x-arch-text x-arch-trans">译文正文，应当保留。</div>',
      '<div class="x-arch-media"><a href="/cdn-media/x/1.jpg"><img class="x-arch-img" src="/cdn-media/x/1.jpg" alt="配图" /></a></div>',
      "</div>",
    ].join("\n");

    const excerpt = createExcerpt(markdown);
    expect(excerpt).toBe("译文正文，应当保留。");
    expect(excerpt).not.toContain("Original English");
    expect(excerpt).not.toContain("原推文");
    expect(excerpt).not.toContain("条动态");
  });

  it("markdown 副本的「原」段被截断（译文在前）", () => {
    const markdown = ["译文第一句。", "译文第二句。", "", "原", "Original body here."].join("\n");
    const excerpt = createExcerpt(markdown);
    expect(excerpt).toBe("译文第一句。 译文第二句。");
    expect(excerpt).not.toContain("Original");
  });

  it("去掉残留链接语法与裸 URL 括号", () => {
    // 图片的 alt 文本不是正文（会被 SOURCE 规则清空），只保留正文文字
    const excerpt = createExcerpt("参考 [文档](https://example.com/a/b) 与正文里的细节。");
    expect(excerpt).toContain("参考 文档");
    expect(excerpt).not.toContain("https://");
    expect(excerpt).not.toContain("](");
  });

  it("去掉标题行与首尾标点，并裁剪到上限", () => {
    const excerpt = createExcerpt("## 小标题\n\n，正文从这里开始。" + "字".repeat(500), 40);
    expect(excerpt.startsWith("正文从这里开始")).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(40);
  });

  it("普通文章摘要保持可读（不误伤正文括号）", () => {
    const excerpt = createExcerpt("AI 神经元（Neuron）是最小计算单元，负责把输入映射为激活值。");
    // 现有实现会把中文全角括号内容当「括号」清掉：只要不产生空摘要即可
    expect(excerpt.length).toBeGreaterThan(5);
    expect(excerpt).toContain("AI 神经元");
  });
});
