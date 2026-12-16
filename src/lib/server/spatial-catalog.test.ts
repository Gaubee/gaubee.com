import {
  buildMonthlyIssues,
  monthKeyOf,
  type MonthlyEventIdentity,
} from "$lib/reading/monthly-issues";
import { loadSeoPosts } from "$lib/seo/load-content";
import { describe, expect, test } from "vitest";

import {
  buildSpatialCatalog,
  loadMonthlyIssueMonths,
  loadMonthlyIssuePage,
  loadSpatialCatalog,
} from "./spatial-catalog";

type SeoPosts = Awaited<ReturnType<typeof loadSeoPosts>>;

/** 从全量内容清单派生月刊身份，避免测试写死文章数/月数/事件数。 */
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

function expectedIssues(posts: SeoPosts) {
  return buildMonthlyIssues(eventIdentities(posts));
}

function expectedEventCount(events: readonly MonthlyEventIdentity[]): number {
  return events.filter((event) => monthKeyOf(event.date) !== "").length;
}

describe("SpatialCatalog", () => {
  test("covers every article and event month derived from loadSeoPosts", async () => {
    const [posts, catalog] = await Promise.all([loadSeoPosts(), loadSpatialCatalog()]);
    const articles = posts.filter((post) => post.collection === "articles");
    const events = eventIdentities(posts);
    const issues = expectedIssues(posts);
    const eventCount = expectedEventCount(events);

    expect(issues.length).toBeGreaterThan(0);
    expect(catalog.articles).toHaveLength(articles.length);
    expect(catalog.annuals.length).toBeGreaterThan(0);
    expect(catalog.issues).toHaveLength(issues.length);
    expect(catalog.issues.reduce((sum, issue) => sum + issue.count, 0)).toBe(eventCount);
    expect(catalog.issues.reduce((sum, issue) => sum + issue.members.length, 0)).toBe(eventCount);

    const latest = catalog.issues[0]!;
    const expectedLatest = issues[0]!;
    expect(latest).toMatchObject({
      month: expectedLatest.month,
      kind: "event-volume",
      latest: true,
      complete: expectedLatest.complete,
    });
    expect(latest.summary).toBe(expectedLatest.summary);
    if (!expectedLatest.complete) {
      expect(latest.summary).toContain("本月仍在更新");
    }
    expect(catalog.issues.at(-1)!.month).toBe(issues.at(-1)!.month);

    expect(catalog.articles.every((article) => article.kind === "article")).toBe(true);
    expect(catalog.articles.every((article) => !("body" in article) && !("html" in article))).toBe(
      true,
    );
    expect(catalog.issues.every((issue) => !("html" in issue))).toBe(true);
    expect(
      catalog.articles.every((article) => article.id.startsWith("/pages/article/articles/")),
    ).toBe(true);
    expect(catalog.issues.every((issue) => issue.id === `/events/month/${issue.month}`)).toBe(true);
    expect(catalog.annuals.every((volume) => volume.id === `/articles/year/${volume.year}`)).toBe(
      true,
    );
    expect(catalog.annuals.reduce((sum, volume) => sum + volume.count, 0)).toBe(articles.length);
    expect(
      catalog.issues
        .flatMap((issue) => issue.members)
        .every(
          (member) =>
            member.id.startsWith("/pages/article/events/") &&
            member.anchor === `event-${decodeURIComponent(member.id.split("/").at(-1)!)}`,
        ),
    ).toBe(true);
  }, 30_000);

  test("sorts months and articles newest first with unique ids", async () => {
    const catalog = await loadSpatialCatalog();

    const months = catalog.issues.map((issue) => issue.month);
    expect(months).toEqual([...months].sort().reverse());

    const dates = catalog.articles.map((article) => article.date);
    expect(dates).toEqual([...dates].sort().reverse());

    expect(new Set(catalog.articles.map((article) => article.id)).size).toBe(
      catalog.articles.length,
    );
    expect(new Set(catalog.issues.map((issue) => issue.id)).size).toBe(catalog.issues.length);
  }, 30_000);

  test("buildSpatialCatalog maps an explicit post list", async () => {
    const posts = await loadSeoPosts();
    const events = eventIdentities(posts);
    const issues = expectedIssues(posts);
    const catalog = buildSpatialCatalog(posts);

    expect(catalog.articles).toHaveLength(
      posts.filter((post) => post.collection === "articles").length,
    );
    expect(catalog.issues).toHaveLength(issues.length);
    expect(catalog.issues.flatMap((issue) => issue.members)).toHaveLength(
      expectedEventCount(events),
    );
  }, 30_000);

  test("loadMonthlyIssueMonths enumerates every month", async () => {
    const [months, posts] = await Promise.all([loadMonthlyIssueMonths(), loadSeoPosts()]);
    const issues = expectedIssues(posts);

    expect(months).toEqual(issues.map((issue) => issue.month));
    expect(new Set(months).size).toBe(months.length);
  }, 30_000);
});

describe("loadAnnualArticlePage", () => {
  test("materializes one year of articles into chapters", async () => {
    const years = await (await import("./spatial-catalog")).loadAnnualArticleYears();
    expect(years.length).toBeGreaterThan(0);
    const page = await (await import("./spatial-catalog")).loadAnnualArticlePage(years[0]!);
    expect(page).not.toBeNull();
    expect(page!.volume.year).toBe(years[0]);
    expect(page!.volume.count).toBe((await loadSpatialCatalog()).annuals[0]!.count);
    expect(page!.chapters).toHaveLength(page!.volume.count);
    expect(page!.chapters.every((chapter) => chapter.html.length > 0)).toBe(true);
    expect(page!.canonicalPath).toBe(`/articles/year/${years[0]}`);
    expect(await (await import("./spatial-catalog")).loadAnnualArticlePage("abcd")).toBeNull();
  }, 60_000);
});

describe("loadMonthlyIssuePage", () => {
  test("materializes the latest month into chapter HTML and navigation refs", async () => {
    const [months, posts] = await Promise.all([loadMonthlyIssueMonths(), loadSeoPosts()]);
    const issues = expectedIssues(posts);
    const expected = issues[0]!;
    expect(months[0]).toBe(expected.month);

    const page = await loadMonthlyIssuePage(expected.month);
    expect(page).not.toBeNull();

    const issue = page!.issue;
    expect(issue.month).toBe(expected.month);
    expect(issue.latest).toBe(true);
    expect(issue.complete).toBe(expected.complete);
    expect(issue.count).toBe(expected.count);
    expect(page!.chapters).toHaveLength(expected.count);
    expect(page!.newer).toBeNull();
    expect(page!.older?.month ?? null).toBe(issues[1]?.month ?? null);
    expect(page!.canonicalPath).toBe(expected.href);
    if (expected.complete) {
      expect(page!.coverageLabel).not.toContain("截至");
      expect(page!.description).not.toContain("本月仍在更新");
    } else {
      expect(page!.coverageLabel).toContain("截至");
      expect(page!.description).toContain("本月仍在更新");
    }

    const first = page!.chapters[0]!;
    expect(first.member).toEqual(issue.members[0]);
    expect(first.html.length).toBeGreaterThan(0);
    expect(first.html).not.toContain('loading="eager"');
  }, 60_000);

  test("returns null for invalid or unknown months", async () => {
    expect(await loadMonthlyIssuePage("2026-13")).toBeNull();
    expect(await loadMonthlyIssuePage("0000-01")).toBeNull();
  }, 30_000);

  test("navigates newer-only from the earliest month", async () => {
    const [months, posts] = await Promise.all([loadMonthlyIssueMonths(), loadSeoPosts()]);
    const issues = expectedIssues(posts);
    const earliest = issues.at(-1)!;
    expect(months.at(-1)).toBe(earliest.month);

    const page = await loadMonthlyIssuePage(earliest.month);
    expect(page).not.toBeNull();
    expect(page!.newer?.month ?? null).toBe(issues.at(-2)?.month ?? null);
    expect(page!.older).toBeNull();
  }, 60_000);
});
