/** 阅读站列表的共享类型与分页 URL（客户端/服务端通用）。 */
import type { Collection } from "$lib/data/frontmatter";

/** 每页条数（首页与 /pages/page/N 共用）。 */
export const FEED_PAGE_SIZE = 50;

export interface FeedPost {
  collection: Collection;
  stem: string;
  title: string;
  date: string;
  tags: string[];
  /** 列表摘要（160 字内）。 */
  excerpt: string;
}

/** 分页 URL（第 1 页保持 /pages）。 */
export function feedPageHref(page: number): string {
  return page <= 1 ? "/pages" : `/pages/page/${page}`;
}
