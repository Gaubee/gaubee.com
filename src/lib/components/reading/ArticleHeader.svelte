<!--
  ArticleHeader：文章详情页题头（2026-12-14 改版）。

  正交意图：
  1. 去掉重复刊头：页面顶部已有站点页头，文章内不再出现报名 / 版次 /
     SECTION / 英文栏目名；只保留「首页 / 事件或文章」的轻面包屑。
  2. 大标题 + 可选导语 + 一行 byline（作者 · 日期 · 时长 · 字数 · 更新）
     + 标签与原始 Markdown 入口。标题在桌面可跨到侧栏上方，移动端自动缩小。
  3. 页面唯一 h1 在这里（正文 h1 已由 render.ts 降级为 h2）。
  4. 编辑器入口已移除；原始 Markdown 作为机器可读入口保留。
-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
  import {
    collectionHref,
    formatCount,
    formatDate,
    isSameDay,
    kindLabel,
    tagHref,
  } from "./shared";
  import { truncate } from "$lib/content-pipeline/excerpt";
  import type { ReadingStats } from "$lib/content-pipeline/reading-stats";
  import ReadingIcon from "./ReadingIcon.svelte";

  let {
    collection,
    stem,
    title,
    date,
    updated = null,
    tags = [],
    preview = null,
    stats,
  }: {
    collection: "articles" | "events" | string;
    stem: string;
    title: string;
    date: string;
    updated?: string | null;
    tags?: string[];
    preview?: string | null;
    stats: ReadingStats;
  } = $props();

  const kind = $derived(kindLabel(collection));
  const kindHref = $derived(collectionHref(collection));
  const rawHref = $derived(`/pages/raw/${collection}/${stem}.md`);
  // preview 可能写超长，统一走 truncate（与 meta description 同口径）
  const dek = $derived(preview ? truncate(preview, 160) : "");
  // 按日历日去重：同一天的不同时刻不算「更新」
  const hasUpdate = $derived(!!updated && !isSameDay(updated, date));
</script>

<header class="article-head">
  <nav class="article-eyebrow" aria-label="面包屑">
    <a href="/">首页</a>
    <ReadingIcon name="chevron-right" />
    <a href={kindHref}>{kind}</a>
  </nav>

  <h1 data-reading-title>{title}</h1>

  <!--
    导语只在 frontmatter 写了 preview 时显示：无 preview 时回退到正文摘要
    会与正文首段逐字重复，宁可没有导语也不复读。
  -->
  {#if dek}
    <p class="article-dek">{dek}</p>
  {/if}

  <div class="article-byline">
    <span class="byline-item byline-author">
      <a href={SITE.author.url} rel="author">{SITE.author.name}</a>
    </span>
    <span class="byline-sep" aria-hidden="true">·</span>
    <span class="byline-item"><time datetime={date}>{formatDate(date)}</time></span>
    <span class="byline-sep" aria-hidden="true">·</span>
    <span class="byline-item">约 {stats.minutes} 分钟</span>
    <span class="byline-sep" aria-hidden="true">·</span>
    <span class="byline-item">{formatCount(stats.chars)} 字</span>
    {#if hasUpdate}
      <span class="byline-sep" aria-hidden="true">·</span>
      <span class="byline-item">更新于 {formatDate(updated!)}</span>
    {/if}
  </div>

  <div class="article-footline">
    {#if tags.length > 0}
      <div class="article-tags">
        {#each tags as tag}
          <a class="tag-chip" href={tagHref(tag)}>{tag}</a>
        {/each}
      </div>
    {:else}
      <span></span>
    {/if}
    <a class="article-raw" href={rawHref}>原始 Markdown</a>
  </div>
</header>
