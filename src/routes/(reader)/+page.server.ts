import type { Collection } from "$lib/data/frontmatter";
/**
 * 头版（根路径 `/`）：报纸式首页数据。
 *
 * 正交意图：
 * 1. 原始需求（Owner 2026-12-08）：长文不再被 1469 条短评埋没——
 *    头条长文 + 二三条 + 最新短评简报 + 侧栏（近期文章/标签/归档）。
 * 2. 数据源与 /pages、RSS、sitemap 完全同源（loadSeoPosts 的构建期清单），
 *    不引入第二套扫描逻辑，canonical 契约不变。
 * 3. 静态头版：prerender + ssr，csr=false（生产不 hydration）。
 */
import { loadSeoPosts } from "$lib/seo/load-content";

export const prerender = true;
export const ssr = true;
export const csr = false;

/** 头版条目（列表展示所需字段）。 */
export interface FrontPost {
  collection: Collection;
  stem: string;
  title: string;
  date: string;
  tags: string[];
  excerpt: string;
}

export interface FrontData {
  /** 头条：最新的一篇长文（articles）。 */
  lead: FrontPost | null;
  /** 二三条：次新长文，最多 2 篇。 */
  secondaries: FrontPost[];
  /** 最新短评简报。 */
  briefs: FrontPost[];
  /** 侧栏近期文章（含短评里较新的长文，最多 10）。 */
  recent: FrontPost[];
  /** 侧栏标签（按出现频次，最多 18）。 */
  tags: Array<{ name: string; count: number }>;
  /** 侧栏归档入口（最近 12 个月，年月 + 条数）。 */
  archives: Array<{ label: string; year: number; month: number; count: number }>;
  /** 汇总信息。 */
  total: number;
  articleCount: number;
  eventCount: number;
  /** 数据更新日期（最新一条内容的日期，YYYY-MM-DD）。 */
  updated: string;
}

/** 简报条数上限。 */
const BRIEF_LIMIT = 12;
/** 侧栏近期文章上限。 */
const RECENT_LIMIT = 10;
/** 侧栏标签上限。 */
const TAG_LIMIT = 18;
/** 侧栏归档月份上限。 */
const ARCHIVE_LIMIT = 12;

function toFrontPost(post: {
  collection: Collection;
  stem: string;
  title: string;
  date: string;
  tags: string[];
  excerpt: string;
}): FrontPost {
  return {
    collection: post.collection,
    stem: post.stem,
    title: post.title,
    date: post.date,
    tags: post.tags,
    excerpt: post.excerpt,
  };
}

export async function load(): Promise<FrontData> {
  const posts = await loadSeoPosts();
  const articles = posts.filter((post) => post.collection === "articles");
  const events = posts.filter((post) => post.collection === "events");

  const lead = articles[0] ? toFrontPost(articles[0]) : null;
  const secondaries = articles.slice(1, 3).map(toFrontPost);

  const briefs = events.slice(0, BRIEF_LIMIT).map(toFrontPost);
  const recent = posts.slice(0, RECENT_LIMIT).map(toFrontPost);

  // 标签频次（全站统计，与 /pages/tags 同口径）
  const tagCounts = new Map<string, number>();
  for (const post of posts) {
    for (const tag of post.tags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
  const tags = [...tagCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, TAG_LIMIT);

  // 归档月份（YYYY-MM + 条数），倒序
  const monthCounts = new Map<string, { year: number; month: number; count: number }>();
  for (const post of posts) {
    const date = new Date(post.date);
    if (Number.isNaN(date.getTime())) continue;
    const year = date.getFullYear();
    const month = date.getMonth() + 1;
    const key = `${year}-${String(month).padStart(2, "0")}`;
    const entry = monthCounts.get(key);
    if (entry) entry.count += 1;
    else monthCounts.set(key, { year, month, count: 1 });
  }
  const archives = [...monthCounts.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, ARCHIVE_LIMIT)
    .map(([, entry]) => ({
      label: `${entry.year} 年 ${entry.month} 月`,
      year: entry.year,
      month: entry.month,
      count: entry.count,
    }));

  const updated = posts[0] ? (posts[0].updated ?? posts[0].date) : "";

  return {
    lead,
    secondaries,
    briefs,
    recent,
    tags,
    archives,
    total: posts.length,
    articleCount: articles.length,
    eventCount: events.length,
    updated: updated.slice(0, 10),
  };
}
