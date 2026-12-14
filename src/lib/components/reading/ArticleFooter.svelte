<!--
  ArticleFooter：文章尾注（2026-12-14 改版）。

  正交意图：
  1. 去掉「全文完」与版权/版次行：阅读终点不再用报纸收束符，页面直接进入
     同系列导航与延伸阅读。
  2. 同系列更早 / 更新：prev/next 由构建期在同集合内按日期排序得到。
     文章显示「更早文章 / 更新文章」，事件显示「更早事件 / 更新事件」。
  3. 延伸阅读保留双栏（窄屏单栏）。
-->
<script lang="ts">
  import { adjacentLabel, articleHref, kindLabel } from "./shared";
  import ReadingIcon from "./ReadingIcon.svelte";

  export interface PostRef {
    collection: "articles" | "events" | string;
    stem: string;
    title: string;
  }

  let {
    collection,
    prev = null,
    next = null,
    related = [],
  }: {
    collection: "articles" | "events" | string;
    prev?: PostRef | null;
    next?: PostRef | null;
    related?: PostRef[];
  } = $props();

  const kind = $derived(kindLabel(collection));
  const prevLabel = $derived(adjacentLabel(collection, "prev"));
  const nextLabel = $derived(adjacentLabel(collection, "next"));
</script>

<footer class="article-end">
  {#if prev || next}
    <nav class="post-nav" aria-label={`同系列${kind}`}>
      <p class="post-nav-kicker">同系列 · {kind}</p>
      <div class="post-nav-grid">
        {#if prev}
          <a class="post-nav-card post-nav-prev" href={articleHref(prev.collection, prev.stem)}>
            <span class="post-nav-label"><ReadingIcon name="arrow-left" />{prevLabel}</span>
            <span class="post-nav-title">{prev.title}</span>
          </a>
        {/if}
        {#if next}
          <a class="post-nav-card post-nav-next" href={articleHref(next.collection, next.stem)}>
            <span class="post-nav-label">{nextLabel}<ReadingIcon name="arrow-right" /></span>
            <span class="post-nav-title">{next.title}</span>
          </a>
        {/if}
      </div>
    </nav>
  {/if}

  {#if related.length > 0}
    <section class="related" aria-label="延伸阅读">
      <h2>延伸阅读</h2>
      <ul>
        {#each related as item (item.collection + item.stem)}
          <li>
            <a href={articleHref(item.collection, item.stem)}>{item.title}</a>
            <span class="side-meta">{kindLabel(item.collection)}</span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</footer>
