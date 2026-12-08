<!--
	ArticleHeader：文章头部（分类 / 作者 / 日期 / 标题 / 导语 / 标签）。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：报纸文章页的「题头区」——kicker 行
	   + 大标题 + 4px 竖线导语 + 方角标签。
	2. 页面唯一 h1 在这里（正文 h1 已由 render.ts 降级为 h2）。
	3. 互链（编辑器 / raw markdown）保留：编辑器入口不再进公共导航，
	   但文章页仍给「在编辑器打开」的直达链接（不影响阅读主导航）。
-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
  import { formatDate, kindLabel, tagHref } from "./shared";
  import { truncate } from "$lib/content-pipeline/excerpt";

  let {
    collection,
    stem,
    title,
    date,
    updated = null,
    tags = [],
    preview = null,
    description = "",
  }: {
    collection: "articles" | "events" | string;
    stem: string;
    title: string;
    date: string;
    updated?: string | null;
    tags?: string[];
    preview?: string | null;
    description?: string;
  } = $props();

  const section = $derived(kindLabel(collection));
  const editorHref = $derived(
    `/app/github-editor/repo/gaubee/gaubee.com?file=${encodeURIComponent(`src/content/${collection}/${stem}.md`)}`,
  );
  const rawHref = $derived(`/pages/raw/${collection}/${stem}.md`);
  // 复核收尾：preview 也可能写超长，统一走 truncate（与 meta description 同口径）
  const dek = $derived(preview ? truncate(preview, 160) : "");
</script>

<header class="article-head">
  <!--
    视觉复核 P2-5：分隔点曾是独立 flex 子项，320/390 换行时会出现
    行首/行尾孤立的「·」。改为每个 kicker 项自带尾部标记（separator 类），
    并用 CSS `white-space: nowrap` 让「内容 + 分隔点」始终同一行。
  -->
  <nav aria-label="面包屑" class="article-kicker">
    <span class="kicker-item"><a href="/">头版</a><span aria-hidden="true" class="sep">/</span></span>
    <span class="kicker-item"><a href="/pages">{section}</a><span aria-hidden="true" class="sep">·</span></span>
    <span class="kicker-item"><a href={SITE.author.url} rel="author">{SITE.author.name}</a><span aria-hidden="true" class="sep">·</span></span>
    <span class="kicker-item"><time datetime={date}>{formatDate(date)}</time>{#if updated && updated !== date}<span aria-hidden="true" class="sep">·</span>{/if}</span>
    {#if updated && updated !== date}
      <span class="kicker-item">更新于 <time datetime={updated}>{formatDate(updated)}</time></span>
    {/if}
  </nav>

  <h1>{title}</h1>

  {#if dek}
    <p class="article-dek">{dek}</p>
  {:else if description}
    <p class="article-dek">{description}</p>
  {/if}

  {#if tags.length > 0}
    <div class="article-tags">
      {#each tags as tag}
        <a href={tagHref(tag)}>{tag}</a>
      {/each}
    </div>
  {/if}

  <!-- 互链：原始 Markdown（机器可读）+ 编辑器直达（工具已迁出公共导航） -->
  <div class="article-kicker" style="margin-top:14px">
    <a href={rawHref}>查看原始 Markdown</a>
    <span aria-hidden="true">·</span>
    <a href={editorHref}>在编辑器打开</a>
  </div>
</header>
