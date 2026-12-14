/**
 * 阅读层共享工具（纯函数，SSG 与客户端通用）。
 *
 * 这些函数让报纸阅读层不依赖 Tailwind / app.css：
 * - 日期格式化：中文「2026 年 12 月 8 日」与短式「12-08」
 * - 分类标签：文章 / 短评
 * - 文章 URL：与 canonical 同一契约（/pages/article/<collection>/<stem>）
 * - 报纸版次：文章 = 第 01 版 / 短评 = 第 02 版
 */
import { truncate } from "$lib/content-pipeline/excerpt";
import { formatCount } from "$lib/content-pipeline/reading-stats";
import type { Collection } from "$lib/data/frontmatter";
import { dateKeyOf, formatDateKey, formatMonthKey, formatShortDateKey } from "$lib/reading/date";

/** 千分位数字（文章页 byline / 侧栏 / 页脚共用）。 */
export { formatCount };

/** 文章/事件的中文分类名（2026-12-14 起统一用「事件」）。 */
export function kindLabel(collection: Collection | string): string {
  return collection === "articles" ? "文章" : "事件";
}

/**
 * 阅读站一级导航栏目。
 *
 * 详情页按 collection 映射：/pages/article/events/* → events，
 * /pages/article/articles/* → articles；旧 /pages 全量流不匹配任何栏目（null）。
 * Masthead 与 (reader)/+layout.svelte 共用这一份类型，避免枚举漂移。
 */
export type ReaderSection = "events" | "articles" | "archive" | "about";

/** 内容集合的静态索引路径（新导航：事件 / 文章）。 */
export function collectionHref(collection: Collection | string): string {
  return collection === "articles" ? "/articles" : "/events";
}

/**
 * 相邻内容的方位标签。
 *
 * prev/next 由构建期在同集合内按日期排序得到，因此这里只按集合区分文案：
 * 文章 → 更早/更新文章；事件 → 更早/更新事件。
 */
export function adjacentLabel(collection: Collection | string, direction: "prev" | "next"): string {
  const kind = kindLabel(collection);
  return direction === "prev" ? `更早${kind}` : `更新${kind}`;
}

/** 长日期：2026 年 12 月 8 日（只取 ISO 的日历日，不随时区跨日）。 */
export function formatDate(iso: string): string {
  return formatDateKey(dateKeyOf(iso));
}

/**
 * 两个时间戳是否落在同一个「日历日」（视觉复核 P2）。
 *
 * 与 reading/date 共用同一份 UTC dateKey：只用 ISO 里的 YYYY-MM-DD，
 * 不经过本地时区 getter。实测 17 篇文章的 date 与 updated 相差几小时
 * （如 2025-09-15T04:01 与 2025-09-15T08:17），字符串不等但读者看来
 * 「就是同一天」—— 显示「更新于 2025 年 9 月 15 日」是冗余噪声。
 */
export function isSameDay(a: string, b: string): boolean {
  const aKey = dateKeyOf(a);
  return aKey !== "" && aKey === dateKeyOf(b);
}

/** 短日期：12-08（列表/侧栏用）。 */
export function formatShortDate(iso: string): string {
  return formatShortDateKey(dateKeyOf(iso));
}

/** 归档月标题：2026 年 12 月。 */
export function formatMonth(iso: string): string {
  return formatMonthKey(dateKeyOf(iso));
}

/** 归档日号：8 / 15（无前导零；与月标题共用 dateKey）。 */
export function dayOfMonth(iso: string): string {
  const key = dateKeyOf(iso);
  return key ? String(Number(key.slice(8))) : "";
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
