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

  import "$lib/styles/reading.css";
  import { SITE } from "$lib/site/site";
  import { jsonLdHtml, personJsonLd, websiteJsonLd } from "$lib/seo/schema";
  import Masthead from "$lib/components/reading/Masthead.svelte";
  import MastheadFooter from "$lib/components/reading/MastheadFooter.svelte";

  let { children } = $props();

  /** 全站身份结构化数据（每页注入一次，详情页通过 @id 引用）。 */
  const siteJsonLd = jsonLdHtml([websiteJsonLd(), personJsonLd()]);
</script>

<svelte:head>
  <meta name="author" content={SITE.author.name} />
  <meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large,max-video-preview:-1" />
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
  {#if !dev}
    <!-- 阅读站交互（夜间版切换 + TOC 高亮）：独立静态脚本，不依赖 hydration -->
    <script src="/reading.js" defer></script>
  {/if}
  {@html siteJsonLd}
</svelte:head>

<div class="paper-root">
  <div class="paper-frame">
    <Masthead />
    <main>{@render children?.()}</main>
    <MastheadFooter />
  </div>
</div>
