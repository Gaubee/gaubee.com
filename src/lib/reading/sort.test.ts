import { describe, expect, it } from "vitest";

import { compareReadingOrder, sequenceOf, sortReadingEntries } from "./sort";
import type { ReadingIdentity } from "./types";

function entry(stem: string, date: string, extra: Partial<ReadingIdentity> = {}): ReadingIdentity {
  return { collection: "events", stem, title: stem, date, tags: [], ...extra };
}

describe("sequenceOf", () => {
  it("解析文件名前导序号", () => {
    expect.assertions(3);
    expect(sequenceOf("01963.x-daily-2026-12-08")).toBe(1963);
    expect(sequenceOf("00001.first-event")).toBe(1);
    expect(sequenceOf("no-sequence")).toBe(0);
  });
});

describe("sortReadingEntries", () => {
  it("同日按分类权重排序：短评 → 周报 → 日报 → 归档", () => {
    expect.assertions(2);
    const sorted = sortReadingEntries([
      entry("01687.x-archive-2026-03-29", "2026-12-08"),
      entry("01963.x-daily-2026-12-08", "2026-12-08"),
      entry("01962.github-daily-2026-12-08", "2026-12-08"),
      entry("01959.signals-weekly-W49", "2026-12-08"),
      entry("01970.random-note", "2026-12-08"),
    ]);
    expect(sorted.map((item) => item.stem)).toEqual([
      "01970.random-note",
      "01959.signals-weekly-W49",
      "01962.github-daily-2026-12-08",
      "01963.x-daily-2026-12-08",
      "01687.x-archive-2026-03-29",
    ]);
    expect(sorted[0].stem).toBe("01970.random-note");
  });

  it("跨日按日期降序，同日同分类按序号降序", () => {
    expect.assertions(4);
    const sorted = sortReadingEntries([
      entry("01950.old-note", "2026-12-07"),
      entry("01961.x-daily-2026-12-07", "2026-12-07"),
      entry("01963.x-daily-2026-12-08", "2026-12-08"),
      entry("01962.x-daily-2026-12-08", "2026-12-08"),
    ]);
    expect(sorted[0].stem).toBe("01963.x-daily-2026-12-08");
    expect(sorted[1].stem).toBe("01962.x-daily-2026-12-08");
    expect(sorted[2].stem).toBe("01950.old-note");
    expect(sorted[3].stem).toBe("01961.x-daily-2026-12-07");
  });

  it("不修改输入数组", () => {
    expect.assertions(2);
    const input = [entry("00001.a", "2026-12-07"), entry("00002.b", "2026-12-08")];
    const snapshot = input.map((item) => item.stem);
    sortReadingEntries(input);
    expect(input.map((item) => item.stem)).toEqual(snapshot);
    expect(compareReadingOrder(input[0], input[1])).toBeGreaterThan(0);
  });

  it("无效日期排到最后", () => {
    expect.assertions(2);
    const sorted = sortReadingEntries([
      entry("00001.bad", "not-a-date"),
      entry("00002.good", "2026-12-08"),
    ]);
    expect(sorted[0].stem).toBe("00002.good");
    expect(sorted[1].stem).toBe("00001.bad");
  });
});
