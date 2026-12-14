/**
 * 归档分组纯逻辑。
 *
 * 正交意图：
 * 1. 分组与锚点只依赖 UTC 日历日 key（`dateKeyOf` 只读 ISO 的 `YYYY-MM-DD`），
 *    不调用本地时区 getter，跨时区不会把内容分到不同月份。
 * 2. 展示文案与稳定 key 分离：`#year-2026` / `#month-2026-12` 永远由日期数字
 *    生成，不随中文格式调整而失效。
 * 3. 构建期一次分组，SSG 直出年份/月份结构；页面与脚本不再遍历 1544 条内容。
 */
import type { Collection } from "$lib/data/frontmatter";

import { compareDateKeyDesc, dateKeyOf } from "./date";

/** 归档页使用的最小内容信息（与 +page.server.ts 的投影一致）。 */
export interface ArchivePost {
  collection: Collection;
  stem: string;
  title: string;
  /** frontmatter 的 ISO 时间；分组只取 UTC 日历日前缀。 */
  date: string;
}

export interface ArchiveMonth {
  /** 稳定 UTC 月份 key：`YYYY-MM`；无有效日期时为 `undated`。 */
  key: string;
  /** 稳定锚点 id：`month-YYYY-MM`。 */
  id: string;
  /** 月内展示文案：`12 月`。 */
  label: string;
  /** 完整月份文案：`2026 年 12 月`。 */
  fullLabel: string;
  count: number;
  posts: ArchivePost[];
}

export interface ArchiveYear {
  /** 稳定 UTC 年份 key：`YYYY`；无有效日期时为 `undated`。 */
  key: string;
  /** 稳定锚点 id：`year-YYYY`。 */
  id: string;
  /** 年份展示文案：`2026 年`。 */
  label: string;
  count: number;
  months: ArchiveMonth[];
}

export interface ArchiveData {
  total: number;
  /** 实际有内容的月份数（TOC 摘要用）。 */
  monthCount: number;
  years: ArchiveYear[];
}

const UNDATED = "undated";

function monthLabel(key: string): string {
  return key === UNDATED ? "未标注日期" : `${Number(key.slice(5, 7))} 月`;
}

function fullMonthLabel(key: string): string {
  return key === UNDATED ? "未标注日期" : `${key.slice(0, 4)} 年 ${Number(key.slice(5, 7))} 月`;
}

/**
 * 把内容投影按 UTC 年月分组，年份与月份均按时间倒序。
 *
 * 同一天内保持传入顺序（`+page.server.ts` 已按完整 ISO 降序），
 * 无效日期归入最后的 `undated` 组，仍计入 `total`，不丢历史内容。
 */
export function buildArchive(posts: readonly ArchivePost[]): ArchiveData {
  const sorted = [...posts].sort((a, b) => {
    const byDay = compareDateKeyDesc(dateKeyOf(a.date), dateKeyOf(b.date));
    return byDay !== 0 ? byDay : b.date.localeCompare(a.date);
  });

  const years = new Map<string, ArchiveYear>();
  let monthCount = 0;

  for (const post of sorted) {
    const day = dateKeyOf(post.date);
    const yearKey = day ? day.slice(0, 4) : UNDATED;
    const monthKey = day ? day.slice(0, 7) : UNDATED;

    let year = years.get(yearKey);
    if (!year) {
      year = {
        key: yearKey,
        id: `year-${yearKey}`,
        label: yearKey === UNDATED ? "未标注日期" : `${yearKey} 年`,
        count: 0,
        months: [],
      };
      years.set(yearKey, year);
    }

    let month = year.months.find((candidate) => candidate.key === monthKey);
    if (!month) {
      month = {
        key: monthKey,
        id: `month-${monthKey}`,
        label: monthLabel(monthKey),
        fullLabel: fullMonthLabel(monthKey),
        count: 0,
        posts: [],
      };
      year.months.push(month);
      monthCount += 1;
    }

    month.posts.push(post);
    month.count += 1;
    year.count += 1;
  }

  return { total: sorted.length, monthCount, years: [...years.values()] };
}
