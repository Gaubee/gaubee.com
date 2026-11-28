/**
 * /llms-full.txt —— 全量长文原文（文章集合，Markdown 拼接）。
 *
 * 短评（events）体积过大（约 13MB），不在此文件；按 /pages/raw/events/<stem>.md 单篇获取。
 * 目标：给生成式搜索引擎一个无需逐页抓取、可直接引用的全文入口。
 */
import { contentUrl, SITE } from "$lib/site/site";
import { loadSeoPosts } from "$lib/seo/load-content";

export const prerender = true;

export async function GET(): Promise<Response> {
  const articles = (await loadSeoPosts()).filter((post) => post.collection === "articles");

  const sections = articles.map((post) => {
    const meta = [
      `URL: ${contentUrl(post.collection, post.stem)}`,
      `日期: ${post.date.slice(0, 10)}`,
      post.updated ? `更新: ${post.updated.slice(0, 10)}` : null,
      post.tags.length > 0 ? `标签: ${post.tags.join(", ")}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    return `---\n\n# ${post.title}\n\n${meta}\n\n${post.body.trim()}\n`;
  });

  const text = [
    `# ${SITE.title} — 全量文章`,
    "",
    `> ${SITE.description}本文件包含全部 ${articles.length} 篇文章的 Markdown 原文，按发布时间倒序；短评见 ${SITE.origin}/pages/archive。`,
    "",
    sections.join("\n"),
  ].join("\n");

  return new Response(text, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}
