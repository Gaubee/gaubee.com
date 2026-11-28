<!--
	SSG 阅读站布局：极简静态布局（顶栏 + main + 页脚）。
	不依赖 NavController/authStore，纯 SSR 友好。
-->
<script lang="ts">
  import { SITE } from '$lib/site/site';
  import { jsonLdHtml, personJsonLd, websiteJsonLd } from '$lib/seo/schema';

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
  {@html siteJsonLd}
</svelte:head>

<div class="min-h-dvh flex flex-col bg-background text-foreground">
  <!-- 顶栏 -->
  <header class="border-b border-border">
    <div class="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
      <a href="/pages" class="font-semibold">Gaubee</a>
      <nav class="flex items-center gap-4 text-sm text-muted-foreground">
        <a href="/pages" class="hover:text-foreground">阅读</a>
        <a href="/pages/archive" class="hover:text-foreground">归档</a>
        <a href="/pages/tags" class="hover:text-foreground">标签</a>
        <a href="/pages/about" class="hover:text-foreground">关于</a>
        <a href="/" class="hover:text-foreground">编辑器</a>
      </nav>
    </div>
  </header>

  <!-- 主内容 -->
  <main class="flex-1">
    {@render children?.()}
  </main>

  <!-- 页脚 -->
  <footer class="border-t border-border">
    <div class="text-muted-foreground mx-auto max-w-3xl px-4 py-6 text-center text-xs">
      © Gaubee · 内容存于 GitHub，静态生成 · <a href="/" class="underline hover:text-foreground">在编辑器打开</a>
      <!-- ICP 备案号（国家标准：链接工信部备案管理系统，见 $lib/site/site.ts） -->
      · <a href={SITE.beian.url} target="_blank" rel="noopener noreferrer" class="underline hover:text-foreground">{SITE.beian.label}</a>
    </div>
  </footer>
</div>
