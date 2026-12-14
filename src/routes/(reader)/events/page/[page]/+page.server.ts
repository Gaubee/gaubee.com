import { eventPageEntries, loadEventIndexView } from "$lib/server/reading-index";
/** 事件索引分页（/events/page/N）：构建期枚举全部页。 */
import { error } from "@sveltejs/kit";

export const prerender = true;

export async function entries() {
  return eventPageEntries();
}

export async function load({ params }) {
  const page = Number(params.page);
  const data = await loadEventIndexView(page);
  if (!data) error(404, "Not found");
  return data;
}
