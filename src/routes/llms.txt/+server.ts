import { loadSeoPosts } from "$lib/seo/load-content";
/**
 * /llms.txt —— 面向 LLM/生成式搜索的站点索引（llmstxt.org 约定）。
 *
 * 构建期生成：站点说明 + 核心入口 + 全部长文 + 最近短评 + 机器可读入口。
 * 事件（短评）数量大，只列最近 20 条，其余走归档与 raw markdown。
 */
import { contentUrl, SITE, tagUrl } from "$lib/site/site";

export const prerender = true;

const RECENT_EVENTS = 20;

export async function GET(): Promise<Response> {
  const posts = await loadSeoPosts();
  const articles = posts.filter((post) => post.collection === "articles");
  const events = posts.filter((post) => post.collection === "events").slice(0, RECENT_EVENTS);

  const lines: string[] = [
    `# ${SITE.title}`,
    "",
    `> ${SITE.description}站点内容静态生成，可自由引用，注明出处即可。`,
    "",
    "## 站点",
    "",
    `- [头版](${SITE.origin}/): 头条长文、最新短评简报与侧栏索引`,
    `- [阅读站](${SITE.origin}/pages): 全部文章与短评，按时间倒序，50 条/页`,
    `- [归档](${SITE.origin}/pages/archive): 按年月归档`,
    `- [标签](${SITE.origin}/pages/tags): 全部标签索引`,
    `- [关于](${SITE.origin}/pages/about): 作者与站点说明`,
    "",
    `## 文章（${articles.length} 篇）`,
    "",
  ];

  for (const post of articles) {
    lines.push(`- [${post.title}](${contentUrl(post.collection, post.stem)}): ${post.excerpt}`);
  }

  lines.push("", `## 最近短评（${events.length} 条）`, "");
  for (const post of events) {
    const date = post.date.slice(0, 10);
    lines.push(
      `- [${post.title}](${contentUrl(post.collection, post.stem)}): ${post.excerpt}（${date}）`,
    );
  }

  const tagNames = [...new Set(posts.flatMap((post) => post.tags))].sort((a, b) =>
    a.localeCompare(b),
  );
  lines.push("", `## 标签（${tagNames.length} 个）`, "");
  lines.push(tagNames.map((tag) => `[${tag}](${tagUrl(tag)})`).join(" · "));

  lines.push(
    "",
    "## 机器可读",
    "",
    `- Sitemap: ${SITE.origin}/sitemap.xml`,
    `- RSS: ${SITE.origin}/feed.xml`,
    `- 全量文章原文: ${SITE.origin}/llms-full.txt`,
    `- 单篇原始 Markdown: ${SITE.origin}/pages/raw/<articles|events>/<stem>.md`,
    `- 语义搜索: POST ${SITE.origin}/api/search，请求体 {"q":"查询","limit":5}`,
    "",
  );

  return new Response(lines.join("\n"), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
