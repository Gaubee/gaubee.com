/**
 * 首页事件日期流的选取与分组（纯函数）。
 *
 * 窗口语义（Owner 2026-12）：
 * - 「最近 7 天」是含锚点当天的 7 个自然日；
 * - 锚点默认取最新一条事件的日历日，而不是构建机当前时间——静态站不应因
 *   构建日期不同而在同一天内容上出现不同窗口；
 * - 最多 14 条，作为静态首页的体积预算；
 * - 窗口为空时允许回退到「最新 N 条」，避免内容断更后首页空掉。
 */
import { addDays, dateKeyOf } from "./date";
import { sortReadingEntries } from "./sort";
import type { DayGroup, ReadingIdentity } from "./types";

export interface RecentStreamOptions {
  /** 窗口天数（含锚点），默认 7。 */
  days?: number;
  /** 条数上限，默认 14。 */
  max?: number;
  /** 自定义锚点（YYYY-MM-DD 或 ISO）；缺省用最新条目日期。 */
  anchor?: string;
  /** 窗口为空时是否回退到最新 max 条，默认 true。 */
  fallbackToLatest?: boolean;
}

export interface RecentStream<T> {
  entries: T[];
  /** 窗口锚点（最新内容日）。 */
  anchor: string | null;
  /** 窗口起始日（含）。 */
  start: string | null;
  /** 窗口结束日（含）。 */
  end: string | null;
  /** 是否因为窗口内无内容而使用了回退。 */
  usedFallback: boolean;
}

function normalizeCount(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.floor(value));
}

/** 选取首页日期流条目，并返回窗口元信息。 */
export function buildRecentStream<T extends ReadingIdentity>(
  entries: readonly T[],
  options: RecentStreamOptions = {},
): RecentStream<T> {
  const days = normalizeCount(options.days, 7);
  const max = normalizeCount(options.max, 14);
  const sorted = sortReadingEntries(entries);
  if (sorted.length === 0) {
    return { entries: [], anchor: null, start: null, end: null, usedFallback: false };
  }

  const requestedAnchor = dateKeyOf(options.anchor ?? "");
  const anchor = requestedAnchor || dateKeyOf(sorted[0].date);
  if (!anchor) {
    const fallbackEntries = sorted.slice(0, max);
    return {
      entries: fallbackEntries,
      anchor: null,
      start: dateKeyOf(fallbackEntries[fallbackEntries.length - 1].date) || null,
      end: dateKeyOf(fallbackEntries[0].date) || null,
      usedFallback: true,
    };
  }

  const start = addDays(anchor, -(days - 1));
  const inWindow = sorted
    .filter((entry) => {
      const key = dateKeyOf(entry.date);
      return key !== "" && key >= start && key <= anchor;
    })
    .slice(0, max);

  if (inWindow.length > 0) {
    return {
      entries: inWindow,
      anchor,
      start,
      end: anchor,
      usedFallback: false,
    };
  }

  if (options.fallbackToLatest === false) {
    return { entries: [], anchor, start, end: anchor, usedFallback: false };
  }

  const fallbackEntries = sorted.slice(0, max);
  return {
    entries: fallbackEntries,
    anchor,
    start: dateKeyOf(fallbackEntries[fallbackEntries.length - 1].date) || null,
    end: dateKeyOf(fallbackEntries[0].date) || null,
    usedFallback: true,
  };
}

/**
 * 按自然日分组（保序）。
 *
 * 入参应先经过 sortReadingEntries/buildRecentStream；本函数不重排，
 * 以便首页保留「分类权重」在同日内的顺序。
 */
export function groupByDay<T extends ReadingIdentity>(entries: readonly T[]): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const entry of entries) {
    const key = dateKeyOf(entry.date);
    if (!key) continue;
    const last = groups[groups.length - 1];
    if (last && last.date === key) last.entries.push(entry);
    else groups.push({ date: key, entries: [entry] });
  }
  return groups;
}
