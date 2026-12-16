/** 事件索引第 1 页（/events）：构建期预渲染，并挂全量月刊静态索引。 */
import { loadEventIndexView } from "$lib/server/reading-index";
import { loadSpatialCatalog } from "$lib/server/spatial-catalog";

export const prerender = true;

export async function load() {
  const [data, catalog] = await Promise.all([loadEventIndexView(1), loadSpatialCatalog()]);
  if (!data) throw new Error("事件索引数据缺失");
  return {
    ...data,
    // 月刊此前只有首页前 3 期有入口，其余是孤岛；这里给全量静态链接，
    // 不依赖 JS，也让 /events 成为月刊的可发现入口（sitemap 同步收录）。
    monthlyIssues: catalog.issues.map(({ month, href, title, count }) => ({
      month,
      href,
      title,
      count,
    })),
  };
}
