/**
 * 新主索引的路径与分页算术（纯函数，服务端与组件共用）。
 *
 * 约定（Owner 2026-12）：
 * - /events、/articles 是新的主索引；
 * - 文章详情 canonical 仍是 /pages/article/<collection>/<stem>，不迁移；
 * - 来源过滤必须是真实静态路径，保证 no-JS 可用。
 */
export const EVENTS_INDEX_HREF = "/events";
export const ARTICLES_INDEX_HREF = "/articles";

/** 事件索引每页条数（静态 HTML 预算）。 */
export const EVENT_INDEX_PAGE_SIZE = 40;
/** 文章索引每页条数。 */
export const ARTICLE_INDEX_PAGE_SIZE = 20;

/** 总页数（至少 1）。 */
export function indexPageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / Math.max(1, pageSize)));
}

/** 取第 page 页（1-based）。 */
export function pageSlice<T>(items: readonly T[], page: number, pageSize: number): T[] {
  const size = Math.max(1, pageSize);
  const start = (Math.max(1, page) - 1) * size;
  return items.slice(start, start + size);
}

/** 全部事件索引：第 1 页 /events，之后 /events/page/N。 */
export function eventIndexHref(page = 1): string {
  return page <= 1 ? EVENTS_INDEX_HREF : `${EVENTS_INDEX_HREF}/page/${page}`;
}

/** 来源过滤索引：/events/source/<source>，分页 /events/source/<source>/page/N。 */
export function eventSourceHref(sourceSlug: string, page = 1): string {
  if (!sourceSlug || sourceSlug === "all") return eventIndexHref(page);
  const base = `${EVENTS_INDEX_HREF}/source/${encodeURIComponent(sourceSlug)}`;
  return page <= 1 ? base : `${base}/page/${page}`;
}

/** 文章索引：第 1 页 /articles，之后 /articles/page/N。 */
export function articleIndexHref(page = 1): string {
  return page <= 1 ? ARTICLES_INDEX_HREF : `${ARTICLES_INDEX_HREF}/page/${page}`;
}
