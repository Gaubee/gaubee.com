/**
 * 结构化数据（schema.org JSON-LD）与共享 SEO 片段。
 *
 * 覆盖：
 * - WebSite / Person：全站身份（阅读站布局注入一次，文章页复用 @id 语义）
 * - BlogPosting：文章/短评详情（日期、作者、关键词、分区）
 * - BreadcrumbList：详情页层级
 *
 * 所有 URL 统一走 SITE.origin，保证 canonical/sitemap/RSS 与结构化数据同源。
 */
import { SITE } from "$lib/site/site";

export type JsonLdObject = Record<string, unknown>;

/**
 * 站点节点 @id（复核 P2，2026-12-08）。
 *
 * 必须与「头版就是站点主页」这件事对齐：根 `/` 是静态报纸头版（自 canonical），
 * 而 `/pages` 是「全部内容」时间流。原先网站节点挂在 `/pages#website` 上，
 * 与 canonical 不一致，搜索引擎会把两个 URL 视为两个站点实体。
 */
const WEBSITE_ID = `${SITE.origin}/#website`;
const PERSON_ID = `${SITE.origin}/#person`;

/** 序列化为可安全放进 <head> 的 script 标签（转义 `<` 防提前闭合）。 */
export function jsonLdHtml(data: JsonLdObject | JsonLdObject[]): string {
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<script type="application/ld+json">${json}</script>`;
}

/** 全站 WebSite 节点。 */
export function websiteJsonLd(): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: SITE.title,
    alternateName: SITE.name,
    // 与根 `/` 的 canonical 一致（头版即站点主页）
    url: `${SITE.origin}/`,
    description: SITE.description,
    inLanguage: "zh-CN",
    publisher: { "@id": PERSON_ID },
  };
}

/** 作者 Person 节点（GitHub 作为可验证身份）。 */
export function personJsonLd(): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    "@id": PERSON_ID,
    name: SITE.author.name,
    url: SITE.author.url,
    email: SITE.author.email,
    sameAs: [...SITE.author.sameAs],
  };
}

/** 文章/短评详情节点。 */
export function blogPostingJsonLd(input: {
  title: string;
  description: string;
  canonical: string;
  datePublished: string;
  dateModified: string;
  tags: string[];
  section: string;
}): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": `${input.canonical}#article`,
    headline: input.title,
    description: input.description,
    datePublished: input.datePublished,
    dateModified: input.dateModified,
    inLanguage: "zh-CN",
    author: {
      "@type": "Person",
      name: SITE.author.name,
      url: SITE.author.url,
    },
    publisher: { "@id": PERSON_ID },
    image: `${SITE.origin}${SITE.defaultOgImage}`,
    url: input.canonical,
    mainEntityOfPage: { "@type": "WebPage", "@id": input.canonical },
    articleSection: input.section,
    ...(input.tags.length > 0 ? { keywords: input.tags.join(", ") } : {}),
    isPartOf: { "@type": "WebSite", "@id": WEBSITE_ID },
  };
}

/** 详情页面包屑：阅读 → 当前内容。 */
export function breadcrumbJsonLd(input: { name: string; canonical: string }): JsonLdObject {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "阅读",
        item: `${SITE.origin}/pages`,
      },
      {
        "@type": "ListItem",
        position: 2,
        name: input.name,
        item: input.canonical,
      },
    ],
  };
}
