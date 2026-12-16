import { describe, expect, it } from "vitest";

import {
  decodeStudyCatalog,
  resolveStudyResult,
  searchStudyCatalog,
  visibleStudyEntries,
} from "./study-index";

const raw = {
  articles: [
    {
      id: "/pages/article/articles/test",
      title: "排版研究",
      date: "2026-08-15",
      summary: "CSS 书页",
      tags: ["排版", "CSS"],
    },
  ],
  issues: [
    {
      id: "/events/month/2026-12",
      title: "2026 年 12 月",
      date: "2026-12-13",
      month: "2026-12",
      summary: "截至 12-13",
      members: [
        {
          id: "/pages/article/events/first",
          title: "波浪算法",
          date: "2026-12-01",
          anchor: "event-first",
          tags: ["海洋", "3D"],
        },
        {
          id: "/pages/article/events/second",
          title: "排版进展",
          date: "2026-12-13",
          anchor: "event-second",
        },
      ],
    },
  ],
};

describe("海景书房目录", () => {
  it("只接受安全 canonical 身份，过滤外部/脚本/重复记录", () => {
    const catalog = decodeStudyCatalog({
      ...raw,
      articles: [
        ...raw.articles,
        ...raw.articles,
        { id: "javascript:alert(1)", title: "bad", date: "2026-12-15" },
        { id: "/pages/article/articles/../bad", title: "bad", date: "2026-12-15" },
      ],
    });
    expect(catalog.articles).toHaveLength(1);
    expect(catalog.annuals).toHaveLength(0);
    expect(catalog.issues[0].members).toHaveLength(2);
    expect(decodeStudyCatalog(null)).toEqual({ articles: [], annuals: [], issues: [] });
  });
  it("articles 目录按年卷展示，文章链接解析到年卷章节", () => {
    const catalog = decodeStudyCatalog({
      ...raw,
      annuals: [
        {
          id: "/articles/year/2026",
          title: "2026 年文章年卷",
          date: "2026-08-15",
          year: "2026",
          count: 1,
          summary: "2026 年文章",
          members: [
            {
              id: "/pages/article/articles/test",
              title: "排版研究",
              date: "2026-08-15",
              anchor: "article-test",
              tags: ["排版"],
            },
          ],
        },
      ],
    });
    expect(catalog.annuals).toHaveLength(1);
    expect(visibleStudyEntries(catalog, "2026", "articles").map((entry) => entry.id)).toEqual([
      "/articles/year/2026",
    ]);
    const result = resolveStudyResult(catalog, "/pages/article/articles/test");
    expect(result?.book.id).toBe("/articles/year/2026");
    expect(result?.chapter?.anchor).toBe("article-test");
    expect(searchStudyCatalog(catalog, "研究")[0]?.book.id).toBe("/articles/year/2026");
  });
  it("事件搜索结果映射到月刊和确切篇章", () => {
    const catalog = decodeStudyCatalog(raw);
    const result = resolveStudyResult(catalog, "/article/events/second");
    expect(result?.book.id).toBe("/events/month/2026-12");
    expect(result?.chapter?.anchor).toBe("event-second");
    expect(resolveStudyResult(catalog, "https://bad.example/article/events/first")).toBeNull();
  });
  it("目录降级只搜索轻量信息，年份范围有界", () => {
    const catalog = decodeStudyCatalog(raw);
    expect(searchStudyCatalog(catalog, "波浪 2026")[0].chapter?.id).toBe(
      "/pages/article/events/first",
    );
    expect(searchStudyCatalog(catalog, "3D")[0].chapter?.id).toBe("/pages/article/events/first");
    expect(searchStudyCatalog(catalog, "CSS")[0].book.id).toBe("/pages/article/articles/test");
    expect(searchStudyCatalog(catalog, "")).toEqual([]);
    expect(visibleStudyEntries(catalog, "2026", "issues")).toHaveLength(1);
    expect(visibleStudyEntries(catalog, "2026", "all", "2026-12")).toHaveLength(1);
    expect(visibleStudyEntries(catalog, "2026", "all", "2026-11")).toEqual([]);
    expect(visibleStudyEntries(catalog, "2025")).toEqual([]);
  });
});
