import { loadMonthlyIssueMonths, loadMonthlyIssuePage } from "$lib/server/spatial-catalog";
import { error } from "@sveltejs/kit";

/**
 * `/events/month/YYYY-MM`：构建期实体化整月全部事件。
 *
 * 每个月份一条静态路由；正文由 `loadMonthlyIssuePage` 统一渲染（Shiki +
 * 章内 id 命名空间 + 相对 URL 以原事件 canonical 为 base）。
 */
export const prerender = true;

export async function entries() {
  return (await loadMonthlyIssueMonths()).map((month) => ({ month }));
}

export async function load({ params }: { params: { month: string } }) {
  const data = await loadMonthlyIssuePage(params.month);
  if (!data) error(404, "月刊不存在");
  return data;
}
