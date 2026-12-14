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
