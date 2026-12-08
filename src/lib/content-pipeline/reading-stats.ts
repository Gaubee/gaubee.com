/**
 * 阅读统计（字数 / 阅读时长）—— 构建期算一次，进静态 HTML。
 *
 * 口径（与报纸「本文约 N 字 / 阅读约 N 分钟」对齐）：
 * - 去掉代码块、HTML 标签、图片语法、链接 URL 后再计数
 * - 汉字/假名/谚文：按字计
 * - 拉丁字母/数字：按「词」计（`useEffect` 算 1，不算 9）
 * - 阅读速度取 400 单位/分钟（中文技术文的中位节奏），向上取整且最少 1 分钟
 *
 * 为什么不用现成库：只有两条规则，且必须与站内摘要口径一致（都用
 * `content-pipeline` 的清理思路），单独引依赖不划算。
 */
export interface ReadingStats {
  /** 汉字数 + 拉丁词数。 */
  chars: number;
  /** 预计阅读分钟数（>= 1）。 */
  minutes: number;
}

const CJK_CHAR = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff]/;
const LATIN_WORD = /[A-Za-z0-9]+(?:['’_-][A-Za-z0-9]+)*/g;

/** 每分钟阅读单位（汉字或拉丁词）。 */
const UNITS_PER_MINUTE = 400;

export function analyzeReading(markdown: string): ReadingStats {
  // 代码块不计入字数：代码的「阅读速度」与正文完全不同，混在一起会虚高
  const text = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*[>|*+-]\s+/gm, " ")
    .replace(/[#>*_`~|]/g, " ");

  let units = 0;
  for (const ch of text) {
    if (CJK_CHAR.test(ch)) units += 1;
  }
  units += (text.match(LATIN_WORD) ?? []).length;

  return {
    chars: units,
    minutes: Math.max(1, Math.ceil(units / UNITS_PER_MINUTE)),
  };
}

/** 千分位格式化（列表/页脚展示用）。 */
export function formatCount(value: number): string {
  return value.toLocaleString("zh-CN");
}
