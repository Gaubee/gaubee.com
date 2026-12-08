import { describe, expect, it } from "vitest";

import { analyzeReading, formatCount } from "./reading-stats";

/**
 * 正交意图：
 * 1. Owner 视觉终检要求文章页展示「阅读时长 / 字数」——口径必须稳定。
 * 2. 锁定「汉字按字、拉丁按词、代码块不计」三条规则。
 */
describe("analyzeReading", () => {
  it("汉字按字计、拉丁按词计", () => {
    const stats = analyzeReading("这是一句话。useEffect is a hook.");
    // 汉字 5（这是一句话），拉丁词 4（useEffect / is / a / hook）
    expect(stats.chars).toBe(5 + 4);
  });

  it("代码块不计入字数", () => {
    const withCode = analyzeReading("正文十个字。\n\n```js\nconst a = 1;\n```\n");
    const withoutCode = analyzeReading("正文十个字。\n");
    expect(withCode.chars).toBe(withoutCode.chars);
  });

  it("图片与链接只保留可读文字", () => {
    const stats = analyzeReading("![配图](/a.png) 见 [文档](https://example.com/x)。");
    // 「配图」被丢弃（alt 不进字数），只保留「见」「文档」3 个汉字
    expect(stats.chars).toBe(3);
  });

  it("分钟数向上取整且最少 1 分钟", () => {
    expect(analyzeReading("短句。").minutes).toBe(1);
    const long = "字".repeat(401);
    expect(analyzeReading(long).minutes).toBe(2);
  });

  it("formatCount 输出千分位", () => {
    expect(formatCount(1534)).toBe("1,534");
    expect(formatCount(12)).toBe("12");
  });
});
