import { eventSourceSlugs } from "$lib/reading";
import { loadEventIndexView } from "$lib/server/reading-index";
/** 事件来源索引（/events/source/:source）：真实静态路径，no-JS 可用。 */
import { error } from "@sveltejs/kit";

export const prerender = true;

export async function entries() {
  return eventSourceSlugs().map((source) => ({ source }));
}

export async function load({ params }) {
  const data = await loadEventIndexView(1, params.source);
  if (!data) error(404, "Not found");
  return data;
}
