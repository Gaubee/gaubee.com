<script lang="ts">
  import { SITE } from "$lib/site/site";
  import { articleHref, formatMonth, kindLabel } from "$lib/components/reading/shared";

  let { data } = $props();
  const posts = $derived(data.posts);

  // 按年月分组（倒序，archive 数据已是日期降序）
  const grouped = $derived.by(() => {
    const map = new Map<string, typeof posts>();
    for (const post of posts) {
      const key = formatMonth(post.date);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(post);
    }
    return [...map.entries()];
  });
</script>

<svelte:head>
  <title>归档 · Gaubee</title>
  <link rel="canonical" href={`${SITE.origin}/pages/archive`} />
  <meta name="description" content="按时间归档的所有文章与短评。" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="归档 · Gaubee" />
  <meta property="og:description" content="按时间归档的所有文章与短评。" />
  <meta property="og:url" content={`${SITE.origin}/pages/archive`} />
</svelte:head>

<h1 class="visually-hidden">归档</h1>

<section class="front-kicker">
  <span>归档 · 共 {posts.length} 条</span>
  <a href="/">← 返回头版</a>
</section>

{#each grouped as [month, items] (month)}
  <section class="archive-month">
    <h2>{month}</h2>
    <ul class="archive-list">
      {#each items as post (post.collection + post.stem)}
        <li>
          <span class="archive-day">{new Date(post.date).getDate()}</span>
          <a href={articleHref(post.collection, post.stem)}>{post.title}</a>
          <span class="archive-kind">{kindLabel(post.collection)}</span>
        </li>
      {/each}
    </ul>
  </section>
{/each}
