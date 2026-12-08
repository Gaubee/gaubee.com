import { describe, expect, it } from "vitest";

import { gaubeeNight, gaubeePaper } from "./shiki-themes";

/**
 * 正交意图：
 * 1. Owner 要求「高亮要和报纸风格一致」——必须是纸/墨/朱/苔色板，
 *    不能退回 GitHub 的冷灰蓝紫。
 * 2. 锁定一个踩过的坑：Shiki 只吃 `settings`（`tokenColors` 是 VSCode 兼容
 *    别名，官方主题两条都写，但只用 settings）。此前把规则写在 tokenColors
 *    而 settings 为空数组，结果所有 token 都退回默认前景色 —— 界面上「有高亮
 *    但不分色」，很难在截图里看出来。
 */
describe("gaubee shiki 主题", () => {
  const paperRules = gaubeePaper.settings ?? [];
  const nightRules = gaubeeNight.settings ?? [];

  const colorFor = (rules: typeof paperRules, scope: string) =>
    rules.find((rule) =>
      (Array.isArray(rule.scope) ? rule.scope : [rule.scope]).some(
        (entry) => typeof entry === "string" && (entry === scope || entry.startsWith(`${scope}.`)),
      ),
    )?.settings?.foreground;

  it("主题名与明暗类型正确", () => {
    expect(gaubeePaper.name).toBe("gaubee-paper");
    expect(gaubeePaper.type).toBe("light");
    expect(gaubeeNight.name).toBe("gaubee-night");
    expect(gaubeeNight.type).toBe("dark");
  });

  it("规则写在 settings 里（不是空的 tokenColors 别名）", () => {
    expect(paperRules.length).toBeGreaterThanOrEqual(10);
    expect(nightRules.length).toBeGreaterThanOrEqual(10);
  });

  it("亮色：keyword 朱红 / string 苔绿 / number 赭黄 / comment 斜体", () => {
    expect(colorFor(paperRules, "keyword")).toBe("#8c1f14");
    expect(colorFor(paperRules, "string")).toBe("#2f6f4f");
    expect(colorFor(paperRules, "constant.numeric")).toBe("#7a5c14");
    expect(colorFor(paperRules, "entity.name.function")).toBe("#315c2b");
    expect(colorFor(paperRules, "entity.name.type")).toBe("#5c2a20");

    const comment = paperRules.find((rule) => {
      const scopes = Array.isArray(rule.scope) ? rule.scope : [rule.scope];
      return scopes.some((entry) => typeof entry === "string" && entry === "comment");
    });
    expect(comment?.settings?.fontStyle).toBe("italic");
  });

  it("暗色：同名分类换到夜间色板", () => {
    expect(colorFor(nightRules, "keyword")).toBe("#d99070");
    expect(colorFor(nightRules, "string")).toBe("#9cc08a");
    expect(colorFor(nightRules, "constant.numeric")).toBe("#d6b36a");
    expect(colorFor(nightRules, "entity.name.function")).toBe("#b7d3a8");
  });

  it("底色是纸色，不是 GitHub 冷灰", () => {
    expect(gaubeePaper.colors?.["editor.background"]).toBe("#f3ead2");
    expect(gaubeeNight.colors?.["editor.background"]).toBe("#1b1814");
    // 明确排除 GitHub 默认值
    expect(gaubeePaper.colors?.["editor.background"]).not.toBe("#ffffff");
    expect(gaubeeNight.colors?.["editor.background"]).not.toBe("#0d1117");
  });
});
