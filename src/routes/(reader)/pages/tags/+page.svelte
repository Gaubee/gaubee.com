<script lang="ts">
  import { SITE } from "$lib/site/site";
  import { tagHref } from "$lib/components/reading/shared";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";

  let { data } = $props();
  const tags = $derived(data.tags);
</script>

<svelte:head>
  <title>标签 · Gaubee</title>
  <meta name="description" content="Gaubee 阅读站的全部标签，按内容数量排序。" />
  <link rel="canonical" href={`${SITE.origin}/pages/tags`} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="标签 · Gaubee" />
  <meta property="og:description" content="Gaubee 阅读站的全部标签，按内容数量排序。" />
  <meta property="og:url" content={`${SITE.origin}/pages/tags`} />
</svelte:head>

<h1 class="visually-hidden">标签</h1>

<section class="front-kicker">
  <span>标签 · 共 {tags.length} 个</span>
  <a href="/"><ReadingIcon name="arrow-left" />返回头版</a>
</section>

<ul class="tag-index">
  {#each tags as tag (tag.name)}
    <li>
      <a href={tagHref(tag.name)}>{tag.name}</a>
      <span class="tag-count">{tag.count}</span>
    </li>
  {/each}
</ul>
