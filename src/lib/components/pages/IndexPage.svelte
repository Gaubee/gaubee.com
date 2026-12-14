<!--
  IndexPage：/events、/articles 及其分页/来源过滤的共享渲染。

  - 过滤与分页全部是真实静态链接，禁用 JS 后仍可浏览；
  - 文章详情 href 继续走 /pages/article/<collection>/<stem>（canonical 不变）；
  - 只输出阅读层 class，不引入 Tailwind。
-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
  import type { IndexEntry } from "$lib/reading";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";
  import EventEntry from "./EventEntry.svelte";
  import Pagination from "./Pagination.svelte";

  interface IndexFilter {
    label: string;
    href: string;
    active: boolean;
    count: number;
    source: string;
  }

  let {
    title,
    description,
    entries,
    page,
    totalPages,
    total,
    canonicalPath,
    filters = [],
    emptyMessage = "暂无内容。",
  }: {
    title: string;
    description: string;
    entries: IndexEntry[];
    page: number;
    totalPages: number;
    total: number;
    canonicalPath: string;
    filters?: IndexFilter[];
    emptyMessage?: string;
  } = $props();

  const canonical = $derived(`${SITE.origin}${canonicalPath}`);
  const headTitle = $derived(`${title} · Gaubee`);
  const basePath = $derived(
    page <= 1 ? canonicalPath : canonicalPath.replace(/\/page\/\d+$/, ""),
  );
  const prevHref = $derived(
    page <= 1 ? null : page === 2 ? basePath : `${basePath}/page/${page - 1}`,
  );
  const nextHref = $derived(page < totalPages ? `${basePath}/page/${page + 1}` : null);
</script>

<svelte:head>
  <title>{headTitle}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content={headTitle} />
  <meta property="og:description" content={description} />
  <meta property="og:url" content={canonical} />
</svelte:head>

<section class="index-page">
  <header class="index-intro">
    <a class="index-back" href="/"><ReadingIcon name="arrow-left" />返回头版</a>
    <h1>{title}</h1>
    <p>{description}</p>
  </header>

  {#if filters.length > 0}
    <nav class="index-filters" aria-label="来源筛选">
      {#each filters as filter (filter.href)}
        <a
          class="source-pill"
          data-source={filter.source}
          href={filter.href}
          aria-current={filter.active ? "page" : undefined}
        >
          {filter.label}
          <span class="source-count">{filter.count}</span>
        </a>
      {/each}
    </nav>
  {/if}

  {#if entries.length === 0}
    <p class="index-empty">{emptyMessage}</p>
  {:else}
    <ul class="index-list">
      {#each entries as entry (entry.collection + entry.stem)}
        <EventEntry {entry} showDate={true} titleLevel={2} />
      {/each}
    </ul>
  {/if}

  <Pagination {page} {totalPages} {total} {prevHref} {nextHref} />
</section>
