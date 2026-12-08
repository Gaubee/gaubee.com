import { afterEach, describe, expect, it } from "vitest";

import { extractMarkdownHeadings } from "./headings";
import { resetImageVariantManifestCache, type ImageVariantManifest } from "./image-variants";
/**
 * 正交意图：
 * 1. 原始需求（2026-12-08 Milestone A）：表格与宽媒体必须横向滚动，
 *    正文 h1 必须降为 h2（页面唯一 h1 属于 ArticleHeader）。
 * 2. 锁定 renderMarkdown 的后处理契约（h1→h2 保留 id / 表格包 read-scroll）。
 * 3. Milestone B：有变体清单时输出 picture + AVIF/WebP srcset + 真实宽高；
 *    无清单（远程图 / 未跑变体管线）时退回原图 + 16:9 占位。
 */
import { renderMarkdown } from "./render";

/** 测试夹具：三档变体（360/720），1280 档故意缺失以验证「只列真实存在的档位」。 */
const FIXTURE: ImageVariantManifest = {
  version: 1,
  widths: [360, 720, 1280],
  entries: {
    "/assets/article-0017/tianjing2.jpg": {
      width: 3951,
      height: 3243,
      variants: {
        "360": {
          webp: "/assets/_variants/abcd1234/article-0017/tianjing2.360.webp",
          avif: "/assets/_variants/abcd1234/article-0017/tianjing2.360.avif",
        },
        "720": {
          webp: "/assets/_variants/abcd1234/article-0017/tianjing2.720.webp",
          avif: "/assets/_variants/abcd1234/article-0017/tianjing2.720.avif",
        },
      },
    },
  },
};

afterEach(() => {
  // 每条用例后恢复真实清单（不污染其它用例）
  resetImageVariantManifestCache();
});

describe("renderMarkdown（报纸阅读层契约）", () => {
  it("正文 h1 降为 h2 且保留 GFM heading id", () => {
    const html = renderMarkdown("# 一级标题\n\n正文。\n");
    expect(html).toContain('<h2 id="一级标题">');
    expect(html).not.toContain("<h1");
  });

  it("TOC 提取的 id 与正文 id 完全一致（中文 + 重复标题）", () => {
    const markdown = "# 标题\n\n## 第一节\n\n### 细节 *with emphasis*\n\n## 第一节\n";
    const headings = extractMarkdownHeadings(markdown);
    const html = renderMarkdown(markdown);
    for (const heading of headings) {
      expect(html).toContain(`id="${heading.id}"`);
    }
  });

  it("表格包 .read-scroll 横向滚动容器（不重复包）", () => {
    const markdown = ["| a | b |", "| --- | --- |", "| 1 | 2 |", ""].join("\n");
    const html = renderMarkdown(markdown);
    expect(html).toContain('<div class="read-scroll"><table>');
    // 只能包一层
    expect(html.match(/class="read-scroll">/g)?.length).toBe(1);
  });

  it("代码块包 .read-scroll 且保留 Shiki 高亮结构", () => {
    const html = renderMarkdown("```js\nconst a = 1;\n```\n");
    expect(html).toContain('<div class="read-scroll">');
    expect(html).toContain("<pre");
  });

  it("图片输出 figure + 说明 + width/height；首图 eager，后续 lazy", () => {
    // 清单缺失（未跑变体管线）→ 退回旧行为：原图 + 16:9 占位
    resetImageVariantManifestCache(null);
    const html = renderMarkdown("![说明文字](/assets/a.png)\n");
    expect(html).toContain('<figure><img src="/assets/a.png"');
    expect(html).toContain('alt="说明文字"');
    expect(html).toContain('width="1200" height="675"');
    // 第一张图是 LCP 候选：eager + high
    expect(html).toContain('loading="eager" fetchpriority="high"');

    const two = renderMarkdown("![一](/assets/a.png)\n\n![二](/assets/b.png)\n");
    expect(two.match(/loading="eager"/g)?.length, "只有首图 eager").toBe(1);
    expect(two.match(/loading="lazy"/g)?.length, "第二张 lazy").toBe(1);
  });

  // ---- Milestone B：图片变体（srcset / 真实宽高 / 无放大档位） ----

  it("有变体清单时输出 AVIF + WebP 双源 srcset 与真实宽高", () => {
    resetImageVariantManifestCache(FIXTURE);
    const html = renderMarkdown("![天井2](/assets/article-0017/tianjing2.jpg)\n");
    // picture 包裹 + 两种格式
    expect(html).toContain("<picture>");
    expect(html).toContain('type="image/avif"');
    expect(html).toContain('type="image/webp"');
    // srcset 只列真实存在的档位（夹具里 1280 缺失）
    const avifMatch = html.match(/type="image\/avif" srcset="([^"]+)" sizes="([^"]+)"/);
    expect(avifMatch, "缺少 avif srcset").toBeTruthy();
    expect(avifMatch![1]).toContain("360w");
    expect(avifMatch![1]).toContain("720w");
    expect(avifMatch![1]).not.toContain("1280w");
    // sizes 必须存在（否则浏览器假定 100vw，小图也会挑大档）
    expect(avifMatch![2].length).toBeGreaterThan(0);
    // 真实宽高防 CLS；兜底 img 仍是原图
    expect(html).toContain('width="3951" height="3243"');
    expect(html).toContain('<img src="/assets/article-0017/tianjing2.jpg"');
    // 文档首图是 LCP 候选 → eager + high；无第二张图时不应出现 lazy
    expect(html).toContain('loading="eager" fetchpriority="high"');
    expect(html).toContain('decoding="async"');
  });

  it("远程图与未登记图保持原样（不产出 picture）", () => {
    resetImageVariantManifestCache(FIXTURE);
    for (const href of [
      "https://example.com/x.png",
      // 站内但清单未登记（未跑变体 / 被变体管线跳过）
      "/assets/article-0015/img-1.png",
    ]) {
      const html = renderMarkdown(`![alt](${href})\n`);
      expect(html, href).not.toContain("<picture>");
      expect(html, href).toContain(`<img src="${href}"`);
      // 未登记 → 拿不到真实像素，保留 16:9 占位
      expect(html, href).toContain('width="1200" height="675"');
    }
  });

  it("已登记但变体为空的小图：用 manifest 真实宽高，不用 1200×675 占位", () => {
    resetImageVariantManifestCache({
      version: 1,
      widths: [360, 720, 1280],
      entries: {
        "/assets/article-0015/img-1.png": { width: 322, height: 178, variants: {} },
      },
    });
    const html = renderMarkdown("![alt](/assets/article-0015/img-1.png)\n");
    expect(html).not.toContain("<picture>");
    expect(html).toContain('<img src="/assets/article-0015/img-1.png"');
    expect(html).toContain('width="322" height="178"');
    expect(html).not.toContain('width="1200" height="675"');
  });

  it("P1-1：源图窄于版心时即使有 360 变体也直出原图（不上采样到 640）", () => {
    // 0026 的真实形态：417×241 的图被生成了 360 档
    resetImageVariantManifestCache({
      version: 1,
      widths: [360, 720, 1280],
      entries: {
        "/assets/article-0026/point-to-segment.png": {
          width: 417,
          height: 241,
          variants: {
            "360": {
              webp: "/assets/_variants/813213dd/assets/article-0026/point-to-segment.360.webp",
              avif: "/assets/_variants/813213dd/assets/article-0026/point-to-segment.360.avif",
            },
          },
        },
      },
    });
    const html = renderMarkdown("![alt](/assets/article-0026/point-to-segment.png)\n");
    expect(html, "小图不得进 picture（sizes 会把图拉到版心宽）").not.toContain("<picture>");
    expect(html).not.toContain("srcset");
    expect(html).toContain('<img src="/assets/article-0026/point-to-segment.png"');
    // 真实宽高：width:auto 才能按 417px 自然宽度渲染
    expect(html).toContain('width="417" height="241"');
  });

  it("P1-1：源图 ≥ 版心但只有 360 档时不进 picture（360 位图被拉到 640 更糊）", () => {
    // 真实清单形态（三篇各一张）：671×355 / 696×184 / 677×380，变体管线
    // 「不放大」只给了 360 档。必须是直出原图。
    const cases = [
      {
        href: "/assets/article-0018/img-2.jpg",
        width: 671,
        height: 355,
        url: "/assets/article-0018/img",
      },
      {
        href: "/assets/article-0023/package-json-vars.png",
        width: 696,
        height: 184,
        url: "/assets/article-0023/package-json-vars",
      },
      {
        href: "/assets/article-0028/show-loading.png",
        width: 677,
        height: 380,
        url: "/assets/article-0028/show-loading",
      },
    ];
    for (const item of cases) {
      resetImageVariantManifestCache({
        version: 1,
        widths: [360, 720, 1280],
        entries: {
          [item.href]: {
            width: item.width,
            height: item.height,
            variants: {
              "360": { webp: `${item.url}.360.webp`, avif: `${item.url}.360.avif` },
            },
          },
        },
      });
      const html = renderMarkdown(`![alt](${item.href})\n`);
      expect(html, `${item.href} 不得进 picture`).not.toContain("<picture>");
      expect(html, `${item.href} 不得有 srcset`).not.toContain("srcset");
      expect(html).toContain(`<img src="${item.href}"`);
      expect(html, "直出时用真实宽高").toContain(
        `width="${item.width}" height="${item.height}"`,
      );
    }
  });

  it("P1-1：最大变体 ≥ 版心时仍走变体管线（720 档可用）", () => {
    resetImageVariantManifestCache({
      version: 1,
      widths: [360, 720, 1280],
      entries: {
        "/assets/article-0017/wide.png": {
          width: 671,
          height: 400,
          variants: {
            "360": { webp: "/w.360.webp", avif: "/w.360.avif" },
            "720": { webp: "/w.720.webp", avif: "/w.720.avif" },
          },
        },
      },
    });
    const html = renderMarkdown("![alt](/assets/article-0017/wide.png)\n");
    expect(html).toContain("<picture>");
    expect(html).toContain("360w");
    expect(html).toContain("720w");
  });

  it("P2：只有 WebP 变体时至少输出一条 source（不整体退回原图）", () => {
    resetImageVariantManifestCache({
      version: 1,
      widths: [360, 720, 1280],
      entries: {
        "/assets/article-0017/only-webp.png": {
          width: 1200,
          height: 800,
          variants: {
            "720": { webp: "/only-webp.720.webp" },
            "1280": { webp: "/only-webp.1280.webp" },
          },
        },
      },
    });
    const html = renderMarkdown("![alt](/assets/article-0017/only-webp.png)\n");
    expect(html, "有 WebP 就应出 picture").toContain("<picture>");
    expect(html).toContain('type="image/webp"');
    expect(html).not.toContain('type="image/avif"');
    expect(html).toContain("720w");
    expect(html).toContain("1280w");
  });

  it("清单不存在时全部退回原图（构建脚本未跑也不失败）", () => {
    resetImageVariantManifestCache(null);
    const html = renderMarkdown("![天井2](/assets/article-0017/tianjing2.jpg)\n");
    expect(html).not.toContain("<picture>");
    expect(html).not.toContain("srcset");
    expect(html).toContain('<img src="/assets/article-0017/tianjing2.jpg"');
  });

  it("picture 内图片仍满足「figure 不进段落」的不变量", () => {
    resetImageVariantManifestCache(FIXTURE);
    const cases = [
      "![天井](/assets/article-0017/tianjing2.jpg)\n",
      "文字前 ![行内](/assets/article-0017/tianjing2.jpg) 文字后\n",
      "**![强调包图](/assets/article-0017/tianjing2.jpg)**\n",
    ];
    for (const source of cases) {
      const html = renderMarkdown(source);
      for (const match of html.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
        expect(match[1], `<p> 内不应出现 figure：${source}`).not.toContain("<figure");
      }
    }
  });

  it("title 存在时生成 figcaption", () => {
    const html = renderMarkdown('![alt 文本](/a.png "图片说明")\n');
    expect(html).toContain("<figcaption>图片说明</figcaption>");
  });

  it("figure 不会被包在 <p> 里（非法嵌套；复核 P2）", () => {
    const cases = [
      "![单独一行](/a.png)\n",
      '![alt](/a.png "说明")\n',
      "第一段\n\n![图](/b.png)\n\n第二段\n",
      "![a](/a.png)\n![b](/b.png)\n",
    ];
    for (const source of cases) {
      const html = renderMarkdown(source);
      for (const match of html.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
        expect(match[1], `<p> 内不应出现 figure：${source}`).not.toContain("<figure");
      }
    }
  });

  /**
   * 复核 P2-3：被行内元素包裹的图片不能按字符串拆句。
   * 旧实现产出 `<p><a …></p><figure>…</figure><p></a></p>`（悬空开闭标签）。
   * 正确行为：保持段落与包裹结构，figure 降级为裸 img（合法 phrasing content）。
   */
  /**
   * 复核 P2-2：`::highlight()` 分类必须覆盖 microlighter 官方 github 主题全集。
   * 这里用 CSS 文本层面的断言（构建产物里 26 个 highlight 名都在规则中出现），
   * 防止后续删规则导致 const/function 这类 token 静默失色。
   */
  it("代码高亮分类覆盖 microlighter 官方全集（26 个 highlight 名）", async () => {
    const { readFile } = await import("node:fs/promises");
    const css = await readFile("src/lib/styles/x-archive.css", "utf-8");
    const required = [
      "comment", "quote",
      "keyword", "storage", "at-rule", "doctype", "important", "section",
      "operator", "punctuation",
      "string", "regexp", "attribute-value", "link", "raw",
      "numeric", "boolean", "constant", "symbol", "character-entity", "anchor", "entity",
      "function", "decorator", "animation",
      "type", "support",
      "variable", "interpolation",
      "property", "key", "attribute-name",
      "tag", "selector", "inserted", "deleted",
    ];
    const missing = required.filter((name) => !css.includes(`::highlight(${name})`));
    expect(missing, `缺少这些 highlight 分类：${missing.join(", ")}`).toEqual([]);

    // const / function 必须各有颜色（复核点名要求）
    for (const name of ["constant", "function"]) {
      const block = css.match(
        new RegExp(`::highlight\\([^)]*${name}[^)]*\\)[^{]*\\{[^}]*color:[^;]+;`),
      );
      expect(block, `${name} 没有着色规则`).toBeTruthy();
    }
  });

  it("内联包裹的图片保持结构合法（不产生悬空闭合标签）", () => {
    const cases = [
      "[![alt](/a.png)](/x)",
      "**![alt](/a.png)**",
      "_![alt](/a.png)_",
      "text **![alt](/a.png)** more",
    ];

    for (const source of cases) {
      const html = renderMarkdown(source);
      // 1. 不允许出现 figure（块级内容不能进段落）
      expect(html, source).not.toContain("<figure");
      // 2. 每个 <p> 内部标签必须成对（用浏览器同款规则校验：开闭标签计数相等）
      for (const match of html.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
        const inner = match[1];
        const opens = [...inner.matchAll(/<([a-z][a-z0-9-]*)[^>]*>/gi)]
          .filter((m) => !m[0].endsWith("/>"))
          .map((m) => m[1].toLowerCase());
        const closes = [...inner.matchAll(/<\/([a-z][a-z0-9-]*)>/gi)].map((m) =>
          m[1].toLowerCase(),
        );
        // 每个开标签都必须在同一段落内有对应闭标签（悬空闭合就是这样暴露的）
        for (const tag of opens) {
          expect(closes, `<${tag}> 未闭合：${inner}`).toContain(tag);
        }
        expect(opens.length, `开闭标签数量不等：${inner}`).toBe(closes.length);
      }
      // 3. 图片仍然存在（渲染成了行内 img）
      expect(html).toContain('<img src="/a.png"');
    }
  });

  it("行内图片：段落被拆开，文字与 figure 各自合法", () => {
    const html = renderMarkdown("文字前 ![行内](/a.png) 文字后\n");
    expect(html).toContain("<p>文字前</p>");
    expect(html).toContain("<p>文字后</p>");
    expect(html).toContain("<figure>");
    // 逐段检查（不能用跨段落的全局正则：`<p>…</p>\n<figure>` 会误报）
    for (const match of html.matchAll(/<p>([\s\S]*?)<\/p>/g)) {
      expect(match[1]).not.toContain("<figure");
    }
  });
});
