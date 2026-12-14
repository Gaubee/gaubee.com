import { describe, expect, it } from "vitest";

import {
  classifyEvent,
  entryKindOf,
  eventKindLabel,
  eventKindSlug,
  eventSourceSlugs,
  findEventSource,
  seriesKeyOf,
} from "./event-kind";

describe("classifyEvent", () => {
  it("按文件名识别四类报告与归档", () => {
    expect.assertions(5);
    expect(classifyEvent({ stem: "01962.github-daily-2026-12-08" })).toBe("github-daily");
    expect(classifyEvent({ stem: "01963.x-daily-2026-12-08" })).toBe("x-daily");
    expect(classifyEvent({ stem: "01687.x-archive-2026-03-29" })).toBe("x-archive");
    expect(classifyEvent({ stem: "01959.signals-weekly-W49" })).toBe("weekly");
    expect(classifyEvent({ stem: "01945.signals-monthly-2026-11" })).toBe("monthly");
  });

  it("普通短评回退到 note", () => {
    expect.assertions(2);
    expect(classifyEvent({ stem: "00001.first-event" })).toBe("note");
    expect(classifyEvent({ stem: "01920.some-idea", title: "一个想法" })).toBe("note");
  });

  it("title 兜底识别，且归档优先于日报", () => {
    expect.assertions(4);
    expect(classifyEvent({ stem: "unknown", title: "GitHub 日报：2026-12-08" })).toBe(
      "github-daily",
    );
    expect(classifyEvent({ stem: "unknown", title: "X 日报：2026-12-08" })).toBe("x-daily");
    expect(classifyEvent({ stem: "unknown", title: "X 归档 2026-03-29" })).toBe("x-archive");
    expect(classifyEvent({ stem: "unknown", title: "X 归档与 X 日报" })).toBe("x-archive");
  });

  it("tags 兜底识别周报/月报/归档", () => {
    expect.assertions(3);
    expect(classifyEvent({ stem: "x", tags: ["weekly"] })).toBe("weekly");
    expect(classifyEvent({ stem: "x", tags: ["monthly"] })).toBe("monthly");
    expect(classifyEvent({ stem: "x", tags: ["x-archive"] })).toBe("x-archive");
  });
});

describe("分类元数据", () => {
  it("文章与事件分类标签", () => {
    expect.assertions(3);
    expect(entryKindOf({ collection: "articles", stem: "0060.ai", date: "2026-01-01" })).toBe(
      "article",
    );
    expect(
      entryKindOf({ collection: "events", stem: "01963.x-daily-2026-12-08", date: "2026-12-08" }),
    ).toBe("x-daily");
    expect(eventKindLabel("note")).toBe("短评");
  });

  it("同源系列：文章一组，事件按分类分组", () => {
    expect.assertions(3);
    expect(seriesKeyOf({ collection: "articles", stem: "0060.ai", date: "2026-01-01" })).toBe(
      "articles",
    );
    expect(
      seriesKeyOf({ collection: "events", stem: "01963.x-daily-2026-12-08", date: "2026-12-08" }),
    ).toBe("events:x-daily");
    expect(
      seriesKeyOf({
        collection: "events",
        stem: "01962.github-daily-2026-12-08",
        date: "2026-12-08",
      }),
    ).toBe("events:github-daily");
  });

  it("静态路径段与来源过滤器一致", () => {
    expect.assertions(5);
    expect(eventKindSlug("x-daily")).toBe("x");
    expect(eventKindSlug("github-daily")).toBe("github");
    expect(findEventSource("notes")?.kind).toBe("note");
    expect(findEventSource("archive")?.kind).toBe("x-archive");
    expect(eventSourceSlugs()).toEqual(["notes", "x", "github", "weekly", "monthly", "archive"]);
  });
});
