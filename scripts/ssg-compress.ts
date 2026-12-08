#!/usr/bin/env node
/**
 * 构建期预压缩：为 `build/**` 的可压缩文本文件生成 `.br` / `.gz` 伴生文件。
 *
 * 正交意图：
 * 1. 原始需求（2026-12-08 Milestone B）：首开传输体积。Brotli 在 HTML/CSS/JS 上
 *    比 gzip 再省 12–20%，但运行时实时压缩会吃掉 CPU 且无法用最高档（br-11 比 br-5
 *    慢 20–60 倍）。构建期一次性压完、运行时直接流文件，是唯一「既最高档又零 CPU」的做法。
 * 2. static-server 侧：ServeDir/ServeFile 的 `precompressed_br()/gzip()` 按
 *    Accept-Encoding 择优，缺失自动回退原文（见 static-server/src/main.rs）。
 * 3. 幂等 + 可增量：已存在且比源文件新的伴生文件直接跳过（watch 循环友好）。
 * 4. 不压缩已压缩格式：woff2 / png / jpg / webp / avif / gz / br / zip / mp4 等。
 *
 * 质量档位（实测：br-11 比 br-5 再省 ~1–10%，但慢 20–60 倍）：
 * - < 256 KiB：br-11 / gzip-9（小文件压得动，绝对耗时可控）
 * - ≥ 256 KiB：br-9 / gzip-6（大 JS 分片压到 11 档会让构建多花几十秒，收益 <2%）
 * 阈值之上的取舍在脚本里显式列出，不做「一刀切最高档」。
 *
 * 用法：node scripts/ssg-compress.ts（由 package.json 的 build 链调用，tsx 也支持）
 * 输出：逐类型压缩前后体积统计（总量 + 节省比例），失败即非零退出。
 */

import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const buildDir = resolve(root, "build");

/** 参与预压缩的扩展名（文本类；图片/字体/归档一律跳过）。 */
const COMPRESSIBLE_EXTENSIONS = new Set([
  ".html",
  ".css",
  ".js",
  ".mjs",
  ".json",
  ".xml",
  ".svg",
  ".txt",
  ".md",
  ".webmanifest",
]);

/** 已压缩或二进制格式：再压只会变大/浪费时间。 */
const SKIP_EXTENSIONS = new Set([
  ".br",
  ".gz",
  ".zz",
  ".zst",
  ".woff2",
  ".woff",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".avif",
  ".gif",
  ".ico",
  ".mp4",
  ".webm",
  ".m3u8",
  ".ts",
  ".zip",
  ".pdf",
]);

/** 小文件用最高档：绝对耗时可控，收益相对最明显。 */
const SMALL_FILE_BYTES = 256 * 1024;

function extensionOf(path: string): string {
  const dot = path.lastIndexOf(".");
  return dot === -1 ? "" : path.slice(dot).toLowerCase();
}

interface Totals {
  originalBytes: number;
  brBytes: number;
  gzipBytes: number;
  files: number;
  skipped: number;
  byExtension: Map<string, { original: number; br: number; gzip: number; files: number }>;
}

async function* walk(directory: string): AsyncGenerator<string> {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.isFile()) yield path;
  }
}

/** 伴生文件已是最新（比源文件新且非空）时跳过——重复构建不重压。 */
async function variantIsFresh(sourcePath: string, variantPath: string): Promise<boolean> {
  try {
    const [source, variant] = await Promise.all([stat(sourcePath), stat(variantPath)]);
    return variant.size > 0 && variant.mtimeMs >= source.mtimeMs;
  } catch {
    return false;
  }
}

function brotliQuality(size: number): number {
  return size < SMALL_FILE_BYTES ? 11 : 9;
}

function gzipLevel(size: number): number {
  return size < SMALL_FILE_BYTES ? 9 : 6;
}

function noteExtension(totals: Totals, extension: string) {
  let entry = totals.byExtension.get(extension);
  if (!entry) {
    entry = { original: 0, br: 0, gzip: 0, files: 0 };
    totals.byExtension.set(extension, entry);
  }
  return entry;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

function percent(part: number, whole: number): string {
  if (whole === 0) return "0.0%";
  return `${((part / whole) * 100).toFixed(1)}%`;
}

async function main(): Promise<void> {
  try {
    await stat(buildDir);
  } catch {
    console.error(`[ssg-compress] 找不到构建产物 ${buildDir}；请先跑 pnpm build`);
    process.exit(1);
  }

  const startedAt = Date.now();
  const totals: Totals = {
    originalBytes: 0,
    brBytes: 0,
    gzipBytes: 0,
    files: 0,
    skipped: 0,
    byExtension: new Map(),
  };

  for await (const path of walk(buildDir)) {
    const extension = extensionOf(path);
    if (SKIP_EXTENSIONS.has(extension) || !COMPRESSIBLE_EXTENSIONS.has(extension)) continue;

    const source = await stat(path);
    // 空文件与极小文件（< 200B）压缩几乎无收益，还多两个请求头能省就省
    if (source.size < 200) {
      totals.skipped += 1;
      continue;
    }

    const brPath = `${path}.br`;
    const gzPath = `${path}.gz`;
    const [brFresh, gzFresh] = await Promise.all([
      variantIsFresh(path, brPath),
      variantIsFresh(path, gzPath),
    ]);
    if (brFresh && gzFresh) {
      totals.skipped += 1;
      continue;
    }

    const bytes = await readFile(path);
    const br =
      brFresh && !gzFresh
        ? await readFile(brPath)
        : zlib.brotliCompressSync(bytes, {
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: brotliQuality(source.size),
              [zlib.constants.BROTLI_PARAM_SIZE_HINT]: source.size,
              // 文本模式：改善 HTML/JS 的上下文建模（默认 generic 会略差）
              [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
            },
          });
    const gzip =
      gzFresh && !brFresh
        ? await readFile(gzPath)
        : zlib.gzipSync(bytes, { level: gzipLevel(source.size) });

    if (!brFresh) await writeFile(brPath, br);
    if (!gzFresh) await writeFile(gzPath, gzip);

    totals.files += 1;
    totals.originalBytes += source.size;
    totals.brBytes += br.length;
    totals.gzipBytes += gzip.length;
    const entry = noteExtension(totals, extension);
    entry.files += 1;
    entry.original += source.size;
    entry.br += br.length;
    entry.gzip += gzip.length;

    // 防御：压缩结果必须严格更小，否则删掉伴生文件（避免「压缩反而更大」上线）
    if (!brFresh && br.length >= source.size) {
      await rm(brPath, { force: true });
      totals.brBytes -= br.length;
      entry.br -= br.length;
      console.warn(
        `[ssg-compress] ${relative(root, path)} 的 br 比原文更大，已丢弃（${formatBytes(source.size)}）`,
      );
    }
    if (!gzFresh && gzip.length >= source.size) {
      await rm(gzPath, { force: true });
      totals.gzipBytes -= gzip.length;
      entry.gzip -= gzip.length;
    }
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `[ssg-compress] ${totals.files} 个文件（跳过 ${totals.skipped}）用时 ${elapsed}s\n` +
      `  原始 ${formatBytes(totals.originalBytes)}\n` +
      `  br   ${formatBytes(totals.brBytes)}（${percent(totals.brBytes, totals.originalBytes)}）\n` +
      `  gzip ${formatBytes(totals.gzipBytes)}（${percent(totals.gzipBytes, totals.originalBytes)}）`,
  );
  const rows = [...totals.byExtension.entries()].sort((a, b) => b[1].original - a[1].original);
  for (const [extension, entry] of rows.slice(0, 8)) {
    console.log(
      `  ${extension.padEnd(10)} ${entry.files.toString().padStart(5)} 文件  ` +
        `原始 ${formatBytes(entry.original).padEnd(9)} br ${formatBytes(entry.br).padEnd(9)}` +
        ` gzip ${formatBytes(entry.gzip)}`,
    );
  }
}

main().catch((error: unknown) => {
  console.error("[ssg-compress] 失败：", error);
  process.exit(1);
});
