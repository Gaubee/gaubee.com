/**
 * 真实书册排版数据（2026-12-14，Owner）。
 *
 * 从已渲染文章正文（`.read-body`）提取引擎可直接绘制的 BookBlock 结构：
 * - 只读 DOM：不执行、不插入任何 HTML，输出纯文本与纯数据，杜绝 active HTML。
 * - 不使用 innerText：DOM 未布局时 innerText 退化为 textContent，会丢块结构；
 *   这里逐节点递归，块级元素独立成块。
 * - 链接与图片只保留 http(s) 绝对地址；javascript:/data:/vbscript: 等一律丢弃。
 * - 代码块保留缩进与换行；其余块文本折叠空白为单行。
 * - 结构化 blocks 是书册唯一真源，不得再 flatten 成纯文本分页。
 *
 * 原始需求：`src/lib/spatial-room/content.ts` 的 paginateArticleText 只服务旧纯文本
 * 路径；新书册路径由 adapter 调 `extractBookContent`，标题/导语由 adapter 另行补充。
 */

/** 块内可见链接（只含安全的 http/https 绝对地址）。 */
export interface BookLink {
  text: string;
  href: string;
}

/** 所有块可选的链接集合；无链接时不输出该字段。 */
export interface BookBlockBase {
  links?: BookLink[];
}

export interface BookHeadingBlock extends BookBlockBase {
  type: "heading";
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
}

export interface BookParagraphBlock extends BookBlockBase {
  type: "paragraph";
  text: string;
}

export interface BookListItemBlock extends BookBlockBase {
  type: "list-item";
  text: string;
  ordered: boolean;
}

export interface BookQuoteBlock extends BookBlockBase {
  type: "quote";
  text: string;
}

export interface BookCodeBlock extends BookBlockBase {
  type: "code";
  /** 原始代码文本：保留缩进、换行；末尾不保留多余空行。 */
  text: string;
  language: string | null;
}

export interface BookImageBlock extends BookBlockBase {
  type: "image";
  /** 安全的 http/https 绝对地址。 */
  src: string;
  alt: string;
  width?: number;
  height?: number;
}

export interface BookTableBlock extends BookBlockBase {
  type: "table";
  /** 每行若干单元格；单元格文本折叠空白。 */
  rows: string[][];
}

export interface BookRuleBlock extends BookBlockBase {
  type: "rule";
}

export type BookBlock =
  | BookHeadingBlock
  | BookParagraphBlock
  | BookListItemBlock
  | BookQuoteBlock
  | BookCodeBlock
  | BookImageBlock
  | BookTableBlock
  | BookRuleBlock;

interface ExtractContext {
  baseUrl: URL;
  blocks: BookBlock[];
}

interface InlineBuffer {
  text: string;
  links: BookLink[];
}

interface InlineOptions {
  /** 额外的子树跳过规则（例如列表项里不重复收嵌套列表的正文）。 */
  skip?: (element: Element) => boolean;
  /** 是否把图片 alt 当作行内文本（列表正文通常不需要）。 */
  includeImageAlt?: boolean;
}

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

/** 这些元素不是正文：脚本、样式、交互控件、媒体嵌入与替换内容。 */
const SKIP_TAGS = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "iframe",
  "object",
  "embed",
  "canvas",
  "svg",
  "video",
  "audio",
  "source",
  "track",
  "link",
  "meta",
  "base",
  "title",
  "head",
  "input",
  "textarea",
  "select",
  "option",
  "optgroup",
  "button",
  "form",
]);

/** 块级元素：进入时先冲刷当前段落，避免行内文本跨块粘连。 */
const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "caption",
  "dd",
  "details",
  "dialog",
  "div",
  "dl",
  "dt",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hgroup",
  "hr",
  "li",
  "main",
  "menu",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "summary",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "ul",
]);

/**
 * 把链接/图片候选值解析成安全的 http(s) 绝对地址。
 *
 * - 相对路径、协议相对地址（`//host/x`）、锚点都以 `baseUrl` 为基准补全。
 * - 只允许 http: 与 https:；mailto:/tel:/javascript:/data:/file:/blob: 等返回 null。
 * - `baseUrl` 本身不合法时 fail-closed，返回 null。
 */
export function resolveBookUrl(
  raw: string | null | undefined,
  baseUrl: string | URL,
): string | null {
  const value = raw?.trim();
  if (!value) return null;

  let base: URL;
  try {
    base = typeof baseUrl === "string" ? new URL(baseUrl) : baseUrl;
  } catch {
    return null;
  }

  let resolved: URL;
  try {
    resolved = new URL(value, base);
  } catch {
    return null;
  }

  return resolved.protocol === "http:" || resolved.protocol === "https:" ? resolved.href : null;
}

/** 非代码块文本的空白规则：连续空白（含换行、NBSP、全角空格）折叠为一个半角空格。 */
export function normalizeBookText(value: string): string {
  return value
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 把真实文章 DOM 提取为书册块序列。
 *
 * 期望 `body` 是文章正文容器（生产路径为 `.read-body`）。纯同步函数，不依赖布局；
 * 调用方可以传入 `DOMParser` 解析出的游离 DOM。标题与导语由 adapter 自行追加。
 */
export function extractBookContent(body: HTMLElement, baseUrl: string): BookBlock[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }

  const context: ExtractContext = { baseUrl: base, blocks: [] };
  walkFlow(body, context, false);
  return context.blocks;
}

function createBuffer(): InlineBuffer {
  return { text: "", links: [] };
}

function pushLink(links: BookLink[], link: BookLink | null): void {
  if (!link || !link.text) return;
  if (links.some((entry) => entry.href === link.href && entry.text === link.text)) return;
  links.push(link);
}

function linksField(links: BookLink[]): Pick<BookBlockBase, "links"> {
  return links.length > 0 ? { links } : {};
}

function shouldSkipElement(element: Element): boolean {
  if (SKIP_TAGS.has(element.localName)) return true;
  if (element.hasAttribute("hidden")) return true;
  return element.classList.contains("x-arch-orig");
}

function isBlockTag(tag: string): boolean {
  return BLOCK_TAGS.has(tag);
}

/** 递归收集一段 flow 的子节点；块级元素会先冲刷当前段落再独立成块。 */
function walkFlow(container: ParentNode, context: ExtractContext, quote: boolean): void {
  const buffer = createBuffer();
  const flush = (): void => {
    const text = normalizeBookText(buffer.text);
    const links = buffer.links;
    buffer.text = "";
    buffer.links = [];
    if (!text) return;
    context.blocks.push(
      quote
        ? { type: "quote", text, ...linksField(links) }
        : { type: "paragraph", text, ...linksField(links) },
    );
  };

  for (const child of Array.from(container.childNodes)) {
    walkNode(child, buffer, context, quote, null, flush);
  }
  flush();
}

function walkNode(
  node: Node,
  buffer: InlineBuffer,
  context: ExtractContext,
  quote: boolean,
  activeLink: BookLink | null,
  flush: () => void,
): void {
  if (node.nodeType === TEXT_NODE) {
    buffer.text += node.textContent ?? "";
    return;
  }
  if (node.nodeType !== ELEMENT_NODE) return;

  const element = node as Element;
  if (shouldSkipElement(element)) return;

  if (element.classList.contains("code-block")) {
    flush();
    pushCodeBlock(element, context);
    return;
  }

  const tag = element.localName;
  switch (tag) {
    case "br":
      buffer.text += " ";
      return;
    case "img":
    case "picture":
      flush();
      pushImage(element, context, activeLink);
      return;
    case "a": {
      const link = linkFromAnchor(element, context);
      const childLink = link ?? activeLink;
      for (const child of Array.from(element.childNodes)) {
        walkNode(child, buffer, context, quote, childLink, flush);
      }
      pushLink(buffer.links, link);
      return;
    }
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      flush();
      pushHeading(element, context);
      return;
    case "hr":
      flush();
      context.blocks.push({ type: "rule" });
      return;
    case "p":
      flush();
      walkFlow(element, context, quote);
      return;
    case "ul":
    case "ol":
      flush();
      pushList(element, context);
      return;
    case "blockquote":
      flush();
      walkFlow(element, context, true);
      return;
    case "pre":
      flush();
      pushCodeBlock(element, context);
      return;
    case "table":
      flush();
      pushTable(element, context);
      return;
    case "figure":
      flush();
      pushFigure(element, context, activeLink);
      return;
    default:
      if (isBlockTag(tag)) {
        flush();
        handleBlockElement(element, context, quote);
        return;
      }
      for (const child of Array.from(element.childNodes)) {
        walkNode(child, buffer, context, quote, activeLink, flush);
      }
  }
}

function handleBlockElement(element: Element, context: ExtractContext, quote: boolean): void {
  if (element.classList.contains("code-block")) {
    pushCodeBlock(element, context);
    return;
  }

  const tag = element.localName;
  switch (tag) {
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      pushHeading(element, context);
      return;
    case "p":
      walkFlow(element, context, quote);
      return;
    case "ul":
    case "ol":
      pushList(element, context);
      return;
    case "blockquote":
      walkFlow(element, context, true);
      return;
    case "pre":
      pushCodeBlock(element, context);
      return;
    case "table":
      pushTable(element, context);
      return;
    case "figure":
      pushFigure(element, context, null);
      return;
    case "picture":
    case "img":
      pushImage(element, context, null);
      return;
    case "hr":
      context.blocks.push({ type: "rule" });
      return;
    default:
      walkFlow(element, context, quote);
  }
}

function pushHeading(element: Element, context: ExtractContext): void {
  const level = Number.parseInt(element.localName.slice(1), 10);
  if (level < 1 || level > 6) return;

  const inline = collectInline(element, context);
  const text = normalizeBookText(inline.text);
  if (!text) return;

  context.blocks.push({
    type: "heading",
    level: level as BookHeadingBlock["level"],
    text,
    ...linksField(inline.links),
  });
}

function pushList(list: Element, context: ExtractContext): void {
  const ordered = list.localName === "ol";

  for (const item of Array.from(list.children)) {
    if (item.localName !== "li") continue;

    const inline = collectInline(item, context, {
      skip: isListInlineSkip,
      includeImageAlt: false,
    });
    const text = normalizeBookText(inline.text);
    if (text) {
      context.blocks.push({
        type: "list-item",
        text,
        ordered,
        ...linksField(inline.links),
      });
    }

    for (const image of collectInlineImages(item)) {
      pushImage(image, context, null);
    }

    for (const child of Array.from(item.children)) {
      if (isNestedListBlock(child)) handleBlockElement(child, context, false);
    }
  }
}

function pushFigure(figure: Element, context: ExtractContext, activeLink: BookLink | null): void {
  const captionElement = figure.querySelector("figcaption");
  const caption = captionElement ? normalizeBookText(textContentOf(captionElement)) : "";

  for (const image of Array.from(figure.querySelectorAll("img"))) {
    if (image.closest("figure") !== figure || hasSkippedAncestor(image)) continue;
    pushImage(image, context, activeLink, caption);
  }
}

function pushImage(
  root: Element,
  context: ExtractContext,
  activeLink: BookLink | null,
  caption = "",
): void {
  const image = root.localName === "img" ? root : root.querySelector("img");
  if (!image || hasSkippedAncestor(image)) return;

  const src = resolveBookUrl(imageSource(image), context.baseUrl);
  if (!src) return;

  const alt = imageAlt(image) || normalizeBookText(caption);
  const width = parseDimension(image.getAttribute("width"));
  const height = parseDimension(image.getAttribute("height"));
  const link = activeLink ?? linkFromAncestor(image, context);
  const links: BookLink[] = [];
  if (link) pushLink(links, { text: alt || link.text, href: link.href });

  context.blocks.push({
    type: "image",
    src,
    alt,
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...linksField(links),
  });
}

function pushTable(table: Element, context: ExtractContext): void {
  const rows = Array.from((table as HTMLTableElement).rows).map((row) =>
    Array.from(row.cells).map((cell) => normalizeBookText(textContentOf(cell))),
  );
  if (rows.length === 0 || rows.every((row) => row.every((cell) => cell.length === 0))) return;

  const links: BookLink[] = [];
  for (const anchor of Array.from(table.querySelectorAll("a[href]"))) {
    if (hasSkippedAncestor(anchor)) continue;
    pushLink(links, linkFromAnchor(anchor, context));
  }

  context.blocks.push({ type: "table", rows, ...linksField(links) });
}

function pushCodeBlock(container: Element, context: ExtractContext): void {
  const codeBlock = container.closest(".code-block") ?? container;
  const codeElement = codeBlock.matches("pre")
    ? (codeBlock.querySelector("code") ?? codeBlock)
    : (codeBlock.querySelector("pre code") ??
      codeBlock.querySelector("pre") ??
      codeBlock.querySelector("code") ??
      codeBlock);

  const lines = Array.from(codeElement.querySelectorAll(".line"));
  const raw =
    lines.length > 0
      ? lines.map((line) => line.textContent ?? "").join("\n")
      : (codeElement.textContent ?? "");
  const text = raw.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!text.trim()) return;

  context.blocks.push({
    type: "code",
    text,
    language: detectLanguage(codeBlock, codeElement),
  });
}

function detectLanguage(container: Element, codeElement: Element): string | null {
  const dataLang = normalizeBookText(container.getAttribute("data-lang") ?? "");
  if (dataLang) return dataLang.toLowerCase();

  const classes = [
    codeElement.getAttribute("class") ?? "",
    codeElement.parentElement?.getAttribute("class") ?? "",
  ].join(" ");
  const match = /(?:^|\s)(?:language|lang)-([a-z0-9_+#.-]+)/i.exec(classes);
  if (match?.[1]) return match[1].toLowerCase();

  const label = normalizeBookText(container.querySelector(".code-lang")?.textContent ?? "");
  return label ? label.toLowerCase() : null;
}

/** 行内收集：文本 + 链接；块级元素周围补空格，避免跨块粘连。 */
function collectInline(
  root: Element,
  context: ExtractContext,
  options: InlineOptions = {},
): { text: string; links: BookLink[] } {
  const result: { text: string; links: BookLink[] } = { text: "", links: [] };

  const visit = (node: Node): void => {
    if (node.nodeType === TEXT_NODE) {
      result.text += node.textContent ?? "";
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;

    const element = node as Element;
    if (shouldSkipElement(element) || options.skip?.(element)) return;

    const tag = element.localName;
    if (tag === "br") {
      result.text += " ";
      return;
    }
    if (tag === "img") {
      if (options.includeImageAlt !== false) result.text += ` ${imageAlt(element)} `;
      return;
    }
    if (tag === "picture") {
      const image = element.querySelector("img");
      if (image && options.includeImageAlt !== false) result.text += ` ${imageAlt(image)} `;
      return;
    }
    if (tag === "a") {
      const link = linkFromAnchor(element, context);
      for (const child of Array.from(element.childNodes)) visit(child);
      pushLink(result.links, link);
      return;
    }

    const block = isBlockTag(tag);
    if (block) result.text += " ";
    for (const child of Array.from(element.childNodes)) visit(child);
    if (block) result.text += " ";
  };

  for (const child of Array.from(root.childNodes)) visit(child);
  return result;
}

/** 纯文本递归（表格单元格、figcaption、链接文本）：不保留 HTML 结构。 */
function textContentOf(
  element: Element,
  options: { skip?: (child: Element) => boolean; includeImageAlt?: boolean } = {},
): string {
  let text = "";

  const visit = (node: Node): void => {
    if (node.nodeType === TEXT_NODE) {
      text += node.textContent ?? "";
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;

    const child = node as Element;
    if (shouldSkipElement(child) || options.skip?.(child)) return;

    const tag = child.localName;
    if (tag === "br") {
      text += " ";
      return;
    }
    if (tag === "img") {
      if (options.includeImageAlt !== false) text += ` ${imageAlt(child)} `;
      return;
    }
    if (tag === "picture") {
      const image = child.querySelector("img");
      if (image && options.includeImageAlt !== false) text += ` ${imageAlt(image)} `;
      return;
    }

    const block = isBlockTag(tag);
    if (block) text += " ";
    for (const nested of Array.from(child.childNodes)) visit(nested);
    if (block) text += " ";
  };

  for (const child of Array.from(element.childNodes)) visit(child);
  return text;
}

function linkFromAnchor(anchor: Element, context: ExtractContext): BookLink | null {
  const href = resolveBookUrl(anchor.getAttribute("href"), context.baseUrl);
  if (!href) return null;

  const text =
    normalizeBookText(textContentOf(anchor)) ||
    normalizeBookText(anchor.getAttribute("aria-label") ?? "") ||
    normalizeBookText(anchor.getAttribute("title") ?? "") ||
    href;
  return { text, href };
}

function linkFromAncestor(element: Element, context: ExtractContext): BookLink | null {
  const anchor = element.closest("a[href]");
  return anchor ? linkFromAnchor(anchor, context) : null;
}

function imageAlt(image: Element): string {
  return normalizeBookText(image.getAttribute("alt") ?? "");
}

function imageSource(image: Element): string | null {
  const src = image.getAttribute("src");
  if (src?.trim()) return src;

  const dataSrc = image.getAttribute("data-src");
  if (dataSrc?.trim()) return dataSrc;

  const srcset = image.getAttribute("srcset");
  const candidate = srcset?.split(",")[0]?.trim().split(/\s+/)[0];
  return candidate || null;
}

function parseDimension(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function hasSkippedAncestor(element: Element): boolean {
  let current: Element | null = element;
  while (current) {
    if (shouldSkipElement(current)) return true;
    current = current.parentElement;
  }
  return false;
}

/** 列表项正文收文本时跳过嵌套块；这些块由 handleBlockElement 独立处理。 */
function isListInlineSkip(element: Element): boolean {
  if (element.classList.contains("code-block") || element.classList.contains("table-block")) {
    return true;
  }
  if (element.matches("ul, ol, blockquote, pre, table, figure, picture, img")) return true;
  return isNestedListBlock(element);
}

/** 列表项里需要独立处理、且不能重复收进列表正文的嵌套块。 */
function isNestedListBlock(element: Element): boolean {
  if (element.classList.contains("code-block") || element.classList.contains("table-block")) {
    return true;
  }
  if (element.matches("ul, ol, blockquote, pre, table, figure, hr")) return true;
  if (element.matches("div, section, article, aside, header, footer, main, nav")) {
    return Boolean(
      element.querySelector(
        "ul, ol, blockquote, pre, table, figure, picture, img, .code-block, .table-block, hr",
      ),
    );
  }
  return false;
}

/** 列表项里嵌在普通段落中的图片；嵌套列表/引用/表格里的图片交给各自的块处理。 */
function collectInlineImages(root: Element): Element[] {
  const images: Element[] = [];

  const visit = (node: Node): void => {
    if (node.nodeType !== ELEMENT_NODE) return;

    const element = node as Element;
    if (shouldSkipElement(element) || isNestedListBlock(element)) return;

    if (element.localName === "img") {
      images.push(element);
      return;
    }
    if (element.localName === "picture") {
      const image = element.querySelector("img");
      if (image) images.push(image);
      return;
    }

    for (const child of Array.from(element.childNodes)) visit(child);
  };

  for (const child of Array.from(root.childNodes)) visit(child);
  return images;
}
