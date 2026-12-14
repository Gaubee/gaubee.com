/**
 * 事件来源分类（纯函数）。
 *
 * 命名约定是稳定的第一依据（文件名在内容管道里已经冻结），title/tags 作为
 * 人工可读的兜底。分类结果直接驱动：
 * - 首页日期流的来源胶囊
 * - /events 的真实静态路径过滤（/events/x、/events/github、/events/notes…）
 * - 详情页「同源系列」的上一篇/下一篇
 *
 * 注意：周报、月报是独立分类，不归入日报；X 历史归档也不是 X 日报。
 */
import type { EventKind, ReadingIdentity } from "./types";

/** 分类展示顺序：短评优先，报告类其后，归档最后。 */
export const EVENT_KINDS: readonly EventKind[] = [
  "note",
  "weekly",
  "monthly",
  "github-daily",
  "x-daily",
  "x-archive",
];

interface EventKindMeta {
  /** 中文展示名。 */
  label: string;
  /** 静态路径段（/events/<slug>）。 */
  slug: string;
  /** 首页同日内排序权重（越小越靠前）。 */
  rank: number;
}

export const EVENT_KIND_META: Record<EventKind, EventKindMeta> = {
  note: { label: "短评", slug: "notes", rank: 0 },
  weekly: { label: "周报", slug: "weekly", rank: 1 },
  monthly: { label: "月报", slug: "monthly", rank: 2 },
  "github-daily": { label: "GitHub 日报", slug: "github", rank: 3 },
  "x-daily": { label: "X 日报", slug: "x", rank: 4 },
  "x-archive": { label: "X 归档", slug: "archive", rank: 5 },
};

/** 判断一个事件属于哪一种来源。 */
export function classifyEvent(entry: {
  stem: string;
  title?: string;
  tags?: readonly string[];
}): EventKind {
  // 真实 stem 带 5 位序号（01963.x-daily-…），去掉序号后再按前缀匹配。
  const stem = entry.stem.toLowerCase().replace(/^\d+\./, "");
  const title = (entry.title ?? "").trim();
  const tags = new Set((entry.tags ?? []).map((tag) => tag.toLowerCase()));

  // 归档必须先于日报判断：标题「X 归档 …」也含 X。
  if (tags.has("x-archive") || stem.startsWith("x-archive") || title.startsWith("X 归档")) {
    return "x-archive";
  }
  if (stem.startsWith("github-daily") || /^GitHub\s*日报/.test(title)) {
    return "github-daily";
  }
  if (stem.startsWith("x-daily") || /^X\s*日报/.test(title)) {
    return "x-daily";
  }
  if (tags.has("weekly") || stem.startsWith("signals-weekly") || /周报/.test(title)) {
    return "weekly";
  }
  if (tags.has("monthly") || stem.startsWith("signals-monthly") || /月报/.test(title)) {
    return "monthly";
  }
  return "note";
}

/** 条目分类；文章固定为 article。 */
export function entryKindOf(entry: ReadingIdentity): EventKind | "article" {
  return entry.collection === "articles" ? "article" : classifyEvent(entry);
}

/** 分类中文名。 */
export function eventKindLabel(kind: EventKind | "article"): string {
  return kind === "article" ? "文章" : EVENT_KIND_META[kind].label;
}

/** 分类的静态路径段。 */
export function eventKindSlug(kind: EventKind): string {
  return EVENT_KIND_META[kind].slug;
}

/** 同源系列 key：文章 = articles；事件 = 事件分类。 */
export function seriesKeyOf(entry: ReadingIdentity): string {
  return entry.collection === "articles" ? "articles" : `events:${classifyEvent(entry)}`;
}

/** /events 的来源过滤定义（all 不参与动态路由枚举）。 */
export interface EventSourceFilter {
  slug: string;
  kind: EventKind | null;
  label: string;
}

export const EVENT_SOURCE_FILTERS: readonly EventSourceFilter[] = [
  { slug: "all", kind: null, label: "全部" },
  { slug: "notes", kind: "note", label: "短评" },
  { slug: "x", kind: "x-daily", label: "X 日报" },
  { slug: "github", kind: "github-daily", label: "GitHub 日报" },
  { slug: "weekly", kind: "weekly", label: "周报" },
  { slug: "monthly", kind: "monthly", label: "月报" },
  { slug: "archive", kind: "x-archive", label: "X 归档" },
];

/** 通过静态路径段找来源过滤器；未知返回 undefined。 */
export function findEventSource(slug: string): EventSourceFilter | undefined {
  return EVENT_SOURCE_FILTERS.find((filter) => filter.slug === slug);
}

/** 动态路由 entries() 用的来源（不含 all）。 */
export function eventSourceSlugs(): string[] {
  return EVENT_SOURCE_FILTERS.filter((filter) => filter.slug !== "all").map(
    (filter) => filter.slug,
  );
}
