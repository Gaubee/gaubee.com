import { describe, expect, it } from "vitest";

import { displayTags, filterByTopic, matchesTopic } from "./filter";
import type { ReadingIdentity } from "./types";

const note: ReadingIdentity = {
  collection: "events",
  stem: "00001.note",
  title: "短评",
  date: "2026-12-08",
  tags: ["event", "Frontend"],
};

const daily: ReadingIdentity = {
  collection: "events",
  stem: "01963.x-daily-2026-12-08",
  title: "X 日报",
  date: "2026-12-08",
  tags: ["signals", "x"],
};

const article: ReadingIdentity = {
  collection: "articles",
  stem: "0060.ai-lifeform",
  title: "长文",
  date: "2026-12-01",
  tags: ["article", "ai"],
};

describe("matchesTopic", () => {
  it("空主题命中全部", () => {
    expect.assertions(3);
    expect(matchesTopic(note, {})).toBe(true);
    expect(matchesTopic(daily, {})).toBe(true);
    expect(matchesTopic(article, {})).toBe(true);
  });

  it("按集合过滤", () => {
    expect.assertions(2);
    expect(matchesTopic(article, { collection: "articles" })).toBe(true);
    expect(matchesTopic(note, { collection: "articles" })).toBe(false);
  });

  it("按事件分类过滤，文章不命中事件分类", () => {
    expect.assertions(3);
    expect(matchesTopic(daily, { kind: "x-daily" })).toBe(true);
    expect(matchesTopic(note, { kind: "x-daily" })).toBe(false);
    expect(matchesTopic(article, { kind: "note" })).toBe(false);
  });

  it("标签过滤不区分大小写", () => {
    expect.assertions(2);
    expect(matchesTopic(note, { tag: "frontend" })).toBe(true);
    expect(matchesTopic(note, { tag: "rust" })).toBe(false);
  });

  it("多个条件按 AND 组合", () => {
    expect.assertions(2);
    expect(matchesTopic(note, { collection: "events", kind: "note", tag: "event" })).toBe(true);
    expect(matchesTopic(note, { collection: "events", kind: "note", tag: "x" })).toBe(false);
  });
});

describe("filterByTopic", () => {
  it("返回新数组且保持原顺序", () => {
    expect.assertions(3);
    const input = [note, daily, article];
    const filtered = filterByTopic(input, { collection: "events" });
    expect(filtered).toHaveLength(2);
    expect(filtered.map((item) => item.stem)).toEqual([note.stem, daily.stem]);
    expect(input).toHaveLength(3);
  });
});

describe("displayTags", () => {
  it("过滤结构标签后按原顺序保留主题标签", () => {
    expect.assertions(1);
    expect(displayTags(["event", "signals", "x", "frontend", "ai", "frontend", "design"])).toEqual([
      "frontend",
      "ai",
      "design",
    ]);
  });

  it("只有结构标签时返回空数组", () => {
    expect.assertions(1);
    expect(
      displayTags(["event", "article", "signals", "x", "github", "x-archive", "weekly", "monthly"]),
    ).toEqual([]);
  });

  it("大小写不敏感去重，并遵守数量上限", () => {
    expect.assertions(2);
    expect(displayTags(["Rust", "rust", "CSS", "design"], 2)).toEqual(["Rust", "CSS"]);
    expect(displayTags(["event", "rust"], 0)).toEqual([]);
  });
});
