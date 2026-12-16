import { buildMonthlyIssues, type MonthlyEventIdentity } from "$lib/reading/monthly-issues";
import { loadSeoPosts } from "$lib/seo/load-content";
import { describe, expect, test } from "vitest";

import { GET } from "./+server";

type SeoPosts = Awaited<ReturnType<typeof loadSeoPosts>>;

function eventIdentities(posts: SeoPosts): MonthlyEventIdentity[] {
  return posts
    .filter((post) => post.collection === "events")
    .map((post) => ({
      collection: "events" as const,
      stem: post.stem,
      title: post.title,
      date: post.date,
    }));
}

describe("/reader/catalog.json", () => {
  test("returns the full lightweight catalog with a JSON content type", async () => {
    const [response, posts] = await Promise.all([GET(), loadSeoPosts()]);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");

    const catalog = (await response.json()) as {
      articles: Array<{ kind: string }>;
      issues: Array<{ kind: string; month: string; members: unknown[] }>;
    };
    const issues = buildMonthlyIssues(eventIdentities(posts));

    expect(catalog.articles).toHaveLength(
      posts.filter((post) => post.collection === "articles").length,
    );
    expect(catalog.issues).toHaveLength(issues.length);
    expect(catalog.articles.every((article) => article.kind === "article")).toBe(true);
    expect(catalog.issues[0]!.kind).toBe("event-volume");
    expect(catalog.issues[0]!.month).toBe(issues[0]!.month);
  }, 30_000);
});
