<!--
  SourcePill：事件来源 / 文章分类胶囊。

  首页、/events 来源过滤、/articles 与侧栏长文精选共用。`data-source` 是稳定的
  样式/测试钩子（all / article / x-daily / github-daily / weekly / monthly /
  x-archive / note）。
-->
<script lang="ts">
  import { eventKindLabel, type EntryKind } from "$lib/reading";

  let {
    kind,
    label,
    href,
  }: {
    kind: EntryKind;
    label?: string;
    href?: string;
  } = $props();

  const source = $derived(kind === "article" ? "article" : kind);
  const text = $derived(label ?? eventKindLabel(kind));
</script>

{#if href}
  <a class="source-pill" data-source={source} href={href}>{text}</a>
{:else}
  <span class="source-pill" data-source={source}>{text}</span>
{/if}
