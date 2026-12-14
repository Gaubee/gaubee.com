/**
 * 主题过滤（纯函数）。
 *
 * 索引页的来源筛选走真实静态路径，但过滤语义只有一份：
 * collection / 事件分类 / 标签，三个条件同时成立（AND）。
 */
import { classifyEvent } from "./event-kind";
import type { EventKind, ReadingCollection, ReadingIdentity } from "./types";

export interface Topic {
  collection?: ReadingCollection;
  kind?: EventKind;
  /** 标签匹配不区分大小写（标签本身仍保留原样显示）。 */
  tag?: string;
}

/** 条目是否命中主题。空主题命中全部。 */
export function matchesTopic(entry: ReadingIdentity, topic: Topic): boolean {
  if (topic.collection && entry.collection !== topic.collection) return false;
  if (topic.kind && (entry.collection !== "events" || classifyEvent(entry) !== topic.kind)) {
    return false;
  }
  if (topic.tag) {
    const wanted = topic.tag.toLowerCase();
    const tags = entry.tags ?? [];
    if (!tags.some((tag) => tag.toLowerCase() === wanted)) return false;
  }
  return true;
}

/** 按主题过滤（返回新数组）。 */
export function filterByTopic<T extends ReadingIdentity>(entries: readonly T[], topic: Topic): T[] {
  return entries.filter((entry) => matchesTopic(entry, topic));
}

/**
 * 结构标签：属内容管道/来源分类，不是读者关心的主题。
 *
 * 事件条目默认会带 event / signals / x / github 等标签，若直接展示，
 * 日期行会被这些无信息量的词占满。过滤后再按上限截断。
 */
const STRUCTURAL_TAGS = new Set([
  "article",
  "daily",
  "event",
  "github",
  "monthly",
  "signals",
  "weekly",
  "x",
  "x-archive",
  "yearly",
]);

/** 取可展示的主题标签：去结构标签、按大小写去重、保序、限制数量。 */
export function displayTags(tags: readonly string[] | undefined, limit = 4): string[] {
  const max = Math.max(0, Math.floor(limit));
  if (!tags || max === 0) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const key = tag.trim().toLowerCase();
    if (!key || STRUCTURAL_TAGS.has(key) || seen.has(key)) continue;
    seen.add(key);
    result.push(tag);
    if (result.length >= max) break;
  }
  return result;
}
