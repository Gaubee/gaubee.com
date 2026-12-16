<!--
  EventStream：按自然日分组的事件日期流（首页主体）。

  日期来自纯函数的 YYYY-MM-DD key，不使用本地时区 getter；因此构建机在任意
  时区生成的 day-group 与 day-heading 都一致。
-->
<script lang="ts">
  import type { DayGroup, IndexEntry } from "$lib/reading";
  import { formatDateKey, weekdayLabel } from "$lib/reading";
  import EventEntry from "./EventEntry.svelte";

  let {
    groups,
    showDates = false,
  }: {
    groups: DayGroup<IndexEntry>[];
    /** 日期流由 day-heading 承担日期，条目内默认不再重复。 */
    showDates?: boolean;
  } = $props();
</script>

{#each groups as group (group.date)}
  <section class="day-group" id={`date-${group.date}`} data-date={group.date}>
    <h2 class="day-heading">
      <time datetime={group.date}>{formatDateKey(group.date)}</time>
      <span class="day-weekday">{weekdayLabel(group.date)}</span>
      <span class="day-count">{group.entries.length} 条</span>
    </h2>
    <ul class="event-list">
      {#each group.entries as entry (entry.collection + entry.stem)}
        <EventEntry {entry} showDate={showDates} titleLevel={3} />
      {/each}
    </ul>
  </section>
{/each}
