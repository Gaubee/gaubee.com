/**
 * 正交意图：
 * 1. 原始需求（2026-12-08 Milestone A）：头版/SERP 摘要不得带表格行、
 *    「译 / 原」重复段、残留链接与管道符。
 * 2. 锁定 createExcerpt 的清理顺序，避免后续改动重新引入这些污染。
 */
import { describe, expect, it } from "vitest";

import { createExcerpt, truncate } from "./excerpt";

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

  it("引用帖原文按 class token 剔除，不要求 token 在 class 开头", () => {
    const markdown = [
      '<div class="x-arch-quote">',
      '<div class="x-arch-quote-head">引用 @someone 的帖子</div>',
      '<div class="x-arch-quote-text x-arch-quote-orig">Original English quote that should be dropped.</div>',
      '<div class="x-arch-quote-text x-arch-quote-trans">引用译文，应当保留。</div>',
      "</div>",
    ].join("\n");

    const excerpt = createExcerpt(markdown);
    expect(excerpt).toBe("引用译文，应当保留。");
    expect(excerpt).not.toContain("Original English");
    expect(excerpt).not.toContain("引用 @someone");
  });

  it("orig class token 不要求排在 class 开头", () => {
    const excerpt = createExcerpt(
      [
        '<div class="x-arch-text x-arch-orig">Original body that should be dropped.</div>',
        '<div class="x-arch-text x-arch-trans">译文正文。</div>',
      ].join("\n"),
    );
    expect(excerpt).toBe("译文正文。");
    expect(excerpt).not.toContain("Original body");
  });

  it("HTML 实体只解码一次，未知实体保持原样", () => {
    const excerpt = createExcerpt(
      "Tom &amp; Jerry &lt;tag&gt; &#39;q&#39; &#x1F600; &amp;amp; &unknown;",
    );
    expect(excerpt).toContain("Tom & Jerry <tag> 'q' 😀");
    expect(excerpt).toContain("&amp;");
    expect(excerpt).toContain("&unknown;");
    expect(truncate("A &amp;amp; B", 100)).toBe("A &amp; B");
    expect(truncate("A &amp; B", 100)).toBe("A & B");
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

  /**
   * 复核 P2-1：截断的句末剥离必须认 ASCII `.`。
   * 英文正文/代码片段在 `.` 处截断时，漏掉 `.` 会输出 `history.…`、`big.…`
   * 这类形态（修复前全站 144/1534 篇命中）。
   */
  it("ASCII 句点后截断不出现 '.…' 叠用", () => {
    const cases: Array<[string, number]> = [
      // 句点正好落在预算末尾，后面紧跟字母（无空格）
      ["A".repeat(38) + ".|x" + "z".repeat(20), 40],
      // 英文句子在句点处被截断
      ["This is an English sentence that ends here. And then more text follows to exceed.", 40],
      // 句点在句中（后接空格）
      ["Sentence. " + "x".repeat(40), 20],
    ];
    for (const [text, max] of cases) {
      const out = truncate(text, max);
      expect(out.includes(".\u2026"), `${JSON.stringify(out)} 含 ".…"`).toBe(false);
      expect(out.length).toBeLessThanOrEqual(max);
      expect(out.endsWith("\u2026")).toBe(true);
    }
  });

  it("中文句末标点 + ASCII 句点都归一到单个省略号", () => {
    for (const end of ["。", "！", "？", ".", "!", "?"]) {
      const text = "x".repeat(30) + end + "y".repeat(30);
      const out = truncate(text, 40);
      expect(out.includes(`${end}\u2026`), `${end} 叠用`).toBe(false);
    }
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

  /**
   * 视觉终检 P1-2：CJK 标点旁不留空格。
   *
   * `**`、`#`、HTML 标签都被替换成空格，于是中文句子里出现
   * 「摘要： 本文」「(AiNeuron) 、」这种形态（60/63 篇头版 dek 命中），
   * 渲染后逗号还会被推到行首。
   */
  it("CJK 标点前后不留空格（，。！？；：、）】 与 （【《「）", () => {
    const source =
      "摘要： 本文提出 **重点** ，并给出方案 (AiNeuron) 、以及（ 括号说明 ）与【 方括号 】。";
    const excerpt = createExcerpt(source);
    // 收尾类标点前不留空格
    expect(excerpt).not.toMatch(/[ \t]+[，。！？；：、）】》」』]/);
    // 开启类标点后不留空格
    expect(excerpt).not.toMatch(/[（【《「『][ \t]+/);
    // 全角冒号后不留空格
    expect(excerpt).not.toMatch(/：[ \t]+/);
    // 人写的括号内容本身仍保留
    expect(excerpt).toContain("(AiNeuron)");
  });

  it("CJK 标点归一后仍保留西文词间空格", () => {
    const excerpt = createExcerpt("Hello world. 这是中文。 Another sentence here.");
    // ASCII 句点/西文词间空格不动
    expect(excerpt).toContain("Hello world. 这是中文。 Another");
  });

  /**
   * 视觉终检 P2：`<br>` 被替换成空格后不得拆断裸 URL
   * （「https:// groups.google.com」在 SERP 里点不开）。
   */
  it("裸 URL 的协议头不被空白拆断", () => {
    const excerpt = createExcerpt(
      "详见<br/>https:// groups.google.com/a/chromium.org<br/>以及 https:// example.com/x",
    );
    expect(excerpt).toContain("https://groups.google.com/a/chromium.org");
    expect(excerpt).toContain("https://example.com/x");
    expect(excerpt).not.toMatch(/https?:\/\/\s+/);
  });
});
