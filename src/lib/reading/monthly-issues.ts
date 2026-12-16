/**
 * 事件月刊：把全量 events 按 UTC 日历月聚合成可静态访问的「月刊」。
 *
 * 正交意图：
 * 1. 纯逻辑：不依赖 Node / 文件系统 / SvelteKit，列表页、构建期 loader 与测试共用。
 * 2. 分组稳定：日期只读 ISO 的 YYYY-MM-DD（`dateKeyOf`），月份、成员均为 newest 降序；
 *    同日再走 `sortReadingEntries` 的分类权重 + 文件名序号，构建可复现。
 * 3. 不伪称完结：最新月只有内容实际覆盖到月末才 `complete=true`；否则 page 用
 *    `coverageLabel` 显示「截至某日」并标注「本月仍在更新」。
 * 4. 月刊正文是单个 `.read-body`：章节 id 与成员 canonical href 由这里生成，页面直接使用。
 *
 * 原始需求（2026-12-15）：全量 events 约 1484 条、117 个月；每月包含整月所有事件；
 * catalog 提供 lightweight 的月刊目录，正文按需从 /events/month/YYYY-MM 实体化。
 */
import { dateKeyOf, formatDateKey, formatMonthKey } from "./date";
import { sortReadingEntries } from "./sort";

/** 月刊静态路径前缀（`/events/month/YYYY-MM`）。 */
export const MONTHLY_ISSUE_PATH_PREFIX = "/events/month";

export type MonthlyContentCollection = "articles" | "events";

/** 月刊只收 events；`collection` 固定为 "events" 让调用方的过滤类型显式化。 */
export interface MonthlyEventIdentity {
  collection: "events";
  stem: string;
  title?: string;
  date: string;
  tags?: readonly string[];
}

/** 月刊成员：catalog 与搜索映射共用的最小事件身份。 */
export interface MonthlyIssueMember {
  /** 事件 canonical href（站内路径）。 */
  id: string;
  title: string;
  /** YYYY-MM-DD（UTC 日历日，只取 ISO 前缀）。 */
  date: string;
  /** 月刊页中该章标题的 HTML id（`event-<stem>`）。 */
  anchor: string;
  /** 轻量目录降级搜索用的标签。 */
  tags?: readonly string[];
}

/** 一期月刊（轻量元数据，不含正文 HTML）。 */
export interface MonthlyIssue {
  /** YYYY-MM。 */
  month: string;
  /** canonical href：`/events/month/YYYY-MM`。 */
  href: string;
  /** `2026 年 12 月`。 */
  title: string;
  /** 该月最新事件日（YYYY-MM-DD），用于目录排序。 */
  date: string;
  /** 人类可读摘要；最新未完结月会写明「截至…，本月仍在更新」。 */
  summary: string;
  /** 该月最早事件日（YYYY-MM-DD）。 */
  firstDate: string;
  /** 该月最晚事件日（YYYY-MM-DD）。 */
  lastDate: string;
  /** 实际内容覆盖到的日期；与 lastDate 相同，单独命名便于页面表达「截至」。 */
  through: string;
  /** 历史月=true；最新月仅当内容覆盖到月末时才为 true。 */
  complete: boolean;
  /** 数据中的最新月。 */
  latest: boolean;
  count: number;
  members: MonthlyIssueMember[];
}

/** 按月分组后的原始事件（保留调用方附带的 body 等字段，供构建期渲染）。 */
export interface MonthlyEventGroup<T extends MonthlyEventIdentity> {
  month: string;
  firstDate: string;
  lastDate: string;
  events: T[];
}

/** 内容 canonical href（站内路径，与组件层 articleHref 同一契约）。 */
export function contentHref(collection: MonthlyContentCollection, stem: string): string {
  return `/pages/article/${collection}/${encodeURIComponent(stem)}`;
}

/** 事件 canonical href。 */
export function eventHref(stem: string): string {
  return contentHref("events", stem);
}

/** 事件在月刊页中的章节 id。 */
export function eventAnchor(stem: string): string {
  return `event-${stem}`;
}

/** ISO 字符串 → YYYY-MM；无效日期返回空串。 */
export function monthKeyOf(value: string): string {
  const key = dateKeyOf(value);
  return key ? key.slice(0, 7) : "";
}

/** 是否是合法的 YYYY-MM。 */
export function isValidMonthKey(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

/** 某月最后一天（UTC，闰年正确）；无效月份返回空串。 */
export function monthLastDate(month: string): string {
  if (!isValidMonthKey(month)) return "";
  const [year, monthNumber] = month.split("-").map(Number);
  const day = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${month}-${String(day).padStart(2, "0")}`;
}

/** 月刊 canonical href。 */
export function monthlyIssueHref(month: string): string {
  return `${MONTHLY_ISSUE_PATH_PREFIX}/${month}`;
}

/** 月刊标题：2026 年 12 月；无效月份返回空串。 */
export function monthlyIssueTitle(month: string): string {
  return isValidMonthKey(month) ? formatMonthKey(`${month}-01`) : "";
}

/** 单条事件 → 月刊成员。 */
export function monthlyMemberOf(event: MonthlyEventIdentity): MonthlyIssueMember {
  const date = dateKeyOf(event.date);
  const member = {
    id: eventHref(event.stem),
    title: (event.title ?? "").trim() || event.stem,
    date,
    anchor: eventAnchor(event.stem),
  };
  const tags = [...new Set((event.tags ?? []).map((tag) => tag.trim()).filter(Boolean))];
  return tags.length ? { ...member, tags } : member;
}

function rangeLabel(firstDate: string, lastDate: string): string {
  const first = formatDateKey(firstDate);
  const last = formatDateKey(lastDate);
  if (!first || !last) return "";
  return first === last ? first : `${first}—${last}`;
}

/** 月刊覆盖范围：完结月给首末日期；最新未完结月给「截至…」。 */
export function monthlyCoverageLabel(
  issue: Pick<MonthlyIssue, "complete" | "firstDate" | "lastDate">,
): string {
  const range = rangeLabel(issue.firstDate, issue.lastDate);
  if (!range) return "";
  return issue.complete ? range : `截至 ${formatDateKey(issue.lastDate)}`;
}

/**
 * 按 UTC 日历月分组，月份与月内事件均为 newest 降序。
 *
 * 输入顺序不影响结果：同日事件由 `sortReadingEntries` 的全序兜底。
 * 日期无效的事件无法归属月份，直接跳过（当前内容清单没有这种数据）。
 */
export function groupEventsByMonth<T extends MonthlyEventIdentity>(
  events: readonly T[],
): Array<MonthlyEventGroup<T>> {
  const groups = new Map<string, T[]>();

  for (const event of events) {
    const month = monthKeyOf(event.date);
    if (!month) continue;
    const list = groups.get(month);
    if (list) list.push(event);
    else groups.set(month, [event]);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([month, list]) => {
      const sorted = sortReadingEntries(list);
      return {
        month,
        firstDate: dateKeyOf(sorted[sorted.length - 1]!.date),
        lastDate: dateKeyOf(sorted[0]!.date),
        events: sorted,
      };
    });
}

/** 由一个月分组生成月刊元数据。 */
export function monthlyIssueFromGroup<T extends MonthlyEventIdentity>(
  group: MonthlyEventGroup<T>,
  options: { latest?: boolean } = {},
): MonthlyIssue {
  const latest = options.latest ?? false;
  const title = monthlyIssueTitle(group.month);
  const count = group.events.length;
  const complete = !latest || group.lastDate >= monthLastDate(group.month);
  const coverage = monthlyCoverageLabel({
    complete,
    firstDate: group.firstDate,
    lastDate: group.lastDate,
  });
  const summary = coverage
    ? `${title}事件月刊，${count} 条事件，${coverage}${complete ? "。" : "，本月仍在更新。"}`
    : `${title}事件月刊，${count} 条事件。`;

  return {
    month: group.month,
    href: monthlyIssueHref(group.month),
    title,
    date: group.lastDate,
    summary,
    firstDate: group.firstDate,
    lastDate: group.lastDate,
    through: group.lastDate,
    complete,
    latest,
    count,
    members: group.events.map(monthlyMemberOf),
  };
}

/** 全量事件 → 月刊列表（newest 在前；最新月标记 latest/complete）。 */
export function buildMonthlyIssues<T extends MonthlyEventIdentity>(
  events: readonly T[],
): MonthlyIssue[] {
  return groupEventsByMonth(events).map((group, index) =>
    monthlyIssueFromGroup(group, { latest: index === 0 }),
  );
}

/** 按 YYYY-MM 查月刊。 */
export function findMonthlyIssue(
  issues: readonly MonthlyIssue[],
  month: string,
): MonthlyIssue | undefined {
  return issues.find((issue) => issue.month === month);
}

/** 动态路由 entries() 用。 */
export function monthlyIssueEntries(issues: readonly MonthlyIssue[]): Array<{ month: string }> {
  return issues.map((issue) => ({ month: issue.month }));
}

const TAG_PATTERN = /<[^>"']*(?:"[^"]*"|'[^']*'|[^>"'])*>/g;
const ID_ATTRIBUTE = /(\sid\s*=\s*)(["'])(.*?)\2/gi;
const BINDING_ATTRIBUTE = /(\s(href|for|aria-labelledby|aria-describedby)\s*=\s*)(["'])(.*?)\3/gi;

function decodeFragment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * 给单章 HTML 内的 id 与同文档引用加章命名空间。
 *
 * 多篇事件合并进一个 `.read-body` 后，各篇的 `#summary` / x-archive 的
 * `xl-<tweet>` 可能重名。这里统一加 `<anchor>--` 前缀，并同步 `for`、
 * `href="#..."`、`aria-labelledby/describedby`，保证章内交互仍然有效。
 * 只在真实标签内替换：代码块/正文文本里的 `id="..."` 字样保持原样。
 * 不处理 `name`（x-archive 的 radio name 已含推文 id，跨章极少重名）。
 */
export function namespaceMonthlyHtmlIds(html: string, prefix: string): string {
  if (!prefix) return html;

  const ids = new Set<string>();
  html.replace(TAG_PATTERN, (tag) => {
    for (const match of tag.matchAll(ID_ATTRIBUTE)) {
      const value = match[3];
      if (value) ids.add(value);
    }
    return tag;
  });
  if (ids.size === 0) return html;

  const namespaced = (value: string): string =>
    value.startsWith(`${prefix}--`) ? value : `${prefix}--${value}`;

  return html.replace(TAG_PATTERN, (tag) => {
    const withIds = tag.replace(
      ID_ATTRIBUTE,
      (_whole, head: string, quote: string, value: string) =>
        `${head}${quote}${namespaced(value)}${quote}`,
    );
    return withIds.replace(
      BINDING_ATTRIBUTE,
      (whole, head: string, attribute: string, quote: string, value: string) => {
        const name = attribute.toLowerCase();
        if (name === "href") {
          if (!value.startsWith("#")) return whole;
          const id = decodeFragment(value.slice(1));
          return ids.has(id) ? `${head}${quote}#${namespaced(id)}${quote}` : whole;
        }
        if (name === "for") {
          return ids.has(value) ? `${head}${quote}${namespaced(value)}${quote}` : whole;
        }
        const parts = value.split(/\s+/).filter(Boolean);
        if (parts.length === 0 || !parts.every((part) => ids.has(part))) return whole;
        return `${head}${quote}${parts.map(namespaced).join(" ")}${quote}`;
      },
    );
  });
}

const URL_ATTRIBUTE = /(\s(?:href|src)\s*=\s*)(["'])(.*?)\2/gi;
const ABSOLUTE_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * 把相对 href/src 解析为原始文章 URL 下的绝对地址。
 *
 * - 站内绝对路径 `/x`、协议相对 `//host`、`#fragment` 与带 scheme 的 URL
 *   （http/mailto/data/javascript…）保持原样；`#fragment` 已由
 *   `namespaceMonthlyHtmlIds` 处理为章内锚点。
 * - `./x`、`../x`、`img/a.png`、`?q=1` 以 `baseUrl` 为 base 解析。
 * - baseUrl 非法或单个 URL 无法解析时保持原值，绝不抛错中断构建。
 */
export function resolveMonthlyHtmlUrls(html: string, baseUrl: string): string {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return html;
  }

  return html.replace(TAG_PATTERN, (tag) =>
    tag.replace(URL_ATTRIBUTE, (whole, head: string, quote: string, value: string) => {
      const raw = value.trim();
      if (
        !raw ||
        raw.startsWith("#") ||
        raw.startsWith("/") ||
        raw.startsWith("//") ||
        ABSOLUTE_SCHEME.test(raw)
      ) {
        return whole;
      }
      try {
        return `${head}${quote}${new URL(raw, base).href}${quote}`;
      } catch {
        return whole;
      }
    }),
  );
}
