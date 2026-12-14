import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { createExcerpt, truncate } from "$lib/content-pipeline/excerpt";
import { analyzeReading, type ReadingStats } from "$lib/content-pipeline/reading-stats";
import { parseMarkdown, parsePreview, type Collection } from "$lib/data/frontmatter";
import { numberHeadings } from "$lib/markdown/heading-numbers";
import { extractMarkdownHeadings } from "$lib/markdown/headings";
import { ensureShikiLoaded, renderMarkdown } from "$lib/markdown/render";
import { compareReadingOrder, findAdjacentInSeries } from "$lib/reading";
import { loadSeoPosts } from "$lib/seo/load-content";
import { error } from "@sveltejs/kit";

export const prerender = true;

/** 描述上限（与 excerpt 默认一致，避免两套口径）。 */
const DESCRIPTION_MAX = 160;

interface PostRef {
  collection: Collection;
  stem: string;
  title: string;
}

interface ArticleData {
  collection: Collection;
  stem: string;
  title: string;
  date: string;
  updated: string | null;
  tags: string[];
  /** SEO 描述（frontmatter preview 优先，否则正文摘要，限 160 字）。 */
  description: string;
  /** frontmatter 中的人类摘要（有则作为正文导语展示）。 */
  preview: string | null;
  /** 预渲染的 HTML（含 Shiki 代码高亮、表格滚动容器、h1→h2）。 */
  html: string;
  /** 目录（与正文 heading id 同一 GFM 规则）。`num` 是报纸章节编号（01 / 01.1）。 */
  headings: Array<{ level: number; text: string; id: string; num: string }>;
  /** 阅读统计（汉字+拉丁词 / 分钟）。 */
  stats: ReadingStats;
  /** 上一篇（同源系列内时间更早）。 */
  prev: PostRef | null;
  /** 下一篇（同源系列内时间更新）。 */
  next: PostRef | null;
  /** 相关阅读（共享标签最多，同集合优先）。 */
  related: PostRef[];
}

function toRef(post: { collection: Collection; stem: string; title: string }): PostRef {
  return { collection: post.collection, stem: post.stem, title: post.title };
}

/**
 * 相邻内容 + 相关阅读（构建期一次算完，进静态 HTML）。
 *
 * - 上一篇 / 下一篇：同一来源系列内按稳定全序排列。
 *   文章 = 全部文章；事件 = 同一分类（X 日报、GitHub 日报、周报、月报、
 *   X 归档、短评各自独立），不再从 X 日报跳到 GitHub 日报。
 * - 相关阅读：共享标签数降序；同标签数时同集合优先，再按稳定全序，最多 5 条。
 */
async function buildContext(current: {
  collection: Collection;
  stem: string;
  title: string;
  date: string;
  tags: string[];
}): Promise<{ prev: PostRef | null; next: PostRef | null; related: PostRef[] }> {
  const posts = await loadSeoPosts();
  const adjacent = findAdjacentInSeries(posts, current);

  const tagSet = new Set(current.tags);
  const scored = posts
    .filter((post) => !(post.collection === current.collection && post.stem === current.stem))
    .map((post) => ({ post, shared: post.tags.filter((tag) => tagSet.has(tag)).length }))
    .filter((entry) => entry.shared > 0)
    .sort((a, b) => {
      if (b.shared !== a.shared) return b.shared - a.shared;
      const aSame = a.post.collection === current.collection ? 1 : 0;
      const bSame = b.post.collection === current.collection ? 1 : 0;
      if (bSame !== aSame) return bSame - aSame;
      return compareReadingOrder(a.post, b.post);
    })
    .slice(0, 5);

  return {
    prev: adjacent.prev ? toRef(adjacent.prev) : null,
    next: adjacent.next ? toRef(adjacent.next) : null,
    related: scored.map((entry) => toRef(entry.post)),
  };
}

export async function load({ params }): Promise<ArticleData> {
  const { collection, stem } = params;
  if (collection !== "articles" && collection !== "events") {
    error(404, "Not found");
  }
  const filePath = join(process.cwd(), "src/content", collection, `${stem}.md`);
  let raw: string;
  try {
    raw = await readFile(filePath, "utf-8");
  } catch {
    error(404, "Article not found");
  }
  const { metadata, body } = parseMarkdown(raw);
  // 确保 Shiki highlighter 已加载（构建期一次性），再同步渲染（代码块才能高亮）
  await ensureShikiLoaded();
  // 只有「文章」做首字下沉；X 归档短评是卡片流，首字下沉会落在推文里
  const html = renderMarkdown(body, { dropCap: collection === "articles" });
  // 目录：与 renderMarkdown 共用 marked-gfm-heading-id 的 slug 规则，id 必然一致
  /*
   * 目录 + 编号：与 renderMarkdown 共用 marked-gfm-heading-id 的 slug 规则，
   * id 必然一致。编号交给纯函数 numberHeadings（无 h2 时 h3 顶替小节，
   * 杜绝 `00.x`），正文侧由 reading.css 的 CSS counter 生成同一套编号。
   */
  const headings = numberHeadings(extractMarkdownHeadings(body));

  const preview = parsePreview(raw);
  // 旧实现误用 raw（含 frontmatter）生成描述，导致 SERP 摘要出现 "title: ... date: ..."。
  // 截断统一交给 createExcerpt/truncate（补省略号）；这里禁止二次 slice（视觉复核 P0）。
  const description = preview
    ? truncate(preview, DESCRIPTION_MAX)
    : createExcerpt(body, DESCRIPTION_MAX);
  const tags = metadata?.tags ?? [];
  const title = metadata?.title ?? stem;
  const date = (metadata?.date ?? new Date(0)).toISOString();
  const context = await buildContext({
    collection: collection as Collection,
    stem,
    title,
    date,
    tags,
  });

  return {
    collection: collection as Collection,
    stem,
    title,
    date,
    updated: metadata?.updated ? metadata.updated.toISOString() : null,
    tags,
    description,
    preview,
    html,
    headings,
    stats: analyzeReading(body),
    ...context,
  };
}
