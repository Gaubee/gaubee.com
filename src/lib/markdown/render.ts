/**
 * 纯 Markdown 渲染函数（构建期 SSG 用）。
 *
 * 构建期（SSG +page.server.ts）调用，把 markdown 预渲染成 HTML 字符串，
 * 让文章正文进入静态 HTML（SEO 关键）。代码块用 Shiki 高亮。
 *
 * 说明：
 * - marked 的 renderer 始终同步返回 string（async renderer 在 marked v18
 *   实测会输出 [object Promise]）。
 * - 因此本函数保持同步签名。调用方需在调用前 `await ensureShikiLoaded()`
 *   确保 Shiki highlighter 已加载（否则代码块退回 plain code）。
 * - 客户端 MarkdownViewer 走另一条路径（shiki-highlighter.ts 的同步
 *   highlightCode + onMount 重渲染），不经过本函数。
 *
 * 报纸阅读层契约（2026-12-08 Milestone A）：
 * - 正文 h1 → h2：页面唯一 h1 属于 ArticleHeader（ArticleHeader.svelte），
 *   正文标题不能抢层级。转换放在 HTML 后处理，保住 marked-gfm-heading-id
 *   生成的 id（TOC 依赖同一 id，绝不能自己重算 slug）。
 * - 表格包 `.read-scroll` 横向滚动容器：窄屏不被宽表格撑破版心。
 * - 代码块同样包 `.read-scroll`（renderer.code 内完成）。
 * - 图片输出 figure + figcaption（有 title 时），并给 width/height 占位：
 *   构建期同步渲染拿不到真实像素，用 1200×675（16:9）提示比例 + `height:auto`，
 *   让浏览器预留版面高度、降低 CLS。
 */
import { marked } from "marked";
import { gfmHeadingId } from "marked-gfm-heading-id";

import { buildSrcset, imageVariantFor, type ImageVariantEntry } from "./image-variants";
import { renderLinkTag } from "./link";
import { highlightCode, primeHighlighter } from "./shiki-highlighter";

let configured = false;

function ensureConfigured() {
  if (configured) return;
  marked.use(gfmHeadingId());
  configured = true;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 图片占位尺寸：16:9，配合 `height: auto` 只做比例提示。 */
const IMAGE_PLACEHOLDER_WIDTH = 1200;
const IMAGE_PLACEHOLDER_HEIGHT = 675;

/**
 * 正文图片的 `sizes` 提示（与 reading.css 的版式保持一致，改版式必须同步改这里）。
 *
 * 实测（2026-12-08，Playwright 量 .read-body 盒宽）：
 * - ≤960px 视口：正文栏 = 100vw - 50px（paper-frame 左右内边距合计 50px）
 * - >960px 视口：正文栏固定 40rem = 640px（`.article-cols` 第一列）
 */
const IMAGE_SIZES = "(max-width: 960px) calc(100vw - 50px), 640px";

/** 版心宽度（`.article-cols` 正文列 = 40rem @17px）。 */
const MEASURE_WIDTH = 640;

/** 已登记变体中最大的一档宽度（没有变体 → 0）。 */
function widestVariant(entry: ImageVariantEntry): number {
  return Math.max(...Object.keys(entry.variants).map(Number), 0);
}

/**
 * 是否值得走 `<picture>`/srcset。
 *
 * P1-1（独立复核 2026-12-08）：`.read-body img { width: auto }`（A1 视觉终检）
 * 让「小于版心的图保持自然宽度」。但 `<picture>` 里一旦出现 `sizes="640px"`，
 * 浏览器按「栏位宽度」而不是图片 intrinsic 宽度选源，并把 `width` 属性当表现尺寸
 * ——0026 的 417px 图被渲染成 640px（放大 53%，A1 的自然宽度契约被破坏）。
 *
 * P1（协调者复核 2026-12-08）：「源图 ≥ 版心」还不够——真实清单里有
 * `article-0018/img-2.jpg`(671)、`article-0023/package-json-vars.png`(696)、
 * `article-0028/show-loading.png`(677)：源图过了 640，但变体管线按「不放大」只
 * 生成了 360 档。这类图进 `<picture>` 后，浏览器被迫把 **360 位图**拉到 640px
 * 渲染（糊一倍），比原图直出更差。
 *
 * 所以判据是「**最大变体 ≥ 版心**」：
 * - 最大变体 ≥640：至少有 640 档可选，srcset 选档有意义；
 * - 只有 360 档（无论源图多大）：直出原图，按自然宽度渲染，交给 `max-width`
 *   在窄屏收窄。
 */
function shouldUseVariants(entry: ImageVariantEntry | null): entry is ImageVariantEntry {
  return !!entry && entry.width >= MEASURE_WIDTH && widestVariant(entry) >= MEASURE_WIDTH;
}

/**
 * 单张正文图片的标签（`<img>` 或 `<picture>`）。
 *
 * 有变体清单（`pnpm images:variants` 已跑）**且存在 ≥ 版心的变体档**时输出
 * AVIF/WebP（至少一种）srcset + sizes + 真实 width/height（首屏不跳版）；
 * 否则退回原图直出：
 * - 远程图 / 未跑变体管线：拿不到真实像素，用 16:9 占位（A1 行为）。
 * - 站内已登记但变体为空（小图被变体管线跳过）：用 manifest 的真实宽高
 *   （P2，独立复核）——比 1200×675 占位更贴近自然宽度，加载前比例也正确。
 * - 变体存在但最大档 < 640px（源图小或「不放大」把它们卡在 360 档）：
 *   直出原图（P1-1 / 协调者 P1）——`<picture>` 会把 360 位图拉到 640px 渲染，
 *   既糊又破坏 A1 `.read-body img { width: auto }` 的自然宽度。
 *
 * 为什么 AVIF 放前面：现代浏览器按 `<source type>` 顺序挑第一个支持的；
 * AVIF 同感知质量比 WebP 再省 ~35%（实测截图 1280px：AVIF 102KB / WebP 145KB）。
 * `<img>` 的 `src` 仍指原图——最老的浏览器也能拿到内容（`<picture>` 的兜底语义）。
 */
function renderImageTag({
  href,
  alt,
  title,
  priority = false,
}: {
  href: string;
  alt: string;
  title: string;
  /** 正文第一张图：eager + high（LCP 候选），其余 lazy。 */
  priority?: boolean;
}): string {
  const entry = imageVariantFor(href);
  // 只有「源图 ≥ 版心且最大变体 ≥ 版心」才走变体管线（见 shouldUseVariants）。
  // 用类型守卫缩小 entry，后续分支就不需要 non-null 断言。
  const wideEntry = shouldUseVariants(entry) ? entry : null;
  const avifSrcset = wideEntry ? buildSrcset(wideEntry, "avif") : null;
  const webpSrcset = wideEntry ? buildSrcset(wideEntry, "webp") : null;
  const titleAttr = title ? ` title="${escapeHtml(title)}"` : "";
  const loadAttr = priority ? ` loading="eager" fetchpriority="high"` : ` loading="lazy"`;

  // P2（协调者复核 2026-12-08）：不要求「双格式都齐」。构建脚本目前总是双格式，
  // 但万一只写了 WebP（例如 AVIF 编码器不可用），至少一个 `<source srcset>`
  // 仍然优于整体退回原图——后者会让大图回到几 MB 的原图。
  if (!wideEntry || (!avifSrcset && !webpSrcset)) {
    // 直出原图：已登记的小图用真实宽高，未登记/远程图用 16:9 占位。
    const intrinsic = entry
      ? ` width="${entry.width}" height="${entry.height}"`
      : ` width="${IMAGE_PLACEHOLDER_WIDTH}" height="${IMAGE_PLACEHOLDER_HEIGHT}"`;
    return (
      `<img src="${escapeHtml(href)}" alt="${alt}"${intrinsic}` +
      `${titleAttr}${loadAttr} decoding="async" />`
    );
  }

  const dimensions = ` width="${wideEntry.width}" height="${wideEntry.height}"`;
  const sources: string[] = [];
  if (avifSrcset) {
    sources.push(
      `<source type="image/avif" srcset="${escapeHtml(avifSrcset)}" sizes="${IMAGE_SIZES}" />`,
    );
  }
  if (webpSrcset) {
    sources.push(
      `<source type="image/webp" srcset="${escapeHtml(webpSrcset)}" sizes="${IMAGE_SIZES}" />`,
    );
  }
  return (
    `<picture>${sources.join("")}<img src="${escapeHtml(href)}" alt="${alt}"` +
    `${dimensions}${titleAttr}${loadAttr} decoding="async" /></picture>`
  );
}

/**
 * 确保 Shiki highlighter 已加载（构建期调用）。
 * 在 renderMarkdown 前调用一次，保证后续同步 highlightCode 能拿到缓存的实例。
 */
export async function ensureShikiLoaded(): Promise<void> {
  await primeHighlighter();
}

/** 后处理：正文 h1 降为 h2（保留 plugin 生成的 id）。 */
function demoteH1(html: string): string {
  return html.replace(/<h1(\s+[^>]*)?>/g, "<h2$1>").replace(/<\/h1>/g, "</h2>");
}

/** 后处理：表格包横向滚动容器（已包过的不重复包）。 */
function wrapTables(html: string): string {
  return html.replace(
    /(?<!<div class="read-scroll">)(<table>[\s\S]*?<\/table>)/g,
    (match) => `<div class="read-scroll">${match}</div>`,
  );
}

/**
 * 后处理：把 `<figure>` 从 `<p>` 里解出来（复核 P2，2026-12-08）。
 *
 * marked 把图片渲染在段落内，产出 `<p><figure>...</figure></p>`（独占一行）
 * 或 `<p>文字前 <figure>…</figure> 文字后</p>`（行内混排）。HTML 规范里
 * `<figure>` 不是 phrasing content，`<p>` 内部一律非法：浏览器解析时隐式闭合
 * `<p>`，DOM 与源码不一致，`.read-body > p` 的缩进/间距规则也随之错位。
 *
 * 策略（复核 P2-3 修正）：
 * - 段落里除 figure 之外**还有其它行内标签**（`[![alt](/a.png)](/x)` 的 `<a>`、
 *   `**![alt](/a.png)**` 的 `<strong>`、`_…_` 的 `<em>`）：把 figure 换成里面的
 *   裸 `<img>`（丢掉 figcaption），保持外层包裹与段落结构 —— 这些都是合法的
 *   phrasing content。按字符串切除会产出悬空的 `<p><a></p>…<p></a></p>`。
 * - 段落里 figure 之外只剩纯文本：整段只有图 → 去掉 `<p>` 只留 figure；
 *   图与文字混排 → 切成「文字段 + figure + 文字段」。
 */
function unwrapFigureParagraphs(html: string): string {
  return html.replace(/<p>([\s\S]*?)<\/p>/g, (match, inner: string) => {
    if (!inner.includes("<figure>")) return match;

    const withoutFigure = inner.replace(/<figure>[\s\S]*?<\/figure>/g, "");
    const hasInlineWrapper = /<\/?[a-z][^>]*>/i.test(withoutFigure);

    if (hasInlineWrapper) {
      // 行内包裹：figure → 裸 img（figcaption 是块级内容，塞不进段落）
      return `<p>${inner.replace(/<figure>([\s\S]*?)<\/figure>/g, (_figure, body: string) => {
        const img = body.match(/<img[\s\S]*?\/>/);
        return img ? img[0] : "";
      })}</p>`;
    }

    const parts = inner.split(/(?:<figure>[\s\S]*?<\/figure>)/g);
    const figures = inner.match(/<figure>[\s\S]*?<\/figure>/g) ?? [];

    if (parts.filter((part) => part.trim()).length === 0 && figures.length === 1) {
      // 整段只有一张图：最常见形态，直接留 figure
      return figures[0];
    }

    const blocks: string[] = [];
    for (let index = 0; index < parts.length; index += 1) {
      const text = parts[index].trim();
      if (text) blocks.push(`<p>${text}</p>`);
      if (index < figures.length) blocks.push(figures[index]);
    }
    return blocks.join("\n");
  });
}

/**
 * 渲染 markdown 为 HTML（同步，需先 await ensureShikiLoaded）。
 * 代码块用 Shiki 高亮（已加载则高亮，否则 plain code）。
 * 图片响应式 + lazy，属性已 HTML 转义防 XSS。
 *
 * 注意：renderer 必须通过 `marked.use({ renderer })` 注册才生效，
 * 仅 `new marked.Renderer()` + 赋值方法不会影响 marked.parse。
 */
export function renderMarkdown(src: string): string {
  ensureConfigured();

  const renderer = new marked.Renderer();

  // 代码块：Shiki 高亮后包横向滚动容器
  renderer.code = ({ text, lang }) => {
    const highlighted = highlightCode(text, lang ?? "");
    const inner = highlighted
      ? highlighted
      : `<pre><code class="language-${escapeHtml(lang ?? "text")}">${escapeHtml(text)}</code></pre>`;
    return `<div class="read-scroll">${inner}</div>`;
  };

  // 图片：figure + figcaption（title 当说明）；有变体清单时输出 picture/srcset
  // 第一张图 eager + high（LCP 候选），后续 lazy —— 构建期同一文档里按调用顺序判断。
  let firstImage = true;
  renderer.image = ({ href, title, text }) => {
    const alt = escapeHtml(text ?? "");
    const t = title ?? "";
    const img = renderImageTag({ href, alt, title: t, priority: firstImage });
    firstImage = false;
    if (t) {
      return `<figure>${img}<figcaption>${escapeHtml(t)}</figcaption></figure>`;
    }
    return `<figure>${img}</figure>`;
  };

  // 链接：外链加图标 + 新窗口；内链加 data-internal-link（SSG 无 JS 时走原生跳转）
  renderer.link = ({ href, title, tokens }) => {
    const text = marked.Parser.parseInline(tokens as never);
    return renderLinkTag({ href, text, title });
  };
  marked.use({ renderer });

  const html = marked.parse(src, { async: false }) as string;
  return unwrapFigureParagraphs(wrapTables(demoteH1(html)));
}
