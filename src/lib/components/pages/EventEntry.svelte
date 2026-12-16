<!--
  EventEntry：日期流 / 索引里的单条事件或文章。

  仅输出新契约 class（event-entry / event-meta / event-title / event-excerpt /
  event-open / source-pill），样式由阅读层 CSS 负责；本组件不依赖 Tailwind。
-->
<script lang="ts">
  import {
    dateKeyOf,
    displayTags,
    formatDateKey,
    type IndexEntry,
  } from "$lib/reading";
  import { articleHref, tagHref } from "$lib/components/reading/shared";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";
  import SourcePill from "./SourcePill.svelte";

  let {
    entry,
    showDate = true,
    titleLevel = 3,
  }: {
    entry: IndexEntry;
    showDate?: boolean;
    titleLevel?: 2 | 3;
  } = $props();

  const href = $derived(articleHref(entry.collection, entry.stem));
  const dateKey = $derived(dateKeyOf(entry.date));
  const tags = $derived(displayTags(entry.tags, 4));
</script>

<li
  class="event-entry"
  data-kind={entry.kind}
  data-reading-entry
>
  <div class="event-meta">
    <SourcePill kind={entry.kind} />
    {#if showDate && dateKey}
      <time datetime={dateKey}>{formatDateKey(dateKey)}</time>
    {/if}
    {#if tags.length > 0}
      <span class="event-tags">
        {#each tags as tag, index (tag)}
          {#if index > 0}<span aria-hidden="true">·</span>{/if}
          <a href={tagHref(tag)}>{tag}</a>
        {/each}
      </span>
    {/if}
  </div>

  <svelte:element this={titleLevel === 2 ? "h2" : "h3"} class="event-title">
    <a href={href} data-reading-title>{entry.title}</a>
  </svelte:element>

  {#if entry.excerpt}
    <p class="event-excerpt">{entry.excerpt}</p>
  {/if}

  <a class="event-open" href={href}>阅读全文<ReadingIcon name="arrow-right" /></a>
</li>
