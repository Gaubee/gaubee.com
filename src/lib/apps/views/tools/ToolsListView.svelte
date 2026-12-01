<script lang="ts">
  /**
   * ToolsListView — 工具集目录（2026-12-01 重构）
   *
   * webapp 工具已经是独立迷你应用（/app/tools/<id>），这里只做目录与入口。
   * self-hosted 工具仍走详情页看部署说明。
   */
  import { onMount } from "svelte";

  import { findToolMiniApp } from "$lib/apps/tools/miniapps";
  import { loadIndex, type ToolIndex, type ToolMeta } from "$lib/apps/tools/tools-data";
  import { navController } from "$lib/nav/nav-controller-instance";

  let index = $state<ToolIndex | null>(null);
  let error = $state<string | null>(null);

  onMount(async () => {
    const j = await loadIndex();
    if (!j) {
      error = "工具索引加载失败（/tools/index.json 可能还没生成）";
      return;
    }
    index = j;
  });

  const webapps = $derived<ToolMeta[]>(index?.tools.filter((t) => t.form === "webapp") ?? []);
  const selfHosted = $derived<ToolMeta[]>(index?.tools.filter((t) => t.form === "self-hosted") ?? []);

  function openTool(tool: ToolMeta): void {
    navController.navigateMain(`/app/tools/${tool.id}`);
  }
</script>

<div class="tools-page">
  <header>
    <h1>工具集</h1>
    <p class="lede">
      能在线用的工具已经各自成为迷你应用；需要本地环境或私有数据的，点开看自托管部署说明。
    </p>
  </header>

  {#if error}
    <p class="error">{error}</p>
  {:else if !index}
    <p class="muted">加载中…</p>
  {:else}
    <section>
      <h2>能直接用（{webapps.length}）</h2>
      <div class="tool-grid">
        {#each webapps as t (t.id)}
          {@const mini = findToolMiniApp(t.id)}
          <button class="tool-card" onclick={() => openTool(t)}>
            {#if mini}
              {@const Icon = mini.icon}
              <span class="tool-icon"><Icon /></span>
            {/if}
            <span class="tool-name">{mini?.name ?? t.name}</span>
            <span class="tool-summary">{mini?.summary ?? t.summary}</span>
          </button>
        {/each}
      </div>
    </section>

    <section>
      <h2>需要自托管（{selfHosted.length}）</h2>
      <p class="hint">这些要用你自己的数据或凭据，所以只给部署说明，不在网页里跑。</p>
      <div class="tool-grid">
        {#each selfHosted as t (t.id)}
          <button class="tool-card self" onclick={() => openTool(t)}>
            <span class="tool-name">{t.name}</span>
            <span class="tool-summary">{t.summary}</span>
          </button>
        {/each}
      </div>
    </section>
  {/if}
</div>

<style>
  .tools-page {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    padding: 1.25rem;
    max-width: 62rem;
  }
  h1 {
    font-size: 1.25rem;
    font-weight: 600;
  }
  h2 {
    font-size: 0.875rem;
    font-weight: 600;
    opacity: 0.75;
    margin-bottom: 0.5rem;
  }
  .lede,
  .hint {
    font-size: 0.8125rem;
    opacity: 0.7;
    line-height: 1.55;
  }
  .tool-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
    gap: 0.5rem;
  }
  .tool-card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.3rem;
    padding: 0.75rem;
    border-radius: 0.5rem;
    border: 1px solid color-mix(in oklab, currentColor 12%, transparent);
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
    transition: background 120ms ease;
  }
  .tool-card:hover {
    background: color-mix(in oklab, currentColor 5%, transparent);
  }
  .tool-card.self {
    border-style: dashed;
    opacity: 0.9;
  }
  .tool-icon {
    width: 1.25rem;
    height: 1.25rem;
    opacity: 0.8;
  }
  .tool-name {
    font-size: 0.8125rem;
    font-weight: 600;
  }
  .tool-summary {
    font-size: 0.75rem;
    opacity: 0.65;
    line-height: 1.45;
  }
  .error {
    color: var(--color-danger, #c33);
    font-size: 0.8125rem;
  }
  .muted {
    opacity: 0.6;
    font-size: 0.75rem;
  }
</style>
