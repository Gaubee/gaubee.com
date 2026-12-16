import { describe, expect, test } from "vitest";

import { extractBookContent } from "./book-content";
import { BOOK_CONTENT_BASE, BOOK_CONTENT_HTML, BOOK_UNICODE_TEXT } from "./book-content.fixture";

function mountBody(html: string): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  const body = host.querySelector<HTMLElement>(".read-body");
  if (!body) throw new Error("fixture 缺少 .read-body");
  return body;
}

describe("extractBookContent（真实 DOM）", () => {
  test("保留标题、代码、图片、列表、引用、表格、链接与顺序", () => {
    const blocks = extractBookContent(mountBody(BOOK_CONTENT_HTML), BOOK_CONTENT_BASE);

    expect(blocks).toEqual([
      {
        type: "heading",
        level: 2,
        text: "计算时间 外部",
        links: [{ text: "外部", href: "https://example.com/topic" }],
      },
      {
        type: "paragraph",
        text: "异步编程，本质就是要充分利用时间。 内链坏链",
        links: [{ text: "内链", href: "https://example.com/articles/guide" }],
      },
      { type: "paragraph", text: "图片段落" },
      {
        type: "image",
        src: "https://example.com/media/a.png",
        alt: "示意图",
        width: 640,
        height: 360,
      },
      { type: "paragraph", text: "后续文字" },
      {
        type: "image",
        src: "https://example.com/media/linked.png",
        alt: "相册",
        width: 320,
        height: 180,
        links: [{ text: "相册", href: "https://example.com/gallery" }],
      },
      {
        type: "image",
        src: "https://example.com/media/p.png",
        alt: "照片",
        width: 1200,
        height: 675,
      },
      { type: "quote", text: "引用强调。" },
      {
        type: "list-item",
        text: "项目一 链接",
        ordered: false,
        links: [{ text: "链接", href: "https://cdn.example.com/x" }],
      },
      { type: "list-item", text: "项目二", ordered: false },
      { type: "list-item", text: "嵌套", ordered: false },
      { type: "list-item", text: "步骤一", ordered: true },
      { type: "list-item", text: "步骤二", ordered: true },
      { type: "code", text: "const x = 1;\n  return x;", language: "ts" },
      {
        type: "table",
        rows: [["列 A", "列 B"], ["值 1", "值 2"], ["合并"]],
        links: [{ text: "值 2", href: "https://example.com/x" }],
      },
      { type: "rule" },
      { type: "paragraph", text: BOOK_UNICODE_TEXT },
      { type: "paragraph", text: "尾部段落" },
    ]);
  });

  test("危险 scheme 不产生链接/图片，脚本与 x-arch-orig 不进入正文", () => {
    const blocks = extractBookContent(mountBody(BOOK_CONTENT_HTML), BOOK_CONTENT_BASE);
    const text = blocks.map((block) => ("text" in block ? block.text : "")).join("\n");

    expect(text).toContain("坏链");
    expect(text).not.toContain("window.__bookContentExecuted");
    expect(text).not.toContain("原文");
    expect(text).not.toContain("旧图");
    expect(text).not.toContain("坏图");
    expect(
      blocks.some(
        (block) =>
          (block.type === "image" && block.src.includes("orig.png")) ||
          (block.type === "image" && block.src.includes("javascript")) ||
          ("links" in block && block.links?.some((link) => link.href.startsWith("javascript:"))),
      ),
    ).toBe(false);
    expect(
      (window as Window & { __bookContentExecuted?: boolean }).__bookContentExecuted,
    ).toBeUndefined();
  });

  test("纯 pre 代码保留缩进、换行并去掉尾部空行", () => {
    const body = mountBody(
      `<div class="read-body"><pre><code class="language-js">function x() {\n\treturn 1;\n}\n</code></pre></div>`,
    );

    expect(extractBookContent(body, BOOK_CONTENT_BASE)).toEqual([
      {
        type: "code",
        text: "function x() {\n\treturn 1;\n}",
        language: "js",
      },
    ]);
  });

  test("DOMParser 游离 DOM 仍按块递归，不依赖 innerText 布局", () => {
    const parsed = new DOMParser().parseFromString(
      `<html><body><div class="read-body"><h2>标题</h2><p>正文 <a href="/x">链接</a></p><pre><code>a\n  b</code></pre></div></body></html>`,
      "text/html",
    );
    const body = parsed.querySelector<HTMLElement>(".read-body");
    expect(body).not.toBeNull();

    expect(extractBookContent(body!, "https://example.com/articles/post")).toEqual([
      { type: "heading", level: 2, text: "标题" },
      {
        type: "paragraph",
        text: "正文 链接",
        links: [{ text: "链接", href: "https://example.com/x" }],
      },
      { type: "code", text: "a\n  b", language: null },
    ]);
  });

  test("无正文、只有空白或只有被过滤内容时返回空数组", () => {
    expect(extractBookContent(document.createElement("div"), BOOK_CONTENT_BASE)).toEqual([]);
    expect(
      extractBookContent(
        mountBody(
          `<div class="read-body"> <script>window.__bookContentExecuted = true;</script><style>.x{}</style><div class="x-arch-orig">原文</div> </div>`,
        ),
        BOOK_CONTENT_BASE,
      ),
    ).toEqual([]);
  });
});
