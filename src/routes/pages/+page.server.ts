/**
 * 阅读站首页（第 1 页）：50 条/页，分页在 /pages/page/N。
 */
import { FEED_PAGE_SIZE, feedPageCount, feedPageSlice, loadFeedPosts } from "$lib/server/feed";

export const prerender = true;

export async function load() {
  const posts = await loadFeedPosts();
  const totalPages = feedPageCount(posts.length);
  return {
    posts: feedPageSlice(posts, 1),
    page: 1,
    totalPages,
    total: posts.length,
    pageSize: FEED_PAGE_SIZE,
  };
}
