<script lang="ts">
  import { SITE } from "$lib/site/site";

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

<div class="mx-auto max-w-3xl px-4 py-8">
  <h1 class="mb-2 text-2xl font-bold">标签</h1>
  <p class="text-muted-foreground mb-6 text-sm">共 {tags.length} 个标签，按内容数量排序。</p>

  <div class="flex flex-wrap gap-2">
    {#each tags as tag (tag.name)}
      <a
        href={`/pages/tags/${encodeURIComponent(tag.name)}`}
        class="border-border hover:bg-accent inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors"
      >
        <span>{tag.name}</span>
        <span class="text-muted-foreground text-xs">{tag.count}</span>
      </a>
    {/each}
  </div>
</div>
