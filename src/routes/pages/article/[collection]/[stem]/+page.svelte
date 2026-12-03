<script lang="ts">
  import { photoswipe } from "$lib/photoswipe/action";
  import { xvideo } from "$lib/player/x-video";
  import { xhighlight } from "$lib/player/x-highlight";
  import { dev } from "$app/environment";
  import { blogPostingJsonLd, breadcrumbJsonLd, jsonLdHtml } from "$lib/seo/schema";
  import { contentUrl, SITE } from "$lib/site/site";

  import "$lib/styles/x-archive.css";

  let { data } = $props();
  const article = $derived(data);
  const canonical = $derived(contentUrl(article.collection, article.stem));
  const section = $derived(article.collection === "articles" ? "文章" : "短评");
  const structuredData = $derived(
    jsonLdHtml([
      blogPostingJsonLd({
        title: article.title,
        description: article.description,
        canonical,
        datePublished: article.date,
        dateModified: article.updated ?? article.date,
        tags: article.tags,
        section,
      }),
      breadcrumbJsonLd({ name: article.title, canonical }),
    ]),
  );

  function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" });
  }
</script>

<svelte:head>
  <title>{article.title} · Gaubee</title>
  <meta name="description" content={article.description} />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="article" />
  <meta property="og:title" content={article.title} />
  <meta property="og:description" content={article.description} />
  <meta property="og:url" content={canonical} />
  <meta property="article:published_time" content={article.date} />
  {#if article.updated}
    <meta property="article:modified_time" content={article.updated} />
  {/if}
  <meta property="article:author" content={SITE.author.name} />
  <meta property="article:section" content={section} />
  {#each article.tags as tag}
    <meta property="article:tag" content={tag} />
  {/each}
  <meta name="twitter:title" content={article.title} />
  <meta name="twitter:description" content={article.description} />
  <link rel="alternate" type="text/markdown" href={`/pages/raw/${article.collection}/${article.stem}.md`} />
  {@html structuredData}
</svelte:head>

<div class="mx-auto max-w-3xl px-4 py-8">
  <!-- 面包屑：用户与爬虫共用同一层级语义（对应 BreadcrumbList） -->
  <nav aria-label="面包屑" class="text-muted-foreground mb-4 text-xs">
    <a href="/pages" class="hover:text-foreground underline-offset-2 hover:underline">阅读</a>
    <span class="mx-1.5">/</span>
    <span>{section}</span>
  </nav>

  <!-- 文章头部 -->
  <header class="mb-8">
    <div class="text-muted-foreground mb-2 flex flex-wrap items-center gap-2 text-xs">
      <span>{section}</span>
      <span>·</span>
      <a href={SITE.author.url} rel="author" class="hover:text-foreground underline-offset-2 hover:underline">{SITE.author.name}</a>
      <span>·</span>
      <time datetime={article.date}>{formatDate(article.date)}</time>
      {#if article.updated && article.updated !== article.date}
        <span>·</span>
        <span>更新于 <time datetime={article.updated}>{formatDate(article.updated)}</time></span>
      {/if}
    </div>
    <h1 class="mb-3 text-3xl font-bold">{article.title}</h1>
    {#if article.preview}
      <p class="text-muted-foreground mb-4 text-base leading-relaxed">{article.preview}</p>
    {/if}
    {#if article.tags.length > 0}
      <div class="flex flex-wrap gap-1.5 text-xs">
        {#each article.tags as tag}
          <a href={`/pages/tags/${encodeURIComponent(tag)}`} class="bg-muted text-muted-foreground rounded px-1.5 py-0.5 hover:bg-accent">{tag}</a>
        {/each}
      </div>
    {/if}
    <!-- 互链：编辑器打开 + raw md -->
    <div class="text-muted-foreground mt-4 flex gap-3 text-xs">
      <a href={`/app/github-editor/repo/gaubee/gaubee.com?file=${encodeURIComponent(`src/content/${article.collection}/${article.stem}.md`)}`} class="hover:text-foreground underline">在编辑器打开</a>
      <a href={`/pages/raw/${article.collection}/${article.stem}.md`} class="hover:text-foreground underline">查看原始 Markdown</a>
    </div>
  </header>

  <!-- 正文（SSG 预渲染 HTML；生产环境由 reader island 增强媒体交互） -->
  <div
    class="prose prose-sm dark:prose-invert max-w-none"
    data-syntax-theme="gaubee"
    data-reader-media
    use:photoswipe
    use:xvideo
    use:xhighlight
  >
    {@html article.html}
  </div>
  {#if !dev}
    <!-- 生产环境不 hydration：加载独立打包的媒体增强岛（含 photoswipe CSS）。 -->
    {@html '<script type="module" src="/reader/reader-island.js"></script>'}
  {/if}

  <!-- 返回 -->
  <nav class="mt-12 border-t border-border pt-6">
    <a href="/pages" class="text-muted-foreground hover:text-foreground text-sm">← 返回阅读</a>
  </nav>
</div>
