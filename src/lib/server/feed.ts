/**
 * 阅读站分页数据（server-only）。
 *
 * 数据源复用 seo/load-content 的构建期清单（一次扫描，供 sitemap/RSS/llms 与列表共用）。
 */
import { loadSeoPosts } from "$lib/seo/load-content";
import { FEED_PAGE_SIZE, type FeedPost } from "$lib/pages/feed";

export { FEED_PAGE_SIZE, feedPageHref, type FeedPost } from "$lib/pages/feed";

/** 总页数（至少 1 页）。 */
export function feedPageCount(total: number): number {
  return Math.max(1, Math.ceil(total / FEED_PAGE_SIZE));
}

/** 全量列表（日期降序）。 */
export async function loadFeedPosts(): Promise<FeedPost[]> {
  const posts = await loadSeoPosts();
  return posts.map((post) => ({
    collection: post.collection,
    stem: post.stem,
    title: post.title,
    date: post.date,
    tags: post.tags,
    excerpt: post.excerpt,
  }));
}

/** 取第 page 页（1-based）的条目。 */
export function feedPageSlice<T>(items: T[], page: number): T[] {
  const start = (page - 1) * FEED_PAGE_SIZE;
  return items.slice(start, start + FEED_PAGE_SIZE);
}
