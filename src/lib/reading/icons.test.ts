import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * 阅读界面图标契约（静态源码测试，不构建、不启动浏览器）。
 *
 * 约束来源：界面操作图标必须用 @lucide/svelte 的 SSR SVG，不允许再用
 * → ← ↗ 等 Unicode 字符假扮图标，也不允许手写内联 <svg>。自然标点
 * （… · 、 / © 日期）不在约束范围。
 *
 * 排他：routes/(reader)/+layout.svelte 由布局代理负责，
 * routes/(reader)/pages/archive/+page.svelte 由归档代理负责，测试均不覆盖。
 */

const SRC_ROOT = resolve(process.cwd(), "src");
const EXCLUDED_FILES = new Set([
  "routes/(reader)/+layout.svelte",
  "routes/(reader)/pages/archive/+page.svelte",
]);

function collectSvelteFiles(dir: string): string[] {
  const entries = readdirSync(resolve(SRC_ROOT, dir), { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      files.push(...collectSvelteFiles(rel));
    } else if (entry.isFile() && entry.name.endsWith(".svelte")) {
      files.push(rel);
    }
  }
  return files;
}

const UI_FILES = [
  ...collectSvelteFiles("lib/components/reading"),
  ...collectSvelteFiles("lib/components/pages"),
  ...collectSvelteFiles("routes/(reader)"),
].filter((file) => !EXCLUDED_FILES.has(file));

/**
 * 只保留会进入最终模板的标记：注释、script、style 里可以出现箭头
 * （例如流程说明或正则），它们不是界面文案。
 */
function renderableMarkup(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "");
}

/** 箭头、几何图形、装饰性引号：这些在界面模板里只能由图标组件承担。 */
const DECORATIVE_GLYPHS =
  /[\u2190-\u21FF\u25A0-\u25FF\u27A0-\u27BF\u2B00-\u2BFF\u2039\u203A\u00AB\u00BB]/u;

describe("阅读界面图标契约", () => {
  it("界面模板不再包含装饰箭头/几何符号", () => {
    expect.assertions(2);
    expect(UI_FILES.length).toBeGreaterThan(0);

    const offenders = UI_FILES.flatMap((file) => {
      const markup = renderableMarkup(readFileSync(resolve(SRC_ROOT, file), "utf8"));
      const match = markup.match(DECORATIVE_GLYPHS);
      return match ? [`${file}: ${JSON.stringify(match[0])}`] : [];
    });

    expect(offenders).toEqual([]);
  });

  it("ReadingIcon 统一用 Lucide 并强制装饰性 a11y 属性", () => {
    const source = readFileSync(
      resolve(SRC_ROOT, "lib/components/reading/ReadingIcon.svelte"),
      "utf8",
    );
    const markup = renderableMarkup(source);

    expect.assertions(5);
    expect(source).toContain('from "@lucide/svelte"');
    expect(source).toContain('aria-hidden="true"');
    expect(source).toContain('focusable="false"');
    expect(markup).not.toContain("<svg");
    // 可访问名称来自可见文字/父级 aria-label，图标自身禁止 title。
    expect(markup).not.toMatch(/\btitle=/);
  });

  it("手写搜索与月亮 SVG 已替换为 ReadingIcon", () => {
    const expectations = [
      ["lib/components/reading/Masthead.svelte", 'name="search"'],
      ["lib/components/reading/ThemeToggle.svelte", 'name="moon"'],
    ] as const;

    expect.assertions(expectations.length * 3);
    for (const [file, icon] of expectations) {
      const source = readFileSync(resolve(SRC_ROOT, file), "utf8");
      expect(source).toContain("ReadingIcon");
      expect(source).toContain(icon);
      expect(renderableMarkup(source)).not.toContain("<svg");
    }
  });

  it("共享元素数据钩子只落在标题/条目上", () => {
    const eventEntry = renderableMarkup(
      readFileSync(resolve(SRC_ROOT, "lib/components/pages/EventEntry.svelte"), "utf8"),
    );
    const articleHeader = renderableMarkup(
      readFileSync(resolve(SRC_ROOT, "lib/components/reading/ArticleHeader.svelte"), "utf8"),
    );

    expect.assertions(5);
    expect(eventEntry).toContain("data-reading-entry");
    expect(eventEntry).toMatch(/<a[^>]*data-reading-title[^>]*>\{entry\.title\}/);
    expect(articleHeader).toContain("<h1 data-reading-title>{title}</h1>");

    // 正文摘要/导语不是标题，不允许挂共享元素钩子。
    const summariesWithTitleHook = UI_FILES.flatMap((file) => {
      const markup = renderableMarkup(readFileSync(resolve(SRC_ROOT, file), "utf8"));
      return /class="[^"]*(?:excerpt|brief-body|article-dek)[^"]*"[^>]*data-reading-title/.test(
        markup,
      )
        ? [file]
        : [];
    });
    expect(summariesWithTitleHook).toEqual([]);
    expect(articleHeader).not.toMatch(/article-dek[^>]*data-reading-title/);
  });

  it("翻页/阅读全文/返回/目录等操作文案保留", () => {
    const expectations = [
      ["lib/components/pages/Pagination.svelte", ["上一页", "下一页"]],
      ["lib/components/pages/EventEntry.svelte", ["阅读全文"]],
      ["lib/components/pages/ArticleShelf.svelte", ["全部文章"]],
      ["lib/components/reading/ArticleFooter.svelte", ["prevLabel", "nextLabel"]],
      ["lib/components/reading/ArticleHeader.svelte", ["面包屑", "首页"]],
      ["lib/components/reading/Toc.svelte", ["目录"]],
      ["lib/components/reading/ThemeToggle.svelte", ["切换夜间版"]],
      ["routes/(reader)/pages/article/[collection]/[stem]/+page.svelte", ["返回"]],
    ] as const;

    expect.assertions(expectations.reduce((count, [, labels]) => count + labels.length, 0));
    for (const [file, labels] of expectations) {
      const markup = renderableMarkup(readFileSync(resolve(SRC_ROOT, file), "utf8"));
      for (const label of labels) {
        expect(markup).toContain(label);
      }
    }
  });
});
