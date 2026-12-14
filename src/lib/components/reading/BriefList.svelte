<!--
	BriefList：最新短评简报。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：1469 条短评曾把长文埋没，头版必须
	   「长文优先、短评简报化」——每条只给日期 + 标题 + 一句摘要。
	2. 点线分隔 + 小字日期，密度高但不喧宾夺主。
-->
<script lang="ts">
  import { articleHref, clip, formatShortDate } from "./shared";

  export interface BriefItem {
    collection: "articles" | "events" | string;
    stem: string;
    title: string;
    date: string;
    excerpt?: string;
  }

  let {
    items,
    limit = 12,
  }: { items: BriefItem[]; limit?: number } = $props();

  const visible = $derived(items.slice(0, limit));
</script>

<ul class="brief-list">
  {#each visible as item (item.collection + item.stem)}
    <li class="brief-item">
      <span class="brief-day"><time datetime={item.date}>{formatShortDate(item.date)}</time></span>
      <h3><a href={articleHref(item.collection, item.stem)} data-reading-title>{item.title}</a></h3>
      {#if item.excerpt}
        <p class="brief-body">{clip(item.excerpt, 90)}</p>
      {/if}
    </li>
  {/each}
</ul>
