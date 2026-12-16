<script lang="ts">
  import IndexPage from "$lib/components/pages/IndexPage.svelte";

  let { data } = $props();
</script>

<IndexPage
  title={data.title}
  description={data.description}
  entries={data.posts}
  page={data.page}
  totalPages={data.totalPages}
  total={data.total}
  canonicalPath={data.canonicalPath}
  filters={data.filters}
/>

{#if data.monthlyIssues.length > 0}
  <!-- 全量月刊静态索引：不再依赖首页只露出的前 3 期入口。 -->
  <section class="monthly-issue-index" aria-labelledby="monthly-index-title">
    <header class="index-intro">
      <h2 class="index-title" id="monthly-index-title">事件月刊</h2>
      <p>按月份归档的全部事件；每期收录该月全部事件，可直接静态浏览。</p>
    </header>
    <nav class="monthly-issue-filters" aria-label="全部事件月刊">
      {#each data.monthlyIssues as issue (issue.month)}
        <a
          class="source-pill"
          data-source="monthly"
          href={issue.href}
          aria-label={`${issue.title}，${issue.count} 条事件`}
        >
          {issue.title}
          <span class="source-count">{issue.count}</span>
        </a>
      {/each}
    </nav>
  </section>
{/if}
