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

/** 千分位数字（文章页 byline / 侧栏 / 页脚共用）。 */
export { formatCount };

/** 文章/短评的中文分类名。 */
export function kindLabel(collection: Collection | string): string {
  return collection === "articles" ? "文章" : "短评";
}

/**
 * 报纸「版次」与英文栏目名（Owner 视觉终检：页边要有效/版次标记）：
 * - 文章（长文）→ 第 01 版 · ESSAY
 * - 短评（X 归档/日报）→ 第 02 版 · DISPATCH
 *
 * 版次是**版面身份**而非流水号：同一集合始终同一版，读者能记住
 * 「第 01 版是长文、第 02 版是短评」。标题栏、页脚版权行共用这一份，
 * 避免两处各写一套文案。
 */
export interface EditionInfo {
  /** 两位版次，如 "01"。 */
  no: string;
  /** 英文栏目名，如 "ESSAY"。 */
  en: string;
}

export function editionOf(collection: Collection | string): EditionInfo {
  return collection === "articles" ? { no: "01", en: "ESSAY" } : { no: "02", en: "DISPATCH" };
}

/** 长日期：2026 年 12 月 8 日。 */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}

/**
 * 两个时间戳是否落在同一个「日历日」（视觉复核 P2）。
 *
 * 不能直接比 ISO 字符串：实测 17 篇文章的 date 与 updated 相差几小时
 * （如 2025-09-15T04:01 与 2025-09-15T08:17），字符串不等但读者看来
 * 「就是同一天」—— 显示「更新于 2025 年 9 月 15 日」是冗余噪声。
 */
export function isSameDay(a: string, b: string): boolean {
  const x = new Date(a);
  const y = new Date(b);
  if (Number.isNaN(x.getTime()) || Number.isNaN(y.getTime())) return false;
  return (
    x.getFullYear() === y.getFullYear() &&
    x.getMonth() === y.getMonth() &&
    x.getDate() === y.getDate()
  );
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
