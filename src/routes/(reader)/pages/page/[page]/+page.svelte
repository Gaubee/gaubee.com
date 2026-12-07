<script lang="ts">
  import FeedPage from "$lib/components/pages/FeedPage.svelte";

  let { data } = $props();
</script>

<FeedPage posts={data.posts} page={data.page} totalPages={data.totalPages} total={data.total} />
