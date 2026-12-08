import { describe, expect, it } from "vitest";

import { numberHeadings } from "./heading-numbers";

/**
 * 正交意图：
 * 1. Owner PR #12：详情页章节必须有报纸式编号，且不得出现 `00.x`。
 * 2. 覆盖三种真实形态：只有 h3（0060）、h2+h3 混排（0038）、h4 不进目录。
 * 3. 锁定「无 h2 时 h3 顶替小节」的层级归一，避免回退成 `00.1`。
 */
describe("numberHeadings", () => {
  it("只有 h3 的文章：h3 当小节，编号从 01 起（不出现 00.x）", () => {
    const headings = numberHeadings([
      { level: 3, text: "一", id: "一" },
      { level: 3, text: "二", id: "二" },
      { level: 3, text: "三", id: "三" },
    ]);

    expect(headings.map((heading) => heading.num)).toEqual(["01", "02", "03"]);
    expect(headings.every((heading) => !heading.num.startsWith("00"))).toBe(true);
  });

  it("h2 + h3 混排：h2 主编号递增，h3 记为主编号.子序号", () => {
    const headings = numberHeadings([
      { level: 2, text: "甲", id: "甲" },
      { level: 3, text: "甲一", id: "甲一" },
      { level: 3, text: "甲二", id: "甲二" },
      { level: 2, text: "乙", id: "乙" },
      { level: 3, text: "乙一", id: "乙一" },
    ]);

    expect(headings.map((heading) => heading.num)).toEqual(["01", "01.1", "01.2", "02", "02.1"]);
  });

  it("h4+ 不编号（不进目录），且不影响前后编号连续性", () => {
    const headings = numberHeadings([
      { level: 2, text: "甲", id: "甲" },
      { level: 4, text: "甲细节", id: "甲细节" },
      { level: 2, text: "乙", id: "乙" },
    ]);

    expect(headings.map((heading) => heading.num)).toEqual(["01", "", "02"]);
  });

  it("以 h3 开头但后面有 h2：先出现的 h3 不产生 00.x", () => {
    const headings = numberHeadings([
      { level: 3, text: "前置", id: "前置" },
      { level: 2, text: "正文一", id: "正文一" },
      { level: 3, text: "正文一细节", id: "正文一细节" },
    ]);

    expect(headings.map((heading) => heading.num)).toEqual(["01", "02", "02.1"]);
    expect(headings.every((heading) => !heading.num.startsWith("00"))).toBe(true);
  });

  it("空列表与纯 h4 输入都返回空编号集合", () => {
    expect(numberHeadings([])).toEqual([]);
    expect(
      numberHeadings([{ level: 4, text: "细节", id: "细节" }]).map((heading) => heading.num),
    ).toEqual([""]);
  });
});
