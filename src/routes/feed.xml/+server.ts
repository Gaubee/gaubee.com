/**
 * RSS 2.0 feed（构建期生成，最近 50 条）。
 *
 * 阅读器订阅与 AI 抓取都可直接消费；正文以摘要形式给出，全文走文章页。
 */
import { contentUrl, SITE } from "$lib/site/site";
import { escapeXml, loadSeoPosts } from "$lib/seo/load-content";

export const prerender = true;

const FEED_LIMIT = 50;

export async function GET(): Promise<Response> {
  const posts = (await loadSeoPosts()).slice(0, FEED_LIMIT);
  const lastBuild = posts[0] ? new Date(posts[0].updated ?? posts[0].date).toUTCString() : new Date().toUTCString();

  const items = posts
    .map((post) => {
      const link = contentUrl(post.collection, post.stem);
      const pubDate = new Date(post.date).toUTCString();
      return [
        "    <item>",
        `      <title>${escapeXml(post.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        `      <pubDate>${pubDate}</pubDate>`,
        `      <description>${escapeXml(post.excerpt)}</description>`,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(SITE.title)}</title>
    <link>${escapeXml(`${SITE.origin}/pages`)}</link>
    <description>${escapeXml(SITE.description)}</description>
    <language>zh-CN</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
    <atom:link href="${escapeXml(`${SITE.origin}/feed.xml`)}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      "cache-control": "public, max-age=1800",
    },
  });
}
