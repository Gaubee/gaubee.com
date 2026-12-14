/** 文章索引第 1 页（/articles）：构建期预渲染。 */
import { loadArticleIndexView } from "$lib/server/reading-index";

export const prerender = true;

export async function load() {
  const data = await loadArticleIndexView(1);
  if (!data) throw new Error("文章索引数据缺失");
  return data;
}
