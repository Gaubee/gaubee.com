<!--
	头版（根路径 `/`）：事件优先的日期流。

	正交意图（Owner 2026-12）：
	1. 事件是首页主体：最近 7 天、最多 14 条，按自然日分组；
	2. 长文降为侧栏低位精选，避免再次出现「短评埋没长文」的反向问题；
	3. 静态 SSG（prerender + ssr，生产不 hydration），no-JS 完整可读；
	4. 文章 href 仍走 /pages/article/<collection>/<stem>，canonical 不迁移。
-->
<script lang="ts">
  import { dev } from "$app/environment";
  import { SITE } from "$lib/site/site";
  import { formatDateKey, formatRangeLabel } from "$lib/reading";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";
  import EventStream from "$lib/components/pages/EventStream.svelte";
  import ArticleShelf from "$lib/components/pages/ArticleShelf.svelte";

  let { data } = $props();

  const front = $derived(data);
  const canonical = `${SITE.origin}/`;
  const windowLabel = $derived(
    front.stream.usedFallback
      ? "最近更新"
      : `最近 7 天 · ${formatRangeLabel(front.stream.start ?? "", front.stream.end ?? "")}`,
  );
  const description =
    "Gaubee 的工程、设计与生活观察：短评、日报、周报、月报与归档。";
</script>

<svelte:head>
  <title>{SITE.title}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content={SITE.title} />
  <meta property="og:description" content={description} />
  <meta property="og:url" content={canonical} />
</svelte:head>

<section class="stream-home">
  <header class="stream-intro">
    <h1 class="visually-hidden">头版 · 事件流</h1>
    <p class="stream-intro-kicker">事件 · {windowLabel}</p>
    <p class="stream-intro-lede">工程、设计与生活里的观察和发现。</p>
    <nav class="stream-intro-links" aria-label="内容索引">
      <a href="/events">全部 {front.eventCount} 条事件<ReadingIcon name="arrow-right" /></a>
      <a href="/articles">{front.articleCount} 篇文章<ReadingIcon name="arrow-right" /></a>
      <a href="/coast/">海岸漫步<ReadingIcon name="arrow-right" /></a>
      {#if front.updated}
        <span>更新至 {front.updated}</span>
      {/if}
    </nav>
  </header>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    class="spatial-room"
    data-spatial-room
    tabindex="0"
    role="application"
    aria-label="3D 海景书房。FPS 视角：拖动或双击锁定鼠标环视，W A S D 移动，Shift 加速，点击地板自动寻路移动，R/F 选书，回车取阅。竖屏阅读先移动到另一页，再翻叶。Escape 放回。"
  >
    <span class="spatial-crosshair" aria-hidden="true"></span>
  </div>

  <div class="spatial-hud" data-room-hud>
    <p class="spatial-hud-current" data-room-current aria-live="polite">海景书房 · 文章与事件月刊</p>
      <div class="spatial-reading-controls" data-room-reading-controls hidden aria-label="书册阅读">
        <button type="button" data-room-action="zoom-out" aria-label="缩小书页">A−</button>
        <button type="button" data-room-action="zoom-in" aria-label="放大书页">A+</button>
        <button type="button" data-room-action="previous" aria-label="上一页">上一页</button>
      <span data-room-pagination aria-live="polite"></span>
      <button type="button" data-room-action="next" aria-label="下一页">下一页</button>
      <button type="button" data-room-action="sea" aria-label="抬眼看海">看海</button>
      <button type="button" data-room-action="share" aria-label="分享 3D 阅读链接">分享</button>
      <button type="button" data-room-action="fishing" data-room-fishing-action aria-label="钓鱼">钓鱼</button>
      <button type="button" data-room-action="chime-audio" data-room-chime-audio aria-pressed="true" aria-label="风铃声音">风铃</button>
      <button type="button" data-room-action="coast" aria-label="去海岸漫步">海岸</button>
      <button type="button" data-room-action="close" aria-label="合书放回">放回</button>
      <a data-room-original href="/events" hidden>原文</a>
    </div>
    <div class="spatial-reading-controls spatial-quick-controls" data-room-quick-controls aria-label="空间工具">
      <button type="button" data-room-action="share" aria-label="分享 3D 阅读链接">分享</button>
      <button type="button" data-room-action="fishing" data-room-fishing-action aria-label="钓鱼">钓鱼</button>
      <button type="button" data-room-action="chime-audio" data-room-chime-audio aria-pressed="true" aria-label="风铃声音">风铃</button>
      <button type="button" data-room-action="coast" aria-label="去海岸漫步">海岸</button>
    </div>
    <p class="spatial-reading-controls spatial-hud-status" data-room-share-status role="status" hidden></p>
    <details class="spatial-room-index" name="room-tools" data-room-index>
      <summary>藏书索引</summary>
      <div class="spatial-index-panel">
        <p>按年份与月份定位文章和整月杂志；全文搜索请使用书房电脑。</p>
        <div class="spatial-index-filters">
          <label>类别<select data-index-kind aria-label="索引类别"><option value="all">文章与月刊</option><option value="articles">文章书</option><option value="issues">事件月刊</option></select></label>
          <label>年份<select data-index-year aria-label="索引年份"><option value="">最近</option></select></label>
          <label>月份<select data-index-month aria-label="索引月份"><option value="">全部月份</option></select></label>
        </div>
        <p data-index-status role="status">正在准备目录</p>
        <ol data-index-list></ol>
        <button type="button" data-room-action="computer">到电脑检索</button>
      </div>
    </details>
    <details class="spatial-room-guide" name="room-tools" data-room-guide>
      <summary><span class="spatial-hud-orb" aria-hidden="true"></span>指引</summary>
      <div class="spatial-hud-panel">
        <p class="spatial-hud-help">
          <span class="room-help-desktop">FPS 视角：双击画面或点“FPS 视角”锁定鼠标环视；拖动环视 · 点击地板自动寻路移动（A* 绕开家具）· WASD 移动 · Shift 加速 · R/F 选书 · 回车取书 · Esc 放回</span>
          <span class="room-help-touch">轻触书册取下阅读 · 拖动环视书架 · 轻触地板自动寻路移动 · 轻触书页翻页 · 月刊滚动读 3 列，列底自动移到下一列</span>
        </p>
        <p class="spatial-hud-help" data-room-fps-status hidden></p>
        <div class="spatial-hud-actions" aria-label="镜头与空间模式">
          <button type="button" data-room-action="fps" aria-pressed="false" aria-label="锁定鼠标进入 FPS 视角">FPS 视角</button>
          <button type="button" data-room-action="sensor" aria-label="启用姿态控制">启用姿态</button>
          <button type="button" data-room-action="sensor-calibrate" aria-label="校准姿态控制">校准</button>
          <button type="button" data-room-action="sensor-off" aria-label="关闭姿态控制">关闭姿态</button>
          <button type="button" data-room-action="chime-nudge" aria-label="轻摇风铃">轻摇风铃</button>
          <button type="button" data-room-action="look-sea" aria-label="看向海景">看海</button>
          <button type="button" data-room-action="focus-reading" aria-label="专注阅读">专注</button>
          <button type="button" data-room-action="coast" aria-label="去海岸漫步">去海岸</button>
        </div>
        <p class="spatial-hud-status" data-room-share-status role="status" hidden></p>
        <p data-room-sensor-status role="status">姿态控制需主动授权；拒绝或不可用时不影响拖动环视、点击地板自动寻路与键盘移动。</p>
        <div class="spatial-hud-actions" aria-label="选择书册">
          <button type="button" data-room-action="previous-book" aria-label="上一本书">上一本</button>
          <button type="button" data-room-action="take" aria-label="取下选中的书">取书</button>
          <button type="button" data-room-action="next-book" aria-label="下一本书">下一本</button>
        </div>
        <nav class="spatial-hud-links" aria-label="静态阅读入口">
          <button type="button" data-room-action="static">退出空间</button>
          <a href="/events">事件索引</a>
          <a href="/articles">文章索引</a>
        </nav>
      </div>
    </details>
  </div>

  <button type="button" class="spatial-enter" data-room-enter hidden>进入 3D 海景书房</button>

  <div class="stream-layout">
    <div class="stream-feed">
      {#if front.groups.length > 0}
        <EventStream groups={front.groups} />
      {:else}
        <p class="stream-empty">最近 7 天暂无事件，去全部事件里看看。</p>
      {/if}
    </div>

    <aside class="stream-sidebar">
      <ArticleShelf articles={front.articles} />
      <section class="article-shelf monthly-issues" aria-labelledby="monthly-issues-title">
        <h2 class="shelf-heading" id="monthly-issues-title">事件月刊</h2>
        <ul class="shelf-list">
          {#each front.issues as issue (issue.id)}
            <li class="shelf-entry" data-room-item={issue.id} data-room-kind="event-volume" data-room-date={issue.date}>
              <a class="shelf-title" href={issue.id} data-reading-title>{issue.title}</a>
              <p class="shelf-excerpt">{issue.summary}</p>
            </li>
          {/each}
        </ul>
      </section>
      <nav class="stream-index-links" aria-label="更多索引">
        <a href="/events">事件索引<ReadingIcon name="arrow-right" /></a>
        <a href="/pages/archive">归档<ReadingIcon name="arrow-right" /></a>
        <a href="/pages/tags">标签<ReadingIcon name="arrow-right" /></a>
        <a href="/pages">全部内容<ReadingIcon name="arrow-right" /></a>
      </nav>
    </aside>
  </div>

  {#if front.groups.length > 0}
    <a class="stream-more" href="/events">查看全部事件<ReadingIcon name="arrow-right" /></a>
  {/if}
</section>

{@html dev
  ? '<script type="module" src="/src/lib/spatial-room/index.ts"></script>'
  : '<script type="module" src="/reader/spatial-room.js"></script>'}
