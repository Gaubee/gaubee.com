/** 事件索引第 1 页（/events）：构建期预渲染。 */
import { loadEventIndexView } from "$lib/server/reading-index";

export const prerender = true;

export async function load() {
  const data = await loadEventIndexView(1);
  if (!data) throw new Error("事件索引数据缺失");
  return data;
}
