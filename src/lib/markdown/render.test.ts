import { describe, expect, it } from "vitest";

import { extractMarkdownHeadings } from "./headings";
/**
 * 正交意图：
 * 1. 原始需求（2026-12-08 Milestone A）：表格与宽媒体必须横向滚动，
 *    正文 h1 必须降为 h2（页面唯一 h1 属于 ArticleHeader）。
 * 2. 锁定 renderMarkdown 的后处理契约（h1→h2 保留 id / 表格包 read-scroll）。
 */
import { renderMarkdown } from "./render";

describe("renderMarkdown（报纸阅读层契约）", () => {
  it("正文 h1 降为 h2 且保留 GFM heading id", () => {
    const html = renderMarkdown("# 一级标题\n\n正文。\n");
    expect(html).toContain('<h2 id="一级标题">');
    expect(html).not.toContain("<h1");
  });

  it("TOC 提取的 id 与正文 id 完全一致（中文 + 重复标题）", () => {
    const markdown = "# 标题\n\n## 第一节\n\n### 细节 *with emphasis*\n\n## 第一节\n";
    const headings = extractMarkdownHeadings(markdown);
    const html = renderMarkdown(markdown);
    for (const heading of headings) {
      expect(html).toContain(`id="${heading.id}"`);
    }
  });

  it("表格包 .read-scroll 横向滚动容器（不重复包）", () => {
    const markdown = ["| a | b |", "| --- | --- |", "| 1 | 2 |", ""].join("\n");
    const html = renderMarkdown(markdown);
    expect(html).toContain('<div class="read-scroll"><table>');
    // 只能包一层
    expect(html.match(/class="read-scroll">/g)?.length).toBe(1);
  });

  it("代码块包 .read-scroll 且保留 Shiki 高亮结构", () => {
    const html = renderMarkdown("```js\nconst a = 1;\n```\n");
    expect(html).toContain('<div class="read-scroll">');
    expect(html).toContain("<pre");
  });

  it("图片输出 figure + 说明 + width/height + lazy", () => {
    const html = renderMarkdown("![说明文字](/assets/a.png)\n");
    expect(html).toContain('<figure><img src="/assets/a.png"');
    expect(html).toContain('alt="说明文字"');
    expect(html).toContain('width="1200" height="675"');
    expect(html).toContain('loading="lazy"');
  });

  it("title 存在时生成 figcaption", () => {
    const html = renderMarkdown('![alt 文本](/a.png "图片说明")\n');
    expect(html).toContain("<figcaption>图片说明</figcaption>");
  });

  it("figure 不会被包在 <p> 里（非法嵌套；复核 P2）", () => {
    const cases = [
      "![单独一行](/a.png)\n",
      '![alt](/a.png "说明")\n',
      "第一段\n\n![图](/b.png)\n\n第二段\n",
      "![a](/a.png)\n![b](/b.png)\n",
    ];
    for (const source of cases) {
      const html = renderMarkdown(source);
      for (const match of html.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
        expect(match[1], `<p> 内不应出现 figure：${source}`).not.toContain("<figure");
      }
    }
  });

  /**
   * 复核 P2-3：被行内元素包裹的图片不能按字符串拆句。
   * 旧实现产出 `<p><a …></p><figure>…</figure><p></a></p>`（悬空开闭标签）。
   * 正确行为：保持段落与包裹结构，figure 降级为裸 img（合法 phrasing content）。
   */
  /**
   * 复核 P2-2：`::highlight()` 分类必须覆盖 microlighter 官方 github 主题全集。
   * 这里用 CSS 文本层面的断言（构建产物里 26 个 highlight 名都在规则中出现），
   * 防止后续删规则导致 const/function 这类 token 静默失色。
   */
  it("代码高亮分类覆盖 microlighter 官方全集（26 个 highlight 名）", async () => {
    const { readFile } = await import("node:fs/promises");
    const css = await readFile("src/lib/styles/x-archive.css", "utf-8");
    const required = [
      "comment", "quote",
      "keyword", "storage", "at-rule", "doctype", "important", "section",
      "operator", "punctuation",
      "string", "regexp", "attribute-value", "link", "raw",
      "numeric", "boolean", "constant", "symbol", "character-entity", "anchor", "entity",
      "function", "decorator", "animation",
      "type", "support",
      "variable", "interpolation",
      "property", "key", "attribute-name",
      "tag", "selector", "inserted", "deleted",
    ];
    const missing = required.filter((name) => !css.includes(`::highlight(${name})`));
    expect(missing, `缺少这些 highlight 分类：${missing.join(", ")}`).toEqual([]);

    // const / function 必须各有颜色（复核点名要求）
    for (const name of ["constant", "function"]) {
      const block = css.match(
        new RegExp(`::highlight\\([^)]*${name}[^)]*\\)[^{]*\\{[^}]*color:[^;]+;`),
      );
      expect(block, `${name} 没有着色规则`).toBeTruthy();
    }
  });

  it("内联包裹的图片保持结构合法（不产生悬空闭合标签）", () => {
    const cases = [
      "[![alt](/a.png)](/x)",
      "**![alt](/a.png)**",
      "_![alt](/a.png)_",
      "text **![alt](/a.png)** more",
    ];

    for (const source of cases) {
      const html = renderMarkdown(source);
      // 1. 不允许出现 figure（块级内容不能进段落）
      expect(html, source).not.toContain("<figure");
      // 2. 每个 <p> 内部标签必须成对（用浏览器同款规则校验：开闭标签计数相等）
      for (const match of html.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
        const inner = match[1];
        const opens = [...inner.matchAll(/<([a-z][a-z0-9-]*)[^>]*>/gi)]
          .filter((m) => !m[0].endsWith("/>"))
          .map((m) => m[1].toLowerCase());
        const closes = [...inner.matchAll(/<\/([a-z][a-z0-9-]*)>/gi)].map((m) =>
          m[1].toLowerCase(),
        );
        // 每个开标签都必须在同一段落内有对应闭标签（悬空闭合就是这样暴露的）
        for (const tag of opens) {
          expect(closes, `<${tag}> 未闭合：${inner}`).toContain(tag);
        }
        expect(opens.length, `开闭标签数量不等：${inner}`).toBe(closes.length);
      }
      // 3. 图片仍然存在（渲染成了行内 img）
      expect(html).toContain('<img src="/a.png"');
    }
  });

  it("行内图片：段落被拆开，文字与 figure 各自合法", () => {
    const html = renderMarkdown("文字前 ![行内](/a.png) 文字后\n");
    expect(html).toContain("<p>文字前</p>");
    expect(html).toContain("<p>文字后</p>");
    expect(html).toContain("<figure>");
    // 逐段检查（不能用跨段落的全局正则：`<p>…</p>\n<figure>` 会误报）
    for (const match of html.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
      expect(match[1]).not.toContain("<figure");
    }
  });
});
