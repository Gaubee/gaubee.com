<!-- 文章年卷 `/articles/year/YYYY`：一年一本，保留每篇文章 canonical 与章节锚点。 -->
<script lang="ts">
  import { dev } from "$app/environment";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";
  import { formatDateKey } from "$lib/reading";
  import { SITE } from "$lib/site/site";
  import "$lib/styles/x-archive.css";

  let { data } = $props();
  const volume = $derived(data.volume);
  const chapters = $derived(data.chapters);
  const canonical = $derived(`${SITE.origin}${data.canonicalPath}`);
  const headTitle = $derived(`${volume.title} · Gaubee`);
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
  <meta property="og:type" content="website" />
  <meta property="og:title" content={headTitle} />
  <meta property="og:description" content={data.description} />
  <meta property="og:url" content={canonical} />
  {#if !dev}
    <link rel="stylesheet" href="/reader/reader-island.css" />
  {/if}
</svelte:head>

<article class="article-page" data-article-page>
  <div class="read-progress" data-read-progress aria-hidden="true"></div>
  <nav class="reading-back" aria-label="返回文章索引">
    <a data-reading-back href="/articles"><ReadingIcon name="arrow-left" />返回文章</a>
    <a class="room-enter-3d" data-room-enter-3d href="?view=3d">在 3D 海景书房中阅读</a>
  </nav>

  <header class="article-head">
    <nav class="article-eyebrow" aria-label="面包屑">
      <a href="/">首页</a>
      <ReadingIcon name="chevron-right" />
      <a href="/articles">文章</a>
      <ReadingIcon name="chevron-right" />
      <span>年卷</span>
    </nav>
    <h1 data-reading-title>{volume.title}</h1>
    <p class="article-dek">{data.description}</p>
    <div class="article-byline">
      <span class="byline-item">一年一本</span>
      <span class="byline-sep" aria-hidden="true">·</span>
      <span class="byline-item">{volume.count} 篇文章</span>
    </div>
  </header>

  <div class="article-cols">
    <div class="article-main">
      <details class="toc-collapsed">
        <summary>年卷目录 · {volume.count} 篇</summary>
        <div class="toc-inner">{@render tocItems()}</div>
      </details>
      <div class="read-body" data-syntax-theme="gaubee" data-reader-media>
        {#each chapters as chapter (chapter.member.anchor)}
          <h2 id={chapter.member.anchor} data-article-id={chapter.member.id}>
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
          <nav class="post-nav" aria-label="相邻年卷">
            <div class="post-nav-grid">
              {#if data.newer}
                <a class="post-nav-card" href={data.newer.href}>
                  <span class="post-nav-label"><ReadingIcon name="arrow-left" />更新一卷</span>
                  <span class="post-nav-title">{data.newer.title}</span>
                </a>
              {/if}
              {#if data.older}
                <a class="post-nav-card post-nav-next" href={data.older.href}>
                  <span class="post-nav-label">更早一卷<ReadingIcon name="arrow-right" /></span>
                  <span class="post-nav-title">{data.older.title}</span>
                </a>
              {/if}
            </div>
          </nav>
        </div>
      {/if}
    </div>
    <aside class="article-aside">
      <nav class="toc" data-article-toc aria-label="年卷目录">
        <p class="toc-title">年卷目录</p>
        {@render tocItems()}
      </nav>
      <div class="aside-block">
        <p class="toc-title">年卷</p>
        <p>{volume.count} 篇文章 · {volume.year}</p>
      </div>
    </aside>
  </div>
</article>

{#if !dev}
  {@html '<script type="module" src="/reader/reader-island.js"></script>'}
{/if}
