/**
 * Structured book pagination for the spatial room (2026-12).
 *
 * `BookBlock[]` from `./book-content` is laid out into real page texture coordinates: headings,
 * paragraphs, list items, quotes, code panels, images, tables and rules keep their structure.
 * The renderer only draws `BookPageItem[]`; it never re-flows flat text into an anonymous block.
 *
 * Everything here is deterministic and renderer-free. The engine supplies a canvas-backed
 * `measure` callback (and optional intrinsic image sizes), which makes the same function testable
 * in the node `server` vitest project.
 */
import type { BookBlock } from "./book-content";

export type BookBlockType = BookBlock["type"];

export type BookFontFamily = "sans" | "mono";
export type BookFontWeight = "400" | "500" | "600";

export type BookFontRole =
  | "heading-1"
  | "heading-2"
  | "heading-3"
  | "heading-4"
  | "heading-5"
  | "heading-6"
  | "body"
  | "quote"
  | "list"
  | "code"
  | "table"
  | "table-header"
  | "caption"
  | "meta";

export interface BookFontSpec {
  role: BookFontRole;
  family: BookFontFamily;
  size: number;
  lineHeight: number;
  weight: BookFontWeight;
}

export type BookLayoutProfile = "desktop" | "tablet" | "phone";

export interface BookLayoutSettings {
  pageWidth: number;
  pageHeight: number;
  paddingLeft: number;
  paddingRight: number;
  /** First content baseline box; the renderer draws the running header above it. */
  paddingTop: number;
  paddingBottom: number;
  fonts: Record<BookFontRole, BookFontSpec>;
  /** Horizontal gutter between table columns. */
  tableColumnGap: number;
  tableCellPaddingX: number;
  tableCellPaddingY: number;
  codePadding: number;
  quoteIndent: number;
  listIndent: number;
  paragraphSpacing: number;
  headingSpacing: number;
  quoteSpacing: number;
  codeSpacing: number;
  imageSpacing: number;
  tableSpacing: number;
  /** Images are never taller than this, even when the aspect ratio says otherwise. */
  imageMaxHeight: number;
  /** Image height reserved before the real dimensions are known. */
  imageFallbackAspect: number;
  /** Number of text columns per page (1 for books, 3 for the 4开 event magazine). */
  columns?: number;
  /** Horizontal gutter between magazine columns. */
  columnGap?: number;
  /** Magazine/4开 variant marker for the HTML renderer. */
  magazine?: boolean;
}

export interface BookMeasureText {
  (text: string, font: BookFontSpec): number;
}

export interface BookImageMetrics {
  width: number;
  height: number;
}

export type BookImageMetricsResolver = (src: string) => BookImageMetrics | null;

export interface BookLinkRange {
  start: number;
  end: number;
  href: string;
}

export interface BookTextLine {
  text: string;
  /** Absolute page-texture coordinates of the line box. */
  x: number;
  y: number;
  width: number;
  links: BookLinkRange[];
}

export interface BookTextItem {
  type: "text";
  blockType: BookBlockType;
  role: BookFontRole;
  /** Heading level for `heading` blocks. */
  level?: number;
  ordered?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  lines: BookTextLine[];
}

export interface BookCodeLine {
  text: string;
  x: number;
  y: number;
  width: number;
}

export interface BookCodeItem {
  type: "code";
  blockType: "code";
  x: number;
  y: number;
  width: number;
  height: number;
  language: string | null;
  lines: BookCodeLine[];
  continuation: boolean;
}

export interface BookImageItem {
  type: "image";
  blockType: "image";
  x: number;
  y: number;
  width: number;
  height: number;
  src: string;
  alt: string;
}

export interface BookTableCell {
  x: number;
  width: number;
  lines: BookTextLine[];
}

export interface BookTableRow {
  y: number;
  height: number;
  cells: BookTableCell[];
  header: boolean;
}

export interface BookTableItem {
  type: "table";
  blockType: "table";
  x: number;
  y: number;
  width: number;
  height: number;
  columns: { x: number; width: number }[];
  rows: BookTableRow[];
}

export interface BookRuleItem {
  type: "rule";
  blockType: "rule";
  x: number;
  y: number;
  width: number;
  height: number;
}

export type BookPageItem =
  | BookTextItem
  | BookCodeItem
  | BookImageItem
  | BookTableItem
  | BookRuleItem;

export interface BookPage {
  number: number;
  items: BookPageItem[];
  blockTypes: BookBlockType[];
  contentHeight: number;
}

export interface BookLayout {
  pages: BookPage[];
  blockTypes: BookBlockType[];
}

const SANS = "sans" as const;
const MONO = "mono" as const;

function font(
  role: BookFontRole,
  family: BookFontFamily,
  size: number,
  lineHeight: number,
  weight: BookFontWeight,
): BookFontSpec {
  return { role, family, size, lineHeight, weight };
}

/** Page geometry shared by the engine and the layout tests. */
export function createBookLayoutSettings(
  overrides: Partial<BookLayoutSettings> = {},
  profile: BookLayoutProfile = "desktop",
): BookLayoutSettings {
  const font = (
    role: BookFontRole,
    family: BookFontFamily,
    size: number,
    lineHeight: number,
    weight: BookFontWeight = "400",
  ): BookFontSpec => ({ role, family, size, lineHeight, weight });
  const mobile = profile === "phone";
  const tablet = profile === "tablet";
  // 书本页面密度（2026-12-16）：按 5 开/32 开书籍的版心比例排版，正文不再像大字报。
  // 桌面/平板约 30 行、每行 25–30 汉字；手机保持投影后正文 ≥17 CSS px，同时压缩
  // 页边距与行距，单页容量比旧版提升约 35–80%。
  const bodySize = mobile ? 36 : tablet ? 23 : 20;
  const bodyLeading = mobile ? 46 : tablet ? 31 : 27;
  const headings: Array<[BookFontRole, number, number]> = mobile
    ? [
        ["heading-1", 38, 48],
        ["heading-2", 32, 42],
        ["heading-3", 29, 38],
        ["heading-4", 27, 35],
        ["heading-5", 25, 33],
        ["heading-6", 24, 31],
      ]
    : tablet
      ? [
          ["heading-1", 28, 35],
          ["heading-2", 24, 31],
          ["heading-3", 21, 28],
          ["heading-4", 19, 26],
          ["heading-5", 18, 24],
          ["heading-6", 17, 23],
        ]
      : [
          ["heading-1", 25, 31],
          ["heading-2", 20, 26],
          ["heading-3", 18, 24],
          ["heading-4", 16, 22],
          ["heading-5", 15, 21],
          ["heading-6", 14, 20],
        ];
  const fonts = Object.fromEntries(
    headings.map(([role, size, lineHeight]) => [role, font(role, SANS, size, lineHeight, "600")]),
  ) as Record<BookFontRole, BookFontSpec>;
  Object.assign(fonts, {
    body: font("body", SANS, bodySize, bodyLeading),
    quote: font("quote", SANS, mobile ? 34 : tablet ? 22 : 19, mobile ? 45 : tablet ? 30 : 26),
    list: font("list", SANS, bodySize, bodyLeading),
    code: font("code", MONO, mobile ? 18 : tablet ? 15 : 13, mobile ? 25 : tablet ? 20 : 18),
    table: font("table", SANS, mobile ? 17 : tablet ? 14 : 12, mobile ? 24 : tablet ? 19 : 16),
    "table-header": font(
      "table-header",
      SANS,
      mobile ? 17 : tablet ? 14 : 12,
      mobile ? 24 : tablet ? 19 : 16,
      "600",
    ),
    caption: font("caption", SANS, mobile ? 18 : tablet ? 14 : 12, mobile ? 25 : tablet ? 19 : 16),
    meta: font("meta", SANS, mobile ? 17 : tablet ? 14 : 12, mobile ? 23 : tablet ? 18 : 16, "500"),
  });
  return {
    pageWidth: 720,
    pageHeight: 980,
    paddingLeft: mobile ? 30 : tablet ? 40 : 42,
    paddingRight: mobile ? 30 : tablet ? 40 : 42,
    paddingTop: mobile ? 84 : 84,
    paddingBottom: mobile ? 44 : 44,
    fonts,
    tableColumnGap: 8,
    tableCellPaddingX: 6,
    tableCellPaddingY: mobile ? 6 : 4,
    codePadding: mobile ? 12 : 10,
    quoteIndent: mobile ? 16 : tablet ? 13 : 12,
    listIndent: mobile ? 20 : tablet ? 17 : 15,
    paragraphSpacing: mobile ? 7 : tablet ? 5 : 4,
    headingSpacing: mobile ? 10 : tablet ? 8 : 7,
    quoteSpacing: mobile ? 8 : tablet ? 6 : 5,
    codeSpacing: mobile ? 9 : tablet ? 7 : 7,
    imageSpacing: mobile ? 9 : tablet ? 7 : 7,
    tableSpacing: mobile ? 10 : tablet ? 8 : 7,
    imageMaxHeight: mobile ? 360 : tablet ? 300 : 280,
    imageFallbackAspect: 4 / 3,
    ...overrides,
  };
}

/** 4 开事件月刊：大版心 + 3 列流式排版（2026-12-16）。 */
export function createMagazineLayoutSettings(
  overrides: Partial<BookLayoutSettings> = {},
  profile: BookLayoutProfile = "desktop",
): BookLayoutSettings {
  const font = (
    role: BookFontRole,
    family: BookFontFamily,
    size: number,
    lineHeight: number,
    weight: BookFontWeight = "400",
  ): BookFontSpec => ({ role, family, size, lineHeight, weight });
  const mobile = profile === "phone";
  const tablet = profile === "tablet";
  const bodySize = mobile ? 21 : tablet ? 17 : 14;
  const bodyLeading = mobile ? 29 : tablet ? 23 : 20;
  const headings: Array<[BookFontRole, number, number]> = mobile
    ? [
        ["heading-1", 34, 42],
        ["heading-2", 27, 34],
        ["heading-3", 23, 30],
        ["heading-4", 21, 27],
        ["heading-5", 20, 26],
        ["heading-6", 19, 25],
      ]
    : tablet
      ? [
          ["heading-1", 28, 35],
          ["heading-2", 23, 29],
          ["heading-3", 20, 26],
          ["heading-4", 18, 24],
          ["heading-5", 17, 22],
          ["heading-6", 16, 21],
        ]
      : [
          ["heading-1", 25, 31],
          ["heading-2", 20, 26],
          ["heading-3", 17, 22],
          ["heading-4", 15, 20],
          ["heading-5", 14, 19],
          ["heading-6", 13, 18],
        ];
  const fonts = Object.fromEntries(
    headings.map(([role, size, lineHeight]) => [role, font(role, SANS, size, lineHeight, "600")]),
  ) as Record<BookFontRole, BookFontSpec>;
  Object.assign(fonts, {
    body: font("body", SANS, bodySize, bodyLeading),
    quote: font("quote", SANS, mobile ? 20 : tablet ? 16 : 14, mobile ? 28 : tablet ? 22 : 20),
    list: font("list", SANS, bodySize, bodyLeading),
    code: font("code", MONO, mobile ? 13 : tablet ? 11 : 10, mobile ? 19 : tablet ? 16 : 15),
    table: font("table", SANS, mobile ? 13 : tablet ? 11 : 10, mobile ? 18 : tablet ? 16 : 14),
    "table-header": font(
      "table-header",
      SANS,
      mobile ? 13 : tablet ? 11 : 10,
      mobile ? 18 : tablet ? 16 : 14,
      "600",
    ),
    caption: font("caption", SANS, mobile ? 14 : tablet ? 11 : 10, mobile ? 19 : tablet ? 16 : 14),
    meta: font("meta", SANS, mobile ? 14 : tablet ? 11 : 10, mobile ? 18 : tablet ? 15 : 14, "500"),
  });
  return {
    pageWidth: 1440,
    pageHeight: 2000,
    paddingLeft: 56,
    paddingRight: 56,
    paddingTop: 104,
    paddingBottom: 60,
    columns: 3,
    columnGap: 28,
    magazine: true,
    fonts,
    tableColumnGap: 6,
    tableCellPaddingX: 4,
    tableCellPaddingY: 4,
    codePadding: 8,
    quoteIndent: mobile ? 12 : 10,
    listIndent: mobile ? 15 : 12,
    paragraphSpacing: 4,
    headingSpacing: 6,
    quoteSpacing: 5,
    codeSpacing: 6,
    imageSpacing: 6,
    tableSpacing: 6,
    imageMaxHeight: 520,
    imageFallbackAspect: 4 / 3,
    ...overrides,
  };
}

function headingFont(settings: BookLayoutSettings, level: number): BookFontSpec {
  const clamped = Math.min(6, Math.max(1, Math.trunc(level)));
  return settings.fonts[`heading-${clamped}` as BookFontRole];
}

function normalizeProse(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function codePoints(value: string): string[] {
  return Array.from(value);
}

function safeLinkText(link: { text: string }): string {
  return typeof link.text === "string" ? link.text.trim() : "";
}

function linkRanges(line: string, block: BookBlock): BookLinkRange[] {
  if (!("links" in block) || !Array.isArray(block.links) || block.links.length === 0) return [];
  const ranges: BookLinkRange[] = [];
  for (const link of block.links) {
    const text = safeLinkText(link);
    if (!text || !link.href) continue;
    let from = 0;
    while (from < line.length) {
      const index = line.indexOf(text, from);
      if (index < 0) break;
      ranges.push({ start: index, end: index + text.length, href: link.href });
      from = index + text.length;
    }
  }
  return ranges;
}

function wrapLine(
  text: string,
  fontSpec: BookFontSpec,
  maxWidth: number,
  measure: BookMeasureText,
): string[] {
  const chars = codePoints(text);
  if (chars.length === 0) return [""];
  if (measure(text, fontSpec) <= maxWidth) return [text];

  const lines: string[] = [];
  let remaining = chars;
  while (remaining.length > 0) {
    const candidate = remaining.join("");
    if (measure(candidate, fontSpec) <= maxWidth) {
      lines.push(candidate.trimEnd());
      break;
    }
    let low = 1;
    let high = remaining.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (measure(remaining.slice(0, mid).join(""), fontSpec) <= maxWidth) low = mid;
      else high = mid - 1;
    }
    let take = Math.max(1, low);
    const slice = remaining.slice(0, take);
    const joined = slice.join("");
    const breakAt = Math.max(
      joined.lastIndexOf(" "),
      joined.lastIndexOf("，"),
      joined.lastIndexOf("。"),
      joined.lastIndexOf("、"),
      joined.lastIndexOf("；"),
      joined.lastIndexOf("："),
      joined.lastIndexOf("/"),
    );
    if (breakAt > take * 0.55) {
      take = breakAt + 1;
    } else {
      // 不把英文单词/方法名从中间硬切：优先退回空格或常见分隔符。
      const left = remaining[take - 1] ?? "";
      const right = remaining[take] ?? "";
      if (/[A-Za-z0-9_]/.test(left) && /[A-Za-z0-9_(]/.test(right)) {
        let cut = -1;
        for (let cursor = take - 1; cursor > 0; cursor -= 1) {
          const ch = remaining[cursor - 1] ?? "";
          if (
            ch === " " ||
            ch === "\t" ||
            ch === "/" ||
            ch === "-" ||
            ch === "." ||
            ch === "," ||
            ch === ":" ||
            ch === ";"
          ) {
            cut = cursor;
            break;
          }
        }
        if (cut >= Math.max(1, Math.floor(take * 0.35))) take = cut;
      }
    }
    const line = remaining.slice(0, take).join("").trimEnd();
    if (line) lines.push(line);
    remaining = remaining.slice(take);
    while (remaining[0] === " ") remaining = remaining.slice(1);
  }
  if (lines.length === 0) lines.push("");
  return lines;
}

/** Wraps prose while respecting explicit newlines and the caller's measured font metrics. */
export function wrapBookText(
  value: string,
  fontSpec: BookFontSpec,
  maxWidth: number,
  measure: BookMeasureText,
): string[] {
  const normalized = normalizeProse(value);
  if (!normalized) return [];
  const lines: string[] = [];
  for (const paragraph of normalized.split(/\n+/)) {
    const text = paragraph.trim();
    if (!text) continue;
    for (const line of wrapLine(text, fontSpec, maxWidth, measure)) {
      if (line.trim()) lines.push(line);
    }
  }
  return lines;
}

function wrapCodeLine(
  value: string,
  fontSpec: BookFontSpec,
  maxWidth: number,
  measure: BookMeasureText,
): string[] {
  if (!value) return [""];
  if (measure(value, fontSpec) <= maxWidth) return [value];
  const chars = codePoints(value);
  const lines: string[] = [];
  let remaining = chars;
  while (remaining.length > 0) {
    let low = 1;
    let high = remaining.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (measure(remaining.slice(0, mid).join(""), fontSpec) <= maxWidth) low = mid;
      else high = mid - 1;
    }
    const take = Math.max(1, low);
    lines.push(remaining.slice(0, take).join(""));
    remaining = remaining.slice(take);
  }
  return lines;
}

interface FlowLine {
  text: string;
  links: BookLinkRange[];
}

function blockLabel(block: BookBlock): string {
  switch (block.type) {
    case "heading":
      return block.text;
    case "paragraph":
    case "list-item":
    case "quote":
    case "code":
      return block.text;
    case "image":
      return block.alt;
    case "table":
      return block.rows.flat().join(" ");
    default:
      return "";
  }
}

class PageBuilder {
  readonly pages: BookPage[] = [];
  private items: BookPageItem[] = [];
  private types = new Set<BookBlockType>();
  private cursor: number;
  private readonly contentBottom: number;
  private readonly settings: BookLayoutSettings;

  constructor(settings: BookLayoutSettings) {
    this.settings = settings;
    this.cursor = settings.paddingTop;
    this.contentBottom = settings.pageHeight - settings.paddingBottom;
  }

  get contentTop(): number {
    return this.settings.paddingTop;
  }

  get bottom(): number {
    return this.contentBottom;
  }

  get y(): number {
    return this.cursor;
  }

  get remaining(): number {
    return this.contentBottom - this.cursor;
  }

  get hasContent(): boolean {
    return this.items.length > 0;
  }

  add(item: BookPageItem, height: number, type: BookBlockType): void {
    this.items.push(item);
    this.types.add(type);
    this.cursor += height;
  }

  newPage(): void {
    this.pages.push({
      number: this.pages.length + 1,
      items: this.items,
      blockTypes: [...this.types],
      contentHeight: this.cursor - this.settings.paddingTop,
    });
    this.items = [];
    this.types = new Set();
    this.cursor = this.settings.paddingTop;
  }

  finish(): BookPage[] {
    if (this.items.length > 0 || this.pages.length === 0) this.newPage();
    return this.pages;
  }
}

export interface BookLayoutOptions {
  settings?: BookLayoutSettings;
  measure: BookMeasureText;
  imageMetrics?: BookImageMetricsResolver;
}

function translatePageItem(item: BookPageItem, dx: number, dy: number): BookPageItem {
  if (item.type === "text") {
    return {
      ...item,
      x: item.x + dx,
      y: item.y + dy,
      lines: item.lines.map((line) => ({
        ...line,
        x: line.x + dx,
        y: line.y + dy,
      })),
    };
  }
  if (item.type === "code") {
    return {
      ...item,
      x: item.x + dx,
      y: item.y + dy,
      lines: item.lines.map((line) => ({ ...line, x: line.x + dx, y: line.y + dy })),
    };
  }
  if (item.type === "image" || item.type === "rule") {
    return { ...item, x: item.x + dx, y: item.y + dy };
  }
  return {
    ...item,
    x: item.x + dx,
    y: item.y + dy,
    columns: item.columns.map((column) => ({ ...column, x: column.x + dx })),
    rows: item.rows.map((row) => ({
      ...row,
      y: row.y + dy,
      cells: row.cells.map((cell) => ({
        ...cell,
        x: cell.x + dx,
        lines: cell.lines.map((line) => ({ ...line, x: line.x + dx, y: line.y + dy })),
      })),
    })),
  };
}

function layoutColumns(
  blocks: readonly BookBlock[],
  options: BookLayoutOptions,
  settings: BookLayoutSettings,
): BookLayout {
  const columns = Math.max(2, Math.floor(settings.columns ?? 1));
  const gap = settings.columnGap ?? 24;
  const innerWidth = settings.pageWidth - settings.paddingLeft - settings.paddingRight;
  const columnWidth = Math.max(80, (innerWidth - gap * (columns - 1)) / columns);
  const columnHeight = settings.pageHeight - settings.paddingTop - settings.paddingBottom;
  const columnSettings: BookLayoutSettings = {
    ...settings,
    columns: 1,
    columnGap: 0,
    magazine: false,
    pageWidth: columnWidth,
    pageHeight: columnHeight,
    paddingLeft: 0,
    paddingRight: 0,
    paddingTop: 0,
    paddingBottom: 0,
    imageMaxHeight: Math.min(settings.imageMaxHeight, columnHeight * 0.7),
  };
  const flow = layoutBook(blocks, { ...options, settings: columnSettings });
  const pages: BookPage[] = [];
  for (let flowIndex = 0; flowIndex < flow.pages.length; flowIndex += 1) {
    const flowPage = flow.pages[flowIndex]!;
    const pageIndex = Math.floor(flowIndex / columns);
    const column = flowIndex % columns;
    if (!pages[pageIndex]) {
      pages.push({
        number: pageIndex + 1,
        items: [],
        blockTypes: [],
        contentHeight: 0,
      });
    }
    const target = pages[pageIndex]!;
    const dx = settings.paddingLeft + column * (columnWidth + gap);
    const dy = settings.paddingTop;
    for (const item of flowPage.items) target.items.push(translatePageItem(item, dx, dy));
    for (const type of flowPage.blockTypes) {
      if (!target.blockTypes.includes(type)) target.blockTypes.push(type);
    }
    target.contentHeight = Math.max(target.contentHeight, flowPage.contentHeight);
  }
  if (pages.length === 0) {
    pages.push({ number: 1, items: [], blockTypes: [], contentHeight: 0 });
  }
  return { pages, blockTypes: flow.blockTypes };
}

/** Paginates structured blocks into real book pages. */
export function layoutBook(blocks: readonly BookBlock[], options: BookLayoutOptions): BookLayout {
  const settings = options.settings ?? createBookLayoutSettings();
  if ((settings.columns ?? 1) > 1) return layoutColumns(blocks, options, settings);
  const measure = options.measure;
  const imageMetrics = options.imageMetrics ?? (() => null);
  const builder = new PageBuilder(settings);
  const contentWidth = settings.pageWidth - settings.paddingLeft - settings.paddingRight;
  const allTypes: BookBlockType[] = [];

  const ensureSpace = (height: number): boolean => {
    if (height <= builder.remaining) return false;
    if (builder.hasContent) builder.newPage();
    return true;
  };

  const addText = (
    block: BookBlock,
    role: BookFontRole,
    fontSpec: BookFontSpec,
    lines: FlowLine[],
    x: number,
    indentWidth: number,
    spacing: number,
    extra: Partial<Pick<BookTextItem, "level" | "ordered">> = {},
  ): void => {
    const maxWidth = contentWidth - indentWidth;
    let index = 0;
    while (index < lines.length) {
      const available = Math.floor(builder.remaining / fontSpec.lineHeight);
      if (available < 1) {
        builder.newPage();
        continue;
      }
      const count = Math.min(lines.length - index, available);
      const chunk = lines.slice(index, index + count);
      const height = chunk.length * fontSpec.lineHeight;
      const last = index + count >= lines.length;
      const pageLines: BookTextLine[] = chunk.map((line, lineIndex) => ({
        text: line.text,
        x,
        y: builder.y + lineIndex * fontSpec.lineHeight,
        width: measure(line.text, fontSpec),
        links: line.links,
      }));

      builder.add(
        {
          type: "text",
          blockType: block.type,
          role,
          ...(extra.level !== undefined ? { level: extra.level } : {}),
          ...(extra.ordered !== undefined ? { ordered: extra.ordered } : {}),
          x,
          y: builder.y,
          width: maxWidth,
          height,
          lines: pageLines,
        },
        height + (last ? spacing : 0),
        block.type,
      );
      index += count;
      if (!last) builder.newPage();
    }
  };

  for (const block of blocks) {
    allTypes.push(block.type);

    switch (block.type) {
      case "heading": {
        const fontSpec = headingFont(settings, block.level);
        const text = normalizeProse(block.text);
        if (!text) break;
        const wrapped = wrapLine(text, fontSpec, contentWidth, measure).map((line) => ({
          text: line,
          links: linkRanges(line, block),
        }));
        // Keep a heading with at least two following body lines.
        const guard = fontSpec.lineHeight + settings.fonts.body.lineHeight * 2;
        if (
          builder.hasContent &&
          builder.remaining < wrapped.length * fontSpec.lineHeight + guard
        ) {
          builder.newPage();
        }
        addText(
          block,
          `heading-${Math.min(6, Math.max(1, Math.trunc(block.level)))}` as BookFontRole,
          fontSpec,
          wrapped,
          settings.paddingLeft,
          0,
          settings.headingSpacing,
          { level: block.level },
        );
        break;
      }

      case "paragraph":
      case "quote": {
        const quote = block.type === "quote";
        const fontSpec = quote ? settings.fonts.quote : settings.fonts.body;
        const indent = quote ? settings.quoteIndent : 0;
        const text = normalizeProse(block.text);
        if (!text) break;
        const wrapped = wrapBookText(text, fontSpec, contentWidth - indent, measure).map(
          (line) => ({ text: line, links: linkRanges(line, block) }),
        );
        addText(
          block,
          quote ? "quote" : "body",
          fontSpec,
          wrapped,
          settings.paddingLeft + indent,
          indent,
          quote ? settings.quoteSpacing : settings.paragraphSpacing,
        );
        break;
      }

      case "list-item": {
        const fontSpec = settings.fonts.list;
        const marker = block.ordered ? "•" : "–";
        const text = normalizeProse(block.text);
        if (!text) break;
        const wrapped = wrapBookText(text, fontSpec, contentWidth - settings.listIndent, measure);
        const lines: FlowLine[] = wrapped.map((line, index) => ({
          text: index === 0 ? `${marker} ${line}` : line,
          links: linkRanges(line, block),
        }));
        addText(
          block,
          "list",
          fontSpec,
          lines,
          settings.paddingLeft + settings.listIndent,
          settings.listIndent,
          settings.paragraphSpacing * 0.5,
          { ordered: block.ordered },
        );
        break;
      }

      case "code": {
        const fontSpec = settings.fonts.code;
        const language = block.language?.trim() || null;
        const labelHeight = language ? fontSpec.lineHeight + 4 : 0;
        const textLines = block.text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
        const wrapped: string[] = [];
        for (const line of textLines) {
          for (const part of wrapCodeLine(
            line,
            fontSpec,
            contentWidth - settings.codePadding * 2,
            measure,
          )) {
            wrapped.push(part);
          }
        }
        const panelTop = settings.codePadding + labelHeight;
        let index = 0;
        let continuation = false;
        while (index < wrapped.length) {
          const available = Math.floor(
            (builder.remaining - settings.codePadding * 2 - labelHeight) / fontSpec.lineHeight,
          );
          if (available < 2 || (index === 0 && available < 4)) {
            if (!builder.hasContent || builder.remaining < contentWidth * 0.2) {
              builder.newPage();
              continue;
            }
            builder.newPage();
            continue;
          }
          const count = Math.min(wrapped.length - index, available);
          const chunk = wrapped.slice(index, index + count);
          const height = settings.codePadding * 2 + labelHeight + count * fontSpec.lineHeight;
          if (height > builder.remaining) {
            builder.newPage();
            continue;
          }
          const item: BookCodeItem = {
            type: "code",
            blockType: "code",
            x: settings.paddingLeft,
            y: builder.y,
            width: contentWidth,
            height,
            language,
            continuation,
            lines: chunk.map((line, lineIndex) => ({
              text: line,
              x: settings.paddingLeft + settings.codePadding,
              y: builder.y + panelTop + lineIndex * fontSpec.lineHeight,
              width: measure(line, fontSpec),
            })),
          };
          const last = index + count >= wrapped.length;
          builder.add(item, height + (last ? settings.codeSpacing : 0), "code");
          index += count;
          continuation = true;
          if (!last) builder.newPage();
        }
        break;
      }

      case "image": {
        const aux = imageMetrics(block.src);
        const ratio =
          aux && aux.width > 0 && aux.height > 0
            ? aux.width / aux.height
            : block.width && block.height && block.width > 0 && block.height > 0
              ? block.width / block.height
              : settings.imageFallbackAspect;
        let width = contentWidth;
        let height = Math.min(settings.imageMaxHeight, width / ratio);
        if (height < settings.fonts.caption.lineHeight * 2) {
          height = settings.fonts.caption.lineHeight * 2;
        }
        if (builder.remaining < height + settings.fonts.caption.lineHeight) {
          if (builder.hasContent) builder.newPage();
        }
        if (height > builder.remaining) {
          height = Math.max(settings.fonts.caption.lineHeight * 2, builder.remaining - 4);
        }
        if (height > settings.fonts.caption.lineHeight * 2) {
          builder.add(
            {
              type: "image",
              blockType: "image",
              x: settings.paddingLeft + (contentWidth - width) / 2,
              y: builder.y,
              width,
              height,
              src: block.src,
              alt: block.alt || "图片",
            },
            height + settings.imageSpacing,
            "image",
          );
        }
        break;
      }

      case "table": {
        const rows = block.rows
          .filter((row) => Array.isArray(row))
          .map((row) => row.map((cell) => String(cell ?? "")));
        if (rows.length === 0) break;
        const columnCount = Math.max(1, Math.min(8, ...rows.map((row) => row.length)));
        const normalized = rows.map((row) => {
          const cells = row.slice(0, columnCount).map((cell) => normalizeProse(cell));
          while (cells.length < columnCount) cells.push("");
          return cells;
        });
        const fontSpec = settings.fonts.table;
        const headerFont = settings.fonts["table-header"];
        const minColumn = 54;
        const natural = new Array<number>(columnCount).fill(minColumn);
        for (const row of normalized) {
          for (let column = 0; column < columnCount; column += 1) {
            const spec = column === 0 ? headerFont : fontSpec;
            natural[column] = Math.max(
              natural[column],
              measure(row[column] ?? "", spec) + settings.tableCellPaddingX * 2,
            );
          }
        }
        const gapTotal = settings.tableColumnGap * (columnCount - 1);
        const available = contentWidth - gapTotal;
        const naturalTotal = natural.reduce((sum, value) => sum + value, 0);
        let widths: number[];
        if (naturalTotal <= available) {
          const scale = available / naturalTotal;
          widths = natural.map((value) => Math.floor(value * scale));
        } else {
          const floor = Math.min(minColumn, Math.floor(available / columnCount));
          const extra = available - floor * columnCount;
          let remaining = extra;
          const weightTotal = naturalTotal || 1;
          widths = natural.map((value) => {
            const share = Math.floor((extra * value) / weightTotal);
            remaining -= share;
            return floor + share;
          });
          if (remaining > 0) widths[widths.length - 1] += remaining;
        }
        const columns: { x: number; width: number }[] = [];
        let columnX = settings.paddingLeft;
        for (let column = 0; column < columnCount; column += 1) {
          columns.push({ x: columnX, width: widths[column] ?? minColumn });
          columnX += (widths[column] ?? minColumn) + settings.tableColumnGap;
        }

        const buildRow = (cells: string[], y: number, header: boolean): BookTableRow => {
          const spec = header ? headerFont : fontSpec;
          const wrappedCells = cells.map((cell, column) =>
            wrapBookText(
              cell,
              spec,
              Math.max(12, (widths[column] ?? minColumn) - settings.tableCellPaddingX * 2),
              measure,
            ),
          );
          const lineCount = Math.max(1, ...wrappedCells.map((lines) => lines.length));
          const height = lineCount * spec.lineHeight + settings.tableCellPaddingY * 2;
          return {
            y,
            height,
            header,
            cells: wrappedCells.map((lines, column) => ({
              x: (columns[column]?.x ?? 0) + settings.tableCellPaddingX,
              width: Math.max(0, (widths[column] ?? minColumn) - settings.tableCellPaddingX * 2),
              lines: lines.map((line, lineIndex) => ({
                text: line,
                x: (columns[column]?.x ?? 0) + settings.tableCellPaddingX,
                y: y + settings.tableCellPaddingY + lineIndex * spec.lineHeight,
                width: measure(line, spec),
                links: [],
              })),
            })),
          };
        };

        const bodyRows = normalized.slice(1);
        const headerProbe = buildRow(normalized[0] ?? [], 0, true);
        let index = 0;

        const truncateRow = (row: BookTableRow, maxLines: number): BookTableRow => {
          const spec = row.header ? headerFont : fontSpec;
          const lineCount = Math.max(
            1,
            Math.min(maxLines, ...row.cells.map((cell) => cell.lines.length)),
          );
          const height = lineCount * spec.lineHeight + settings.tableCellPaddingY * 2;
          return {
            ...row,
            height,
            cells: row.cells.map((cell) => ({
              ...cell,
              lines: cell.lines.slice(0, lineCount),
            })),
          };
        };

        while (true) {
          const firstBody =
            index < bodyRows.length ? buildRow(bodyRows[index] ?? [], 0, false) : null;
          const need = headerProbe.height + (firstBody?.height ?? 0);
          if (builder.hasContent && builder.remaining < need) builder.newPage();

          const pageStart = builder.y;
          let used = 0;
          const rows: BookTableRow[] = [];
          const header = buildRow(normalized[0] ?? [], pageStart, true);
          rows.push(header);
          used += header.height;

          while (index < bodyRows.length) {
            const row = buildRow(bodyRows[index] ?? [], pageStart + used, false);
            if (used + row.height > builder.bottom - pageStart) {
              if (rows.length === 1) {
                // Only the header fits; force one truncated body row so progress is guaranteed.
                const room = builder.bottom - pageStart - used - settings.tableCellPaddingY * 2;
                const maxLines = Math.max(1, Math.floor(room / fontSpec.lineHeight));
                const forced = truncateRow(row, maxLines);
                rows.push(forced);
                used += forced.height;
                index += 1;
              }
              break;
            }
            rows.push(row);
            used += row.height;
            index += 1;
          }

          const last = index >= bodyRows.length;
          builder.add(
            {
              type: "table",
              blockType: "table",
              x: settings.paddingLeft,
              y: pageStart,
              width: contentWidth,
              height: used,
              columns,
              rows,
            },
            used + settings.tableSpacing,
            "table",
          );
          if (last) break;
          builder.newPage();
        }
        break;
      }

      case "rule": {
        const height = 24;
        if (builder.remaining < height && builder.hasContent) builder.newPage();
        builder.add(
          {
            type: "rule",
            blockType: "rule",
            x: settings.paddingLeft,
            y: builder.y + height / 2,
            width: contentWidth,
            height: 2,
          },
          height,
          "rule",
        );
        break;
      }

      default:
        break;
    }
  }

  const pages = builder.finish();
  return { pages, blockTypes: allTypes };
}

/** Block types visible on one rendered page, used by the engine's diagnostics. */
export function pageBlockTypes(page: BookPage | null | undefined): BookBlockType[] {
  return page ? [...page.blockTypes] : [];
}

/** Stable summary of a block for diagnostics/tests. */
export function describeBookBlock(block: BookBlock): string {
  return `${block.type}:${blockLabel(block).slice(0, 48)}`;
}
