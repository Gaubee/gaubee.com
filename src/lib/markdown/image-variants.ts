/**
 * 图片变体清单（构建期只读视图）。
 *
 * 正交意图：
 * 1. 原始需求（2026-12-08 Milestone B）：`scripts/build-image-variants.ts` 产出
 *    360/720/1280 三档 WebP + AVIF，本模块把它读成 render.ts 能用的索引。
 * 2. 必须在**构建期同步**可用：render.ts 是同步函数（marked 的 renderer 同步返回
 *    字符串），所以清单在首次使用时同步读一次并缓存，不做 await。
 * 3. 优雅降级：清单缺失（未跑 `pnpm images:variants`，例如跑单测）→ 空索引，
 *    render.ts 退回「原图 + width/height 占位」的旧行为，绝不抛错。
 * 4. 只认站内绝对路径（`/assets/...`）：远程图不参与变体（无法在构建期生成），
 *    由 render.ts 原样输出。
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** 单个源图的变体集合（键为档位宽度字符串）。 */
export interface ImageVariantEntry {
  width: number;
  height: number;
  variants: Record<string, { webp?: string; avif?: string }>;
}

interface ImageVariantManifest {
  version: 1;
  widths: number[];
  entries: Record<string, ImageVariantEntry>;
}

/** 测试夹具与真实清单共用的骨类型（导出给单测构造 injections）。 */
export type { ImageVariantManifest };

/** 清单路径：与 scripts/build-image-variants.ts 的输出约定一致。 */
const MANIFEST_PATH = resolve(process.cwd(), "static/assets/_variants/manifest.json");

let cached: ImageVariantManifest | null | undefined;
/** 测试注入（null = 强制「清单不存在」；undefined = 走真实文件）。 */
let injected: ImageVariantManifest | null | undefined;

/** 读取变体清单（首次调用后缓存；缺失返回 null）。 */
export function imageVariantManifest(): ImageVariantManifest | null {
  if (injected !== undefined) return injected;
  if (cached !== undefined) return cached;
  try {
    const raw = readFileSync(MANIFEST_PATH, "utf8");
    const parsed = JSON.parse(raw) as ImageVariantManifest;
    // 结构校验：version 不对就当没有（宁可回退原图，也不用可疑数据拼 srcset）
    cached = parsed.version === 1 && parsed.entries ? parsed : null;
  } catch {
    cached = null;
  }
  return cached;
}

/** 查一张站内图片的变体；远程图/未登记的图返回 null。 */
export function imageVariantFor(href: string): ImageVariantEntry | null {
  if (!href.startsWith("/assets/")) return null;
  const manifest = imageVariantManifest();
  if (!manifest) return null;
  return manifest.entries[href] ?? null;
}

/** 测试专用：清空缓存并可选注入夹具（`null` = 模拟清单缺失）。 */
export function resetImageVariantManifestCache(
  fixture?: ImageVariantManifest | null,
): void {
  cached = undefined;
  injected = fixture === undefined ? undefined : fixture;
}

/**
 * 构造 srcset（`url 360w, url 720w`）。
 *
 * 只包含真实存在的档位（manifest 只登记写出的变体）：404 的候选会让部分浏览器
 * 直接放弃整条 srcset。
 */
export function buildSrcset(
  entry: ImageVariantEntry,
  format: "webp" | "avif",
): string | null {
  const parts: string[] = [];
  for (const [width, urls] of Object.entries(entry.variants)) {
    const url = urls[format];
    if (url) parts.push(`${url} ${width}w`);
  }
  return parts.length > 0 ? parts.join(", ") : null;
}
