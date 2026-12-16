/**
 * 全站 sitemap.xml（构建期生成）。
 *
 * 只收录可索引的 SSG 阅读页：
 * /pages + 分页、/pages/archive、/pages/tags、/pages/about、全部文章/短评、
 * 全部事件月刊与全部标签页。SPA（/app/*）与 raw markdown 不进 sitemap。
 */
import { FEED_PAGE_SIZE, feedPageHref } from "$lib/pages/feed";
import {
  ARTICLE_INDEX_PAGE_SIZE,
  EVENT_INDEX_PAGE_SIZE,
  EVENT_SOURCE_FILTERS,
  articleIndexHref,
  classifyEvent,
  eventIndexHref,
  eventSourceHref,
  indexPageCount,
} from "$lib/reading";
import { buildMonthlyIssues } from "$lib/reading/monthly-issues";
import { buildAnnualArticleVolumes } from "$lib/reading/yearly-articles";
import { escapeXml, isoDate, loadSeoPosts } from "$lib/seo/load-content";
import { SITE, contentUrl, tagUrl } from "$lib/site/site";

export const prerender = true;

function urlNode(loc: string, lastmod?: string): string {
  return `  <url>\n    <loc>${escapeXml(loc)}</loc>${
    lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ""
  }\n  </url>`;
}

export async function GET(): Promise<Response> {
  const posts = await loadSeoPosts();
  const latest = posts[0]?.updated ?? posts[0]?.date;

  const tagLastmod = new Map<string, string>();
  for (const post of posts) {
    const lastmod = post.updated ?? post.date;
    for (const tag of post.tags) {
      const current = tagLastmod.get(tag);
      if (!current || lastmod > current) tagLastmod.set(tag, lastmod);
    }
  }

  const urls: string[] = [
    // 头版（根 `/`）自 canonical，是可索引的主页；`/pages` 是全部内容时间流
    urlNode(`${SITE.origin}/`, latest ? isoDate(latest) : undefined),
    urlNode(`${SITE.origin}/pages`, latest ? isoDate(latest) : undefined),
    urlNode(`${SITE.origin}/pages/archive`, latest ? isoDate(latest) : undefined),
    urlNode(`${SITE.origin}/pages/tags`, latest ? isoDate(latest) : undefined),
    urlNode(`${SITE.origin}/pages/about`, latest ? isoDate(latest) : undefined),
  ];

  // 阅读站分页（第 2 页起；第 1 页即 /pages）
  const totalPages = Math.max(1, Math.ceil(posts.length / FEED_PAGE_SIZE));
  for (let page = 2; page <= totalPages; page++) {
    urls.push(urlNode(`${SITE.origin}${feedPageHref(page)}`, latest ? isoDate(latest) : undefined));
  }

  // 新主索引：/events、/articles 及分页；事件来源过滤是真实静态路径。
  const events = posts.filter((post) => post.collection === "events");
  const articles = posts.filter((post) => post.collection === "articles");
  const lastmodOf = (entries: typeof posts) => {
    const date = entries.reduce<string | undefined>((current, post) => {
      const lastmod = post.updated ?? post.date;
      return !current || lastmod > current ? lastmod : current;
    }, undefined);
    return date ? isoDate(date) : undefined;
  };
  const eventsLastmod = lastmodOf(events);
  const articlesLastmod = lastmodOf(articles);
  urls.push(urlNode(`${SITE.origin}${eventIndexHref(1)}`, eventsLastmod));
  urls.push(urlNode(`${SITE.origin}${articleIndexHref(1)}`, articlesLastmod));
  for (let page = 2; page <= indexPageCount(events.length, EVENT_INDEX_PAGE_SIZE); page++) {
    urls.push(urlNode(`${SITE.origin}${eventIndexHref(page)}`, eventsLastmod));
  }
  for (let page = 2; page <= indexPageCount(articles.length, ARTICLE_INDEX_PAGE_SIZE); page++) {
    urls.push(urlNode(`${SITE.origin}${articleIndexHref(page)}`, articlesLastmod));
  }
  for (const filter of EVENT_SOURCE_FILTERS) {
    if (!filter.kind) continue;
    const count = events.filter((post) => classifyEvent(post) === filter.kind).length;
    for (let page = 1; page <= indexPageCount(count, EVENT_INDEX_PAGE_SIZE); page++) {
      urls.push(urlNode(`${SITE.origin}${eventSourceHref(filter.slug, page)}`, eventsLastmod));
    }
  }

  // 事件月刊：/events 提供全量月份索引，每期正文是独立 SSG 页面，全部收录。
  // 月份与首末日期由内容本身派生，自动发布新事件时 sitemap 跟着增长。
  const monthlyIssues = buildMonthlyIssues(
    events.map((post) => ({
      collection: "events" as const,
      stem: post.stem,
      title: post.title,
      date: post.date,
    })),
  );
  for (const issue of monthlyIssues) {
    urls.push(urlNode(`${SITE.origin}${issue.href}`, isoDate(issue.lastDate)));
  }

  const annualVolumes = buildAnnualArticleVolumes(
    articles.map((post) => ({
      collection: "articles" as const,
      stem: post.stem,
      title: post.title,
      date: post.date,
    })),
  );
  for (const volume of annualVolumes) {
    urls.push(urlNode(`${SITE.origin}${volume.href}`, isoDate(volume.date)));
  }

  for (const post of posts) {
    urls.push(urlNode(contentUrl(post.collection, post.stem), isoDate(post.updated ?? post.date)));
  }

  for (const [tag, lastmod] of [...tagLastmod.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    urls.push(urlNode(tagUrl(tag), isoDate(lastmod)));
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join(
    "\n",
  )}\n</urlset>\n`;

  return new Response(xml, {
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
