<!--
	ArticleAside：文章页右栏（宽屏 sticky，≤960px 整栏隐藏，目录改由正文上方的
	`<details>` 折叠块承担）。

	正交意图（Owner PR #12：详情页按报纸重做，侧栏要有「本期目录」+ 版面信息）：
	1. 「本期目录」：编号与正文 h2 的 CSS counter 同源（server 端算好 num），
	   `data-article-toc` 供 reading.js 做滚动高亮（aria-current）。
	2. 本文信息：字数 / 阅读时长 / 更新日期 —— 报纸的「版面信息栏」。
	3. 标签与前后篇：阅读完就地可继续，不必回到底部。
	4. 纯静态 HTML，无 JS 也能完整显示。
-->
<script lang="ts">
  import { articleHref, formatCount, formatDate, isSameDay, tagHref } from "./shared";
  import type { ReadingStats } from "$lib/content-pipeline/reading-stats";
  import type { TocHeading } from "./Toc.svelte";

  export interface AsidePostRef {
    collection: "articles" | "events" | string;
    stem: string;
    title: string;
  }

  let {
    headings,
    stats,
    date,
    updated = null,
    tags = [],
    prev = null,
    next = null,
  }: {
    headings: TocHeading[];
    stats: ReadingStats;
    date: string;
    updated?: string | null;
    tags?: string[];
    prev?: AsidePostRef | null;
    next?: AsidePostRef | null;
  } = $props();

  // 与题头 byline 同口径（视觉复核 P2）：同一天的不同时刻不算更新，
  // 避免侧栏「更新」与题头「更新于」两处都冒出只差几小时的冗余日期。
  const effectiveUpdated = $derived(updated && !isSameDay(updated, date) ? updated : date);
</script>

<aside class="article-aside" aria-label="文章信息">
  {#if headings.length > 0}
    <nav class="toc" data-article-toc aria-label="本期目录">
      <p class="toc-title">本期目录</p>
      <ol>
        {#each headings as heading (heading.id)}
          <li data-level={heading.level}>
            <a href={`#${heading.id}`}>
              <span class="toc-num" aria-hidden="true">{heading.num}</span>
              <span class="toc-text">{heading.text}</span>
            </a>
          </li>
        {/each}
      </ol>
    </nav>
  {/if}

  <section class="aside-block">
    <h2 class="aside-title">本文信息</h2>
    <dl class="aside-meta">
      <div>
        <dt>字数</dt>
        <dd>{formatCount(stats.chars)}</dd>
      </div>
      <div>
        <dt>阅读</dt>
        <dd>约 {stats.minutes} 分钟</dd>
      </div>
      <div>
        <dt>更新</dt>
        <dd>{formatDate(effectiveUpdated)}</dd>
      </div>
    </dl>
  </section>

  {#if tags.length > 0}
    <section class="aside-block">
      <h2 class="aside-title">标签</h2>
      <div class="aside-tag-list">
        {#each tags as tag}
          <a href={tagHref(tag)}>{tag}</a>
        {/each}
      </div>
    </section>
  {/if}

  {#if prev || next}
    <nav class="aside-block aside-nav" aria-label="相邻文章">
      <h2 class="aside-title">前后篇</h2>
      {#if prev}
        <a href={articleHref(prev.collection, prev.stem)}>
          <span class="aside-nav-label">← 上一篇</span>
          <span class="aside-nav-title">{prev.title}</span>
        </a>
      {/if}
      {#if next}
        <a href={articleHref(next.collection, next.stem)}>
          <span class="aside-nav-label">下一篇 →</span>
          <span class="aside-nav-title">{next.title}</span>
        </a>
      {/if}
    </nav>
  {/if}
</aside>
