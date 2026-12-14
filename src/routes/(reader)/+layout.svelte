<!--
  阅读路由组（(reader)）：`/` 首页 + `/events`、`/articles` 索引 + `/pages/**` 阅读页。

  正交意图：
  1. 原始需求（Owner 2026-12-08 / 2026-12-14）：内容站优先。公共阅读布局只加载
     reading.css，不加载 app.css（Tailwind + shadcn），阅读页不为工具站付样式税。
  2. 生产环境不 hydration（`csr = dev`）：主题切换、TOC 高亮、阅读进度由
     static/reading.js 接管（无框架）；SSG 直出的 HTML 已含全部正文。
  3. 轻页头：站点导航以「事件 / 文章 / 归档 / 关于」组织，详情页按 collection
     高亮对应入口；搜索保留视觉入口。文章内不再重复刊头 / 版次 / SECTION。
  4. 编辑器入口已移出公共阅读导航（工具站 /app/* 不在阅读站出现）。
-->
<script lang="ts">
  import { dev } from "$app/environment";
  import { page } from "$app/state";

  import "$lib/styles/reading.css";
  import { SITE } from "$lib/site/site";
  import { jsonLdHtml, personJsonLd, websiteJsonLd } from "$lib/seo/schema";
  import Masthead from "$lib/components/reading/Masthead.svelte";
  import MastheadFooter from "$lib/components/reading/MastheadFooter.svelte";
  import type { ReaderSection } from "$lib/components/reading/shared";

  let { children } = $props();

  /** 全站身份结构化数据（每页注入一次，详情页通过 @id 引用）。 */
  const siteJsonLd = jsonLdHtml([websiteJsonLd(), personJsonLd()]);

  type SectionId = ReaderSection | null;

  /**
   * 当前栏目：从路由推导，而不是让每个页面手动传。
   *
   * 关键约定（2026-12-14）：文章详情仍走旧 canonical
   * `/pages/article/<collection>/<stem>`，但导航高亮要区分 collection ——
   * `.../events/...` 高亮「事件」，`.../articles/...` 高亮「文章」。
   * 兼容直接访问预渲染产物（/pages.html、/pages/archive.html、/index.html）。
   */
  function sectionFor(pathname: string): SectionId {
    const normalized = pathname.replace(/\.html$/, "").replace(/\/index$/, "") || "/";
    if (normalized === "/") return "events";
    if (normalized === "/pages") return null;
    if (normalized === "/events" || normalized.startsWith("/events/")) return "events";
    if (normalized === "/articles" || normalized.startsWith("/articles/")) return "articles";
    if (normalized.startsWith("/pages/article/events/")) return "events";
    if (normalized.startsWith("/pages/article/articles/")) return "articles";
    if (normalized.startsWith("/pages/archive")) return "archive";
    if (normalized.startsWith("/pages/about")) return "about";
    return null;
  }

  const activeSection = $derived(sectionFor(page.url.pathname));

  /**
   * 机器人指令（P2，独立复核 2026-12-08）。
   *
   * 搜索页（`/pages/search`）是查询态派生视图、无限 `?q=` 变体，不该进 SERP；
   * 它自己声明 `noindex,follow`。layout 按路径条件输出，避免两条互相矛盾的
   * robots meta。
   */
  const isSearchPage = $derived(
    page.url.pathname.replace(/\.html$/, "").replace(/\/index$/, "") === "/pages/search",
  );
</script>

<svelte:head>
  <!-- 阅读页标记：app.html 启动屏据此跳过 SPA LOGO（body paint 前同步检查）。 -->
  <meta name="gaubee-reader" content="true" />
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
    字体预加载与 theme-color 下沉到这里：
    阅读站才用 MiSans，SPA 工具不该为它付首屏预加载。theme-color 是暖白纸色。
  -->
  <meta name="theme-color" content="#faf7f1" />
  <link rel="preload" href="/fonts/misans-regular.latin.woff2" as="font" type="font/woff2" crossorigin="" />
  <link rel="preload" href="/fonts/misans-regular.han-common.woff2" as="font" type="font/woff2" crossorigin="" />
  {#if !dev}
    <!-- 共享元素监听必须在首渲染快照前安装；不依赖框架路由或 hydration。 -->
    <script src="/reading-transitions.js"></script>
    <!-- 阅读站交互（夜间版切换 + TOC 高亮 + 阅读进度）：独立静态脚本，不依赖 hydration -->
    <script src="/reading.js" defer></script>
    <!-- 意图预取（hover/focus/pointerdown，独立小脚本）：只预取白名单阅读文档 -->
    <script src="/reading-prefetch.js" defer></script>
  {/if}
  {@html siteJsonLd}
</svelte:head>

<div class="paper-root">
  <a class="skip-link" href="#main-content">跳到正文</a>
  <Masthead active={activeSection} />
  <main id="main-content" class="site-main" tabindex="-1">{@render children?.()}</main>
  <MastheadFooter />
</div>
