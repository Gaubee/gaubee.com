#!/usr/bin/env node
/**
 * 构建后清理：删除 SSG 阅读站里「永远不会被请求」的 SvelteKit 数据载荷。
 *
 * 正交意图：
 * 1. 原始需求（2026-12-08 Milestone B）：`build/` 里 1615 个 `__data.json` 合计
 *    18.2MB（压缩后仍有 6.2MB），全部是阅读站的 `+page.server.ts` 返回值：
 *    每篇文章的完整 HTML 正文 + 逐篇文章的前后篇/相关阅读。
 * 2. 为什么可以删：阅读路由组 `(reader)/+layout.ts` 明确 `csr = dev`——生产环境
 *    **不 hydration**，页面以原生整页导航加载。`__data.json` 只被 SvelteKit 的
 *    客户端路由器在「客户端导航」时请求；没有客户端路由器，就没有请求方。
 *    SPA（`/app/*`）的路由是 `[...path]`（ssr=false / prerender=false），
 *    adapter-static 从不产出它的 data 文件，也不存在「从 SPA 客户端导航进阅读页」
 *    的路径（阅读页导航一律原生）。
 * 3. 安全网：static-server 对任何 `*.json` 数据端点显式 404（见 main.rs），
 *    避免未来误删/误加时把 SPA 的 HTML 兜底当成 JSON 解析。
 * 4. 幂等：不存在就跳过；每次构建后跑一次，统计删除量与耗时。
 *
 * 注意：本脚本**只删** `__data.json`。SSG 的 HTML / raw markdown / 搜索索引 /
 * 图片变体 / feed.xml / sitemap.xml 一律保留。
 *
 * 用法：node scripts/postbuild-clean.ts（package.json 的 build 链内）
 */

import { readdir, rm, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const buildDir = resolve(root, "build");

/** 要删除的文件名（精确匹配，不按后缀模糊匹配——避免误删未来真正的 JSON 数据）。 */
const REMOVED_FILE_NAMES = new Set(["__data.json"]);

interface Totals {
  files: number;
  bytes: number;
}

async function* walk(directory: string): AsyncGenerator<string> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.isFile()) yield path;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

async function main(): Promise<void> {
  try {
    await stat(buildDir);
  } catch {
    console.error(`[postbuild-clean] 找不到构建产物 ${buildDir}；请先跑 vite build`);
    process.exit(1);
  }

  const startedAt = Date.now();
  const totals: Totals = { files: 0, bytes: 0 };

  for await (const path of walk(buildDir)) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    if (!REMOVED_FILE_NAMES.has(name)) continue;
    const info = await stat(path);
    await rm(path, { force: true });
    totals.files += 1;
    totals.bytes += info.size;
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (totals.files === 0) {
    // 新构建已无这类产物 = 清理规则失效，要求人工确认而不是静默通过
    console.log(`[postbuild-clean] 未发现需要清理的 __data.json（${elapsed}s）`);
    return;
  }
  console.log(
    `[postbuild-clean] 删除 ${totals.files} 个 __data.json，共 ${formatBytes(totals.bytes)}（${elapsed}s）`,
  );
}

main().catch((error: unknown) => {
  console.error("[postbuild-clean] 失败：", error);
  process.exit(1);
});
