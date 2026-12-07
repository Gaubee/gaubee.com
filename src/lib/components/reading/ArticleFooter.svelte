<!--
	ArticleFooter：文章尾（上一篇 / 下一篇 / 相关阅读）。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：补上一篇/下一篇/相关阅读。
	2. 数据来自构建期同集合时间序（服务端计算），有数据就显示，缺省不占位。
	3. 相关阅读 = 共享标签最多的其它文章（同集合优先），最多 5 条。
-->
<script lang="ts">
  import { articleHref, kindLabel } from "./shared";

  export interface PostRef {
    collection: "articles" | "events" | string;
    stem: string;
    title: string;
  }

  let {
    prev = null,
    next = null,
    related = [],
  }: {
    prev?: PostRef | null;
    next?: PostRef | null;
    related?: PostRef[];
  } = $props();
</script>

{#if prev || next || related.length > 0}
  <nav class="post-nav" aria-label="相邻文章">
    {#if prev}
      <a href={articleHref(prev.collection, prev.stem)}>
        <span class="post-nav-label">← 上一篇</span>
        {prev.title}
      </a>
    {:else}
      <span></span>
    {/if}
    {#if next}
      <a class="post-nav-next" href={articleHref(next.collection, next.stem)}>
        <span class="post-nav-label">下一篇 →</span>
        {next.title}
      </a>
    {:else}
      <span></span>
    {/if}
  </nav>

  {#if related.length > 0}
    <section class="related" aria-label="相关阅读">
      <h2>相关阅读</h2>
      <ul>
        {#each related as item (item.collection + item.stem)}
          <li>
            <a href={articleHref(item.collection, item.stem)}>{item.title}</a>
            <span class="side-meta">{kindLabel(item.collection)}</span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
{/if}
