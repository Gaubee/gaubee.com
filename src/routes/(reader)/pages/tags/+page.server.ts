import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { parseMarkdown, type Collection } from "$lib/data/frontmatter";

export const prerender = true;

/** 标签索引：全站标签及内容数量（供读者导航与爬虫发现标签页）。 */
export async function load() {
  const counts = new Map<string, number>();
  const collections: Collection[] = ["articles", "events"];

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
      for (const tag of metadata?.tags ?? []) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
  }

  const tags = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return { tags };
}
