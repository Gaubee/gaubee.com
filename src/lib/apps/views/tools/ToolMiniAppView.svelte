<script lang="ts">
  /**
   * ToolMiniAppView — 15 个 webapp 工具共用的迷你应用界面。
   *
   * 每个工具是独立 AppEntry（/app/tools/<id>），这里按 toolId 渲染对应交互。
   * 数据全部来自 /tools/data/*.json 与 /skill-graph/data.json，纯前端计算。
   */
  import { onMount } from "svelte";

  import { findToolMiniApp } from "$lib/apps/tools/miniapps";
  import {
    browseTaxonomy,
    findDep,
    loadDeps,
    loadDepsChanges,
    loadGraph,
    loadStars,
    loadTaxonomy,
    loadX,
    searchStars,
    searchX,
    starAtLookup,
    starTimeline,
    starXCross,
    staleRepos,
    techAdoption,
    topXAuthors,
    topicDrift,
    weeklyStarFlow,
    type DepRepo,
    type DepsChanges,
    type SkillGraph,
    type StarRepo,
    type TaxonomySection,
    type XItem,
  } from "$lib/apps/tools/tools-data";
  import { navController } from "$lib/nav/nav-controller-instance";
  import { useRoute } from "$lib/router";

  const getRoute = useRoute();
  const toolId = $derived((getRoute?.()?.absolutePattern ?? "").replace(/^\/app\/tools\//, ""));
  const def = $derived(findToolMiniApp(toolId) ?? null);

  let stars = $state<StarRepo[]>([]);
  let deps = $state<DepRepo[]>([]);
  let depsChanges = $state<DepsChanges | null>(null);
  let xitems = $state<XItem[]>([]);
  let taxonomy = $state<TaxonomySection[]>([]);
  let graph = $state<SkillGraph | null>(null);
  let loading = $state(true);
  let dataError = $state("");

  let query = $state("");
  let lang = $state("");
  let section = $state("");
  let staleMode = $state<"all" | "archived" | "stale">("all");
  let flowDays = $state(7);
  let xAuthor = $state("");
  let readme = $state<{ name: string; text: string } | null>(null);
  let readmeError = $state("");
  let readmeLoading = $state(false);

  let memParams = $state(7);
  let memBits = $state(4);
  let memLayers = $state(32);
  let memHeads = $state(32);
  let memHeadDim = $state(128);
  let memCtx = $state(8192);
  let memOverhead = $state(1.5);
  let memAvail = $state(16);

  // ---- X 视频下载 ----
  interface FxFormat {
    url: string;
    container: string;
    bitrate?: number;
    codec?: string;
  }
  interface FxVideo {
    type: string;
    url: string;
    thumbnail_url?: string;
    duration?: number;
    width?: number;
    height?: number;
    formats?: FxFormat[];
  }
  interface FxTweet {
    id: string;
    url: string;
    text: string;
    created_at?: string;
    author: { name: string; screen_name: string; avatar_url?: string };
    media?: { all?: FxVideo[] };
  }
  let tweetInput = $state("");
  let tweet = $state<FxTweet | null>(null);
  let tweetLoading = $state(false);
  let tweetError = $state("");
  let downloading = $state<string | null>(null);
  let downloadError = $state("");
  let downloadFallback = $state<{ url: string; name: string } | null>(null);
  /** 各 MP4 直链的真实字节数（HEAD 的 Content-Length）。 */
  let formatSizes = $state<Record<string, number>>({});

  function extractTweetId(raw: string): string {
    const m = raw.trim().match(/status\/(\d+)/) ?? raw.trim().match(/^(\d{6,})$/);
    return m?.[1] ?? "";
  }

  async function parseTweet(): Promise<void> {
    const id = extractTweetId(tweetInput);
    tweetError = "";
    downloadError = "";
    downloadFallback = null;
    formatSizes = {};
    tweet = null;
    if (!id) {
      tweetError = "请输入 X 帖子链接或数字 ID";
      return;
    }
    tweetLoading = true;
    try {
      const res = await fetch(`https://api.fxtwitter.com/status/${id}`);
      if (!res.ok) {
        tweetError = `解析失败（HTTP ${res.status}）`;
        return;
      }
      const body = (await res.json()) as { tweet?: FxTweet; message?: string };
      if (!body.tweet) {
        tweetError = body.message ?? "没有解析到帖子";
        return;
      }
      tweet = body.tweet;
      for (const video of body.tweet.media?.all ?? []) {
        if (video.type === "video") void loadFormatSizes(mp4Formats(video));
      }
    } catch {
      tweetError = "网络不可达，解析失败";
    } finally {
      tweetLoading = false;
    }
  }

  function mp4Formats(video: FxVideo): Array<FxFormat & { resolution: string }> {
    return (video.formats ?? [])
      .filter((f) => f.container === "mp4" && f.url)
      .map((f) => ({
        ...f,
        resolution: f.url.match(/\/vid\/[^/]+\/(\d+x\d+)\//)?.[1] ?? `${video.width ?? "?"}x${video.height ?? "?"}`,
      }))
      .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
  }

  function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    const mb = bytes / 1024 / 1024;
    return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
  }

  /** HEAD 每个直链取 Content-Length；失败就保留按码率的估算值。 */
  async function loadFormatSizes(formats: Array<FxFormat & { resolution: string }>): Promise<void> {
    await Promise.all(
      formats.map(async (fmt) => {
        try {
          const res = await fetch(fmt.url, {
            method: "HEAD",
            referrerPolicy: "no-referrer",
            credentials: "omit",
          });
          const len = Number(res.headers.get("content-length"));
          if (res.ok && Number.isFinite(len) && len > 0) {
            formatSizes = { ...formatSizes, [fmt.url]: len };
          }
        } catch {
          // 忽略单档失败；模板里会退回码率估算
        }
      }),
    );
  }

  function sizeLabel(video: FxVideo, fmt: FxFormat): string {
    const exact = formatSizes[fmt.url];
    if (exact) return formatBytes(exact);
    // 估算：bitrate(bps) × duration(s) / 8；标 ~ 明确是估算
    if (fmt.bitrate && video.duration) return `~${formatBytes((fmt.bitrate * video.duration) / 8)}`;
    return "";
  }

  async function downloadVideo(video: FxVideo, fmt: FxFormat & { resolution: string }): Promise<void> {
    if (!tweet) return;
    downloading = fmt.url;
    downloadError = "";
    downloadFallback = null;
    const name = `${tweet.author.screen_name}-${tweet.id}-${fmt.resolution}.mp4`;
    try {
      // video.twimg.com 有热链保护：Referer 不是 x.com/twitter.com 时返回 403。
      // 显式 no-referrer 才能从本站取到文件。
      const res = await fetch(fmt.url, { referrerPolicy: "no-referrer", credentials: "omit" });
      if (!res.ok) {
        downloadError = `下载失败（HTTP ${res.status}），可以改用直链打开`;
        downloadFallback = { url: fmt.url, name };
        return;
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    } catch {
      downloadError = "下载失败：网络不可达或浏览器拦截，可以改用直链打开";
      downloadFallback = { url: fmt.url, name };
    } finally {
      downloading = null;
    }
  }

  onMount(async () => {
    const d = findToolMiniApp(toolId);
    if (!d) {
      loading = false;
      return;
    }
    const jobs: Promise<void>[] = [];
    if (d.dataNeeds.includes("stars")) {
      jobs.push(
        loadStars().then((j) => {
          stars = j?.repos ?? [];
        }),
      );
    }
    if (d.dataNeeds.includes("deps")) {
      jobs.push(
        loadDeps().then((j) => {
          deps = j?.repos ?? [];
        }),
      );
    }
    if (d.dataNeeds.includes("depsChanges")) {
      jobs.push(loadDepsChanges().then((j) => {
        depsChanges = j;
      }));
    }
    if (d.dataNeeds.includes("x")) {
      jobs.push(
        loadX().then((j) => {
          xitems = j?.items ?? [];
        }),
      );
    }
    if (d.dataNeeds.includes("taxonomy")) {
      jobs.push(
        loadTaxonomy().then((j) => {
          taxonomy = j?.sections ?? [];
        }),
      );
    }
    if (d.dataNeeds.includes("graph")) {
      jobs.push(loadGraph().then((j) => {
        graph = j;
      }));
    }
    await Promise.all(jobs);
    loading = false;
  });

  const languages = $derived([...new Set(stars.map((r) => r.lang).filter(Boolean))].sort());

  const starResults = $derived(
    toolId === "stars-search" && (query.trim() || lang)
      ? searchStars(stars, query, { lang: lang || undefined }).slice(0, 80)
      : [],
  );

  const starAt = $derived(toolId === "star-at" ? starAtLookup(stars, query) : null);

  const stale = $derived(toolId === "stale-check" ? staleRepos(stars, 5) : { archived: [], stale: [] });

  const browse = $derived(
    toolId === "star-browse" ? browseTaxonomy(taxonomy, stars, query, section) : [],
  );

  const timeline = $derived(toolId === "star-timeline" ? starTimeline(stars, 120) : []);
  const timelineMax = $derived(Math.max(1, ...timeline.map((t) => t.added)));

  const drift = $derived(toolId === "stars-drift" ? topicDrift(stars, 30) : null);
  const cross = $derived(toolId === "star-x-cross" ? starXCross(stars, xitems, query) : null);
  const flow = $derived(toolId === "star-flow-weekly" ? weeklyStarFlow(stars, taxonomy, flowDays) : null);

  const readmeCandidates = $derived(
    toolId === "star-readme" && query.trim()
      ? searchStars(stars, query).slice(0, 15)
      : [],
  );

  const depResults = $derived(toolId === "deps-why" ? findDep(deps, query).slice(0, 40) : []);

  const xResults = $derived(
    toolId === "x-search" && (query.trim() || xAuthor)
      ? searchX(xitems, query)
          .filter((it) => (xAuthor ? it.author === xAuthor : true))
          .slice(0, 60)
      : [],
  );

  const authors = $derived(toolId === "x-top-authors" ? topXAuthors(xitems, 30) : []);
  const authorItems = $derived(
    toolId === "x-top-authors" && xAuthor ? xitems.filter((it) => it.author === xAuthor).slice(0, 30) : [],
  );

  const techResult = $derived(toolId === "tech-adoption" ? techAdoption(graph ?? { stats: { projects: 0, techs: 0, stars: 0, edges: 0 }, nodes: [], edges: [] }, query) : { techs: [], projects: [] });

  const memWeights = $derived((memParams * memBits) / 8);
  const memKv = $derived((2 * memLayers * memHeads * memHeadDim * memCtx * 2) / 1e9);
  const memTotal = $derived(memWeights + memKv + memOverhead);
  const memVerdict = $derived(
    memTotal <= memAvail * 0.8 ? "宽松" : memTotal <= memAvail ? "贴线" : "放不下",
  );

  function goBack(): void {
    navController.navigateMain("/app/tools");
  }

  async function loadReadme(repo: StarRepo): Promise<void> {
    readmeLoading = true;
    readmeError = "";
    readme = null;
    try {
      // raw.githubusercontent.com 走 CDN，无 API 限流；main/master 与 README 大小写都试一遍。
      const branches = ["main", "master"];
      const names = ["README.md", "readme.md", "README.MD"];
      for (const branch of branches) {
        for (const name of names) {
          const res = await fetch(`https://raw.githubusercontent.com/${repo.name}/${branch}/${name}`);
          if (!res.ok) continue;
          readme = { name: repo.name, text: (await res.text()).slice(0, 4000) };
          return;
        }
      }
      readmeError = "没有找到 README（试过 main/master 的 README.md）";
    } catch {
      readmeError = "网络不可达，README 拉取失败";
    } finally {
      readmeLoading = false;
    }
  }

  function fmt(n: number): string {
    return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
  }
</script>

{#if !def}
  <div class="mini-shell"><p class="error">没有这个工具：{toolId}</p></div>
{:else}
  {@const Icon = def.icon}
  <div class="mini-shell">
    <header class="mini-head">
      <button class="back" onclick={goBack}>← 工具集</button>
      <div class="title-row">
        <Icon class="app-icon" />
        <div>
          <h1>{def.name}</h1>
          <p class="summary">{def.summary}</p>
        </div>
      </div>
    </header>

    {#if loading}
      <p class="muted">加载数据…</p>
    {:else if dataError}
      <p class="error">{dataError}</p>
    {:else if def.kind === "stars-search"}
      <section class="panel">
        <div class="controls">
          <input bind:value={query} placeholder="搜索仓库名、描述、topics；空格分隔多关键词" />
          <select bind:value={lang}>
            <option value="">全部语言</option>
            {#each languages as l (l)}<option value={l}>{l}</option>{/each}
          </select>
        </div>
        <p class="muted">{query.trim() ? `命中 ${starResults.length} 条` : lang ? `${lang} 收藏（按星数）` : "输入关键词开始搜索"}</p>
        <ul class="rows">
          {#each starResults as r (r.name)}
            <li>
              <a class="primary" href={r.url} target="_blank" rel="noopener noreferrer">{r.name}</a>
              <span class="secondary">{r.desc}</span>
              <span class="meta">{r.lang || "?"} · ★{fmt(r.stars)} · {r.at}</span>
            </li>
          {/each}
        </ul>
      </section>

    {:else if def.kind === "star-at" && starAt}
      <section class="panel">
        <input bind:value={query} placeholder="输入收藏序号（如 1836）或仓库名" />
        {#if starAt.byOrder}
          {#if starAt.repo}
            <div class="card">
              <a class="primary" href={starAt.repo.url} target="_blank" rel="noopener noreferrer">#{starAt.repo.order} {starAt.repo.name}</a>
              <p class="secondary">{starAt.repo.desc}</p>
              <p class="meta">{starAt.repo.lang} · ★{fmt(starAt.repo.stars)} · 收藏于 {starAt.repo.at}</p>
            </div>
          {:else}
            <p class="muted">没有 #{starAt.order} 这个收藏序号（当前 1–{stars.length}）</p>
          {/if}
        {:else if query.trim()}
          <ul class="rows">
            {#each starAt.hits as r (r.name)}
              <li>
                <span class="primary">{r.name}</span>
                <span class="secondary">{r.desc}</span>
                <span class="meta">#{r.order} · {r.lang || "?"} · ★{fmt(r.stars)}</span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="muted">序号按收藏顺序编号（1 = 最早）。</p>
        {/if}
      </section>

    {:else if def.kind === "stale-check"}
      <section class="panel">
        <div class="tabs">
          <button class:active={staleMode === "all"} onclick={() => (staleMode = "all")}>全部问题（{stale.archived.length + stale.stale.length}）</button>
          <button class:active={staleMode === "archived"} onclick={() => (staleMode = "archived")}>已归档（{stale.archived.length}）</button>
          <button class:active={staleMode === "stale"} onclick={() => (staleMode = "stale")}>5 年未推送（{stale.stale.length}）</button>
        </div>
        <ul class="rows">
          {#each (staleMode === "archived" ? stale.archived : staleMode === "stale" ? stale.stale : [...stale.archived, ...stale.stale]) as r (r.name)}
            <li>
              <a class="primary" href={r.url} target="_blank" rel="noopener noreferrer">{r.name}</a>
              <span class="secondary">{r.desc}</span>
              <span class="meta">{r.archived ? "已归档" : `最后推送 ${r.pushedAt}`} · ★{fmt(r.stars)}</span>
            </li>
          {/each}
        </ul>
      </section>

    {:else if def.kind === "star-browse"}
      <section class="panel">
        <div class="controls">
          <input bind:value={query} placeholder="按仓库名/描述过滤" />
          <select bind:value={section}>
            <option value="">全部分类</option>
            {#each taxonomy as s (s.section)}<option value={s.section}>{s.section}</option>{/each}
          </select>
        </div>
        {#each browse as s (s.section)}
          <h2>{s.section}（{s.repos.length}）</h2>
          <ul class="rows">
            {#each s.repos as r}
              <li>
                <a class="primary" href={r.url} target="_blank" rel="noopener noreferrer">{r.name}</a>
                <span class="secondary">{r.desc}</span>
                <span class="meta">{r.lang || "?"} · ★{fmt(r.stars)}</span>
              </li>
            {/each}
          </ul>
        {/each}
      </section>

    {:else if def.kind === "star-timeline"}
      <section class="panel">
        <p class="muted">最近 120 天，每天新增与期末累计。</p>
        <ul class="timeline">
          {#each timeline as t (t.date)}
            <li>
              <span class="date">{t.date}</span>
              <span class="bar"><i style={`width:${Math.max(4, (t.added / timelineMax) * 100)}%`}></i></span>
              <span class="num">+{t.added} / 累计 {t.total}</span>
            </li>
          {/each}
        </ul>
      </section>

    {:else if def.kind === "stars-drift" && drift}
      <section class="panel">
        <p class="muted">最近 {drift.days} 天新增 {drift.window} 个，前一期 {drift.prev} 个。</p>
        <h2>主题</h2>
        <ul class="rows">
          {#each drift.topics as t (t.topic)}
            <li>
              <span class="primary">{t.topic}</span>
              <span class="secondary">近 {t.recent} · 前 {t.prior}</span>
              <span class="meta" class:up={t.delta > 0} class:down={t.delta < 0}>{t.delta >= 0 ? "+" : ""}{t.delta}</span>
            </li>
          {/each}
        </ul>
        <h2>语言</h2>
        <p class="muted">{drift.languages.map((l) => `${l.lang || "?"} ${l.recent}/${l.prior}`).join(" · ")}</p>
      </section>

    {:else if def.kind === "star-x-cross" && cross}
      <section class="panel">
        <input bind:value={query} placeholder="在交叉结果里再过滤（可留空）" />
        <p class="muted">收藏 {cross.stars} · X {cross.posts} 条 · 交叉命中 {cross.hitCount} 个仓库 / {cross.mentionCount} 条动态 · 未收藏候选 {cross.candidates.length}</p>
        <h2>X 里提过的收藏</h2>
        <ul class="rows">
          {#each cross.hits as h (h.repo.name)}
            <li>
              <a class="primary" href={h.repo.url} target="_blank" rel="noopener noreferrer">{h.repo.name}</a>
              <span class="secondary">{h.repo.desc}</span>
              <span class="meta">{h.count} 条 · {h.latest} · {h.authors.slice(0, 3).map((a) => `@${a}`).join(" ")}</span>
            </li>
          {/each}
        </ul>
        <h2>提到但未收藏的候选</h2>
        <ul class="rows">
          {#each cross.candidates as c (c.repo)}
            <li>
              <span class="primary">{c.repo}</span>
              <span class="secondary">{c.sample.replace(/\s+/g, " ").slice(0, 160)}</span>
              <span class="meta">{c.count} 条 · {c.latest}</span>
            </li>
          {/each}
        </ul>
      </section>

    {:else if def.kind === "star-flow-weekly" && flow}
      <section class="panel">
        <div class="tabs">
          {#each [7, 30, 90] as d (d)}
            <button class:active={flowDays === d} onclick={() => (flowDays = d)}>最近 {d} 天</button>
          {/each}
        </div>
        <p class="muted">新增 {flow.total} 个，按策展分类：</p>
        <ul class="rows">
          {#each flow.rows as r (r.section)}
            <li>
              <span class="primary">{r.section}</span>
              <span class="meta">{r.count} 个</span>
            </li>
          {/each}
        </ul>
      </section>

    {:else if def.kind === "star-readme"}
      <section class="panel">
        <input bind:value={query} placeholder="搜索收藏仓库，然后点“看 README”" />
        <ul class="rows">
          {#each readmeCandidates as r (r.name)}
            <li>
              <div>
                <span class="primary">{r.name}</span>
                <span class="secondary">{r.desc}</span>
                <span class="meta">{r.lang || "?"} · ★{fmt(r.stars)}</span>
              </div>
              <button class="small" onclick={() => loadReadme(r)}>看 README</button>
            </li>
          {/each}
        </ul>
        {#if readmeLoading}<p class="muted">拉取 README…</p>{/if}
        {#if readmeError}<p class="error">{readmeError}</p>{/if}
        {#if readme}
          <h2>{readme.name} 的 README（前 4000 字）</h2>
          <pre>{readme.text}</pre>
        {/if}
      </section>

    {:else if def.kind === "deps-why"}
      <section class="panel">
        <input bind:value={query} placeholder="输入包名，如 svelte、zod、@codemirror/view" />
        <p class="muted">{query.trim() ? `${depResults.length} 个公开项目用到` : "查某个依赖被哪些公开项目使用"}</p>
        <ul class="rows">
          {#each depResults as r (r.repo)}
            <li>
              <span class="primary">{r.repo}</span>
              <span class="secondary">{r.deps.map((d) => `${d.name}@${d.v}`).join(" · ")}</span>
              <span class="meta">{r.deps[0]?.sec ?? ""}</span>
            </li>
          {/each}
        </ul>
      </section>

    {:else if def.kind === "deps-digest"}
      <section class="panel">
        {#if depsChanges}
          <p class="muted">快照 {depsChanges.from} → {depsChanges.to}，{depsChanges.count} 个公开项目有变化。</p>
          {#if depsChanges.count === 0}
            <p class="muted">这两份快照之间没有检测到依赖版本变化。</p>
          {/if}
          <ul class="rows">
            {#each depsChanges.repos as r (r.repo)}
              <li>
                <span class="primary">{r.repo}</span>
                <span class="secondary">
                  {#each r.changes as c (c.name)}
                    <span class="chip {c.kind}">{c.kind === "bumped" ? `${c.name} ${c.from}→${c.to}` : c.kind === "added" ? `+${c.name}@${c.to}` : `-${c.name}@${c.from}`}</span>
                  {/each}
                </span>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="muted">依赖变更数据还没生成。</p>
        {/if}
      </section>

    {:else if def.kind === "x-search"}
      <section class="panel">
        <div class="controls">
          <input bind:value={query} placeholder="搜索 X 动态正文与译文，空格分隔多关键词" />
          {#if xAuthor}<button class="small" onclick={() => (xAuthor = "")}>作者 @{xAuthor} ×</button>{/if}
        </div>
        <p class="muted">{query.trim() || xAuthor ? `命中 ${xResults.length} 条` : "输入关键词开始搜索"}</p>
        <ul class="rows">
          {#each xResults as it (it.id)}
            <li>
              <span class="primary">@{it.author}</span>
              <span class="secondary">{it.zh ?? it.text}</span>
              <span class="meta">{it.at} · {it.kind}</span>
            </li>
          {/each}
        </ul>
      </section>

    {:else if def.kind === "x-top-authors"}
      <section class="panel">
        <p class="muted">按出现次数排序；点作者看他/她的动态。</p>
        <ul class="rows">
          {#each authors as a (a.author)}
            <li>
              <button class="link" onclick={() => (xAuthor = a.author)}>@{a.author}</button>
              <span class="meta">{a.count} 条 · 最近 {a.latest}</span>
            </li>
          {/each}
        </ul>
        {#if xAuthor}
          <h2>@{xAuthor} 的动态</h2>
          <ul class="rows">
            {#each authorItems as it (it.id)}
              <li>
                <span class="secondary">{it.zh ?? it.text}</span>
                <span class="meta">{it.at} · {it.kind}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </section>

    {:else if def.kind === "tech-adoption"}
      <section class="panel">
        <input bind:value={query} placeholder="输入技术名（svelte、zod）或项目名（gaubee.com）" />
        {#if query.trim()}
          {#if techResult.techs.length}
            <h2>技术 → 项目</h2>
            {#each techResult.techs as t (t.tech)}
              <h3>{t.tech}</h3>
              <ul class="rows">
                {#each t.projects as p}
                  <li><span class="primary">{p.project}</span><span class="meta">{p.version} · {p.section}</span></li>
                {/each}
              </ul>
            {/each}
          {/if}
          {#if techResult.projects.length}
            <h2>项目 → 技术</h2>
            {#each techResult.projects as p (p.project)}
              <h3>{p.project}</h3>
              <p class="muted">{p.techs.map((t) => `${t.tech}@${t.version}`).join(" · ")}</p>
            {/each}
          {/if}
          {#if !techResult.techs.length && !techResult.projects.length}
            <p class="muted">没有匹配的技术或项目。</p>
          {/if}
        {:else}
          <p class="muted">图谱里有 {graph?.stats.techs ?? 0} 个技术、{graph?.stats.projects ?? 0} 个公开项目。</p>
        {/if}
      </section>

    {:else if def.kind === "llm-mem-fit"}
      <section class="panel">
        <div class="mem-grid">
          <label>参数量（B）<input type="number" bind:value={memParams} min="0.1" step="0.1" /></label>
          <label>权重量化（bit）<input type="number" bind:value={memBits} min="1" max="16" step="1" /></label>
          <label>层数<input type="number" bind:value={memLayers} min="1" step="1" /></label>
          <label>KV 头数<input type="number" bind:value={memHeads} min="1" step="1" /></label>
          <label>Head dim<input type="number" bind:value={memHeadDim} min="1" step="16" /></label>
          <label>上下文<input type="number" bind:value={memCtx} min="128" step="512" /></label>
          <label>运行时开销（GB）<input type="number" bind:value={memOverhead} min="0" step="0.1" /></label>
          <label>可用内存（GB）<input type="number" bind:value={memAvail} min="1" step="1" /></label>
        </div>
        <div class="card">
          <p><strong>权重</strong> {memWeights.toFixed(2)} GB</p>
          <p><strong>KV 上界（FP16）</strong> {memKv.toFixed(2)} GB</p>
          <p><strong>合计</strong> {memTotal.toFixed(2)} GB / 可用 {memAvail} GB → <strong class:up={memVerdict === "宽松"} class:down={memVerdict === "放不下"}>{memVerdict}</strong></p>
          <p class="muted">KV 按 MHA 上界估算；GQA/MQA 实际更低。</p>
        </div>
      </section>

    {:else if def.kind === "x-video-download"}
      <section class="panel">
        <div class="controls">
          <input bind:value={tweetInput} placeholder="粘贴 x.com/.../status/<id> 或数字 ID" />
          <button class="small" onclick={parseTweet} disabled={tweetLoading}>{tweetLoading ? "解析中…" : "解析"}</button>
        </div>
        {#if tweetError}<p class="error">{tweetError}</p>{/if}
        {#if tweet}
          <div class="card">
            <p><strong>@{tweet.author.screen_name}</strong> · {tweet.author.name}</p>
            <p class="secondary">{tweet.text}</p>
            <p class="meta">
              {tweet.created_at ?? ""} ·
              <a class="primary" href={tweet.url} target="_blank" rel="noopener noreferrer">打开原帖</a>
            </p>
          </div>
          {#if tweet.media?.all?.length}
            {#each tweet.media.all as video (video.url)}
              {#if video.type === "video"}
                {@const formats = mp4Formats(video)}
                <div class="card">
                  <p><strong>视频</strong> {video.width}×{video.height}{video.duration ? ` · ${video.duration.toFixed(1)}s` : ""}</p>
                  {#if video.thumbnail_url}
                    <img class="thumb" src={video.thumbnail_url} alt="" loading="lazy" />
                  {/if}
                  <ul class="rows">
                    {#each formats as fmt (fmt.url)}
                      {@const size = sizeLabel(video, fmt)}
                      <li>
                        <div class="variant">
                          <span class="primary">{fmt.resolution}</span>
                          <span class="meta">
                            {fmt.bitrate ? `${Math.round(fmt.bitrate / 1000)} kbps` : fmt.codec ?? ""}{size ? ` · ${size}` : ""}
                          </span>
                        </div>
                        <button class="small" disabled={downloading !== null} onclick={() => downloadVideo(video, fmt)}>
                          {downloading === fmt.url ? "下载中…" : "下载"}
                        </button>
                      </li>
                    {/each}
                  </ul>
                  {#if formats.length === 0}
                    <p class="muted">没有可下载的 MP4 档位。</p>
                  {/if}
                </div>
              {:else}
                <p class="muted">媒体类型：{video.type}（当前只下载视频）</p>
              {/if}
            {/each}
          {:else}
            <p class="muted">这条帖子没有视频。</p>
          {/if}
          {#if downloadError}
            <p class="error">
              {downloadError}
              {#if downloadFallback}
                <a href={downloadFallback.url} target="_blank" rel="noreferrer">{downloadFallback.name}</a>
              {/if}
            </p>
          {/if}
        {/if}
      </section>
    {/if}
  </div>
{/if}

<style>
  .mini-shell {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: 1.25rem;
    max-width: 58rem;
    height: 100%;
    overflow-y: auto;
  }
  .mini-head {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .back {
    align-self: flex-start;
    font-size: 0.75rem;
    opacity: 0.65;
    background: none;
    border: 0;
    color: inherit;
    cursor: pointer;
    padding: 0;
  }
  .title-row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .app-icon {
    width: 2rem;
    height: 2rem;
    opacity: 0.85;
  }
  h1 {
    font-size: 1.25rem;
    font-weight: 600;
  }
  h2 {
    font-size: 0.9rem;
    font-weight: 600;
    margin-top: 1rem;
    opacity: 0.85;
  }
  h3 {
    font-size: 0.8rem;
    font-weight: 600;
    margin-top: 0.75rem;
  }
  .summary {
    font-size: 0.8125rem;
    opacity: 0.65;
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .controls {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  input,
  select {
    padding: 0.5rem 0.625rem;
    border-radius: 0.375rem;
    border: 1px solid color-mix(in oklab, currentColor 18%, transparent);
    background: transparent;
    color: inherit;
    font-size: 0.8125rem;
    min-width: 0;
  }
  .controls input {
    flex: 1 1 20rem;
  }
  .tabs {
    display: flex;
    gap: 0.375rem;
    flex-wrap: wrap;
  }
  .tabs button,
  .small {
    padding: 0.35rem 0.6rem;
    border-radius: 999px;
    border: 1px solid color-mix(in oklab, currentColor 16%, transparent);
    background: none;
    color: inherit;
    font-size: 0.75rem;
    cursor: pointer;
  }
  .tabs button.active {
    background: color-mix(in oklab, currentColor 10%, transparent);
    border-color: color-mix(in oklab, currentColor 30%, transparent);
  }
  .rows {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .rows li {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    padding-bottom: 0.45rem;
    border-bottom: 1px solid color-mix(in oklab, currentColor 8%, transparent);
  }
  .rows li:has(> button.small) {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }
  .primary {
    font-size: 0.8125rem;
    font-weight: 600;
    font-family: var(--font-mono, ui-monospace, monospace);
    color: inherit;
    text-decoration: none;
  }
  .primary:hover {
    text-decoration: underline;
  }
  .secondary {
    font-size: 0.75rem;
    opacity: 0.72;
    line-height: 1.45;
  }
  .meta {
    font-size: 0.6875rem;
    opacity: 0.55;
  }
  .muted {
    font-size: 0.75rem;
    opacity: 0.6;
    line-height: 1.5;
  }
  .error {
    color: var(--color-danger, #c33);
    font-size: 0.8125rem;
  }
  .error a {
    display: block;
    margin-top: 0.25rem;
    color: inherit;
    font-family: var(--font-mono, ui-monospace, monospace);
    word-break: break-all;
  }
  .card {
    padding: 0.75rem;
    border-radius: 0.5rem;
    border: 1px solid color-mix(in oklab, currentColor 12%, transparent);
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.8125rem;
  }
  .timeline {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .timeline li {
    display: grid;
    grid-template-columns: 5.5rem 1fr auto;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.72rem;
    font-family: var(--font-mono, ui-monospace, monospace);
  }
  .timeline .bar {
    height: 0.4rem;
    background: color-mix(in oklab, currentColor 8%, transparent);
    border-radius: 999px;
    overflow: hidden;
  }
  .timeline .bar i {
    display: block;
    height: 100%;
    background: color-mix(in oklab, var(--color-primary, currentColor) 60%, transparent);
  }
  .timeline .num {
    opacity: 0.65;
  }
  pre {
    white-space: pre-wrap;
    word-break: break-word;
    font-size: 0.72rem;
    line-height: 1.5;
    padding: 0.75rem;
    border-radius: 0.5rem;
    background: color-mix(in oklab, currentColor 5%, transparent);
    max-height: 32rem;
    overflow: auto;
  }
  .chip {
    display: inline-block;
    padding: 0.1rem 0.4rem;
    margin: 0.1rem 0.25rem 0.1rem 0;
    border-radius: 0.25rem;
    font-size: 0.68rem;
    font-family: var(--font-mono, ui-monospace, monospace);
    background: color-mix(in oklab, currentColor 8%, transparent);
  }
  .chip.added { color: #2c8a4b; }
  .chip.removed { color: #b23b3b; }
  .chip.bumped { color: #9a6b00; }
  .link {
    background: none;
    border: 0;
    padding: 0;
    color: inherit;
    font-size: 0.8125rem;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-weight: 600;
    cursor: pointer;
    text-align: left;
  }
  .link:hover { text-decoration: underline; }
  .up { color: #2c8a4b; }
  .down { color: #b23b3b; }
  .mem-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
    gap: 0.5rem;
  }
  .mem-grid label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.72rem;
    opacity: 0.8;
  }
  .thumb {
    max-width: 100%;
    max-height: 14rem;
    border-radius: 0.4rem;
    object-fit: contain;
  }
  .variant {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
  }
</style>
