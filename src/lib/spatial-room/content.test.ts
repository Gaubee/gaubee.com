import { describe, expect, test } from "vitest";

import { normalizeBookText, resolveBookUrl } from "./book-content";
import { paginateArticleText } from "./content";

const compact = (value: string): string => value.replace(/\s/g, "");

describe("paginateArticleText", () => {
  test("splits long paragraphs without losing text", () => {
    const source = `${"空间档案需要让正文真实出现在书页表面。 ".repeat(24)}\n\n尾段仍然保留。`;
    const pages = paginateArticleText(source, 120);

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every((page) => page.length > 0 && page.length <= 122)).toBe(true);
    expect(compact(pages.join(""))).toBe(compact(source));
  });

  test("does not split surrogate pairs when a page boundary falls near emoji", () => {
    const source = `前文${"阅读📚空间。".repeat(20)}后记`;
    const pages = paginateArticleText(source, 17);

    expect(pages.length).toBeGreaterThan(1);
    expect(pages.join("")).not.toContain("\uFFFD");
    expect(compact(pages.join(""))).toBe(compact(source));
  });

  test("collapses whitespace and gives empty articles a readable page", () => {
    expect(paginateArticleText("  第一段\n\n\n第二段  ")).toEqual(["第一段\n\n第二段"]);
    expect(paginateArticleText(" \n ")).toEqual(["（这篇文章暂时没有可显示的正文。）"]);
  });
});

describe("resolveBookUrl", () => {
  const base = "https://example.com/articles/post/";

  test("resolves relative, protocol-relative and anchor urls to absolute http(s)", () => {
    expect(resolveBookUrl("./next", base)).toBe("https://example.com/articles/post/next");
    expect(resolveBookUrl("../prev", base)).toBe("https://example.com/articles/prev");
    expect(resolveBookUrl("//cdn.example.com/a.png", base)).toBe("https://cdn.example.com/a.png");
    expect(resolveBookUrl("#section", base)).toBe("https://example.com/articles/post/#section");
    expect(resolveBookUrl("https://example.com/a", new URL(base))).toBe("https://example.com/a");
  });

  test("rejects unsafe schemes, empty values and invalid base urls", () => {
    for (const raw of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "blob:https://example.com/abc",
      "mailto:a@example.com",
      "tel:+8613800138000",
      "   ",
      null,
      undefined,
    ]) {
      expect(resolveBookUrl(raw, base)).toBeNull();
    }
    expect(resolveBookUrl("https://example.com/a", "not a url")).toBeNull();
  });
});

describe("normalizeBookText", () => {
  test("collapses all whitespace (including nbsp/fullwidth) into single spaces", () => {
    expect(normalizeBookText("  第一段\n\n第二段\u00a0 尾巴 ")).toBe("第一段 第二段 尾巴");
    expect(normalizeBookText("\u3000\t\u00a0")).toBe("");
    expect(normalizeBookText("𠮷野家 · café")).toBe("𠮷野家 · café");
  });
});
