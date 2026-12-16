<!--
  ArticleShelf：首页低位长文精选。

  事件是首页主体；长文只在侧栏/低位出现，避免再次被短评流埋没的反向问题。
  数据来自构建期稳定排序，不做人工推荐或 AI 导读。
-->
<script lang="ts">
  import { dateKeyOf, formatDateKey, type IndexEntry } from "$lib/reading";
  import { articleHref } from "$lib/components/reading/shared";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";
  import SourcePill from "./SourcePill.svelte";

  let {
    articles,
    limit = 5,
  }: {
    articles: IndexEntry[];
    limit?: number;
  } = $props();

  const items = $derived(articles.slice(0, limit));
</script>

<section class="article-shelf" aria-labelledby="article-shelf-title">
  <h2 class="shelf-heading" id="article-shelf-title">最新文章</h2>
  <ul class="shelf-list">
    {#each items as entry (entry.collection + entry.stem)}
      <li
        class="shelf-entry"
        data-room-item={articleHref(entry.collection, entry.stem)}
        data-room-kind="article"
      >
        <div class="event-meta">
          <SourcePill kind={entry.kind} />
          <time datetime={dateKeyOf(entry.date)}>{formatDateKey(dateKeyOf(entry.date))}</time>
        </div>
        <a class="shelf-title" href={articleHref(entry.collection, entry.stem)} data-reading-title>{entry.title}</a>
        {#if entry.excerpt}
          <p class="shelf-excerpt">{entry.excerpt}</p>
        {/if}
      </li>
    {/each}
  </ul>
  <a class="shelf-more" href="/articles">全部文章<ReadingIcon name="arrow-right" /></a>
</section>
