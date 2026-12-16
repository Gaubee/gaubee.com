import { loadAnnualArticlePage, loadAnnualArticleYears } from "$lib/server/spatial-catalog";
import { error } from "@sveltejs/kit";

/** `/articles/year/YYYY`：一年一本的文章年卷（构建期 SSG）。 */
export const prerender = true;

export async function entries() {
  return (await loadAnnualArticleYears()).map((year) => ({ year }));
}

export async function load({ params }: { params: { year: string } }) {
  const data = await loadAnnualArticlePage(params.year);
  if (!data) error(404, "文章年卷不存在");
  return data;
}
