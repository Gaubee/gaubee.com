/**
 * 阅读条目的稳定排序。
 *
 * 排序是静态站点可复现性的基础：同一天会有 GitHub 日报 + X 日报 + 短评，
 * 只按日期比较会让构建机/数组来源决定顺序。这里给出全序：
 * 1. 日历日降序（dateKey，不随时区跨日）
 * 2. 同日分类权重（短评 → 周报 → 月报 → GitHub 日报 → X 日报 → X 归档；文章最前）
 * 3. 文件名序号降序（新文件在前）
 * 4. stem 码点降序（最终兜底，保证任何输入都有确定顺序）
 */
import { compareDateKeyDesc, dateKeyOf } from "./date";
import { classifyEvent, EVENT_KIND_META } from "./event-kind";
import type { ReadingIdentity } from "./types";

/** 文件名前导序号；无序号返回 0。 */
export function sequenceOf(stem: string): number {
  const match = stem.match(/^(\d+)/);
  if (!match) return 0;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : 0;
}

/** 同日分类权重；文章排在任何事件之前。 */
function rankOf(entry: ReadingIdentity): number {
  if (entry.collection === "articles") return -1;
  return EVENT_KIND_META[classifyEvent(entry)].rank;
}

/** 码点倒序比较（不依赖 locale，构建可复现）。 */
function compareTextDesc(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? 1 : -1;
}

/** 全序比较器：负值表示 a 应排在 b 前面。 */
export function compareReadingOrder(a: ReadingIdentity, b: ReadingIdentity): number {
  const byDate = compareDateKeyDesc(dateKeyOf(a.date), dateKeyOf(b.date));
  if (byDate !== 0) return byDate;

  const byRank = rankOf(a) - rankOf(b);
  if (byRank !== 0) return byRank;

  const bySequence = sequenceOf(b.stem) - sequenceOf(a.stem);
  if (bySequence !== 0) return bySequence;

  return compareTextDesc(a.stem, b.stem);
}

/** 返回排序后的副本（不修改输入）。 */
export function sortReadingEntries<T extends ReadingIdentity>(entries: readonly T[]): T[] {
  return [...entries].sort(compareReadingOrder);
}
