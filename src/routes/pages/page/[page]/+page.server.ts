/**
 * 阅读站分页（第 2 页起）：构建期枚举全部页并预渲染。
 */
import { error } from "@sveltejs/kit";

import { FEED_PAGE_SIZE, feedPageCount, feedPageSlice, loadFeedPosts } from "$lib/server/feed";

export const prerender = true;

/** 枚举 2..总页数（第 1 页由 /pages 承担）。 */
export async function entries() {
  const posts = await loadFeedPosts();
  const totalPages = feedPageCount(posts.length);
  return Array.from({ length: Math.max(0, totalPages - 1) }, (_, index) => ({
    page: String(index + 2),
  }));
}

export async function load({ params }) {
  const page = Number(params.page);
  const posts = await loadFeedPosts();
  const totalPages = feedPageCount(posts.length);

  if (!Number.isInteger(page) || page < 2 || page > totalPages) {
    error(404, "Not found");
  }

  return {
    posts: feedPageSlice(posts, page),
    page,
    totalPages,
    total: posts.length,
    pageSize: FEED_PAGE_SIZE,
  };
}
