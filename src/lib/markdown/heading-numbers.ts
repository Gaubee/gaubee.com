/**
 * 目录编号（报纸 SEC. 01 / 01.1 体系）—— 纯函数，SSG 与单测共用。
 *
 * 正交意图：
 * 1. Owner PR #12：详情页要「报纸编辑部级」，章节必须有编号，且侧栏
 *    「本期目录」与正文小节的编号必须同源（同一份判定、同一个数字）。
 * 2. **视觉复核 P1-2：不与作者自带序号打架。** 实测 233 个 h2/h3 里有 66 个
 *    （28%）标题自带「1.」「一、」这类序号。若再叠一层 SEC 编号，读者会看到
 *    「SEC. 02 / 1. AI 神经元…」两条编号并存。规则：
 *    - 单篇里多数小节自带序号（≥2 个且占比 ≥50%）→ 判定为「作者自编号」，
 *      整篇不再生成 SEC 编号，只保留版式线。
 *    - 否则只给「没有自带序号」的小节编号，跳过自带序号的。
 * 3. 「摘要 / 概要 / Summary」是内容元块，不参与章节编号（不能成为 SEC.01）。
 * 4. 没有 h2 的文章（如 0060 只用 h3）把 h3 顶替为小节，编号从 01 起（不出现 00.x）。
 */

export interface NumberedHeading {
  level: number;
  text: string;
  id: string;
  /** h2 → "01"；h3 → "01.2"；不参与编号 → ""。 */
  num: string;
}

interface HeadingInput {
  level: number;
  text: string;
  id: string;
}

/**
 * 标题自带序号：`1.` `1、` `1)` `1.2` `一、` `（一）` `(一)` `第 1 节`。
 * 半角与全角括号都要认（真实内容两种写法都存在）。
 */
const SELF_NUMBERED =
  /^(?:[(（]?\d+(?:\.\d+)*[.)）、]|[(（]?[一二三四五六七八九十百]+[、)）]|第\s*[一二三四五六七八九十百0-9]+\s*[章节节])/;

/** 内容元块标题（摘要/概要/Summary）：不编号。 */
const META_HEADING = /^(?:摘要|概要|概述|导言|引言|前言|摘\s*要|Summary|Abstract)\s*[：:]?/i;

/** 该标题是否自带序号（用于判断「作者已编号」）。 */
export function isSelfNumberedHeading(text: string): boolean {
  return SELF_NUMBERED.test(text.trim());
}

/** 该标题是否内容元块（摘要等），不参与章节编号。 */
export function isMetaHeading(text: string): boolean {
  return META_HEADING.test(text.trim());
}

export interface LeadNumberPlan {
  /** 整篇由作者自行编号：不生成 SEC 编号（避免双编号）。 */
  authorNumbered: boolean;
  /** 每个小节对应的编号；"" 表示该小节不编号。索引 = 小节顺序。 */
  numbers: string[];
}

/**
 * 规划小节编号。
 *
 * @param leadTexts 小节级标题的纯文本（按正文出现顺序）。
 */
export function planLeadNumbers(leadTexts: string[]): LeadNumberPlan {
  const selfNumbered = leadTexts.filter(isSelfNumberedHeading).length;
  // 「作者已编号」：至少 2 个自带序号，且占比过半 —— 单篇里偶有一个
  // 「1. 第一步」不该让整篇放弃编号。
  const authorNumbered = selfNumbered >= 2 && selfNumbered * 2 >= leadTexts.length;

  let seq = 0;
  const numbers = leadTexts.map((text) => {
    if (authorNumbered || isMetaHeading(text) || isSelfNumberedHeading(text)) return "";
    seq += 1;
    return String(seq).padStart(2, "0");
  });

  return { authorNumbered, numbers };
}

/**
 * 给标题列表编号（目录侧）。
 *
 * - 小节级（有 h2 时是 h2，没有 h2 时是 h3）用 `planLeadNumbers` 的结论；
 * - 其余层级（h3 子节）记作 `父编号.子序号`，父级不编号时子级也不编号。
 */
export function numberHeadings(headings: HeadingInput[]): NumberedHeading[] {
  const hasLevel2 = headings.some((heading) => heading.level === 2);
  const leadLevel = hasLevel2 ? 2 : 3;

  const leadTexts = headings
    .filter((heading) => heading.level === leadLevel)
    .map((heading) => heading.text);
  const plan = planLeadNumbers(leadTexts);

  let leadIndex = -1;
  let currentNum = "";
  let subNo = 0;

  return headings.map(({ level, text, id }) => {
    if (level === leadLevel) {
      leadIndex += 1;
      currentNum = plan.numbers[leadIndex] ?? "";
      subNo = 0;
      return { level, text, id, num: currentNum };
    }

    // 子节（h3）：只在父小节有编号时编号
    if (level === 3 && currentNum) {
      subNo += 1;
      return { level, text, id, num: `${currentNum}.${subNo}` };
    }

    return { level, text, id, num: "" };
  });
}
