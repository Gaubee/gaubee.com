import { buildMonthlyIssues, type MonthlyEventIdentity } from "$lib/reading/monthly-issues";
import { loadSeoPosts } from "$lib/seo/load-content";
import { SITE } from "$lib/site/site";
import { describe, expect, test } from "vitest";

import { load as loadEvents } from "../../routes/(reader)/events/+page.server";
import { GET as getSitemap } from "../../routes/sitemap.xml/+server";

type SeoPosts = Awaited<ReturnType<typeof loadSeoPosts>>;

/** 从全量内容清单派生月刊身份，避免测试写死月数/事件数。 */
function expectedIssues(posts: SeoPosts) {
  const events: MonthlyEventIdentity[] = posts
    .filter((post) => post.collection === "events")
    .map((post) => ({
      collection: "events" as const,
      stem: post.stem,
      title: post.title,
      date: post.date,
    }));
  return buildMonthlyIssues(events);
}

describe("monthly issue discovery", () => {
  test("/events exposes every monthly issue as a static link", async () => {
    const [data, posts] = await Promise.all([loadEvents(), loadSeoPosts()]);
    const issues = expectedIssues(posts);

    expect(data.monthlyIssues).toEqual(
      issues.map(({ month, href, title, count }) => ({ month, href, title, count })),
    );
    expect(data.monthlyIssues.length).toBe(issues.length);
  }, 30_000);

  test("sitemap lists every monthly issue but not the noindex catalog", async () => {
    const [response, posts] = await Promise.all([getSitemap(), loadSeoPosts()]);
    const issues = expectedIssues(posts);
    const xml = await response.text();

    for (const issue of issues) {
      expect(xml).toContain(`<loc>${SITE.origin}${issue.href}</loc>`);
    }
    expect(xml).not.toContain("/reader/catalog.json");
  }, 30_000);
});
