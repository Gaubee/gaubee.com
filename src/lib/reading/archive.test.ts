import { describe, expect, it } from "vitest";

import { buildArchive, type ArchivePost } from "./archive";

function post(
  date: string,
  title: string,
  collection: ArchivePost["collection"] = "events",
): ArchivePost {
  return { collection, stem: title, title, date };
}

describe("buildArchive：UTC 年月分组", () => {
  it("按 UTC 日历日跨年分组，锚点精确且月份不混入相邻月份", () => {
    expect.assertions(11);
    const archive = buildArchive([
      post("2026-01-01T00:00:00.000Z", "元旦"),
      post("2025-12-31T23:59:59.999Z", "跨年前夜"),
      post("2026-12-08T23:59:59.999Z", "十二月"),
    ]);

    expect(archive.total).toBe(3);
    expect(archive.monthCount).toBe(3);
    expect(archive.years.map((year) => year.key)).toEqual(["2026", "2025"]);
    expect(archive.years.map((year) => year.id)).toEqual(["year-2026", "year-2025"]);
    expect(archive.years[0].months.map((month) => month.key)).toEqual(["2026-12", "2026-01"]);
    expect(archive.years[0].months.map((month) => month.id)).toEqual([
      "month-2026-12",
      "month-2026-01",
    ]);
    expect(archive.years[0].months[0].posts.map((item) => item.title)).toEqual(["十二月"]);
    expect(archive.years[0].months[1].posts.map((item) => item.title)).toEqual(["元旦"]);
    expect(archive.years[1].months.map((month) => month.key)).toEqual(["2025-12"]);
    expect(archive.years[1].months[0].id).toBe("month-2025-12");
    expect(archive.years[1].months[0].posts.map((item) => item.title)).toEqual(["跨年前夜"]);
  });

  it("展示文案与数量逐层汇总，同一天保持完整 ISO 降序", () => {
    expect.assertions(8);
    const archive = buildArchive([
      post("2026-12-08T08:00:00.000Z", "早"),
      post("2026-12-08T09:00:00.000Z", "晚"),
      post("2026-12-01T08:00:00.000Z", "B"),
      post("2026-11-30T08:00:00.000Z", "C"),
      post("2025-06-01T08:00:00.000Z", "D", "articles"),
    ]);

    const [y2026, y2025] = archive.years;
    expect(archive.monthCount).toBe(3);
    expect(y2026.count).toBe(4);
    expect(y2026.label).toBe("2026 年");
    expect(y2026.months[0].count).toBe(3);
    expect(y2026.months[0].posts.map((item) => item.title)).toEqual(["晚", "早", "B"]);
    expect(y2026.months[0].fullLabel).toBe("2026 年 12 月");
    expect(y2026.months[1].label).toBe("11 月");
    expect(y2025.count).toBe(1);
  });

  it("无效日期归入 undated 且排在最后，空内容返回空结构", () => {
    expect.assertions(7);
    const archive = buildArchive([
      post("not-a-date", "无日期"),
      post("2026-12-08T08:00:00.000Z", "有效"),
    ]);

    expect(archive.total).toBe(2);
    expect(archive.years.map((year) => year.key)).toEqual(["2026", "undated"]);
    expect(archive.years[1].id).toBe("year-undated");
    expect(archive.years[1].months[0].fullLabel).toBe("未标注日期");
    expect(archive.years[1].months[0].posts[0].title).toBe("无日期");

    const empty = buildArchive([]);
    expect(empty.total).toBe(0);
    expect(empty.years).toEqual([]);
  });
});
