<script lang="ts">
  import { blogPostingJsonLd, breadcrumbJsonLd, jsonLdHtml } from "$lib/seo/schema";
  import { contentUrl, SITE } from "$lib/site/site";
  import ArticleHeader from "$lib/components/reading/ArticleHeader.svelte";
  import ArticleBody from "$lib/components/reading/ArticleBody.svelte";
  import ArticleFooter from "$lib/components/reading/ArticleFooter.svelte";
  import ArticleAside from "$lib/components/reading/ArticleAside.svelte";
  import Toc from "$lib/components/reading/Toc.svelte";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";
  import { kindLabel, collectionHref } from "$lib/components/reading/shared";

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

<article class="article-page" data-article-page>
  <!--
    阅读进度：细线压在纸框内侧顶部（reading.js 更新 scaleX，无 JS 时保持 0）。
    放在 <article> 内部：sticky 需要滚动祖先链上有实际滚动容器，
    放在 article 外面会退化为 static 并横贯整个窗口。
  -->
  <div class="read-progress" data-read-progress aria-hidden="true"></div>

  <!-- 返回主索引：data-reading-back 由 static/reading.js 窄条件接管（仅详情页无
       hash、来源是同 collection 静态索引且有历史时后退），其余走 href；no-JS 可用。 -->
  <nav class="reading-back" aria-label="返回索引">
    <a data-reading-back href={collectionHref(article.collection)}><ReadingIcon name="arrow-left" />返回{kindLabel(article.collection)}</a>
    <a class="room-enter-3d" data-room-enter-3d href="?view=3d">在 3D 海景书房中阅读</a>
  </nav>

  <ArticleHeader
    collection={article.collection}
    stem={article.stem}
    title={article.title}
    date={article.date}
    updated={article.updated}
    tags={article.tags}
    preview={article.preview}
    stats={article.stats}
  />

  <!-- 正文 + 侧栏两栏：宽屏右栏 sticky（目录/信息/标签/前后篇），窄屏目录折到正文上方 -->
  <div class="article-cols">
    <div class="article-main">
      <!-- 窄屏折叠目录（>960px 由 CSS 隐藏） -->
      <Toc headings={article.headings} variant="inline" />
      <ArticleBody html={article.html} />
      <ArticleFooter
        collection={article.collection}
        prev={article.prev}
        next={article.next}
        related={article.related}
      />
    </div>
    <!-- 宽屏右栏（≤960px 整栏隐藏；信息在题头/页脚都有备份） -->
    <ArticleAside headings={article.headings} tags={article.tags} />
  </div>
</article>
