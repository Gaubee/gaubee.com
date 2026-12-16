import { describe, expect, test } from "vitest";

import { annualArticleHref, buildAnnualArticleVolumes, isValidYearKey } from "./yearly-articles";

describe("annual article volumes", () => {
  test("groups articles one volume per year, newest years and articles first", () => {
    const volumes = buildAnnualArticleVolumes([
      { collection: "articles", stem: "a", title: "A", date: "2025-03-01" },
      { collection: "articles", stem: "b", title: "B", date: "2026-08-15" },
      { collection: "articles", stem: "c", title: "C", date: "2025-11-16" },
      { collection: "articles", stem: "bad", title: "Bad", date: "" },
    ]);
    expect(volumes.map((volume) => volume.year)).toEqual(["2026", "2025"]);
    expect(volumes[0]).toMatchObject({
      href: "/articles/year/2026",
      title: "2026 年文章年卷",
      count: 1,
      date: "2026-08-15",
    });
    expect(volumes[1]?.members.map((member) => member.id)).toEqual([
      "/pages/article/articles/c",
      "/pages/article/articles/a",
    ]);
    expect(volumes[1]?.members[0]?.anchor).toBe("article-c");
    expect(volumes[1]?.href).toBe(annualArticleHref("2025"));
  });

  test("year key validation", () => {
    expect(isValidYearKey("2026")).toBe(true);
    expect(isValidYearKey("20260")).toBe(false);
    expect(isValidYearKey("abcd")).toBe(false);
  });
});
