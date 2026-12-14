<!--
  归档页（/pages/archive）：按 UTC 年月分组的纯静态全量档案。

  正交意图：
  1. 不劫持旧 URL：不分页、不改 canonical，所有内容仍然只有这一份 SSG HTML。
  2. 导航先于内容：桌面常驻年份/月份 TOC（sticky 外 nav + 内部滚动盒），
     窄屏用原生 <details> 折叠目录；两种形态都是真实锚点，无 JS 可用。
  3. 锚点只由日期数字生成：`#year-2026` / `#month-2026-12` 稳定可分享；
     分组 key 来自 `$lib/reading/archive` 的 UTC 日历日，不随本地时区漂移。
  4. 滚动高亮是渐进增强：`static/reading-archive.js` 只在本页加载，只观察
     月份 h2（约一百多个，不是 1544 条内容），设置 aria-current="location"。
  5. 兼容既有测试与样式钩子：保留 .archive-month / .archive-list /
     .archive-day / .archive-kind，月份标题仍是 .archive-month 内的 h2。
-->
<script lang="ts">
  import { ArrowLeft } from "@lucide/svelte";

  import { SITE } from "$lib/site/site";
  import { articleHref, dayOfMonth, kindLabel } from "$lib/components/reading/shared";

  let { data } = $props();

  const canonical = `${SITE.origin}/pages/archive`;
</script>

<svelte:head>
  <title>归档 · Gaubee</title>
  <link rel="canonical" href={canonical} />
  <meta name="description" content="按时间归档的全部文章与事件，按年份和月份浏览。" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="归档 · Gaubee" />
  <meta property="og:description" content="按时间归档的全部文章与事件，按年份和月份浏览。" />
  <meta property="og:url" content={canonical} />
</svelte:head>

{#snippet archiveToc()}
  <ol class="archive-toc-list">
    {#each data.years as year (year.key)}
      <li class="archive-toc-year">
        <a href={`#${year.id}`}>
          <span>{year.label}</span>
          <span class="archive-toc-count">{year.count} 条</span>
        </a>
        <ol class="archive-toc-months">
          {#each year.months as month (month.key)}
            <li>
              <a href={`#${month.id}`} title={month.fullLabel}>
                <span>{month.label}</span>
                <span class="archive-toc-count">{month.count} 条</span>
              </a>
            </li>
          {/each}
        </ol>
      </li>
    {/each}
  </ol>
{/snippet}

<div class="archive-layout" data-archive-page>
  <nav class="archive-toc" aria-label="归档目录">
    <p class="archive-toc-title">目录</p>
    <div class="archive-toc-scroll">
      {@render archiveToc()}
    </div>
  </nav>

  <div class="archive-content">
    <header class="archive-intro">
      <a class="archive-back" href="/">
        <ArrowLeft size={16} strokeWidth={1.8} aria-hidden="true" focusable="false" />
        返回头版
      </a>
      <h1>归档</h1>
      <p class="archive-summary">
        共 {data.total} 条 · {data.years.length} 年 · {data.monthCount} 月，按发布时间倒序。
      </p>
    </header>

    <details class="archive-mobile-toc">
      <summary>目录 · 共 {data.total} 条</summary>
      <div class="archive-mobile-toc-inner">
        {@render archiveToc()}
      </div>
    </details>

    {#if data.total === 0}
      <p class="archive-empty">暂无内容。</p>
    {:else}
      {#each data.years as year (year.key)}
        <section class="archive-year" aria-labelledby={year.id}>
          <h2 class="archive-year-title" id={year.id}>
            {year.label}
            <span class="archive-year-count">{year.count} 条</span>
          </h2>

          {#each year.months as month (month.key)}
            <section class="archive-month" aria-labelledby={month.id}>
              <h2 class="archive-month-title" id={month.id}>
                {month.label}
                <span class="archive-month-count">{month.count} 条</span>
              </h2>
              <ul class="archive-list">
                {#each month.posts as post (post.collection + post.stem)}
                  <li>
                    <span class="archive-day">{dayOfMonth(post.date)}</span>
                    <a
                      href={articleHref(post.collection, post.stem)}
                      data-reading-title
                    >{post.title}</a>
                    <span class="archive-kind">{kindLabel(post.collection)}</span>
                  </li>
                {/each}
              </ul>
            </section>
          {/each}
        </section>
      {/each}
    {/if}
  </div>
</div>

<!--
  滚动高亮：仅本页加载（头版/文章页不付字节）。无 JS 时所有锚点仍原生跳转；
  reading.js 与全局样式不因本页改动。
-->
{@html '<script src="/reading-archive.js" defer></script>'}
