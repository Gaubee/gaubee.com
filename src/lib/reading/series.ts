/**
 * 「同源系列」相邻条目（纯函数）。
 *
 * 详情页的上一篇/下一篇不再只按 collection 分组：X 日报不会跳到 GitHub 日报，
 * 周报/月报各自独立，X 归档与短评也互不串线。系列内使用全序排序，
 * 同日/同序号也能得到稳定结果。
 */
import { seriesKeyOf } from "./event-kind";
import { sortReadingEntries } from "./sort";
import type { ReadingIdentity } from "./types";

export interface AdjacentEntries<T> {
  /** 时间更早的一条（阅读顺序里的下一篇）。 */
  prev: T | null;
  /** 时间更新的一条（阅读顺序里的上一篇）。 */
  next: T | null;
}

/** 找到当前条目在同源系列中的前后条目。 */
export function findAdjacentInSeries<T extends ReadingIdentity>(
  entries: readonly T[],
  current: T,
): AdjacentEntries<T> {
  const series = seriesKeyOf(current);
  const siblings = sortReadingEntries(entries.filter((entry) => seriesKeyOf(entry) === series));
  const index = siblings.findIndex(
    (entry) => entry.collection === current.collection && entry.stem === current.stem,
  );
  if (index < 0) return { prev: null, next: null };
  return {
    prev: index + 1 < siblings.length ? siblings[index + 1] : null,
    next: index > 0 ? siblings[index - 1] : null,
  };
}
