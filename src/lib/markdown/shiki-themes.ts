/**
 * 报纸色板 Shiki 主题（视觉终检后 Owner 要求：高亮要和报纸一致）。
 *
 * 为什么自建主题，而不是继续用 github-light-default / github-dark-default：
 * GitHub 主题的底色是冷灰（#ffffff / #0d1117）、强调色是蓝紫系，放在米黄纸上
 * 像从另一个网站抠来的截图。这里按纸/墨/朱/苔四组颜色重建：
 *
 * 亮色 gaubee-paper（纸：米黄 #f3ead2；墨 #171512）
 * - keyword 朱红 #8c1f14 —— 与站点 accent 同色，是报纸的「标题红」
 * - string 苔绿 #2f6f4f · number 赭黄 #7a5c14 · function 深松 #315c2b
 * - type 深棕 #5c2a20 · comment 灰褐 #6d6353（斜体）
 *
 * 暗色 gaubee-night（纸：深墨 #1b1814；墨 #ece2c8）
 * - keyword #d99070 · string #9cc08a · number #d6b36a
 * - function #b7d3a8 · type #c9a27a · comment #a3967c（斜体）
 *
 * 两组都只声明「前景色」，背景交给 `--syntax-background`（x-archive.css）
 * 与 `pre` 容器 —— token 永远透明，避免每字一块底片（上一轮 P1-1 的教训）。
 */
import type { ThemeRegistration } from "shiki";

/** 亮色：米黄纸上的油墨。 */
export const gaubeePaper: ThemeRegistration = {
  name: "gaubee-paper",
  displayName: "Gaubee Paper",
  type: "light",
  colors: {
    "editor.background": "#f3ead2",
    "editor.foreground": "#171512",
  },
  settings: [
    {
      scope: ["comment", "punctuation.definition.comment", "comment.block", "comment.line"],
      settings: { foreground: "#6d6353", fontStyle: "italic" },
    },
    {
      scope: [
        "keyword",
        "keyword.control",
        "keyword.operator.new",
        "storage",
        "storage.type",
        "storage.modifier",
        "variable.language.this",
        "variable.language.super",
      ],
      settings: { foreground: "#8c1f14" },
    },
    {
      scope: [
        "string",
        "string.quoted",
        "string.template",
        "string.regexp",
        "regexp",
        "constant.character.escape",
      ],
      settings: { foreground: "#2f6f4f" },
    },
    {
      scope: [
        "constant.numeric",
        "constant.language",
        "constant.language.boolean",
        "constant.language.null",
        "constant.language.undefined",
        "number",
      ],
      settings: { foreground: "#7a5c14" },
    },
    {
      scope: [
        "entity.name.function",
        "support.function",
        "meta.function-call",
        "meta.function-call.generic",
        "variable.function",
      ],
      settings: { foreground: "#315c2b" },
    },
    {
      scope: [
        "entity.name.type",
        "entity.name.class",
        "entity.other.inherited-class",
        "support.type",
        "support.class",
        "support.constant",
        "type",
      ],
      settings: { foreground: "#5c2a20" },
    },
    {
      scope: ["variable", "variable.parameter", "variable.other", "meta.definition.variable"],
      settings: { foreground: "#5c2a20" },
    },
    {
      scope: [
        "variable.other.property",
        "variable.other.object.property",
        "meta.object-literal.key",
        "support.type.property-name",
        "entity.name.tag.css",
        "property",
      ],
      settings: { foreground: "#5c2a20" },
    },
    {
      scope: [
        "entity.name.tag",
        "entity.name.tag.html",
        "entity.name.tag.svelte",
        "punctuation.definition.tag",
        "meta.tag",
      ],
      settings: { foreground: "#8c1f14" },
    },
    {
      scope: [
        "entity.other.attribute-name",
        "entity.other.attribute-name.class",
        "entity.other.attribute-name.id",
        "support.type.property-name.css",
      ],
      settings: { foreground: "#315c2b" },
    },
    {
      scope: [
        "entity.name.function.decorator",
        "meta.decorator",
        "entity.name.type.class",
        "support.module",
      ],
      settings: { foreground: "#315c2b" },
    },
    {
      scope: ["punctuation", "operator", "keyword.operator", "meta.brace"],
      settings: { foreground: "#6d6353" },
    },
    {
      scope: ["markup.heading", "markup.bold", "markup.italic", "markup.underline"],
      settings: { foreground: "#171512" },
    },
    {
      scope: ["markup.inserted", "meta.diff.header.to-file"],
      settings: { foreground: "#2f6f4f" },
    },
    {
      scope: ["markup.deleted", "meta.diff.header.from-file"],
      settings: { foreground: "#8c1f14" },
    },
  ],
};

/** 暗色：深墨纸上的米色油墨（红/绿各提亮一档，保持夜间可读）。 */
export const gaubeeNight: ThemeRegistration = {
  name: "gaubee-night",
  displayName: "Gaubee Night",
  type: "dark",
  colors: {
    "editor.background": "#1b1814",
    "editor.foreground": "#ece2c8",
  },
  settings: [
    {
      scope: ["comment", "punctuation.definition.comment", "comment.block", "comment.line"],
      settings: { foreground: "#a3967c", fontStyle: "italic" },
    },
    {
      scope: [
        "keyword",
        "keyword.control",
        "keyword.operator.new",
        "storage",
        "storage.type",
        "storage.modifier",
        "variable.language.this",
        "variable.language.super",
      ],
      settings: { foreground: "#d99070" },
    },
    {
      scope: [
        "string",
        "string.quoted",
        "string.template",
        "string.regexp",
        "regexp",
        "constant.character.escape",
      ],
      settings: { foreground: "#9cc08a" },
    },
    {
      scope: [
        "constant.numeric",
        "constant.language",
        "constant.language.boolean",
        "constant.language.null",
        "constant.language.undefined",
        "number",
      ],
      settings: { foreground: "#d6b36a" },
    },
    {
      scope: [
        "entity.name.function",
        "support.function",
        "meta.function-call",
        "meta.function-call.generic",
        "variable.function",
      ],
      settings: { foreground: "#b7d3a8" },
    },
    {
      scope: [
        "entity.name.type",
        "entity.name.class",
        "entity.other.inherited-class",
        "support.type",
        "support.class",
        "support.constant",
        "type",
      ],
      settings: { foreground: "#c9a27a" },
    },
    {
      scope: ["variable", "variable.parameter", "variable.other", "meta.definition.variable"],
      settings: { foreground: "#c9a27a" },
    },
    {
      scope: [
        "variable.other.property",
        "variable.other.object.property",
        "meta.object-literal.key",
        "support.type.property-name",
        "entity.name.tag.css",
        "property",
      ],
      settings: { foreground: "#c9a27a" },
    },
    {
      scope: [
        "entity.name.tag",
        "entity.name.tag.html",
        "entity.name.tag.svelte",
        "punctuation.definition.tag",
        "meta.tag",
      ],
      settings: { foreground: "#d99070" },
    },
    {
      scope: [
        "entity.other.attribute-name",
        "entity.other.attribute-name.class",
        "entity.other.attribute-name.id",
        "support.type.property-name.css",
      ],
      settings: { foreground: "#b7d3a8" },
    },
    {
      scope: [
        "entity.name.function.decorator",
        "meta.decorator",
        "entity.name.type.class",
        "support.module",
      ],
      settings: { foreground: "#b7d3a8" },
    },
    {
      scope: ["punctuation", "operator", "keyword.operator", "meta.brace"],
      settings: { foreground: "#a3967c" },
    },
    {
      scope: ["markup.heading", "markup.bold", "markup.italic", "markup.underline"],
      settings: { foreground: "#ece2c8" },
    },
    {
      scope: ["markup.inserted", "meta.diff.header.to-file"],
      settings: { foreground: "#9cc08a" },
    },
    {
      scope: ["markup.deleted", "meta.diff.header.from-file"],
      settings: { foreground: "#d99070" },
    },
  ],
};
