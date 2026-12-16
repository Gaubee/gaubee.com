import { describe, expect, it } from "vitest";

import type { BookBlock } from "./book-content";
import { createBookLayoutSettings, layoutBook } from "./book-layout";
import { buildBookPageHtml } from "./html-pages";
import type { PagePalette } from "./three-pages";

const LIGHT_PAGE: PagePalette = {
  paper: "#f7f1e4",
  ink: "#202321",
  muted: "#70665b",
  accent: "#176d68",
  accentAlt: "#b26545",
  border: "#d8ccba",
  chip: "#ede4d4",
};
const settings = createBookLayoutSettings();

function htmlFor(blocks: BookBlock[], images: Record<string, string> = {}): string {
  const layout = layoutBook(blocks, {
    settings,
    measure: (text, spec) => text.length * spec.size * 0.55,
  });
  return layout.pages
    .map((page) => {
      const html = buildBookPageHtml({
        page,
        meta: {
          title: "标题 <test>",
          date: "2026-12-16",
          source: "来源 & 栏目",
          pageNumber: page.number,
          pageCount: layout.pages.length,
        },
        palette: LIGHT_PAGE,
        settings,
        images,
      });
      expect(html).toContain("<style>");
      expect(html).toContain('class="book-page"');
      return html;
    })
    .join("\n");
}

describe("HTML book page rendering", () => {
  it("serializes structured blocks as HTML with escaped user text and resolved links", () => {
    const blocks: BookBlock[] = [
      { type: "heading", level: 1, text: "海景 <书房> & 书页" },
      {
        type: "paragraph",
        text: "正文包含 <script>alert(1)</script> 与链接",
        links: [{ text: "链接", href: "https://example.com/a?x=1&y=2" }],
      },
      { type: "quote", text: "引用段落" },
      { type: "code", text: "const x = 1 < 2;", language: "ts" },
      {
        type: "table",
        rows: [
          ["列 A", "列 B"],
          ["值 1", "值 2"],
        ],
      },
      { type: "image", src: "https://example.com/pic.png", alt: "海边 <图>" },
      { type: "rule" },
    ];
    const html = htmlFor(blocks, { "https://example.com/pic.png": "data:image/png;base64,AAAA" });

    expect(html).toContain("海景 &lt;书房&gt; &amp; 书页");
    expect(html).toContain(".book-page .item");
    expect(html).toContain('<span class="line"');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;");
    expect(html).toContain("alert(1)");
    expect(html).toContain('href="https://example.com/a?x=1&amp;y=2"');
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain('alt="海边 &lt;图&gt;"');
    expect(html).toContain('class="book-link"');

    const noImage = htmlFor([blocks[5]!], {});
    expect(noImage).not.toContain('src="https://example.com/pic.png"');
    expect(noImage).toContain("图片 · 海边 &lt;图&gt;");
  });

  it("renders an empty page without throwing and resolves across pages", () => {
    const html = buildBookPageHtml({
      page: null,
      meta: { title: "标题", date: "2026-12-16", source: "来源", pageNumber: 2, pageCount: 2 },
      palette: LIGHT_PAGE,
      settings,
      images: {},
    });
    expect(html).toContain("正在准备下一页");
    expect(html).toContain("第 2 页 / 共 2 页");
  });

  it("keeps links clickable only when a valid inline range exists", () => {
    const html = htmlFor([
      {
        type: "paragraph",
        text: "前后内容",
        links: [
          { text: "内容", href: "https://example.com/doc?a=1&b=2" },
          { text: "不存在", href: "https://example.com/missing" },
        ],
      },
    ]);
    expect(html).toContain('class="book-link" href="https://example.com/doc?a=1&amp;b=2"');
    expect(html).not.toContain("https://example.com/missing");
  });

  it("marks external links for a new tab while keeping internal links in place", () => {
    const blocks: BookBlock[] = [
      {
        type: "paragraph",
        text: "外部链接 内部链接",
        links: [
          { text: "外部链接", href: "https://example.com/a?x=1&y=2" },
          { text: "内部链接", href: "https://gaubee.com/events" },
        ],
      },
    ];
    const pages = layoutBook(blocks, {
      settings: createBookLayoutSettings({}, "desktop"),
      measure: (text, spec) => text.length * spec.size * 0.55,
    }).pages;
    const html = buildBookPageHtml({
      page: pages[0]!,
      meta: { title: "链接", date: "", source: "", pageNumber: 1, pageCount: 1 },
      palette: LIGHT_PAGE,
      settings: createBookLayoutSettings({}, "desktop"),
      images: {},
      isExternalLink: (href) => new URL(href).origin !== "https://gaubee.com",
    });
    expect(html).toContain(
      'href="https://example.com/a?x=1&amp;y=2" target="_blank" rel="noopener noreferrer"',
    );
    expect(html).toContain('href="https://gaubee.com/events"');
    expect(html).not.toContain('href="https://gaubee.com/events" target="_blank"');
  });

  it("uses a tighter desktop typography scale and denser tablet/phone fallbacks", () => {
    const desktop = createBookLayoutSettings({}, "desktop");
    const tablet = createBookLayoutSettings({}, "tablet");
    const phone = createBookLayoutSettings({}, "phone");
    expect(desktop.fonts.body.size).toBe(20);
    expect(desktop.fonts.body.lineHeight).toBe(27);
    expect(tablet.fonts.body.size).toBe(23);
    expect(phone.fonts.body.size).toBe(36);
    expect(desktop.paddingTop).toBeLessThan(132);
    expect(desktop.fonts["heading-1"].size).toBeLessThan(44);
  });
});
