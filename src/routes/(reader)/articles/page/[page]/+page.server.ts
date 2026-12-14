import { articlePageEntries, loadArticleIndexView } from "$lib/server/reading-index";
/** 文章索引分页（/articles/page/N）：构建期枚举全部页。 */
import { error } from "@sveltejs/kit";

export const prerender = true;

export async function entries() {
  return articlePageEntries();
}

export async function load({ params }) {
  const page = Number(params.page);
  const data = await loadArticleIndexView(page);
  if (!data) error(404, "Not found");
  return data;
}
