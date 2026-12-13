<!--
	ArticleHeader：文章详情页的「报纸版面头」。

	正交意图（Owner PR #12 反馈：详情页要按报纸风格重做，大胆点）：
	1. 报头横条（.article-flag）——「GAUBEE 日报 · 第 01 版 + 日期」，上下实黑线，
	   给读者「翻到某一版」的直觉。
	2. section 眉标（.article-eyebrow）——面包屑 + 栏目名 + 英文栏目名（ESSAY /
	   DISPATCH），小字号大字距，像报纸的栏目标签。
	3. 大标题 + 4px 竖线导语；标题可跨到目录列（.article-head 与 .article-cols
	   同宽），正文仍保持 640px 量度。
	4. byline 信息条：文 / 作者 · 日期 · 约 N 分钟 · N 字 · 标签 —— 一行读完
	   「谁写的、什么时候、值不值得现在读」。
	5. 页面唯一 h1 在这里（正文 h1 已由 render.ts 降级为 h2）。
	6. 互链（编辑器 / raw markdown）保留，但降为页边小字，不抢阅读动线。
-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
  import { editionOf, formatCount, formatDate, isSameDay, kindLabel, tagHref } from "./shared";
  import { truncate } from "$lib/content-pipeline/excerpt";
  import type { ReadingStats } from "$lib/content-pipeline/reading-stats";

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

  const section = $derived(kindLabel(collection));
  const edition = $derived(editionOf(collection));
  const editorHref = $derived(
    `/app/github-editor/repo/gaubee/gaubee.com?file=${encodeURIComponent(`src/content/${collection}/${stem}.md`)}`,
  );
  const rawHref = $derived(`/pages/raw/${collection}/${stem}.md`);
  // 复核收尾：preview 也可能写超长，统一走 truncate（与 meta description 同口径）
  const dek = $derived(preview ? truncate(preview, 160) : "");
  // 按日历日去重：同一天的不同时刻不算「更新」（视觉复核 P2）
  const hasUpdate = $derived(!!updated && !isSameDay(updated, date));
</script>

<header class="article-head">
  <!-- 报头：版次 + 日期。双线由 CSS 的 border-block 提供 -->
  <div class="article-flag">
    <span class="article-flag-brand">{SITE.name ?? "Gaubee"} 日报</span>
    <span class="article-flag-dot" aria-hidden="true">·</span>
    <span class="article-flag-edition">第 {edition.no} 版</span>
    <time class="article-flag-date" datetime={date}>{formatDate(date)}</time>
  </div>

  <!--
    section 眉标兼面包屑：头版 / 第 01 版 · 文章 · ESSAY。
    每一项自带分隔符并 nowrap，换行时不会在行尾留下孤立的「·」。
  -->
  <nav class="article-eyebrow" aria-label="面包屑">
    <span class="eyebrow-item"><a href="/">头版</a><span aria-hidden="true" class="sep">/</span></span>
    <span class="eyebrow-item"><span class="eyebrow-sec">SECTION {edition.no}</span><span aria-hidden="true" class="sep">·</span></span>
    <span class="eyebrow-item"><a href="/pages">{section}</a><span aria-hidden="true" class="sep">·</span></span>
    <span class="eyebrow-item"><span class="eyebrow-en">{edition.en}</span></span>
  </nav>

  <h1>{title}</h1>

  <!--
    导语（视觉复核 P1-1）：只有 frontmatter 写了 `preview` 才显示。
    此前无 preview 时会回退到正文摘要（description），而摘要本身就是正文开头
    —— 52/63 篇文章的导语与正文首段逐字重复，同一屏里读两遍。
    宁可没有导语，也不复读正文。
  -->
  {#if dek}
    <p class="article-dek">{dek}</p>
  {/if}

  <div class="article-byline">
    <span class="byline-item byline-author">
      <span class="byline-label">文</span>
      <a href={SITE.author.url} rel="author">{SITE.author.name}</a>
    </span>
    <span class="byline-item"><time datetime={date}>{formatDate(date)}</time></span>
    <span class="byline-item">约 {stats.minutes} 分钟</span>
    <span class="byline-item">{formatCount(stats.chars)} 字</span>
    {#if hasUpdate}
      <span class="byline-item">更新于 {formatDate(updated!)}</span>
    {/if}
    {#if tags.length > 0}
      <span class="byline-tags">
        {#each tags as tag}
          <!--
            视觉复核 P1-3：视觉 chip（.tag-chip）与 44px 触控热区（.tag-hit）分层。
            热区是真实元素而不是 ::after —— 可被 E2E 量到 44px，也不会像
            「min-height + 负 margin」那样把 chip 的边框撑破版式。
          -->
          <a class="tag-link" href={tagHref(tag)}>
            <span class="tag-hit" aria-hidden="true"></span>
            <span class="tag-chip">{tag}</span>
          </a>
        {/each}
      </span>
    {/if}
  </div>

  <!--
    互链：原始 Markdown（机器可读）+ 编辑器直达（工具已迁出公共导航）。
    视觉复核 P1-4：下划线用 text-decoration 贴文字；44px 热区是独立的
    透明层 .link-hit（真实元素，可被 E2E 量到），不再是随 padding 漂移的边框。
  -->
  <div class="article-links">
    <a class="link-item" href={rawHref}>
      <span class="link-hit" aria-hidden="true"></span>
      <span class="link-text">查看原始 Markdown</span>
    </a>
    <span aria-hidden="true" class="sep">·</span>
    <a class="link-item" href={editorHref}>
      <span class="link-hit" aria-hidden="true"></span>
      <span class="link-text">在编辑器打开</span>
    </a>
  </div>
</header>
