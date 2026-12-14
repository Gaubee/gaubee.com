/**
 * 新主索引（/events、/articles）的构建期数据（server-only）。
 *
 * 与 /pages、RSS、sitemap 同源：一次扫描 src/content，经 $lib/reading 的纯逻辑
 * 分类、稳定排序、摘要清洗与分页。所有页面在构建期预渲染，不存在运行时 SSR。
 */
import {
  ARTICLE_INDEX_PAGE_SIZE,
  EVENT_INDEX_PAGE_SIZE,
  EVENT_SOURCE_FILTERS,
  articleIndexHref,
  buildRecentStream,
  dateKeyOf,
  entryKindOf,
  eventIndexHref,
  eventSourceHref,
  filterByTopic,
  findEventSource,
  groupByDay,
  indexPageCount,
  pageSlice,
  sortReadingEntries,
  summarizeEntry,
  type DayGroup,
  type EventSourceFilter,
  type IndexEntry,
  type RecentStream,
} from "$lib/reading";
import { loadSeoPosts } from "$lib/seo/load-content";

/** 索引页/首页使用的条目。 */
export interface IndexPost extends IndexEntry {}

export interface PaginatedPosts {
  posts: IndexPost[];
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
}

export interface SourcedPaginatedPosts extends PaginatedPosts {
  source: EventSourceFilter;
}

let cached: Promise<IndexPost[]> | undefined;

/** 全站索引条目（stable 全序：日期降序 + 分类权重 + 文件名序号）。 */
export function loadIndexPosts(): Promise<IndexPost[]> {
  cached ??= loadSeoPosts().then((posts) =>
    sortReadingEntries(
      posts.map((post) => ({
        collection: post.collection,
        stem: post.stem,
        title: post.title,
        date: post.date,
        tags: post.tags,
        excerpt: summarizeEntry({ preview: post.preview, body: post.body }),
        kind: entryKindOf(post),
      })),
    ),
  );
  return cached;
}

/** 全部事件（日期流/索引共用）。 */
export async function loadEventPosts(): Promise<IndexPost[]> {
  return (await loadIndexPosts()).filter((post) => post.collection === "events");
}

/** 全部文章。 */
export async function loadArticlePosts(): Promise<IndexPost[]> {
  return (await loadIndexPosts()).filter((post) => post.collection === "articles");
}

function paginate(posts: IndexPost[], page: number, pageSize: number): PaginatedPosts | null {
  if (!Number.isInteger(page) || page < 1) return null;
  const total = posts.length;
  const totalPages = indexPageCount(total, pageSize);
  if (page > totalPages) return null;
  return {
    posts: pageSlice(posts, page, pageSize),
    page,
    totalPages,
    total,
    pageSize,
  };
}

/** /events 与 /events/page/N。 */
export async function loadEventPage(page: number): Promise<PaginatedPosts | null> {
  return paginate(await loadEventPosts(), page, EVENT_INDEX_PAGE_SIZE);
}

/** /events/source/:source 与分页。source 必须是真实存在的静态来源。 */
export async function loadEventSourcePage(
  sourceSlug: string,
  page: number,
): Promise<SourcedPaginatedPosts | null> {
  const source = findEventSource(sourceSlug);
  if (!source || source.slug === "all") return null;
  const all = await loadEventPosts();
  const filtered = source.kind ? filterByTopic(all, { kind: source.kind }) : all;
  const pageData = paginate(filtered, page, EVENT_INDEX_PAGE_SIZE);
  return pageData ? { ...pageData, source } : null;
}

/** /articles 与 /articles/page/N。 */
export async function loadArticlePage(page: number): Promise<PaginatedPosts | null> {
  return paginate(await loadArticlePosts(), page, ARTICLE_INDEX_PAGE_SIZE);
}

/** 来源过滤器 + 计数（索引页 nav 用）。 */
export async function loadEventSourceCounts(): Promise<
  Array<EventSourceFilter & { count: number }>
> {
  const events = await loadEventPosts();
  return EVENT_SOURCE_FILTERS.map((filter) => ({
    ...filter,
    count: filter.kind ? filterByTopic(events, { kind: filter.kind }).length : events.length,
  }));
}

/** /events/page/N 的预渲染枚举（第 1 页由 /events 承担）。 */
export async function eventPageEntries(): Promise<Array<{ page: string }>> {
  const events = await loadEventPosts();
  const totalPages = indexPageCount(events.length, EVENT_INDEX_PAGE_SIZE);
  return Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) => ({
    page: String(index + 2),
  }));
}

/** /events/source/:source/page/N 的预渲染枚举（每来源第 1 页由 source 路由承担）。 */
export async function eventSourcePageEntries(): Promise<Array<{ source: string; page: string }>> {
  const events = await loadEventPosts();
  const entries: Array<{ source: string; page: string }> = [];
  for (const filter of EVENT_SOURCE_FILTERS) {
    if (!filter.kind) continue;
    const total = filterByTopic(events, { kind: filter.kind }).length;
    const totalPages = indexPageCount(total, EVENT_INDEX_PAGE_SIZE);
    for (let page = 2; page <= totalPages; page += 1) {
      entries.push({ source: filter.slug, page: String(page) });
    }
  }
  return entries;
}

/** /articles/page/N 的预渲染枚举。 */
export async function articlePageEntries(): Promise<Array<{ page: string }>> {
  const articles = await loadArticlePosts();
  const totalPages = indexPageCount(articles.length, ARTICLE_INDEX_PAGE_SIZE);
  return Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) => ({
    page: String(index + 2),
  }));
}

/** 索引页顶部过滤器（真实静态链接）。 */
export interface IndexFilterView {
  label: string;
  href: string;
  active: boolean;
  count: number;
  /** source-pill 的 data-source 值。 */
  source: string;
}

/** /events、/events/source/:source 及其分页的视图数据。 */
export interface EventIndexView extends PaginatedPosts {
  filters: IndexFilterView[];
  canonicalPath: string;
  /** 页面标题（不含站点后缀）。 */
  title: string;
  description: string;
}

/** /articles 及其分页的视图数据。 */
export interface ArticleIndexView extends PaginatedPosts {
  filters: IndexFilterView[];
  canonicalPath: string;
  title: string;
  description: string;
}

function pageTitle(base: string, page: number): string {
  return page <= 1 ? base : `第 ${page} 页 · ${base}`;
}

export async function loadEventIndexView(
  page: number,
  sourceSlug = "all",
): Promise<EventIndexView | null> {
  const pageData =
    sourceSlug === "all" ? await loadEventPage(page) : await loadEventSourcePage(sourceSlug, page);
  if (!pageData) return null;

  const counts = await loadEventSourceCounts();
  const source = sourceSlug === "all" ? null : findEventSource(sourceSlug);
  const filters: IndexFilterView[] = counts.map((filter) => ({
    label: filter.label,
    href: eventSourceHref(filter.slug),
    active: filter.slug === sourceSlug,
    count: filter.count,
    source: filter.kind ?? "all",
  }));
  const baseTitle = source ? `${source.label} · 事件` : "事件索引";
  const description = source
    ? `Gaubee 的${source.label}，按时间倒序排列，共 ${pageData.total} 条。`
    : "Gaubee 的短评、X/GitHub 日报、周报、月报与 X 归档，按时间倒序排列。";

  return {
    ...pageData,
    filters,
    canonicalPath: eventSourceHref(sourceSlug, page),
    title: pageTitle(baseTitle, page),
    description,
  };
}

export async function loadArticleIndexView(page: number): Promise<ArticleIndexView | null> {
  const pageData = await loadArticlePage(page);
  if (!pageData) return null;
  const [events, articles] = await Promise.all([loadEventPosts(), loadArticlePosts()]);
  return {
    ...pageData,
    filters: [
      {
        label: "事件",
        href: eventIndexHref(1),
        active: false,
        count: events.length,
        source: "all",
      },
      {
        label: "文章",
        href: articleIndexHref(1),
        active: true,
        count: articles.length,
        source: "article",
      },
    ],
    canonicalPath: articleIndexHref(page),
    title: pageTitle("文章索引", page),
    description: `Gaubee 的长文，按时间倒序排列，共 ${pageData.total} 篇。`,
  };
}

/** 首页：事件日期流 + 低位长文精选。 */
export interface HomeStreamView {
  groups: DayGroup<IndexPost>[];
  articles: IndexPost[];
  stream: RecentStream<IndexPost>;
  eventCount: number;
  articleCount: number;
  total: number;
  /** 最新内容日（YYYY-MM-DD）。 */
  updated: string | null;
}

export async function loadHomeStreamView(
  options: {
    days?: number;
    max?: number;
    shelfLimit?: number;
  } = {},
): Promise<HomeStreamView> {
  const days = options.days ?? 7;
  const max = options.max ?? 14;
  const shelfLimit = options.shelfLimit ?? 5;
  const posts = await loadIndexPosts();
  const events = posts.filter((post) => post.collection === "events");
  const articles = posts.filter((post) => post.collection === "articles");
  const stream = buildRecentStream(events, { days, max });
  return {
    groups: groupByDay(stream.entries),
    articles: articles.slice(0, shelfLimit),
    stream,
    eventCount: events.length,
    articleCount: articles.length,
    total: posts.length,
    updated: posts[0] ? dateKeyOf(posts[0].date) || null : null,
  };
}
