/**
 * 头版（根路径 `/`）：事件优先的日期流。
 *
 * 正交意图（Owner 2026-12）：
 * 1. 首页主体是最近 7 天的事件（最多 14 条），长文只作为低位精选；
 * 2. 静态可复现：窗口锚定最新内容日，不随构建时钟漂移；
 * 3. 与 /events、/articles、/pages、RSS、sitemap 同源，文章 canonical 不变。
 */
import { loadHomeStreamView } from "$lib/server/reading-index";
import { loadSpatialCatalog } from "$lib/server/spatial-catalog";

export const prerender = true;
export const ssr = true;
export const csr = false;

export async function load() {
  const [stream, catalog] = await Promise.all([
    loadHomeStreamView({ days: 7, max: 14, shelfLimit: 5 }),
    loadSpatialCatalog(),
  ]);
  return {
    ...stream,
    issues: catalog.issues
      .slice(0, 3)
      .map(({ id, title, date, summary, count }) => ({ id, title, date, summary, count })),
  };
}
