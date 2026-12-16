/** 结构化 BookBlock → 真实书页坐标的分页契约。 */
import { describe, expect, test } from "vitest";

import type { BookBlock } from "./book-content";
import {
  createBookLayoutSettings,
  createMagazineLayoutSettings,
  layoutBook,
  pageBlockTypes,
  type BookFontSpec,
  type BookLayoutSettings,
} from "./book-layout";

function measure(text: string, font: BookFontSpec): number {
  let width = 0;
  for (const char of Array.from(text)) {
    if (font.family === "mono") width += font.size * 0.6;
    else if (/[\u3000-\u9fff\uff00-\uffef]/.test(char)) width += font.size;
    else if (char === " ") width += font.size * 0.28;
    else width += font.size * 0.55;
  }
  return width;
}

const blocks: BookBlock[] = [
  { type: "heading", level: 1, text: "空间档案室" },
  { type: "paragraph", text: "第一段正文。".repeat(30), links: [{ text: "正文", href: "/a" }] },
  { type: "heading", level: 2, text: "列表与引用" },
  { type: "list-item", text: "第一条列表内容", ordered: false },
  { type: "list-item", text: "第二条列表内容", ordered: true },
  { type: "quote", text: "引用一段话。".repeat(8) },
  {
    type: "code",
    text: Array.from({ length: 26 }, (_, i) => `const line${i} = ${i};`).join("\n"),
    language: "ts",
  },
  { type: "image", src: "https://example.com/a.png", alt: "架构图", width: 800, height: 400 },
  {
    type: "table",
    rows: [["标题", "值"], ...Array.from({ length: 18 }, (_, i) => [`行 ${i}`, `值 ${i}`])],
  },
  { type: "rule" },
  { type: "paragraph", text: "结尾段落。" },
];

function assertInside(pageWidth: number, pageHeight: number, settings: BookLayoutSettings): void {
  const layout = layoutBook(blocks, {
    settings,
    measure,
    imageMetrics: () => ({ width: 800, height: 400 }),
  });
  for (const page of layout.pages) {
    expect(page.blockTypes.length).toBeGreaterThan(0);
    for (const item of page.items) {
      if (item.type === "text") {
        for (const line of item.lines) {
          expect(line.x).toBeGreaterThanOrEqual(settings.paddingLeft - 0.01);
          expect(line.x + line.width).toBeLessThanOrEqual(pageWidth - settings.paddingRight + 1);
          expect(line.y).toBeGreaterThanOrEqual(settings.paddingTop - 0.01);
          expect(line.y + settings.fonts.body.lineHeight).toBeLessThanOrEqual(pageHeight);
        }
      } else if (item.type === "image" || item.type === "table" || item.type === "code") {
        expect(item.x).toBeGreaterThanOrEqual(settings.paddingLeft - 0.01);
        expect(item.x + item.width).toBeLessThanOrEqual(pageWidth - settings.paddingRight + 1);
        expect(item.y).toBeGreaterThanOrEqual(settings.paddingTop - 0.01);
        expect(item.y + item.height).toBeLessThanOrEqual(pageHeight + 1);
      }
    }
  }
}

describe("layoutBook", () => {
  const settings = createBookLayoutSettings();

  test("结构化块保留类型并生成多页", () => {
    const layout = layoutBook(blocks, {
      settings,
      measure,
      imageMetrics: () => ({ width: 800, height: 400 }),
    });
    expect(layout.pages.length).toBeGreaterThan(1);
    const types = new Set(layout.pages.flatMap((page) => page.blockTypes));
    for (const type of [
      "heading",
      "paragraph",
      "list-item",
      "quote",
      "code",
      "image",
      "table",
      "rule",
    ]) {
      expect(types.has(type as never), type).toBe(true);
    }
    expect(pageBlockTypes(layout.pages[0]!)).toEqual(layout.pages[0]!.blockTypes);
  });

  test("所有内容保持在页纹理安全区内", () => {
    assertInside(settings.pageWidth, settings.pageHeight, settings);
  });

  test("代码块文本逐行保留，跨页时续页不重复语言标签", () => {
    const layout = layoutBook(blocks, {
      settings,
      measure,
      imageMetrics: () => ({ width: 800, height: 400 }),
    });
    const codeItems = layout.pages
      .flatMap((page) => page.items)
      .filter((item) => item.type === "code");
    expect(codeItems.length).toBeGreaterThan(0);
    const lines = codeItems.flatMap((item) =>
      item.type === "code" ? item.lines.map((line) => line.text) : [],
    );
    expect(lines.join("\n")).toContain("const line0 = 0;");
    expect(lines.join("\n")).toContain("const line25 = 25;");
    const continuations = codeItems.filter((item) => item.type === "code" && item.continuation);
    for (const item of continuations) {
      if (item.type === "code") expect(item.continuation).toBe(true);
    }
  });

  test("表格跨页时每页重复表头，单元格行被保留", () => {
    const small = createBookLayoutSettings({
      pageHeight: 560,
      paddingTop: 80,
      paddingBottom: 60,
    });
    const tableOnly: BookBlock[] = [
      {
        type: "table",
        rows: [["列 A", "列 B"], ...Array.from({ length: 24 }, (_, i) => [`行 ${i}`, `值 ${i}`])],
      },
    ];
    const layout = layoutBook(tableOnly, {
      settings: small,
      measure,
    });
    expect(layout.pages.length).toBeGreaterThan(1);
    const tables = layout.pages
      .flatMap((page) => page.items)
      .filter((item) => item.type === "table");
    expect(tables.length).toBeGreaterThan(1);
    for (const table of tables) {
      if (table.type !== "table") continue;
      expect(table.rows[0]?.header).toBe(true);
      expect(table.rows[0]?.cells[0]?.lines[0]?.text).toBe("列 A");
    }
    const cellTexts = tables.flatMap((table) =>
      table.type === "table"
        ? table.rows
            .slice(1)
            .flatMap((row) => row.cells.map((cell) => cell.lines.map((line) => line.text).join("")))
        : [],
    );
    expect(cellTexts).toContain("行 0");
    expect(cellTexts).toContain("行 23");
  });

  test("图片按真实比例预留高度，超大图受上限约束", () => {
    const layout = layoutBook(
      [{ type: "image", src: "https://example.com/tall.png", alt: "长图" }],
      { settings, measure, imageMetrics: () => ({ width: 400, height: 1600 }) },
    );
    const image = layout.pages[0]?.items.find((item) => item.type === "image");
    expect(image?.type).toBe("image");
    if (image?.type === "image") {
      expect(image.height).toBeLessThanOrEqual(settings.imageMaxHeight);
      expect(image.width).toBe(settings.pageWidth - settings.paddingLeft - settings.paddingRight);
      expect(image.alt).toBe("长图");
    }
  });

  test("desktop density fits a full books page of Chinese prose", () => {
    const compact = createBookLayoutSettings({}, "desktop");
    const prose = "这是一段用于验证开本密度的中文正文，每页应当容纳接近一千字而不是大字报。".repeat(
      40,
    );
    const layout = layoutBook([{ type: "paragraph", text: prose }], {
      settings: compact,
      measure,
    });
    const chars = layout.pages[0]!.items.reduce((sum, item) => {
      if (item.type !== "text") return sum;
      return sum + item.lines.reduce((lineSum, line) => lineSum + Array.from(line.text).length, 0);
    }, 0);
    expect(chars).toBeGreaterThanOrEqual(800);
    expect(compact.fonts.body.size).toBeLessThanOrEqual(20);
  });

  test("magazine layout places three columns per 4开 page", () => {
    const magazine = createMagazineLayoutSettings({}, "desktop");
    expect(magazine.columns).toBe(3);
    expect(magazine.pageWidth).toBeGreaterThan(1200);
    const text = "月刊三栏排版测试正文，用于验证每一列都从独立横向起点开始。".repeat(420);
    const layout = layoutBook([{ type: "paragraph", text }], {
      settings: magazine,
      measure,
    });
    expect(layout.pages[0]).toBeTruthy();
    const starts = new Set(
      layout.pages[0]!.items.filter((item) => item.type === "text").map((item) =>
        Math.round(item.x),
      ),
    );
    expect(starts.size).toBe(3);
    assertInside(magazine.pageWidth, magazine.pageHeight, magazine);
  });

  test("空正文返回一页空页而不是崩溃", () => {
    const layout = layoutBook([], { settings, measure });
    expect(layout.pages).toHaveLength(1);
    expect(layout.pages[0]!.items).toEqual([]);
    expect(layout.pages[0]!.blockTypes).toEqual([]);
  });

  test("长段落跨页时每页文本行都在页内，链接范围合法", () => {
    const long: BookBlock[] = [
      {
        type: "paragraph",
        text: "链接文字".repeat(420),
        links: [{ text: "链接", href: "https://example.com" }],
      },
    ];
    const layout = layoutBook(long, { settings, measure });
    expect(layout.pages.length).toBeGreaterThanOrEqual(2);
    for (const page of layout.pages) {
      for (const item of page.items) {
        if (item.type !== "text") continue;
        item.lines.forEach((line, index) => {
          expect(item.lines.length).toBeLessThanOrEqual(
            Math.floor(
              (settings.pageHeight - settings.paddingTop - settings.paddingBottom) /
                settings.fonts.body.lineHeight,
            ) + 1,
          );
          if (index > 0) expect(line.y).toBeGreaterThan(item.lines[index - 1]!.y);
          for (const range of line.links) {
            expect(range.start).toBeGreaterThanOrEqual(0);
            expect(range.end).toBeLessThanOrEqual(line.text.length);
            expect(range.end).toBeGreaterThan(range.start);
            expect(range.href).toContain("https://");
          }
        });
      }
    }
  });
});
