/**
 * 构建期内容清单（SEO/GEO 产物共用）。
 *
 * 一次扫描 src/content，供 sitemap / RSS / llms.txt / llms-full.txt 复用，
 * 避免各路由重复实现 frontmatter 解析与排除规则。
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { createExcerpt, truncate } from "$lib/content-pipeline/excerpt";
import {
  parseArticleId,
  parseMarkdown,
  parsePreview,
  type Collection,
} from "$lib/data/frontmatter";

export type SeoCollection = Collection;

export interface SeoPost {
  collection: SeoCollection;
  stem: string;
  title: string;
  /** ISO 时间。 */
  date: string;
  /** ISO 时间（无更新时为 null）。 */
  updated: string | null;
  tags: string[];
  excerpt: string;
  body: string;
  /** frontmatter 摘要（有则优先用于描述）。 */
  preview: string | null;
}

const COLLECTIONS: SeoCollection[] = ["articles", "events"];

/** 摘要上限（与 createExcerpt 默认一致，单一事实源）。 */
const SEO_EXCERPT_MAX = 160;

async function scan(): Promise<SeoPost[]> {
  const posts: SeoPost[] = [];

  for (const collection of COLLECTIONS) {
    const dir = join(process.cwd(), "src/content", collection);
    let files: string[] = [];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }

    for (const filename of files.filter((f) => f.endsWith(".md"))) {
      const raw = await readFile(join(dir, filename), "utf-8");
      const { metadata, body } = parseMarkdown(raw);
      const parsedId = parseArticleId(filename);
      const preview = parsePreview(raw);

      posts.push({
        collection,
        stem: parsedId.stem,
        title: metadata?.title ?? parsedId.slug ?? parsedId.stem,
        date: (metadata?.date ?? new Date(0)).toISOString(),
        updated: metadata?.updated ? metadata.updated.toISOString() : null,
        tags: metadata?.tags ?? [],
        // 截断口径统一在 createExcerpt/truncate 内部（补省略号）；
        // 这里绝不能再 .slice(0,160)——二次截断会切掉省略号并切在词中间（视觉复核 P0）。
        excerpt: preview
          ? truncate(preview, SEO_EXCERPT_MAX)
          : createExcerpt(body, SEO_EXCERPT_MAX),
        body,
        preview,
      });
    }
  }

  posts.sort((a, b) => b.date.localeCompare(a.date));
  return posts;
}

let cached: Promise<SeoPost[]> | undefined;

/** 全站内容（日期降序，扫描结果在构建进程内缓存）。 */
export function loadSeoPosts(): Promise<SeoPost[]> {
  cached ??= scan();
  return cached;
}

/** XML/HTML 文本转义。 */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** ISO 时间 → YYYY-MM-DD（sitemap lastmod）。 */
export function isoDate(value: string): string {
  return value.slice(0, 10);
}
