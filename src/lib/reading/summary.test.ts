import { describe, expect, it } from "vitest";

import { cleanAbstract, summarizeEntry } from "./summary";

describe("cleanAbstract", () => {
  it("清除 HTML 标签、注释与脚本/样式内容", () => {
    expect.assertions(5);
    const summary = cleanAbstract(
      "<!-- 内部说明 -->\n## 标题\n\n<p>可读<strong>正文</strong></p><script>alert('x')</script><style>.a{}</style>",
    );
    expect(summary).toContain("可读");
    expect(summary).toContain("正文");
    expect(summary).not.toContain("内部说明");
    expect(summary).not.toContain("alert");
    expect(summary).not.toContain(".a{}");
  });

  it("X 归档只保留译文正文，不混入原文/计数条/头部链接", () => {
    expect.assertions(4);
    const summary = cleanAbstract(
      [
        '<div class="x-arch-meta">12 条动态 · 图 0 · 视频 5</div>',
        '<div class="x-arch-head">@someone 译 原 原推文</div>',
        '<div class="x-arch-text x-arch-orig">ORIGINAL TEXT SHOULD NOT APPEAR</div>',
        '<div class="x-arch-text x-arch-trans">这是可信的译文正文。</div>',
        '<div class="x-arch-media"><img src="/x.jpg"></div>',
      ].join("\n"),
    );
    expect(summary).toContain("这是可信的译文正文");
    expect(summary).not.toContain("ORIGINAL TEXT");
    expect(summary).not.toContain("12 条动态");
    expect(summary).not.toContain("原推文");
  });

  it("清除表格行与结构符号", () => {
    expect.assertions(3);
    const summary = cleanAbstract(
      "| 日期 | 源 |\n| --- | --- |\n| 2026-12-08 | github |\n\n正文第一句。第二句。",
    );
    expect(summary).toContain("正文第一句");
    expect(summary).not.toContain("|");
    expect(summary).not.toContain("2026-12-08");
  });

  it("剔除日报中的管道回填说明", () => {
    expect.assertions(2);
    const summary = cleanAbstract(
      "说明：gaubee-skills 管道按公开活动回填生成。\n\n这才是读者需要看到的正文。",
    );
    expect(summary).toContain("这才是读者需要看到的正文");
    expect(summary).not.toContain("gaubee-skills");
  });

  it("没有可信正文时返回空串，而不是编造导读", () => {
    expect.assertions(2);
    expect(cleanAbstract("")).toBe("");
    expect(cleanAbstract('<div class="x-arch-meta">12 条动态 · 图 0</div>')).toBe("");
  });
});

describe("summarizeEntry", () => {
  it("优先使用 frontmatter preview（作者手写摘要）", () => {
    expect.assertions(1);
    expect(
      summarizeEntry({ preview: "  作者手写的摘要  ", body: "正文内容", excerpt: "旧摘要" }),
    ).toBe("作者手写的摘要");
  });

  it("没有 preview 时清洗正文", () => {
    expect.assertions(2);
    const summary = summarizeEntry({ body: "## 标题\n\n正文摘录。**加粗**" });
    expect(summary).toContain("正文摘录");
    expect(summary).not.toContain("标题");
  });

  it("只有已生成 excerpt 时仍去掉结构标签", () => {
    expect.assertions(2);
    const summary = summarizeEntry({ excerpt: "<b>摘要</b> 文字" });
    expect(summary).toContain("摘要");
    expect(summary).not.toContain("<b>");
  });

  it("完全没有可用内容时返回空串", () => {
    expect.assertions(1);
    expect(summarizeEntry({})).toBe("");
  });
});
