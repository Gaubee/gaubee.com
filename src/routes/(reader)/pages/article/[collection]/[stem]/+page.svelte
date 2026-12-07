<script lang="ts">
  import { blogPostingJsonLd, breadcrumbJsonLd, jsonLdHtml } from "$lib/seo/schema";
  import { contentUrl, SITE } from "$lib/site/site";
  import ArticleHeader from "$lib/components/reading/ArticleHeader.svelte";
  import ArticleBody from "$lib/components/reading/ArticleBody.svelte";
  import ArticleFooter from "$lib/components/reading/ArticleFooter.svelte";
  import Toc from "$lib/components/reading/Toc.svelte";
  import { kindLabel } from "$lib/components/reading/shared";

  // X 归档事件正文的自有样式（.x-arch-* 命名空间）；阅读层只渲染它，不重写。
  import "$lib/styles/x-archive.css";

  let { data } = $props();
  const article = $derived(data);
  const canonical = $derived(contentUrl(article.collection, article.stem));
  const section = $derived(kindLabel(article.collection));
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

<article>
  <ArticleHeader
    collection={article.collection}
    stem={article.stem}
    title={article.title}
    date={article.date}
    updated={article.updated}
    tags={article.tags}
    preview={article.preview}
    description={article.description}
  />

  <!-- 正文 + 目录两栏：宽屏右栏 sticky TOC，窄屏 TOC 折叠到正文上方（见 reading.css） -->
  <div class="article-cols">
    <div>
      <!-- 窄屏折叠目录（>960px 由 CSS 隐藏） -->
      <Toc headings={article.headings} variant="inline" />
      <ArticleBody html={article.html} />
      <ArticleFooter prev={article.prev} next={article.next} related={article.related} />
    </div>
    <!-- 宽屏右栏 sticky 目录（≤960px 由 CSS 隐藏） -->
    <Toc headings={article.headings} variant="side" />
  </div>
</article>
