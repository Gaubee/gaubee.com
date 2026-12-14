import { eventSourcePageEntries, loadEventIndexView } from "$lib/server/reading-index";
/** 事件来源索引分页（/events/source/:source/page/N）：构建期枚举。 */
import { error } from "@sveltejs/kit";

export const prerender = true;

export async function entries() {
  return eventSourcePageEntries();
}

export async function load({ params }) {
  const page = Number(params.page);
  const data = await loadEventIndexView(page, params.source);
  if (!data) error(404, "Not found");
  return data;
}
