import { describe, expect, it } from "vitest";

import { buildRecentStream, groupByDay } from "./stream";
import type { ReadingIdentity } from "./types";

function entry(stem: string, date: string): ReadingIdentity {
  return { collection: "events", stem, title: stem, date, tags: [] };
}

describe("buildRecentStream", () => {
  it("以最新内容日为锚点，取含当天的最近 7 个自然日", () => {
    expect.assertions(5);
    const entries = Array.from({ length: 12 }, (_, index) => {
      const day = String(index + 1).padStart(2, "0");
      return entry(`020${index}.note`, `2026-12-${day}`);
    });
    const stream = buildRecentStream(entries, { days: 7, max: 14 });
    expect(stream.anchor).toBe("2026-12-12");
    expect(stream.start).toBe("2026-12-06");
    expect(stream.end).toBe("2026-12-12");
    expect(stream.usedFallback).toBe(false);
    expect(stream.entries.map((item) => item.date.slice(8))).toEqual([
      "12",
      "11",
      "10",
      "09",
      "08",
      "07",
      "06",
    ]);
  });

  it("最多 14 条，超出时保留最新的", () => {
    expect.assertions(2);
    const entries = Array.from({ length: 20 }, (_, index) =>
      entry(`02${String(index).padStart(3, "0")}.note`, "2026-12-12"),
    );
    const stream = buildRecentStream(entries, { days: 7, max: 14 });
    expect(stream.entries).toHaveLength(14);
    expect(stream.entries[0].stem).toBe("02019.note");
  });

  it("窗口内无内容时回退到最新 N 条并标记", () => {
    expect.assertions(4);
    const entries = [entry("00001.a", "2026-12-08"), entry("00002.b", "2026-12-07")];
    const stream = buildRecentStream(entries, { anchor: "2020-01-01", max: 1 });
    expect(stream.usedFallback).toBe(true);
    expect(stream.entries).toHaveLength(1);
    expect(stream.entries[0].stem).toBe("00001.a");
    expect(stream.anchor).toBe("2020-01-01");
  });

  it("可关闭回退", () => {
    expect.assertions(1);
    const entries = [entry("00001.a", "2026-12-08")];
    const stream = buildRecentStream(entries, {
      anchor: "2020-01-01",
      fallbackToLatest: false,
    });
    expect(stream.entries).toEqual([]);
  });

  it("空输入返回空窗口", () => {
    expect.assertions(2);
    const stream = buildRecentStream([]);
    expect(stream.entries).toEqual([]);
    expect(stream.anchor).toBeNull();
  });
});

describe("groupByDay", () => {
  it("按自然日分组并保序，跳过无效日期", () => {
    expect.assertions(4);
    const groups = groupByDay([
      entry("00003.c", "2026-12-08"),
      entry("00002.b", "2026-12-08"),
      entry("00001.a", "2026-12-07"),
      entry("00000.bad", "not-a-date"),
    ]);
    expect(groups.map((group) => group.date)).toEqual(["2026-12-08", "2026-12-07"]);
    expect(groups[0].entries.map((item) => item.stem)).toEqual(["00003.c", "00002.b"]);
    expect(groups[1].entries).toHaveLength(1);
    expect(groups[0].entries[0].date).toBe("2026-12-08");
  });
});
