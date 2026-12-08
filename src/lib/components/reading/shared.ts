import { truncate } from "$lib/content-pipeline/excerpt";
/**
 * 阅读层共享工具（纯函数，SSG 与客户端通用）。
 *
 * 这些函数让报纸阅读层不依赖 Tailwind / app.css：
 * - 日期格式化：中文「2026 年 12 月 8 日」与短式「12-08」
 * - 分类标签：文章 / 短评
 * - 文章 URL：与 canonical 同一契约（/pages/article/<collection>/<stem>）
 */
import type { Collection } from "$lib/data/frontmatter";

/** 文章/短评的中文分类名。 */
export function kindLabel(collection: Collection | string): string {
  return collection === "articles" ? "文章" : "短评";
}

/** 长日期：2026 年 12 月 8 日。 */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

/** 短日期：12-08（列表/侧栏用）。 */
export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** 归档月标题：2026 年 12 月。 */
export function formatMonth(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月`;
}

/** 文章路径（站内相对）。 */
export function articleHref(collection: Collection | string, stem: string): string {
  return `/pages/article/${collection}/${encodeURIComponent(stem)}`;
}

/** 标签路径（站内相对）。 */
export function tagHref(tag: string): string {
  return `/pages/tags/${encodeURIComponent(tag)}`;
}

/** 归档路径。 */
export const ARCHIVE_HREF = "/pages/archive";

/** 头版路径。 */
export const FRONT_HREF = "/";

/** 全部内容时间流路径。 */
export const FEED_HREF = "/pages";

/**
 * 裁剪到 max 字。
 *
 * 复核收尾：改为委托 excerpt 的 `truncate()`，与全站摘要/导语共用同一截断策略
 * （只在真截断时补「…」、优先在标点/空格处断开、不产生「。…」/「.…」叠用）。
 * 之前这里自己 `slice + "…"`，会在词中间硬切且可能叠用标点。
 */
export function clip(text: string, max: number): string {
  return truncate(text.trim(), max);
}
