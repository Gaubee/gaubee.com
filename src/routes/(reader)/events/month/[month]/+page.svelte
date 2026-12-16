<!--
  事件月刊 `/events/month/YYYY-MM`（构建期 SSG，无 hydration 依赖）。

  正交意图：
  1. 单页一个 `.read-body` 包整月全部事件；每章以 direct child `<h2 id="event-<stem>"
     data-event-id="<event canonical href>">` 开始，正文块保持 `.read-body` 直接子节点，
     复用文章页的直系排版规则，不额外写全局 CSS。
  2. 目录是真实静态锚点（桌面侧栏 + 窄屏折叠），reading.js 可做滚动高亮。
  3. 最新月只显示「截至实际内容日 / 本月仍在更新」，历史月显示实际首末事件日。
  4. canonical 指向月刊自身；每章保留事件原文 canonical 链接。
-->
<script lang="ts">
  import { dev } from "$app/environment";

  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";
  import { formatDateKey } from "$lib/reading";
  import { SITE } from "$lib/site/site";

  // X 归档事件正文的自有样式（.x-arch-* 命名空间）；阅读层只渲染它，不重写。
  import "$lib/styles/x-archive.css";

  let { data } = $props();

  const issue = $derived(data.issue);
  const chapters = $derived(data.chapters);
  const canonical = $derived(`${SITE.origin}${data.canonicalPath}`);
  const headTitle = $derived(`${issue.title} · 事件月刊 · Gaubee`);
</script>

{#snippet tocItems()}
  <ol>
    {#each chapters as chapter (chapter.member.anchor)}
      <li data-level="2">
        <a href={`#${chapter.member.anchor}`}>
          <span class="toc-num" aria-hidden="true">{chapter.member.date.slice(5)}</span>
          <span class="toc-text">{chapter.member.title}</span>
        </a>
      </li>
    {/each}
  </ol>
{/snippet}

<svelte:head>
  <title>{headTitle}</title>
  <meta name="description" content={data.description} />
  <link rel="canonical" href={canonical} />
  <link
    rel="alternate"
    type="application/json"
    href="/reader/catalog.json"
    title="空间档案目录"
  />
  <meta property="og:type" content="website" />
  <meta property="og:title" content={headTitle} />
  <meta property="og:description" content={data.description} />
  <meta property="og:url" content={canonical} />
  {#if !dev}
    <!-- PhotoSwipe 灯箱样式（由 scripts/build-reader-island.ts 产出） -->
    <link rel="stylesheet" href="/reader/reader-island.css" />
  {/if}
</svelte:head>

<article class="article-page" data-article-page>
  <div class="read-progress" data-read-progress aria-hidden="true"></div>

  <nav class="reading-back" aria-label="返回事件索引">
    <a data-reading-back href="/events"><ReadingIcon name="arrow-left" />返回事件</a>
    <a class="room-enter-3d" data-room-enter-3d href="?view=3d">在 3D 海景书房中阅读</a>
  </nav>

  <header class="article-head">
    <nav class="article-eyebrow" aria-label="面包屑">
      <a href="/">首页</a>
      <ReadingIcon name="chevron-right" />
      <a href="/events">事件</a>
      <ReadingIcon name="chevron-right" />
      <span>月刊</span>
    </nav>

    <h1 data-reading-title>{issue.title} · 事件月刊</h1>
    <p class="article-dek">{data.description}</p>

    <div class="article-byline">
      <span class="byline-item byline-author">
        <a href={SITE.author.url} rel="author">{SITE.author.name}</a>
      </span>
      <span class="byline-sep" aria-hidden="true">·</span>
      <span class="byline-item">{issue.count} 条事件</span>
      <span class="byline-sep" aria-hidden="true">·</span>
      <span class="byline-item">{data.coverageLabel}</span>
      {#if issue.latest && !issue.complete}
        <span class="byline-sep" aria-hidden="true">·</span>
        <span class="byline-item">本月仍在更新</span>
      {/if}
    </div>

    <div class="article-footline">
      <span class="byline-item">事件月刊 · {issue.title}</span>
      <a class="article-raw" href="/events">全部事件</a>
    </div>
  </header>

  <div class="article-cols">
    <div class="article-main">
      <details class="toc-collapsed">
        <summary>本期目录 · {issue.count} 条</summary>
        <div class="toc-inner">
          {@render tocItems()}
        </div>
      </details>

      <div class="read-body" data-syntax-theme="gaubee" data-reader-media>
        {#each chapters as chapter (chapter.member.anchor)}
          <h2 id={chapter.member.anchor} data-event-id={chapter.member.id}>
            {chapter.member.title}
          </h2>
          <p class="event-meta">
            <time datetime={chapter.member.date}>{formatDateKey(chapter.member.date)}</time>
            <a href={chapter.member.id}>阅读原文</a>
          </p>
          {@html chapter.html}
        {/each}
      </div>

      {#if data.newer || data.older}
        <div class="article-end">
          <nav class="post-nav" aria-label="相邻月刊">
            <p class="post-nav-kicker">月刊导航</p>
            <div class="post-nav-grid">
              {#if data.newer}
                <a class="post-nav-card" href={data.newer.href}>
                  <span class="post-nav-label"><ReadingIcon name="arrow-left" />更新一期</span>
                  <span class="post-nav-title">{data.newer.title}</span>
                </a>
              {/if}
              {#if data.older}
                <a class="post-nav-card post-nav-next" href={data.older.href}>
                  <span class="post-nav-label">更早一期<ReadingIcon name="arrow-right" /></span>
                  <span class="post-nav-title">{data.older.title}</span>
                </a>
              {/if}
            </div>
          </nav>
        </div>
      {/if}
    </div>

    <aside class="article-aside">
      <nav class="toc" data-article-toc aria-label="本期目录">
        <p class="toc-title">本期目录</p>
        {@render tocItems()}
      </nav>
      <div class="aside-block">
        <p class="toc-title">月刊</p>
        <p>{issue.count} 条事件 · {data.coverageLabel}</p>
      </div>
    </aside>
  </div>
</article>

{#if !dev}
  <!-- 生产环境不 hydration：加载独立打包的媒体增强岛（含 photoswipe 交互）。 -->
  {@html '<script type="module" src="/reader/reader-island.js"></script>'}
{/if}
