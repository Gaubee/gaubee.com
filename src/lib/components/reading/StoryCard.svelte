<!--
	StoryCard：二三筒卡片（次要文章）。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：报纸版式的「二三条」——比头条小一档，
	   背纸面深一档（#f1e6c8），1.5px 实黑边框，方角。
	2. 摘要由调用方裁剪（excerpt 已去表格行/译原重复/残留链接）。
-->
<script lang="ts">
  import { articleHref, clip, formatDate, kindLabel } from "./shared";

  let {
    collection,
    stem,
    title,
    date,
    excerpt = "",
    withStandfirst = false,
  }: {
    collection: "articles" | "events" | string;
    stem: string;
    title: string;
    date: string;
    excerpt?: string;
    /** true 时摘要用导语样式渲染（头条用，卡片不用）。 */
    withStandfirst?: boolean;
  } = $props();

  const href = $derived(articleHref(collection, stem));
  const summary = $derived(clip(excerpt, withStandfirst ? 220 : 120));
</script>

<article class="story-card">
  <div class="story-meta">
    <span class="story-kind">{kindLabel(collection)}</span>
    <time datetime={date}>{formatDate(date)}</time>
  </div>
  <h3><a href={href} data-reading-title>{title}</a></h3>
  {#if summary}
    <p>{summary}</p>
  {/if}
</article>
