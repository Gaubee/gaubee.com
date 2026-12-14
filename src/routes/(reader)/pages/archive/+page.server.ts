import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { parseMarkdown, parseArticleId, type Collection } from "$lib/data/frontmatter";
import { buildArchive, type ArchivePost } from "$lib/reading/archive";

export const prerender = true;

export async function load() {
  const collections: Collection[] = ["articles", "events"];
  const posts: ArchivePost[] = [];
  for (const collection of collections) {
    const dir = join(process.cwd(), "src/content", collection);
    let files: string[] = [];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    for (const filename of files.filter((f) => f.endsWith(".md"))) {
      const raw = await readFile(join(dir, filename), "utf-8");
      const { metadata } = parseMarkdown(raw);
      posts.push({
        collection,
        stem: parseArticleId(filename).stem,
        title: metadata?.title ?? parseArticleId(filename).stem,
        date: (metadata?.date ?? new Date(0)).toISOString(),
      });
    }
  }

  // 构建期一次分组：页面拿到的就是按 UTC 年月倒序的结构与稳定锚点。
  return buildArchive(posts);
}
