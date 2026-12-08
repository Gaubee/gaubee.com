<!--
	头版（根路径 `/`）：报纸式静态首页。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：解决「长文被 1469 条短评埋没」——
	   头条长文、二三条、最新短评简报、侧栏（近期文章/标签/归档）。
	2. 静态头版：prerender + ssr，无 hydration（csr=false）。
	3. canonical 仍指向 /pages（全部内容时间流），头版是新的展示面，
	   不改任何文章 URL。

	版式：
	  刊头（(reader)/+layout.svelte）
	  ├─ 头条 kicker + 头条长文（大标题 + 导语 + 阅读全文）
	  ├─ 二三条（2 栏卡片）
	  └─ 主栏（短评简报） + 侧栏（近期文章 / 标签 / 归档）
-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
  import { articleHref, clip, formatDate, formatShortDate, kindLabel, tagHref } from "$lib/components/reading/shared";

  let { data } = $props();

  const front = $derived(data);
  // 头版自 canonical：它与 /pages（全部内容时间流）是两个不同的页面，
  // 不互为副本。既有文章/列表页的 canonical 一个都没改。
  const canonical = `${SITE.origin}/`;
</script>

<svelte:head>
  <title>{SITE.title}</title>
  <meta name="description" content={SITE.description} />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content={SITE.title} />
  <meta property="og:description" content={SITE.description} />
  <meta property="og:url" content={canonical} />
</svelte:head>

<h1 class="visually-hidden">头版 · 文章与短评</h1>

<section class="front-kicker">
  <span>头版 · {front.updated}</span>
  <a href="/pages">{front.articleCount} 篇文章 · {front.eventCount} 条短评 →</a>
</section>

{#if front.lead}
  <article class="lead-story">
    <div class="story-meta">
      <span class="story-kind">{kindLabel(front.lead.collection)}</span>
      <time datetime={front.lead.date}>{formatDate(front.lead.date)}</time>
      {#if front.lead.tags.length > 0}
        <!--
          视觉复核 P2-5：分隔点曾是独立 flex 项，320 下会单独掉到行尾。
          把它与 tags 绑成不可拆组（见 .meta-with-sep），整组换行。
        -->
        <span class="meta-with-sep">
          <span aria-hidden="true" class="meta-sep">·</span>
          <span>{front.lead.tags.slice(0, 4).join(" / ")}</span>
        </span>
      {/if}
    </div>
    <h2><a href={articleHref(front.lead.collection, front.lead.stem)}>{front.lead.title}</a></h2>
    {#if front.lead.excerpt}
      <p class="story-standfirst">{clip(front.lead.excerpt, 240)}</p>
    {/if}
    <p class="story-more">
      <a href={articleHref(front.lead.collection, front.lead.stem)}>阅读全文 →</a>
    </p>
  </article>
{/if}

{#if front.secondaries.length > 0}
  <div class="second-row">
    {#each front.secondaries as post (post.collection + post.stem)}
      <article class="story-card">
        <div class="story-meta">
          <span class="story-kind">{kindLabel(post.collection)}</span>
          <time datetime={post.date}>{formatDate(post.date)}</time>
        </div>
        <h3><a href={articleHref(post.collection, post.stem)}>{post.title}</a></h3>
        {#if post.excerpt}
          <p>{clip(post.excerpt, 110)}</p>
        {/if}
      </article>
    {/each}
  </div>
{/if}

<div class="front-cols">
  <!-- 主栏：最新短评简报 -->
  <div class="front-main">
    <h2 class="section-head">
      <span>最新短评</span>
      <a href="/pages">全部 {front.eventCount} 条 →</a>
    </h2>
    <ul class="brief-list">
      {#each front.briefs as brief (brief.collection + brief.stem)}
        <li class="brief-item">
          <span class="brief-day"><time datetime={brief.date}>{formatShortDate(brief.date)}</time></span>
          <h3><a href={articleHref(brief.collection, brief.stem)}>{brief.title}</a></h3>
          {#if brief.excerpt}
            <p class="brief-body">{clip(brief.excerpt, 88)}</p>
          {/if}
        </li>
      {/each}
    </ul>
  </div>

  <!-- 侧栏：近期文章 / 标签 / 归档 -->
  <aside class="front-side">
    <h2 class="section-head">
      <span>近期文章</span>
      <a href="/pages">全部文章 →</a>
    </h2>
    <ul class="side-list">
      {#each front.recent as post (post.collection + post.stem)}
        <li>
          <a href={articleHref(post.collection, post.stem)}>{post.title}</a>
          <span class="side-meta">{formatShortDate(post.date)} · {kindLabel(post.collection)}</span>
        </li>
      {/each}
    </ul>

    {#if front.tags.length > 0}
      <h2 class="section-head">
        <span>标签</span>
        <a href="/pages/tags">全部标签 →</a>
      </h2>
      <div class="tag-cloud">
        {#each front.tags as tag (tag.name)}
          <a href={tagHref(tag.name)}>{tag.name} <span class="side-meta">{tag.count}</span></a>
        {/each}
      </div>
    {/if}

    {#if front.archives.length > 0}
      <h2 class="section-head">
        <span>归档</span>
        <a href="/pages/archive">完整归档 →</a>
      </h2>
      <ul class="side-list">
        {#each front.archives as archive (archive.year + "-" + archive.month)}
          <li>
            <a href="/pages/archive">{archive.label}</a>
            <span class="side-meta">{archive.count} 条</span>
          </li>
        {/each}
      </ul>
    {/if}
  </aside>
</div>
