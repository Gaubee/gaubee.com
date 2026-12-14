import { describe, expect, it } from "vitest";

import {
  addDays,
  compareDateKeyDesc,
  dateKeyOf,
  daysBetween,
  formatDateKey,
  formatMonthKey,
  formatRangeLabel,
  formatShortDateKey,
  isValidDateKey,
  weekdayLabel,
} from "./date";

describe("dateKeyOf", () => {
  it("取 ISO 字符串里的日历日，不经过本地时区 getter", () => {
    expect.assertions(4);
    expect(dateKeyOf("2026-12-08T23:59:59.999Z")).toBe("2026-12-08");
    expect(dateKeyOf("2026-12-09T00:00:00.000Z")).toBe("2026-12-09");
    expect(dateKeyOf("2026-12-08")).toBe("2026-12-08");
    expect(dateKeyOf("2026-12-08 12:00:00")).toBe("2026-12-08");
  });

  it("拒绝无效日期与空值", () => {
    expect.assertions(5);
    expect(dateKeyOf("")).toBe("");
    expect(dateKeyOf(null)).toBe("");
    expect(dateKeyOf("not-a-date")).toBe("");
    expect(dateKeyOf("2026-02-30")).toBe("");
    expect(dateKeyOf("2026-13-01")).toBe("");
  });

  it("接受闰年 2 月 29 日", () => {
    expect.assertions(2);
    expect(isValidDateKey("2024-02-29")).toBe(true);
    expect(isValidDateKey("2025-02-29")).toBe(false);
  });
});

describe("日期加减与比较", () => {
  it("跨月、跨年加减仍落在正确的日历日", () => {
    expect.assertions(4);
    expect(addDays("2026-12-08", -6)).toBe("2026-12-02");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
  });

  it("daysBetween 只算日历日差", () => {
    expect.assertions(2);
    expect(daysBetween("2026-12-02", "2026-12-08")).toBe(6);
    expect(daysBetween("2026-12-08", "2026-12-02")).toBe(-6);
  });

  it("降序比较把无效日期放到最后", () => {
    expect.assertions(4);
    expect(compareDateKeyDesc("2026-12-08", "2026-12-07")).toBeLessThan(0);
    expect(compareDateKeyDesc("2026-12-07", "2026-12-08")).toBeGreaterThan(0);
    expect(compareDateKeyDesc("", "2026-12-08")).toBeGreaterThan(0);
    expect(compareDateKeyDesc("2026-12-08", "")).toBeLessThan(0);
  });
});

describe("日期显示", () => {
  it("使用 UTC 计算星期与中文日期", () => {
    expect.assertions(5);
    expect(formatDateKey("2026-12-08")).toBe("2026 年 12 月 8 日");
    expect(formatMonthKey("2026-12-08")).toBe("2026 年 12 月");
    expect(formatShortDateKey("2026-12-08")).toBe("12-08");
    expect(weekdayLabel("2026-12-08")).toBe("周二");
    expect(weekdayLabel("2026-12-06")).toBe("周日");
  });

  it("日期范围只在同年时省略重复年份", () => {
    expect.assertions(3);
    expect(formatRangeLabel("2026-12-06", "2026-12-12")).toBe("2026 年 12-06—12-12");
    expect(formatRangeLabel("2026-12-08", "2026-12-08")).toBe("2026 年 12 月 8 日");
    expect(formatRangeLabel("2026-12-29", "2027-01-04")).toBe(
      "2026 年 12 月 29 日—2027 年 1 月 4 日",
    );
  });

  it("无效日期返回空串", () => {
    expect.assertions(2);
    expect(formatDateKey("bad")).toBe("");
    expect(formatRangeLabel("", "2026-12-08")).toBe("");
  });
});
