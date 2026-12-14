<!--
	头版（根路径 `/`）：事件优先的日期流。

	正交意图（Owner 2026-12）：
	1. 事件是首页主体：最近 7 天、最多 14 条，按自然日分组；
	2. 长文降为侧栏低位精选，避免再次出现「短评埋没长文」的反向问题；
	3. 静态 SSG（prerender + ssr，生产不 hydration），no-JS 完整可读；
	4. 文章 href 仍走 /pages/article/<collection>/<stem>，canonical 不迁移。
-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
  import { formatRangeLabel } from "$lib/reading";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";
  import EventStream from "$lib/components/pages/EventStream.svelte";
  import ArticleShelf from "$lib/components/pages/ArticleShelf.svelte";

  let { data } = $props();

  const front = $derived(data);
  const canonical = `${SITE.origin}/`;
  const windowLabel = $derived(
    front.stream.usedFallback
      ? "最近更新"
      : `最近 7 天 · ${formatRangeLabel(front.stream.start ?? "", front.stream.end ?? "")}`,
  );
  const description =
    "Gaubee 的工程、设计与生活观察：短评、日报、周报、月报与归档。";
</script>

<svelte:head>
  <title>{SITE.title}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content={SITE.title} />
  <meta property="og:description" content={description} />
  <meta property="og:url" content={canonical} />
</svelte:head>

<section class="stream-home">
  <header class="stream-intro">
    <h1 class="visually-hidden">头版 · 事件流</h1>
    <p class="stream-intro-kicker">事件 · {windowLabel}</p>
    <p class="stream-intro-lede">工程、设计与生活里的观察和发现。</p>
    <nav class="stream-intro-links" aria-label="内容索引">
      <a href="/events">全部 {front.eventCount} 条事件<ReadingIcon name="arrow-right" /></a>
      <a href="/articles">{front.articleCount} 篇文章<ReadingIcon name="arrow-right" /></a>
      {#if front.updated}
        <span>更新至 {front.updated}</span>
      {/if}
    </nav>
  </header>

  <div class="stream-layout">
    <div class="stream-feed">
      {#if front.groups.length > 0}
        <EventStream groups={front.groups} />
      {:else}
        <p class="stream-empty">最近 7 天暂无事件，去全部事件里看看。</p>
      {/if}
    </div>

    <aside class="stream-sidebar">
      <ArticleShelf articles={front.articles} />
      <nav class="stream-index-links" aria-label="更多索引">
        <a href="/events">事件索引<ReadingIcon name="arrow-right" /></a>
        <a href="/pages/archive">归档<ReadingIcon name="arrow-right" /></a>
        <a href="/pages/tags">标签<ReadingIcon name="arrow-right" /></a>
        <a href="/pages">全部内容<ReadingIcon name="arrow-right" /></a>
      </nav>
    </aside>
  </div>

  {#if front.groups.length > 0}
    <a class="stream-more" href="/events">查看全部事件<ReadingIcon name="arrow-right" /></a>
  {/if}
</section>
