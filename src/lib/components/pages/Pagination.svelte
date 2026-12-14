<!--
  Pagination：静态分页导航。上一页/下一页都是真实 URL（no-JS 可用）。
-->
<script lang="ts">
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";

  let {
    page,
    totalPages,
    total,
    prevHref,
    nextHref,
  }: {
    page: number;
    totalPages: number;
    total: number;
    prevHref: string | null;
    nextHref: string | null;
  } = $props();
</script>

<nav class="pagination" aria-label="分页">
  {#if prevHref}
    <a class="pagination-prev" href={prevHref}><ReadingIcon name="arrow-left" />上一页</a>
  {:else}
    <span class="pagination-prev" aria-hidden="true"></span>
  {/if}

  <span class="pagination-status">第 {page} / {totalPages} 页 · 共 {total} 条</span>

  {#if nextHref}
    <a class="pagination-next" href={nextHref}>下一页<ReadingIcon name="arrow-right" /></a>
  {:else}
    <span class="pagination-next" aria-hidden="true"></span>
  {/if}
</nav>
