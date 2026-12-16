/**
 * 空间档案室的构建期数据（server-only）。
 *
 * 正交意图：
 * 1. 一份全量轻量目录：63 篇文章 + 117 期事件月刊（成员合计 1484），供
 *    `/reader/catalog.json`、首页最近 3 期静态 marker 与搜索映射共用；
 * 2. 目录不含正文；月刊正文由 `/events/month/YYYY-MM` 按需实体化；
 * 3. 一次 `loadSeoPosts()` 扫描（构建进程内缓存），不重复读盘；
 * 4. 首页 server 可直接 `loadSpatialCatalog().issues.slice(0, 3)`，但不得把
 *    全量 catalog 嵌进首屏 HTML。
 */
import { dateKeyOf, sortReadingEntries, summarizeEntry } from "$lib/reading";
import {
  buildMonthlyIssues,
  contentHref,
  groupEventsByMonth,
  isValidMonthKey,
  monthlyCoverageLabel,
  monthlyIssueFromGroup,
  monthlyIssueHref,
  monthlyIssueTitle,
  namespaceMonthlyHtmlIds,
  resolveMonthlyHtmlUrls,
  type MonthlyEventGroup,
  type MonthlyEventIdentity,
  type MonthlyIssue,
  type MonthlyIssueMember,
} from "$lib/reading/monthly-issues";
import {
  annualArticleHref,
  annualArticleTitle,
  buildAnnualArticleVolumes,
  isValidYearKey,
  type AnnualArticleIdentity,
  type AnnualArticleMember,
  type AnnualArticleVolume,
} from "$lib/reading/yearly-articles";
import { loadSeoPosts, type SeoPost } from "$lib/seo/load-content";
import { contentUrl } from "$lib/site/site";

/** 目录中的文章：id 为 canonical href，正文不进入目录。 */
export interface CatalogArticle {
  id: string;
  kind: "article";
  title: string;
  /** YYYY-MM-DD（UTC 日历日）。 */
  date: string;
  summary: string;
  tags: string[];
}

/** 目录中的年卷：一年一本文章合集。 */
export interface CatalogAnnual extends AnnualArticleVolume {
  id: string;
  kind: "annual-volume";
}

/** 年卷页单章：成员身份 + 已渲染 HTML。 */
export interface AnnualArticleChapter {
  member: AnnualArticleMember;
  html: string;
}

/** `/articles/year/YYYY` 的 load 数据。 */
export interface AnnualArticlePageData {
  volume: AnnualArticleVolume;
  chapters: AnnualArticleChapter[];
  newer: { year: string; href: string; title: string } | null;
  older: { year: string; href: string; title: string } | null;
  canonicalPath: string;
  description: string;
}

/** 目录中的月刊：在纯逻辑月刊元数据上补 kind 与 canonical id。 */
export interface CatalogIssue extends MonthlyIssue {
  /** canonical href（与 href 相同，目录契约统一用 id 作身份）。 */
  id: string;
  kind: "event-volume";
}

/** 月刊成员（搜索映射用）。 */
export type CatalogIssueMember = MonthlyIssueMember;

/** `/reader/catalog.json` 的完整形状。 */
export interface SpatialCatalog {
  /** Raw article index, used for search resolution and `?view=3d` links. */
  articles: CatalogArticle[];
  /** Annual article volumes: one book per year. */
  annuals: CatalogAnnual[];
  issues: CatalogIssue[];
}

/** 相邻月刊导航。 */
export interface MonthlyIssueRef {
  month: string;
  href: string;
  title: string;
}

/** 月刊页单章：成员身份 + 已渲染 HTML。 */
export interface MonthlyIssueChapter {
  member: MonthlyIssueMember;
  html: string;
}

/** `/events/month/YYYY-MM` 的 load 数据。 */
export interface MonthlyIssuePageData {
  issue: MonthlyIssue;
  chapters: MonthlyIssueChapter[];
  newer: MonthlyIssueRef | null;
  older: MonthlyIssueRef | null;
  issueCount: number;
  coverageLabel: string;
  canonicalPath: string;
  description: string;
}

type EventPost = SeoPost & MonthlyEventIdentity;

function isEventPost(post: SeoPost): post is EventPost {
  return post.collection === "events";
}

function eventPosts(posts: readonly SeoPost[]): EventPost[] {
  return posts.filter(isEventPost);
}

function issueRef(group: MonthlyEventGroup<EventPost>): MonthlyIssueRef {
  return {
    month: group.month,
    href: monthlyIssueHref(group.month),
    title: monthlyIssueTitle(group.month),
  };
}

/** 月刊内首图不再抢首屏：每章图片都改为 lazy，避免一个月几十张 eager 图。 */
function deferImages(html: string): string {
  return html.replace(/<img\b[^>]*>/gi, (tag) =>
    tag.replace(/ loading="eager" fetchpriority="high"/g, ' loading="lazy"'),
  );
}

/** 由全量 SeoPost 构建轻量目录（纯映射，便于测试）。 */
export function buildSpatialCatalog(posts: readonly SeoPost[]): SpatialCatalog {
  const articles = sortReadingEntries(posts.filter((post) => post.collection === "articles")).map(
    (post): CatalogArticle => ({
      id: contentHref("articles", post.stem),
      kind: "article",
      title: post.title,
      date: dateKeyOf(post.date),
      summary: summarizeEntry({
        preview: post.preview,
        body: post.body,
        excerpt: post.excerpt,
      }),
      tags: [...post.tags],
    }),
  );

  const issues = buildMonthlyIssues(eventPosts(posts)).map(
    (issue): CatalogIssue => ({ ...issue, id: issue.href, kind: "event-volume" }),
  );

  const articleIdentities: AnnualArticleIdentity[] = posts
    .filter((post) => post.collection === "articles")
    .map((post) => ({
      collection: "articles",
      stem: post.stem,
      title: post.title,
      date: post.date,
      tags: post.tags,
    }));
  const annuals = buildAnnualArticleVolumes(articleIdentities).map(
    (volume): CatalogAnnual => ({ ...volume, id: volume.href, kind: "annual-volume" }),
  );

  return { articles, annuals, issues };
}

let cachedCatalog: Promise<SpatialCatalog> | undefined;

/** 全量轻量目录（构建进程内缓存）。 */
export function loadSpatialCatalog(): Promise<SpatialCatalog> {
  cachedCatalog ??= loadSeoPosts().then(buildSpatialCatalog);
  return cachedCatalog;
}

/** 年卷路由 entries()：所有文章年份（newest 在前）。 */
export async function loadAnnualArticleYears(): Promise<string[]> {
  const posts = await loadSeoPosts();
  return [
    ...new Set(
      posts
        .filter((post) => post.collection === "articles")
        .map((post) => dateKeyOf(post.date).slice(0, 4))
        .filter(isValidYearKey),
    ),
  ].sort((a, b) => b.localeCompare(a));
}

/** 按需实体化一年文章年卷：包含该年全部文章章节。 */
export async function loadAnnualArticlePage(year: string): Promise<AnnualArticlePageData | null> {
  if (!isValidYearKey(year)) return null;
  const posts = await loadSeoPosts();
  const inYear = sortReadingEntries(
    posts.filter(
      (post) => post.collection === "articles" && dateKeyOf(post.date).startsWith(`${year}-`),
    ),
  );
  if (inYear.length === 0) return null;
  const years = await loadAnnualArticleYears();
  const index = years.indexOf(year);
  const volume = buildAnnualArticleVolumes(
    inYear.map((post) => ({
      collection: "articles" as const,
      stem: post.stem,
      title: post.title,
      date: post.date,
      tags: post.tags,
    })),
  )[0];
  if (!volume) return null;

  const { ensureShikiLoaded, renderMarkdown } = await import("$lib/markdown/render");
  await ensureShikiLoaded();
  const chapters = inYear.map((post, chapterIndex): AnnualArticleChapter => {
    const member = volume.members[chapterIndex]!;
    const rendered = renderMarkdown(post.body, { dropCap: false });
    const namespaced = namespaceMonthlyHtmlIds(rendered, member.anchor);
    const resolved = resolveMonthlyHtmlUrls(namespaced, contentUrl("articles", post.stem));
    return { member, html: deferImages(resolved) };
  });
  const ref = (y: string) => ({
    year: y,
    href: annualArticleHref(y),
    title: annualArticleTitle(y),
  });
  return {
    volume,
    chapters,
    newer: index > 0 ? ref(years[index - 1]!) : null,
    older: index >= 0 && index < years.length - 1 ? ref(years[index + 1]!) : null,
    canonicalPath: volume.href,
    description: `Gaubee ${year} 年文章年卷，共 ${volume.count} 篇文章。`,
  };
}

/** 动态路由 entries() 用：全部月刊月份（newest 在前）。 */
export async function loadMonthlyIssueMonths(): Promise<string[]> {
  return groupEventsByMonth(eventPosts(await loadSeoPosts())).map((group) => group.month);
}

/**
 * 按需实体化一期月刊：整月全部事件，按 newest 降序；最新月只标到实际内容日。
 *
 * 每章正文保持 `.read-body` 直接子节点所需的 HTML 片段；相对 href/src 以
 * 事件原始 canonical URL 为 base，章内 heading id 加 `event-<stem>--` 命名空间。
 */
export async function loadMonthlyIssuePage(month: string): Promise<MonthlyIssuePageData | null> {
  if (!isValidMonthKey(month)) return null;

  const groups = groupEventsByMonth(eventPosts(await loadSeoPosts()));
  const index = groups.findIndex((group) => group.month === month);
  if (index < 0) return null;

  const group = groups[index]!;
  const issue = monthlyIssueFromGroup(group, { latest: index === 0 });

  // 动态导入：只有真正访问月刊页时才加载 Shiki，catalog 路由不付这份成本。
  const { ensureShikiLoaded, renderMarkdown } = await import("$lib/markdown/render");
  await ensureShikiLoaded();

  const chapters = group.events.map((post, chapterIndex): MonthlyIssueChapter => {
    const member = issue.members[chapterIndex]!;
    const rendered = renderMarkdown(post.body, { dropCap: false });
    const namespaced = namespaceMonthlyHtmlIds(rendered, member.anchor);
    const resolved = resolveMonthlyHtmlUrls(namespaced, contentUrl("events", post.stem));
    return { member, html: deferImages(resolved) };
  });

  const coverage = monthlyCoverageLabel(issue);
  const description = coverage
    ? `本月 ${issue.count} 条事件，按时间倒序；${coverage}${
        issue.complete ? "。" : "，本月仍在更新。"
      }`
    : `本月 ${issue.count} 条事件，按时间倒序。`;

  return {
    issue,
    chapters,
    newer: index > 0 ? issueRef(groups[index - 1]!) : null,
    older: index < groups.length - 1 ? issueRef(groups[index + 1]!) : null,
    issueCount: groups.length,
    coverageLabel: coverage,
    canonicalPath: issue.href,
    description,
  };
}
