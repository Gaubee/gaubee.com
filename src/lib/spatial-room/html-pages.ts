/**
 * HTML 书页（2026-12-16）。
 *
 * 同一份语义化 HTML/CSS 既服务原生 HTML-in-canvas，也服务不支持时的 SVG
 * foreignObject 光栅化回退（以及 Canvas 2D 最终回退）。书页排版坐标来自
 * `book-layout` 的分页结果，最终字形、链接、表格、代码块与图片由浏览器
 * HTML/CSS 引擎渲染：原生路径用 `ctx.drawElementImage()` 直接绘制，不再
 * 手工光栅化；回退路径才把 HTML 序列化进 SVG foreignObject。
 */
import type { BookLayoutProfile, BookLayoutSettings } from "./book-layout";
import type { BookPage, BookPageItem, BookTextItem, BookTextLine } from "./book-layout";
import type { PageMeta, PagePalette } from "./three-pages";

export type { BookLayoutProfile };

const SANS_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Source Han Sans SC", "Helvetica Neue", Arial, sans-serif';
const SERIF_STACK =
  '"Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", Georgia, "Times New Roman", serif';
const MONO_STACK =
  '"SFMono-Regular", "JetBrains Mono", "Cascadia Code", "Noto Sans Mono CJK SC", Menlo, Consolas, monospace';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface HtmlPageOptions {
  page: BookPage | null;
  meta: PageMeta;
  palette: PagePalette;
  settings: BookLayoutSettings;
  /** Resolved data URLs for image items on this page, keyed by source URL (raster fallback). */
  images?: Record<string, string>;
  /** Overrides `images` lookup; native HTML-in-canvas uses the original URL directly. */
  resolveImage?: (src: string) => string | null;
  /** Adds target=_blank/rel=noopener for links outside the current origin. */
  isExternalLink?: (href: string) => boolean;
}

function lineHtml(line: BookTextLine, isExternalLink?: (href: string) => boolean): string {
  const text = line.text;
  if (!line.links.length) return escapeHtml(text);
  const ranges = [...line.links]
    .filter((range) => range.start >= 0 && range.end > range.start && range.start < text.length)
    .sort((a, b) => a.start - b.start);
  let html = "";
  let cursor = 0;
  for (const range of ranges) {
    const start = Math.max(cursor, range.start);
    const end = Math.min(text.length, range.end);
    if (end <= start) continue;
    if (start > cursor) html += escapeHtml(text.slice(cursor, start));
    const external = isExternalLink?.(range.href) ?? false;
    html += `<a class="book-link" href="${escapeHtml(range.href)}"${
      external ? ' target="_blank" rel="noopener noreferrer"' : ""
    }>${escapeHtml(text.slice(start, end))}</a>`;
    cursor = end;
  }
  if (cursor < text.length) html += escapeHtml(text.slice(cursor));
  return html;
}

function fontForRole(settings: BookLayoutSettings, role: BookTextItem["role"]) {
  return settings.fonts[role] ?? settings.fonts.body;
}

function isHeadingRole(role: BookTextItem["role"]): boolean {
  return role.startsWith("heading");
}

function textItemHtml(
  item: BookTextItem,
  settings: BookLayoutSettings,
  isExternalLink?: (href: string) => boolean,
): string {
  const spec = fontForRole(settings, item.role);
  const colorRole =
    item.role === "quote" || item.role === "caption" || item.role === "meta"
      ? "is-muted"
      : "is-ink";
  const heading = isHeadingRole(item.role);
  const tag = heading
    ? `h${Math.min(6, Math.max(1, item.level ?? (Number(item.role.slice(-1)) || 2)))}`
    : item.role === "quote"
      ? "blockquote"
      : "p";
  const style = [
    `left:${item.x}px`,
    `top:${item.y}px`,
    `width:${item.width}px`,
    `height:${item.height}px`,
    `font-size:${spec.size}px`,
    `font-weight:${spec.weight}`,
    `line-height:${spec.lineHeight}px`,
  ].join(";");
  const classes = [
    "item",
    "text-item",
    `role-${item.role}`,
    colorRole,
    heading ? "is-heading" : "",
    item.role === "quote" ? "is-quote" : "",
    item.role === "list" ? "is-list" : "",
    item.level === 1 ? "is-h1" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const lines = item.lines
    .map((line, index) => {
      let content = lineHtml(line, isExternalLink);
      if (item.role === "list" && index === 0 && line.links.length === 0) {
        const marker = line.text.trimStart()[0];
        if (marker === "•" || marker === "–" || marker === "-") {
          const leading = line.text.length - line.text.trimStart().length;
          const raw = line.text.slice(leading);
          const rest = raw.slice(1).replace(/^\s+/, "");
          content = `<span class="list-marker">${escapeHtml(marker)}</span>${
            rest ? ` ${escapeHtml(rest)}` : ""
          }`;
        }
      }
      return `<span class="line" style="display:block;height:${spec.lineHeight}px">${content}</span>`;
    })
    .join("");
  const quoteBar = item.role === "quote" ? '<i class="quote-bar"></i>' : "";
  const headingBar = item.level === 1 ? '<i class="heading-bar"></i>' : "";
  return `<${tag} class="${classes}" style="${style}">${quoteBar}${headingBar}${lines}</${tag}>`;
}

function itemHtml(
  item: BookPageItem,
  settings: BookLayoutSettings,
  resolveImage: (src: string) => string | null,
  isExternalLink?: (href: string) => boolean,
): string {
  switch (item.type) {
    case "text":
      return textItemHtml(item, settings, isExternalLink);
    case "code": {
      const spec = settings.fonts.code;
      const lines = item.lines
        .map((line) => {
          const relativeX = Math.max(0, line.x - item.x);
          const relativeY = Math.max(0, line.y - item.y);
          return `<div class="code-line" style="left:${relativeX}px;top:${relativeY}px">${escapeHtml(
            line.text,
          )}</div>`;
        })
        .join("");
      const language =
        item.language && !item.continuation
          ? `<div class="code-lang">${escapeHtml(item.language)}<i></i></div>`
          : "";
      const style = [
        `left:${item.x}px`,
        `top:${item.y}px`,
        `width:${item.width}px`,
        `height:${item.height}px`,
        `font-size:${spec.size}px`,
        `font-weight:${spec.weight}`,
        `line-height:${spec.lineHeight}px`,
      ].join(";");
      return `<div class="item code-item" style="${style}">${language}${lines}</div>`;
    }
    case "image": {
      const src = resolveImage(item.src);
      const content = src
        ? `<img class="image-art" src="${escapeHtml(src)}" alt="${escapeHtml(item.alt)}" />`
        : `<span class="image-alt">图片 · ${escapeHtml(item.alt)}</span>`;
      return `<figure class="item image-item" style="left:${item.x}px;top:${item.y}px;width:${item.width}px;height:${item.height}px">${content}</figure>`;
    }
    case "table": {
      const rowsHtml = item.rows
        .map((row) => {
          const rowStyle = `left:0px;top:${row.y - item.y}px;width:${item.width}px;height:${row.height}px`;
          const cells = row.cells
            .map((cell) => {
              const spec = row.header ? settings.fonts["table-header"] : settings.fonts.table;
              const cellX = cell.x - item.x;
              const cellWidth = cell.width;
              const lines = cell.lines
                .map((line) => {
                  const x = line.x - item.x - cellX;
                  const y = (line.y ?? row.y) - row.y;
                  return `<div class="table-line" style="left:${x}px;top:${y}px;font-size:${spec.size}px;font-weight:${spec.weight};line-height:${spec.lineHeight}px">${escapeHtml(
                    line.text,
                  )}</div>`;
                })
                .join("");
              return `<div class="table-cell" style="left:${cellX}px;width:${cellWidth}px">${lines}</div>`;
            })
            .join("");
          return `<div class="table-row${row.header ? " is-header" : ""}" style="${rowStyle}">${cells}</div>`;
        })
        .join("");
      return `<div class="item table-item" style="left:${item.x}px;top:${item.y}px;width:${item.width}px;height:${item.height}px">${rowsHtml}</div>`;
    }
    case "rule":
      return `<div class="item rule-item" style="left:${item.x}px;top:${item.y}px;width:${item.width}px;height:${Math.max(
        1,
        item.height,
      )}px"></div>`;
    default:
      return "";
  }
}

/** CSS shared by native HTML-in-canvas and SVG/Canvas fallbacks; scoped to `.book-page`. */
export function buildBookPageCss(palette: PagePalette, settings: BookLayoutSettings): string {
  const left = `${settings.paddingLeft}px`;
  const right = `${settings.paddingRight}px`;
  return `
  .book-page, .book-page * { box-sizing: border-box; margin: 0; padding: 0; }
  .book-page {
    position: relative; width: ${settings.pageWidth}px; height: ${settings.pageHeight}px;
    overflow: hidden; background: ${palette.paper}; color: ${palette.ink};
    font-family: ${SANS_STACK}; font-synthesis: none;
    -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision;
    user-select: text; -webkit-user-select: text; -webkit-touch-callout: default;
    touch-action: auto; cursor: default;
  }
  .book-page::before {
    content: ""; position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(135deg, rgba(255,255,255,.28) 0%, rgba(255,255,255,0) 55%, rgba(100,80,55,.07) 100%);
  }
  .book-page .running-head { position: absolute; left: ${left}; right: ${right}; top: 20px; height: 44px; }
  .book-page .running-top { display: flex; justify-content: space-between; align-items: baseline; gap: 14px;
    color: ${palette.muted}; font-size: 12px; font-weight: 500; line-height: 17px; white-space: nowrap; }
  .book-page .running-source { overflow: hidden; text-overflow: ellipsis; max-width: 360px; }
  .book-page .running-date { overflow: hidden; text-overflow: ellipsis; max-width: 210px; text-align: right; flex: none; }
  .book-page .running-title { margin-top: 2px; color: ${palette.ink}; font-family: ${SERIF_STACK};
    font-size: 16px; font-weight: 600; line-height: 21px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .book-page .header-rule { position: absolute; left: ${left}; right: ${right}; top: 68px;
    height: 1.5px; background: ${palette.border}; }
  .book-page .footer-rule { position: absolute; left: ${left}; right: ${right};
    bottom: ${settings.paddingBottom}px; height: 1px; background: ${palette.border}; }
  .book-page .running-foot { position: absolute; left: ${left}; right: ${right};
    bottom: 16px; display: flex; justify-content: space-between; gap: 16px;
    color: ${palette.muted}; font-size: 12px; font-weight: 500; line-height: 17px; white-space: nowrap; }
  .book-page .item { position: absolute; }
  .book-page .text-item { overflow: visible; font-family: ${SANS_STACK}; }
  .book-page .text-item.is-heading { font-family: ${SERIF_STACK}; }
  .book-page .text-item.is-muted { color: ${palette.muted}; }
  .book-page .text-item.is-ink { color: ${palette.ink}; }
  .book-page .text-item .line { display: block; white-space: pre; overflow: visible; }
  .book-page .text-item.is-quote { color: ${palette.muted}; }
  .book-page .quote-bar { position: absolute; left: -14px; top: 3px; bottom: 5px; width: 3px; background: ${palette.accentAlt}; }
  .book-page .heading-bar { position: absolute; left: 0; top: -8px; width: 32px; height: 3px; background: ${palette.accent}; }
  .book-page .book-link { color: ${palette.accent}; text-decoration: underline; text-decoration-thickness: 1.5px; text-underline-offset: 3px; cursor: pointer; }
  .book-page .book-link:hover { color: ${palette.accentAlt}; }
  .book-page .list-marker { color: ${palette.accentAlt}; font-weight: 600; }
  .book-page .code-item { background: ${palette.chip}; border: 1.5px solid ${palette.border}; border-radius: 7px; overflow: hidden;
    color: ${palette.ink}; font-family: ${MONO_STACK}; }
  .book-page .code-lang { position: absolute; left: 16px; top: 10px; color: ${palette.muted}; font-family: ${SANS_STACK};
    font-size: 13px; font-weight: 500; line-height: 17px; letter-spacing: .04em; z-index: 1; }
  .book-page .code-lang i { display: block; width: 100%; height: 1px; margin-top: 6px; background: ${palette.border}; }
  .book-page .code-line { position: absolute; white-space: pre; color: ${palette.ink}; }
  .book-page .image-item { background: ${palette.chip}; border: 2px solid ${palette.border}; border-radius: 6px; overflow: hidden;
    display: flex; align-items: center; justify-content: center; }
  .book-page .image-art { width: 100%; height: 100%; object-fit: contain; display: block; -webkit-user-drag: none; }
  .book-page .image-alt { color: ${palette.muted}; font-size: 18px; font-weight: 500; }
  .book-page .table-item { overflow: hidden; color: ${palette.ink}; }
  .book-page .table-row { position: absolute; border-bottom: 1px solid ${palette.border}; }
  .book-page .table-row.is-header { background: ${palette.chip}; }
  .book-page .table-cell { position: absolute; top: 0; height: 100%; border-right: 1px solid ${palette.border}; }
  .book-page .table-cell:last-child { border-right: 0; }
  .book-page .table-line { position: absolute; white-space: pre; }
  .book-page .rule-item { background: ${palette.border}; }
  .book-page .empty-page { position: absolute; left: ${left}; right: ${right}; top: 50%; transform: translateY(-50%);
    text-align: center; color: ${palette.muted}; font-size: 22px; font-weight: 500; }
  `;
}

/** Inner DOM content of `.book-page` (header, items, footer). */
export function buildBookPageContent(options: HtmlPageOptions): string {
  const { page, meta, palette, settings, images = {} } = options;
  const resolveImage = options.resolveImage ?? ((src: string) => images[src] ?? null);
  const items = page
    ? page.items
        .map((item) => itemHtml(item, settings, resolveImage, options.isExternalLink))
        .join("")
    : `<div class="empty-page">${meta.pageCount > 1 ? "正在准备下一页" : "正在准备书页"}</div>`;
  return `
    <div class="running-head">
      <div class="running-top">
        <span class="running-source">${escapeHtml(meta.source || "海景书房")}</span>
        <span class="running-date">${escapeHtml(meta.date)}</span>
      </div>
      <div class="running-title">${escapeHtml(meta.title)}</div>
    </div>
    <div class="header-rule"></div>
    ${items}
    <div class="footer-rule"></div>
    <div class="running-foot">
      <span>gaubee.com · 空间书房</span>
      <span>第 ${meta.pageNumber} 页 / 共 ${meta.pageCount} 页</span>
    </div>`;
}

/** Complete self-contained HTML fragment used by SVG-foreignObject rasterization fallback. */
export function buildBookPageHtml(options: HtmlPageOptions): string {
  return `<style>${buildBookPageCss(options.palette, options.settings)}</style>
  <div class="book-page">${buildBookPageContent(options)}</div>`;
}

export interface RasterizePageOptions {
  width: number;
  height: number;
  scale: number;
}

/** Rasterizes the HTML page fragment into an offscreen canvas via SVG foreignObject (fallback). */
export async function rasterizeHtmlPage(
  canvas: HTMLCanvasElement,
  html: string,
  options: RasterizePageOptions,
): Promise<void> {
  const targetWidth = Math.round(options.width * options.scale);
  const targetHeight = Math.round(options.height * options.scale);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${targetWidth}" height="${targetHeight}" viewBox="0 0 ${options.width} ${options.height}"><foreignObject x="0" y="0" width="${options.width}" height="${options.height}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${options.width}px;height:${options.height}px;">${html}</div></foreignObject></svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const image = new Image();
  image.decoding = "async";
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("HTML page rasterization failed"));
    image.src = url;
  });
  if (canvas.width !== targetWidth) canvas.width = targetWidth;
  if (canvas.height !== targetHeight) canvas.height = targetHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable for HTML page rasterization");
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(image, 0, 0, targetWidth, targetHeight);
  ctx.restore();
}
