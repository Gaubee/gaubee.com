import { describe, expect, it } from "vitest";

import {
  articleIndexHref,
  eventIndexHref,
  eventSourceHref,
  indexPageCount,
  pageSlice,
} from "./links";

describe("索引分页路径", () => {
  it("事件索引第 1 页不带 page 段", () => {
    expect.assertions(2);
    expect(eventIndexHref(1)).toBe("/events");
    expect(eventIndexHref(3)).toBe("/events/page/3");
  });

  it("来源过滤是真实静态路径 /events/source/:source", () => {
    expect.assertions(4);
    expect(eventSourceHref("all", 1)).toBe("/events");
    expect(eventSourceHref("x", 1)).toBe("/events/source/x");
    expect(eventSourceHref("x", 2)).toBe("/events/source/x/page/2");
    expect(eventSourceHref("notes", 1)).toBe("/events/source/notes");
  });

  it("文章索引第 1 页不带 page 段", () => {
    expect.assertions(2);
    expect(articleIndexHref(1)).toBe("/articles");
    expect(articleIndexHref(2)).toBe("/articles/page/2");
  });
});

describe("分页算术", () => {
  it("总页数至少 1", () => {
    expect.assertions(3);
    expect(indexPageCount(0, 40)).toBe(1);
    expect(indexPageCount(40, 40)).toBe(1);
    expect(indexPageCount(41, 40)).toBe(2);
  });

  it("按页切片且不越界", () => {
    expect.assertions(3);
    expect(pageSlice([1, 2, 3, 4, 5], 1, 2)).toEqual([1, 2]);
    expect(pageSlice([1, 2, 3, 4, 5], 3, 2)).toEqual([5]);
    expect(pageSlice([1, 2, 3], 9, 2)).toEqual([]);
  });
});
