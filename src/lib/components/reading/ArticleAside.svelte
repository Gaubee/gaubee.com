<!--
  ArticleAside：文章页右栏（宽屏 sticky；≤1024px 整栏隐藏，目录改由正文上方的
  <details> 折叠块承担）。

  正交意图（2026-12-14 改版）：
  1. 只保留「目录 + 主题标签」：统计与前后篇已在题头 / 尾注，不在侧栏重复。
  2. 目录 ≥3 节才显示（Toc 组件内判定），保持 data-article-toc 钩子。
  3. 纯静态 HTML，无 JS 也能完整显示。
-->
<script lang="ts">
  import { tagHref } from "./shared";
  import Toc from "./Toc.svelte";
  import type { TocHeading } from "./Toc.svelte";

  let {
    headings,
    tags = [],
  }: {
    headings: TocHeading[];
    tags?: string[];
  } = $props();
</script>

<aside class="article-aside" aria-label="文章信息">
  <Toc {headings} variant="side" />

  {#if tags.length > 0}
    <section class="aside-block">
      <h2 class="aside-title">主题</h2>
      <div class="aside-tag-list">
        {#each tags as tag}
          <a href={tagHref(tag)}>{tag}</a>
        {/each}
      </div>
    </section>
  {/if}
</aside>
