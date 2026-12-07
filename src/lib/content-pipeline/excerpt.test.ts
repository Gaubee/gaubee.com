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

  it("保留人写的括号（含英文缩写与全角括号）", () => {
    const english = createExcerpt("AI 神经元 (AiNeuron) 是最小计算单元。");
    expect(english).toBe("AI 神经元 (AiNeuron) 是最小计算单元。");

    const fullwidth = createExcerpt("神经元（Neuron）与小括号 (x) 都要保留。");
    expect(fullwidth).toBe("神经元（Neuron）与小括号 (x) 都要保留。");
  });

  it("只删 URL 形态的括号", () => {
    const excerpt = createExcerpt("见 (https://example.com/x) 与 (mailto:a@b.com) 部分。");
    expect(excerpt).not.toContain("example.com");
    expect(excerpt).not.toContain("mailto");
  });

  /**
   * 视觉复核 P0：截断必须带省略号，且不得切在词/括号中间。
   * 修复前 createExcerpt 出 180 字无省略号、调用方再 slice(0,160)，
   * 文章导语停在「…更具适应性的人工」——读者以为句子写完了。
   */
  it("超长正文截断时补「…」，且长度不超过上限", () => {
    const long =
      "本文提出了一种新颖的人工智能系统架构理论，该理论借鉴了生物神经系统的层次化组织结构。".repeat(
        6,
      );
    const excerpt = createExcerpt(long, 160);
    expect(excerpt.length).toBeLessThanOrEqual(160);
    expect(excerpt.endsWith("…")).toBe(true);
    // 不得出现「。…」叠用，也不能在词中间硬切：省略号前应是句中标点或完整词
    expect(excerpt).not.toContain("。…");
    expect(excerpt.slice(-2, -1)).toMatch(/[，、；：,;:.）)」』】\w]/);
  });

  it("短于上限的摘要不加省略号", () => {
    const short = "短摘要，没有到上限。";
    expect(createExcerpt(short, 160)).toBe(short);
    expect(createExcerpt(short, 160).endsWith("…")).toBe(false);
  });

  it("truncate 直接用于 frontmatter preview（同样补省略号）", async () => {
    const { truncate } = await import("./excerpt");
    const longPreview = "这是一段手写的导语，".repeat(20);
    const out = truncate(longPreview, 160);
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.endsWith("…")).toBe(true);
    expect(truncate("短的导语。", 160)).toBe("短的导语。");
  });

  it("截断不会切在中文字符串中间产生半个括号词组", () => {
    const text = "前言" + "并且包含（一个很长的括号说明，里面有逗号、分号和句号）".repeat(5);
    const out = createExcerpt(text, 120);
    const openCount = (out.match(/（/g) ?? []).length;
    const closeCount = (out.match(/）/g) ?? []).length;
    // 省略号收尾时允许括号未闭合（表示被截断），但不能出现「）…」前缺少「（」
    expect(closeCount - openCount).toBeLessThanOrEqual(1);
    expect(out.endsWith("…")).toBe(true);
  });

  it("清理后为空时给可读兜底（不返回空串）", () => {
    const sources = [
      "| a | b |\n| --- | --- |\n| 1 | 2 |\n",
      "```js\nconst a=1;\n```\n",
      "![图](/a.png)\n",
    ];
    for (const source of sources) {
      const excerpt = createExcerpt(source);
      expect(excerpt.length).toBeGreaterThan(10);
      expect(excerpt).toContain("展开阅读");
    }
  });
});
