<!--
	阅读路由组（(reader)）：/ 头版 + /pages/** 全部阅读页。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：内容站优先。公共阅读布局只加载 reading.css，
	   不加载 app.css（Tailwind + shadcn，~150KB gzip），阅读页不为工具站付样式税。
	2. 生产环境不 hydration（`csr = dev`）：主题切换、TOC 高亮由 static/reading.js
	   接管（无框架，~1.5KB）；SSG 直出的 HTML 已含全部正文。
	3. 报纸版式：1220px 纸面 + 1.5px 外框 + 刊头 + 页脚（MiSans 署名 + ICP）。
	4. 编辑器入口已移出公共阅读导航（工具站迁出第一步）；文章页仍保留
	   「在编辑器打开」直达链接，不影响阅读主导航。
-->
<script lang="ts">
  import { dev } from "$app/environment";
  import { page } from "$app/state";

  import "$lib/styles/reading.css";
  import { SITE } from "$lib/site/site";
  import { jsonLdHtml, personJsonLd, websiteJsonLd } from "$lib/seo/schema";
  import Masthead from "$lib/components/reading/Masthead.svelte";
  import MastheadFooter from "$lib/components/reading/MastheadFooter.svelte";

  let { children } = $props();

  /** 全站身份结构化数据（每页注入一次，详情页通过 @id 引用）。 */
  const siteJsonLd = jsonLdHtml([websiteJsonLd(), personJsonLd()]);

  type SectionId = "front" | "feed" | "archive" | "tags" | "about";

  /**
   * 当前栏目（复核 P2）：从路由推导，而不是让每个页面手动传。
   * 之前 `Masthead` 的 active 从未传入，导致 `aria-current="page"` 永远落在「头版」，
   * 归档/标签/关于页都读成「你在头版」，对读屏与视觉都错。
   */
  function sectionFor(pathname: string): SectionId {
    // 兼容直接访问预渲染产物（/pages.html、/pages/archive.html、/index.html）
    const normalized = pathname.replace(/\.html$/, "").replace(/\/index$/, "") || "/";
    if (normalized === "/") return "front";
    if (normalized === "/pages") return "feed";
    if (normalized.startsWith("/pages/archive")) return "archive";
    if (normalized.startsWith("/pages/tags")) return "tags";
    if (normalized.startsWith("/pages/about")) return "about";
    // 文章详情属于「全部内容」的时间流
    return "feed";
  }

  const activeSection = $derived(sectionFor(page.url.pathname));

  /**
   * 机器人指令（P2，独立复核 2026-12-08）。
   *
   * 搜索页（`/pages/search`）是查询态派生视图、无限 `?q=` 变体，不该进 SERP；
   * 它自己声明 `noindex,follow`。此前 layout 无条件输出 `index,follow`，
   * 页面里就有两条互相矛盾的 robots meta（爬虫取最严格值虽仍 noindex，
   * 但线索互相打架、也容易被不同爬虫解释成不同结果）。
   * 现在 layout 按路径条件输出：搜索页完全不发，其余页面保持 index 全开。
   */
  const isSearchPage = $derived(
    page.url.pathname.replace(/\.html$/, "").replace(/\/index$/, "") === "/pages/search",
  );
</script>

<svelte:head>
  <meta name="author" content={SITE.author.name} />
  {#if !isSearchPage}
    <meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large,max-video-preview:-1" />
  {/if}
  <meta property="og:site_name" content={SITE.name} />
  <meta property="og:locale" content="zh_CN" />
  <meta property="og:image" content={`${SITE.origin}${SITE.defaultOgImage}`} />
  <meta property="og:image:type" content="image/jpeg" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content={SITE.title} />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:image" content={`${SITE.origin}${SITE.defaultOgImage}`} />
  <link rel="alternate" type="application/rss+xml" title={SITE.title} href={`${SITE.origin}/feed.xml`} />
  <!--
    字体预加载与 theme-color 下沉到这里（复核 P2）：
    阅读站才用 MiSans，SPA 工具不该为它付首屏预加载（原来放在根 layout，
    所有路由都会请求）。theme-color 同样是阅读站的纸色，不是 SPA 的强调色。
  -->
  <meta name="theme-color" content="#f7f0dd" />
  <link rel="preload" href="/fonts/misans-regular.latin.woff2" as="font" type="font/woff2" crossorigin="" />
  <link rel="preload" href="/fonts/misans-regular.han-common.woff2" as="font" type="font/woff2" crossorigin="" />
  {#if !dev}
    <!-- 阅读站交互（夜间版切换 + TOC 高亮）：独立静态脚本，不依赖 hydration -->
    <script src="/reading.js" defer></script>
  {/if}
  {@html siteJsonLd}
</svelte:head>

<div class="paper-root">
  <div class="paper-frame">
    <Masthead active={activeSection} />
    <main>{@render children?.()}</main>
    <MastheadFooter />
  </div>
</div>
