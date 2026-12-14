import { describe, expect, it } from "vitest";

import { findAdjacentInSeries } from "./series";
import type { ReadingIdentity } from "./types";

function event(stem: string, date: string, kind: string): ReadingIdentity {
  return {
    collection: "events",
    stem: `${stem}.${kind}`,
    title: kind,
    date,
    tags: kind === "weekly" || kind === "monthly" ? [kind] : [],
  };
}

describe("findAdjacentInSeries", () => {
  it("X 日报只与 X 日报相邻，跳过同日 GitHub 日报与短评", () => {
    expect.assertions(4);
    const entries = [
      event("01961", "2026-12-07", "x-daily"),
      event("01963", "2026-12-08", "x-daily"),
      event("01964", "2026-12-09", "x-daily"),
      event("01962", "2026-12-08", "github-daily"),
      event("01970", "2026-12-08", "note"),
    ];
    const current = entries[1];
    const adjacent = findAdjacentInSeries(entries, current);
    expect(adjacent.prev?.stem).toBe("01961.x-daily");
    expect(adjacent.next?.stem).toBe("01964.x-daily");
    expect(adjacent.prev?.date).toBe("2026-12-07");
    expect(adjacent.next?.date).toBe("2026-12-09");
  });

  it("周报与月报各自成系列", () => {
    expect.assertions(2);
    const entries = [
      event("01942", "2026-11-29", "weekly"),
      event("01959", "2026-12-06", "weekly"),
      event("01945", "2026-11-30", "monthly"),
    ];
    const weekly = findAdjacentInSeries(entries, entries[0]);
    expect(weekly.next?.stem).toBe("01959.weekly");
    expect(weekly.prev).toBeNull();
  });

  it("文章同系列按稳定全序排列", () => {
    expect.assertions(2);
    const entries: ReadingIdentity[] = [
      { collection: "articles", stem: "0058.older", title: "old", date: "2026-01-01" },
      { collection: "articles", stem: "0060.current", title: "cur", date: "2026-01-02" },
      { collection: "articles", stem: "0063.newer", title: "new", date: "2026-01-03" },
    ];
    const adjacent = findAdjacentInSeries(entries, entries[1]);
    expect(adjacent.prev?.stem).toBe("0058.older");
    expect(adjacent.next?.stem).toBe("0063.newer");
  });

  it("当前条目不在列表时返回空相邻", () => {
    expect.assertions(2);
    const entries = [event("01961", "2026-12-07", "x-daily")];
    const missing: ReadingIdentity = {
      collection: "events",
      stem: "01999.x-daily",
      title: "missing",
      date: "2026-12-09",
    };
    const adjacent = findAdjacentInSeries(entries, missing);
    expect(adjacent.prev).toBeNull();
    expect(adjacent.next).toBeNull();
  });
});
