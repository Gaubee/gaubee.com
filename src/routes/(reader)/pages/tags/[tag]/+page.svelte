<script lang="ts">
  import { SITE, tagUrl } from "$lib/site/site";
  import { articleHref, formatDate, kindLabel } from "$lib/components/reading/shared";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";

  let { data } = $props();
  const tag = $derived(data.tag);
  const posts = $derived(data.posts);
</script>

<svelte:head>
  <title>标签：{tag} · Gaubee</title>
  <meta name="description" content="标签「{tag}」下的所有文章与短评。" />
  <link rel="canonical" href={tagUrl(tag)} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="标签：{tag} · Gaubee" />
  <meta property="og:description" content="标签「{tag}」下的所有文章与短评。" />
  <meta property="og:url" content={tagUrl(tag)} />
</svelte:head>

<h1 class="visually-hidden">标签：{tag}</h1>

<section class="front-kicker">
  <span>标签：{tag} · {posts.length} 条</span>
  <a href="/pages/tags"><ReadingIcon name="arrow-left" />全部标签</a>
</section>

{#if posts.length === 0}
  <p class="brief-body">没有带此标签的内容。</p>
{:else}
  <ul class="feed-list">
    {#each posts as post (post.collection + post.stem)}
      <li class="feed-item">
        <time class="feed-date" datetime={post.date}>{formatDate(post.date)}</time>
        <div>
          <h2><a href={articleHref(post.collection, post.stem)} data-reading-title>{post.title}</a></h2>
          <p>{kindLabel(post.collection)}</p>
        </div>
      </li>
    {/each}
  </ul>
{/if}
