/**
 * 目录编号（报纸 01 / 01.1 体系）—— 纯函数，SSG 与单测共用。
 *
 * 正交意图：
 * 1. Owner PR #12：详情页要「报纸编辑部级」，章节必须有编号，且侧栏
 *    「本期目录」与正文 h2/h3 的 CSS counter 编号同源。
 * 2. 兼容「整篇只用 h3」的文章（如 0060）：没有 h2 时把 h3 提升为小节级，
 *    否则会输出 `00.1 / 00.2` 这种没有主的编号。
 * 3. 只对 level 2 / 3 编号；h4+ 不进目录（headings.ts 已过滤），
 *    这里再兜一层，保证任何输入都不会产生空编号。
 */

export interface NumberedHeading {
  level: number;
  text: string;
  id: string;
  /** h2 → "01"；h3 → "01.2"；不参与编号的层级 → ""。 */
  num: string;
}

interface HeadingInput {
  level: number;
  text: string;
  id: string;
}

/**
 * 给标题列表编号。
 *
 * 规则：
 * - 文档里存在 h2：h2 递增主编号（01/02…），h3 记作 `主编号.子序号`。
 * - 文档里没有 h2：h3 视作小节级，直接递增主编号（01/02…）。
 * - 其它层级（h4+ / 意外层级）不编号，返回 `num: ""`（不进目录）。
 */
export function numberHeadings(headings: HeadingInput[]): NumberedHeading[] {
  const hasLevel2 = headings.some((heading) => heading.level === 2);
  let sectionNo = 0;
  let subNo = 0;

  return headings.map(({ level, text, id }) => {
    // 没有 h2 时，h3 顶替小节层级
    const effective = hasLevel2 || level !== 3 ? level : 2;

    if (effective === 2) {
      sectionNo += 1;
      subNo = 0;
      return { level, text, id, num: String(sectionNo).padStart(2, "0") };
    }
    if (effective === 3) {
      subNo += 1;
      // 防御：h3 出现在任何 h2 之前（文档以 h3 开头但后面又有 h2）时，
      // 主编号还是 00；此时改记为一个独立主编号，避免 "00.1"
      if (sectionNo === 0) {
        sectionNo += 1;
        subNo = 0;
        return { level, text, id, num: String(sectionNo).padStart(2, "0") };
      }
      return { level, text, id, num: `${String(sectionNo).padStart(2, "0")}.${subNo}` };
    }
    return { level, text, id, num: "" };
  });
}
