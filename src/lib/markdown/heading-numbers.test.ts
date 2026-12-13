import { describe, expect, it } from "vitest";

import {
  isMetaHeading,
  isSelfNumberedHeading,
  numberHeadings,
  planLeadNumbers,
} from "./heading-numbers";

/**
 * 正交意图：
 * 1. Owner PR #12：详情页章节必须有报纸式编号，且不得出现 `00.x`。
 * 2. 视觉复核 P1-2：**作者自带序号时不叠 SEC 编号**（实测 233 个 h2/h3 里 66 个
 *    自带「1.」「一、」，叠起来就是「SEC. 02 / 1. AI 神经元」双编号），
 *    以及「摘要」不能成为 SEC.01。
 * 3. 覆盖三种形态：只有 h3（0060）、h2+h3 混排（0038）、h4 不进目录。
 */
describe("isSelfNumberedHeading / isMetaHeading", () => {
  it("识别常见序号形态", () => {
    for (const text of [
      "1. AI 神经元 (AiNeuron)",
      "1.1 形式化规范",
      "2、系统实现",
      "3) 小结",
      "一、初心不改",
      "（二）入门",
      "第 3 节 结论",
    ]) {
      expect(isSelfNumberedHeading(text), text).toBe(true);
    }
  });

  it("普通标题不误判", () => {
    for (const text of ["视频", "民俗学概说", "What is View Transition", "2026 年回顾"]) {
      expect(isSelfNumberedHeading(text), text).toBe(false);
    }
  });

  it("识别「摘要」类元块标题（含冒号与英文）", () => {
    for (const text of ["摘要", "摘要：", "概要", "Summary", "Abstract", "引言", "前言"]) {
      expect(isMetaHeading(text), text).toBe(true);
    }
    expect(isMetaHeading("三、初窥门径：Signals 核心 API 概览")).toBe(false);
  });
});

describe("planLeadNumbers", () => {
  it("多数小节自带序号 → 整篇不编号（不留双编号）", () => {
    const plan = planLeadNumbers(["一、初心不改", "二、入门", "三、进阶", "四、精通"]);
    expect(plan.authorNumbered).toBe(true);
    expect(plan.numbers).toEqual(["", "", "", ""]);
  });

  it("仅个别小节自带序号 → 跳过那几个，其余按序编号", () => {
    const plan = planLeadNumbers(["视频", "1. 第一步", "结论"]);
    expect(plan.authorNumbered).toBe(false);
    // 「1. 第一步」不参与编号，其余顺延（不因跳过而出现空号）
    expect(plan.numbers).toEqual(["01", "", "02"]);
  });

  it("「摘要」不编号", () => {
    const plan = planLeadNumbers(["摘要", "1. 研究对象", "结论"]);
    expect(plan.numbers[0]).toBe("");
    expect(plan.numbers[2]).toBe("01");
  });

  it("无自带序号时从 01 起顺序编号", () => {
    expect(planLeadNumbers(["视频", "民俗学概说", "神话"]).numbers).toEqual(["01", "02", "03"]);
  });
});

describe("numberHeadings", () => {
  it("只有 h3 的文章：h3 当小节，编号从 01 起（不出现 00.x）", () => {
    const headings = numberHeadings([
      { level: 3, text: "框架总述", id: "a" },
      { level: 3, text: "核心概念", id: "b" },
      { level: 3, text: "系统实现", id: "c" },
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

  it("作者自编号的文章：目录侧也不出编号", () => {
    const headings = numberHeadings([
      { level: 2, text: "一、初心不改", id: "a" },
      { level: 2, text: "二、入门", id: "b" },
      { level: 2, text: "三、进阶", id: "c" },
    ]);

    expect(headings.map((heading) => heading.num)).toEqual(["", "", ""]);
  });

  it("父小节不编号时，其子节也不编号（避免孤立的 00.1）", () => {
    const headings = numberHeadings([
      { level: 2, text: "摘要", id: "s" },
      { level: 3, text: "背景", id: "bg" },
      { level: 2, text: "正文", id: "body" },
      { level: 3, text: "细节", id: "detail" },
    ]);

    // 第一小节是「摘要」元块 → 不编号；它的子节也不编号
    expect(headings.map((heading) => heading.num)).toEqual(["", "", "01", "01.1"]);
  });

  it("空列表返回空集合", () => {
    expect(numberHeadings([])).toEqual([]);
  });
});
