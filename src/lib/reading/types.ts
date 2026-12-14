/**
 * 阅读域的共享类型（纯数据，不依赖 SvelteKit / 文件系统）。
 *
 * 页面、组件与构建期 loader 都用这一份结构，避免各层各定义一套
 * `collection/stem/title/date/tags/excerpt`。
 */
export type ReadingCollection = "articles" | "events";

/**
 * 事件的来源分类（2026-12 前轮诊断）：
 * X/GitHub 日报、X 历史归档、周报、月报，以及不属于任何报告系列的短评 note。
 * 周报/月报不是「日报」的子类。
 */
export type EventKind = "note" | "weekly" | "monthly" | "github-daily" | "x-daily" | "x-archive";

/** 阅读条目分类：文章或某种事件。 */
export type EntryKind = EventKind | "article";

/** 列表/索引所需的最小阅读条目。 */
export interface ReadingEntry {
  collection: ReadingCollection;
  stem: string;
  title: string;
  /** ISO 时间；日期显示与分组只取其中的日历日部分。 */
  date: string;
  tags: readonly string[];
  /** 已清洗的可信摘要（原文或 frontmatter preview，不生成新导读）。 */
  excerpt?: string;
}

/** 带分类的索引条目（/events、/articles 与首页共用）。 */
export interface IndexEntry extends ReadingEntry {
  kind: EntryKind;
}

/**
 * 可排序/可分类条目的最小结构。
 *
 * `title` 与 `tags` 可选：早期 events 没有 frontmatter title，路由参数场景也可能
 * 只有 stem；分类器会回退到文件名的稳定约定。
 */
export interface ReadingIdentity {
  collection: ReadingCollection;
  stem: string;
  title?: string;
  date: string;
  tags?: readonly string[];
}

/** 按自然日分组的日期流。 */
export interface DayGroup<T> {
  /** YYYY-MM-DD，取自 ISO 字符串的日历日，不经过本地时区。 */
  date: string;
  entries: T[];
}
