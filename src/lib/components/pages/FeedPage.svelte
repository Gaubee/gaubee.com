<!--
	FeedPage：全部内容时间流（/pages 与 /pages/page/N 共用）。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：/pages 保留「全部内容」时间流与现有文章 URL
	   （/pages/article/... canonical 不变）；头版才是报纸式分区首页。
	2. 时间流改用报纸列表版式（日期左栏 + 标题 + 摘要 + 标签），不依赖 Tailwind。
	3. 50 条/页，分页在 /pages/page/N（URL 契约不变）。
-->
<script lang="ts">
  import { feedPageHref, type FeedPost } from "$lib/pages/feed";
  import { SITE } from "$lib/site/site";
  import { articleHref, formatDate, kindLabel, tagHref } from "$lib/components/reading/shared";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";

  let {
    posts,
    page,
    totalPages,
    total,
  }: {
    posts: FeedPost[];
    page: number;
    totalPages: number;
    total: number;
  } = $props();

  const pageTitle = $derived(page <= 1 ? "全部内容 · Gaubee" : `第 ${page} 页 · 全部内容 · Gaubee`);
  const canonical = $derived(`${SITE.origin}${feedPageHref(page)}`);
</script>

<svelte:head>
  <title>{pageTitle}</title>
  <meta name="description" content="Gaubee 的文章与短评，按时间倒序排列。全部内容共 {total} 条。" />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content={pageTitle} />
  <meta property="og:description" content="Gaubee 的文章与短评，按时间倒序排列。" />
  <meta property="og:url" content={canonical} />
</svelte:head>

<h1 class="visually-hidden">全部内容</h1>

<section class="front-kicker">
  <span>全部内容 · 第 {page} / {totalPages} 页</span>
  <a class="feed-back" href="/"><ReadingIcon name="arrow-left" />返回头版</a>
</section>

{#if posts.length === 0}
  <p class="brief-body">暂无内容。</p>
{:else}
  <ul class="feed-list">
    {#each posts as post (post.collection + post.stem)}
      <li class="feed-item">
        <time class="feed-date" datetime={post.date}>{formatDate(post.date)}</time>
        <div>
          <h2><a href={articleHref(post.collection, post.stem)} data-reading-title>{post.title}</a></h2>
          {#if post.excerpt}
            <p>{post.excerpt}</p>
          {/if}
          {#if post.tags.length > 0}
            <div class="feed-tags">
              <span>{kindLabel(post.collection)}</span>
              {#each post.tags.slice(0, 5) as tag}
                <a href={tagHref(tag)}>{tag}</a>
              {/each}
            </div>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
{/if}

<nav class="pager" aria-label="分页">
  {#if page > 1}
    <a href={feedPageHref(page - 1)}><ReadingIcon name="arrow-left" />上一页</a>
  {:else}
    <span></span>
  {/if}

  <span>第 {page} / {totalPages} 页（共 {total} 条）</span>

  {#if page < totalPages}
    <a href={feedPageHref(page + 1)}>下一页<ReadingIcon name="arrow-right" /></a>
  {:else}
    <span></span>
  {/if}
</nav>
