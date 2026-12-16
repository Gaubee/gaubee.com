import { buildMonthlyIssues, type MonthlyEventIdentity } from "$lib/reading/monthly-issues";
import { loadSeoPosts } from "$lib/seo/load-content";
import { describe, expect, test } from "vitest";

import { entries, load } from "./+page.server";

type LoadEvent = Parameters<typeof load>[0];
type SeoPosts = Awaited<ReturnType<typeof loadSeoPosts>>;

function loadEvent(month: string): LoadEvent {
  return { params: { month } } as unknown as LoadEvent;
}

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

describe("/events/month/[month] route", () => {
  test("enumerates every event month", async () => {
    const [months, posts] = await Promise.all([entries(), loadSeoPosts()]);
    const issues = expectedIssues(posts);

    expect(months).toEqual(issues.map((issue) => ({ month: issue.month })));
  }, 30_000);

  test("loads the latest month with chapters and coverage metadata", async () => {
    const posts = await loadSeoPosts();
    const expected = expectedIssues(posts)[0]!;

    const data = await load(loadEvent(expected.month));
    expect(data.issue.month).toBe(expected.month);
    expect(data.issue.complete).toBe(expected.complete);
    expect(data.chapters).toHaveLength(expected.count);
    expect(data.canonicalPath).toBe(expected.href);
    if (expected.complete) {
      expect(data.coverageLabel).not.toContain("截至");
    } else {
      expect(data.coverageLabel).toContain("截至");
    }
    expect(data.chapters[0]!.member.anchor).toBe(data.issue.members[0]!.anchor);
  }, 60_000);

  test("throws 404 for an invalid or unknown month", async () => {
    await expect(load(loadEvent("2026-13"))).rejects.toMatchObject({ status: 404 });
    await expect(load(loadEvent("0000-01"))).rejects.toMatchObject({ status: 404 });
  }, 30_000);
});
