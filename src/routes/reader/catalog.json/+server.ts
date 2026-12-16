/**
 * `/reader/catalog.json`：空间档案室的全量轻量目录（构建期静态产物）。
 *
 * 只含文章/月刊/成员身份与摘要，不含正文 HTML；正文由 `/events/month/YYYY-MM`
 * 与文章 canonical 页按需实体化。响应保持可缓存，但不进搜索引擎索引。
 */
import { loadSpatialCatalog } from "$lib/server/spatial-catalog";

export const prerender = true;

export async function GET(): Promise<Response> {
  const catalog = await loadSpatialCatalog();
  return new Response(`${JSON.stringify(catalog)}\n`, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=3600",
      "x-robots-tag": "noindex",
    },
  });
}
