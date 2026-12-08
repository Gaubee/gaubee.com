#!/usr/bin/env node
/**
 * 图片变体管线：为内容引用的本地图片生成 360 / 720 / 1280 三档 WebP + AVIF。
 *
 * 正交意图：
 * 1. 原始需求（2026-12-08 Milestone B）：内容站首开传输体积。仓库里 46 张引用图
 *    合计 18MB，单张最大 4.7MB（`article-0034/mi10-take-photo.png` 1080×2340 的
 *    手机截图）——**按原图直出，一屏首图就能吃掉整个预算**。
 * 2. 输出约定：
 *    - 目录 `/assets/_variants/<contentHash8>/<width>/<原相对路径>.<ext>`：
 *      第一段是**源文件内容的 sha256 前缀**，因此 URL 随内容变，可安全长缓存
 *      （static-server 对 `/assets/_variants/` 给一年 immutable）。
 *    - manifest 写到 `static/assets/_variants/manifest.json`，供 `render.ts`
 *      在构建期查找（SSG 同步渲染必须能同步读到，不能 await）。
 *    - 键是**站内绝对路径**（`/assets/article-0017/tianjing2.jpg`），与 markdown
 *      里写的形式一致，不做路径归一化（少一层猜测）。
 * 3. 三档语义（配合 render.ts 的 sizes）：
 *    - 360：窄屏单栏（`.paper-frame` 在 ≤640px 时左右 padding 各 16px）
 *    - 720：常规正文栏（`.paper-measure` = 40rem ≈ 640px，2x DPR 留余量）
 *    - 1280：宽屏 / 高 DPR / 图片查看器（PhotoSwipe 用原图，这里只兜 max-width）
 *    只生成「不大于原图宽度」的档位：放大不会增加信息量，只会浪费字节。
 * 4. 跳过规则：SVG / GIF / 已低于最窄档的小图 / 原图本身已很小（< 24KB 且宽度 ≤ 720）。
 * 5. 幂等：目标文件已存在且比源文件新则跳过（重复构建不重编码）。
 * 6. 可复现：编码参数写死在本文件；不依赖 /tmp 手工文件；sharp 是 devDependency
 *    （`onlyBuiltDependencies` 已含 sharp，CI/Docker 都能装）。
 *
 * 用法：pnpm images:variants（package.json build 链内，vite build 之前跑）
 */

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const staticDir = resolve(root, "static");
const contentDir = resolve(root, "src/content");
const outputDir = resolve(staticDir, "assets/_variants");
const manifestPath = join(outputDir, "manifest.json");

/** 三档宽度（见文件头注释的语义说明）。 */
const WIDTHS = [360, 720, 1280] as const;

/** WebP 质量：截图/图表多，78 在视觉无感与体积之间最优（实测 1080×2340 截图 4.4MB → 145KB）。 */
const WEBP_QUALITY = 78;
/** AVIF 质量：同感知质量下比 WebP 再省 ~35%，质量标度不同故数值更低。 */
const AVIF_QUALITY = 55;
/** AVIF 编码极慢（1280px 约 300ms/张），effort 3 是质量/耗时拐点。 */
const AVIF_EFFORT = 3;

/** 参与变体的源扩展名。 */
const SOURCE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp", ".avif"]);

/** 原图已足够小：不生成变体（避免「变体比原图还大」）。 */
const SMALL_ENOUGH_BYTES = 24 * 1024;
const SMALL_ENOUGH_WIDTH = 720;

interface ManifestEntry {
  /** 源图原始像素（用于 srcset 的 width 描述符与 aspect ratio 占位）。 */
  width: number;
  height: number;
  /** 档位 → 站内 URL（WebP / AVIF 各一个键，缺失即该格式不可用）。 */
  variants: Record<string, { webp?: string; avif?: string }>;
}

interface Manifest {
  version: 1;
  /** 生成规则摘要（人读，不参与运行时逻辑）。 */
  widths: number[];
  entries: Record<string, ManifestEntry>;
}

interface Stats {
  sources: number;
  generated: number;
  skipped: number;
  failed: number;
  bytesIn: number;
  bytesOut: number;
}

async function* walk(directory: string): AsyncGenerator<string> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.isFile()) yield path;
  }
}

/** 内容哈希前缀：URL 随内容变，可长缓存；8 位 sha256 碰撞概率对 46 张图无意义。 */
async function contentHash(path: string): Promise<string> {
  const bytes = await readFile(path);
  return createHash("sha256").update(bytes).digest("hex").slice(0, 8);
}

/** 收集 src/content 里引用的站内图片路径（markdown `![]()` + 原生 `<img src>`）。 */
async function collectReferencedImages(): Promise<Map<string, string>> {
  const refs = new Map<string, string>();
  const patterns = [
    // markdown 图片：只认站内绝对路径（远程图保持原样，由 render.ts 直出）
    /!\[[^\]]*\]\((\/assets\/[^)\s]+)(?:\s+"[^"]*")?\)/g,
    // 原生 img 标签（X 归档等手写 HTML）：只认 /assets/
    /<img[^>]+src="(\/assets\/[^"]+)"/g,
  ];
  for await (const path of walk(contentDir)) {
    if (!path.endsWith(".md")) continue;
    const text = await readFile(path, "utf8");
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        const url = match[1];
        refs.set(url, join(staticDir, url.slice(1)));
      }
    }
  }
  return refs;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

/** 变体相对路径的目录段：源图相对 static 的路径（去掉扩展名，保留目录结构）。 */
function variantStem(staticRelative: string, width: number): string {
  const dot = staticRelative.lastIndexOf(".");
  const withoutExtension = dot === -1 ? staticRelative : staticRelative.slice(0, dot);
  return `${withoutExtension}.${width}`;
}

async function isFresh(source: string, target: string): Promise<boolean> {
  try {
    const [a, b] = await Promise.all([stat(source), stat(target)]);
    return b.size > 0 && b.mtimeMs >= a.mtimeMs;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const stats: Stats = {
    sources: 0,
    generated: 0,
    skipped: 0,
    failed: 0,
    bytesIn: 0,
    bytesOut: 0,
  };

  const referenced = await collectReferencedImages();
  // manifest 是全量重建：先清空输出目录，避免「删掉的图留下孤儿变体」
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });

  const manifest: Manifest = { version: 1, widths: [...WIDTHS], entries: {} };

  for (const [url, sourcePath] of [...referenced.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const extension = sourcePath.slice(sourcePath.lastIndexOf(".")).toLowerCase();
    if (!SOURCE_EXTENSIONS.has(extension)) {
      // SVG/GIF：矢量或动画，变体没有意义
      stats.skipped += 1;
      continue;
    }
    let meta;
    try {
      meta = await sharp(sourcePath).metadata();
    } catch (error) {
      stats.failed += 1;
      console.warn(`[images:variants] 读不了 ${relative(root, sourcePath)}：${String(error)}`);
      continue;
    }
    if (!meta.width || !meta.height) {
      stats.failed += 1;
      continue;
    }
    stats.sources += 1;

    const sourceStat = await stat(sourcePath);
    stats.bytesIn += sourceStat.size;
    // 小图本身已经够用：不生成变体，render.ts 回退到原图
    const isSmall =
      sourceStat.size <= SMALL_ENOUGH_BYTES && meta.width <= SMALL_ENOUGH_WIDTH;
    if (isSmall) {
      stats.skipped += 1;
      manifest.entries[url] = { width: meta.width, height: meta.height, variants: {} };
      continue;
    }

    const hash = await contentHash(sourcePath);
    const staticRelative = relative(staticDir, sourcePath).replaceAll("\\", "/");
    const entry: ManifestEntry = { width: meta.width, height: meta.height, variants: {} };

    for (const width of WIDTHS) {
      // 不放大：源图窄于该档就跳过
      if (meta.width <= width) continue;
      const stem = variantStem(staticRelative, width);
      const webpTarget = join(outputDir, hash, `${stem}.webp`);
      const avifTarget = join(outputDir, hash, `${stem}.avif`);
      await mkdir(dirname(webpTarget), { recursive: true });

      if (!(await isFresh(sourcePath, webpTarget))) {
        try {
          const bytes = await sharp(sourcePath)
            .resize({ width, withoutEnlargement: true })
            .webp({ quality: WEBP_QUALITY, effort: 4 })
            .toBuffer();
          await writeFile(webpTarget, bytes);
          stats.bytesOut += bytes.length;
          stats.generated += 1;
        } catch (error) {
          stats.failed += 1;
          console.warn(
            `[images:variants] webp ${width}px 失败 ${relative(root, sourcePath)}：${String(error)}`,
          );
        }
      }

      if (!(await isFresh(sourcePath, avifTarget))) {
        try {
          const bytes = await sharp(sourcePath)
            .resize({ width, withoutEnlargement: true })
            .avif({ quality: AVIF_QUALITY, effort: AVIF_EFFORT })
            .toBuffer();
          await writeFile(avifTarget, bytes);
          stats.bytesOut += bytes.length;
          stats.generated += 1;
        } catch (error) {
          // AVIF 依赖 libheif，缺编码器时降级到只有 WebP（不阻断构建）
          stats.failed += 1;
          console.warn(
            `[images:variants] avif ${width}px 失败 ${relative(root, sourcePath)}：${String(error)}`,
          );
        }
      }

      // 只有真实写出（或已存在）的变体才进 manifest——404 的 srcset 候选会让浏览器
      // 在部分实现上直接放弃整条 srcset。
      const variant: { webp?: string; avif?: string } = {};
      if (await exists(webpTarget)) {
        variant.webp = `/assets/_variants/${hash}/${stem}.webp`;
      }
      if (await exists(avifTarget)) {
        variant.avif = `/assets/_variants/${hash}/${stem}.avif`;
      }
      if (variant.webp || variant.avif) entry.variants[String(width)] = variant;
    }

    manifest.entries[url] = entry;
  }

  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  const entries = Object.keys(manifest.entries).length;
  console.log(
    `[images:variants] 引用图 ${entries}（源 ${stats.sources}）｜生成 ${stats.generated} 个变体` +
      `｜跳过 ${stats.skipped}｜失败 ${stats.failed}｜${elapsed}s\n` +
      `  源图合计 ${formatBytes(stats.bytesIn)} → 变体合计 ${formatBytes(stats.bytesOut)}`,
  );
  const missing = entries - (Object.values(manifest.entries).filter((e) => Object.keys(e.variants).length > 0).length);
  if (missing > 0) {
    console.log(`  ${missing} 张图没有变体（小图 / 仅 SVG / 编码失败），render.ts 回退原图`);
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

main().catch((error: unknown) => {
  console.error("[images:variants] 失败：", error);
  process.exit(1);
});
