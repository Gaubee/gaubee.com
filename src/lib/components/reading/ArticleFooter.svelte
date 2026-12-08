<!--
	ArticleFooter：文章尾（全文完 / 版权行 / 上一篇·下一篇 / 延伸阅读）。

	正交意图（Owner PR #12：页面要有「版面感」的收尾）：
	1. `— 全文完 —` 是报纸文章的收束符，给读者明确的「读完了」信号。
	2. 版权/版次行（GAUBEE 日报 · 第 01 版 · 日期 + 备案）紧跟其后，像报纸
	   页脚的出版信息。
	3. 上一篇/下一篇保留双栏卡片（44px 热区）。
	4. 相关阅读改成「延伸阅读」双栏列表，密度更像报纸的荐读栏。
-->
<script lang="ts">
  import { articleHref, editionOf, formatDate, kindLabel } from "./shared";
  import { SITE } from "$lib/site/site";

  export interface PostRef {
    collection: "articles" | "events" | string;
    stem: string;
    title: string;
  }

  let {
    collection,
    date,
    prev = null,
    next = null,
    related = [],
  }: {
    collection: "articles" | "events" | string;
    date: string;
    prev?: PostRef | null;
    next?: PostRef | null;
    related?: PostRef[];
  } = $props();

  const edition = $derived(editionOf(collection));
</script>

<footer class="article-end">
  <p class="end-mark">— 全文完 —</p>
  <p class="end-colophon">
    <span>{SITE.name} 日报 · 第 {edition.no} 版</span>
    <span aria-hidden="true" class="sep">·</span>
    <span>{formatDate(date)}</span>
    <span aria-hidden="true" class="sep">·</span>
    <span>© {new Date(date).getFullYear()} {SITE.author.name}</span>
  </p>

  {#if prev || next}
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
  {/if}

  {#if related.length > 0}
    <section class="related" aria-label="延伸阅读">
      <h2>延伸阅读</h2>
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
</footer>
