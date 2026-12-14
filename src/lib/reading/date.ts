/**
 * 时区稳定的日期工具。
 *
 * 核心约束（Owner 2026-12）：日期分组与显示不得随时区跨日。
 * 因此所有函数只读取 ISO 字符串里的 `YYYY-MM-DD`，格式化/星期计算一律用 UTC，
 * 绝不调用 `getFullYear()` / `getMonth()` / `getDate()` 这类本地时区 getter。
 */

const DATE_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/;
const WEEKDAY_LABELS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

/** 解析出日历日 key（YYYY-MM-DD）；无效日期返回空串。 */
export function dateKeyOf(value: string | null | undefined): string {
  if (!value) return "";
  const match = value.match(DATE_PREFIX_RE);
  if (!match) return "";
  const key = `${match[1]}-${match[2]}-${match[3]}`;
  return isValidDateKey(key) ? key : "";
}

/** 是否是合法的 YYYY-MM-DD。 */
export function isValidDateKey(key: string): boolean {
  const match = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

/** 某个 YYYY-MM 的日历天数（UTC，闰年正确）。 */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 日历日 → UTC 天序号（只用于加减与比较，不参与显示）。 */
function dayNumber(key: string): number {
  if (!isValidDateKey(key)) return Number.NaN;
  const [year, month, day] = key.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/** 日历日加减天数；无效输入返回空串。 */
export function addDays(key: string, delta: number): string {
  const number = dayNumber(key);
  if (!Number.isFinite(number) || !Number.isInteger(delta)) return "";
  const date = new Date((number + delta) * 86_400_000);
  return date.toISOString().slice(0, 10);
}

/** 两个日历日相差的天数（b - a）；任一无效返回 NaN。 */
export function daysBetween(a: string, b: string): number {
  const from = dayNumber(a);
  const to = dayNumber(b);
  return to - from;
}

/** 日期降序比较；无效日期排到最后。 */
export function compareDateKeyDesc(a: string, b: string): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  if (a === b) return 0;
  return a < b ? 1 : -1;
}

/** 全日期：2026 年 12 月 8 日。 */
export function formatDateKey(key: string): string {
  if (!isValidDateKey(key)) return "";
  const [year, month, day] = key.split("-").map(Number);
  return `${year} 年 ${month} 月 ${day} 日`;
}

/** 短日期：12-08。 */
export function formatShortDateKey(key: string): string {
  if (!isValidDateKey(key)) return "";
  return key.slice(5);
}

/** 星期：周一 … 周日（UTC 计算，不随时区漂移）。 */
export function weekdayLabel(key: string): string {
  if (!isValidDateKey(key)) return "";
  const [year, month, day] = key.split("-").map(Number);
  return WEEKDAY_LABELS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}

/** 归档月标题：2026 年 12 月。 */
export function formatMonthKey(key: string): string {
  if (!isValidDateKey(key)) return "";
  const [year, month] = key.split("-").map(Number);
  return `${year} 年 ${month} 月`;
}

/** 日期范围：2026 年 12-06—12-12；同日只显示一个日期。 */
export function formatRangeLabel(start: string, end: string): string {
  if (!start || !end) return "";
  if (start === end) return formatDateKey(start);
  if (start.slice(0, 4) === end.slice(0, 4)) {
    return `${start.slice(0, 4)} 年 ${formatShortDateKey(start)}—${formatShortDateKey(end)}`;
  }
  return `${formatDateKey(start)}—${formatDateKey(end)}`;
}
