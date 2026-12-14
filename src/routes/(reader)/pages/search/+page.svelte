<!--
	搜索页（/pages/search）：阅读站的按需检索。

	正交意图：
	1. 原始需求（Owner 2026-12-08 Milestone B）：头版搜索入口从占位变成真实搜索。
	2. 首开体积：**不加载 18.7MB 静态索引**，也不加载 MiniSearch。查询提交后才
	   调服务端 `POST /api/search`（SQLite FTS5 + 向量混合，见 search-server/）。
	   页面本身零数据；驱动它的 `static/reader/search.js` 只由本页加载
		   （头版/文章页不为搜索付任何字节）。
		3. 为什么不做「页面内 SSG 出结果」：`?q=` 是无限变体，预渲染不可能覆盖；
		   而静态服务器把未知查询串落到同一份预渲染 HTML，正是我们要的——
		   HTML 一份、查询在浏览器完成。
		4. 无 JS 降级：页面是 SSG 的「怎么找内容」说明 + 三个浏览入口
		   （全部内容 / 归档 / 标签）。表单保留 `method="get"` 语义，脚本缺席时
		   用户看到的仍是可读的说明页，而不是空壳。
		5. 样式只用 reading.css：复用 `.front-kicker` / `.section-head` / `.side-list`，
		   新增的 `.search-*` 规则只在 reading.css 的搜索段，且只作用于 `.paper-root` 内部。
		6. 本页不索引（查询态派生视图；无数 `?q=` 变体不该进 SERP）。
		7. 驱动脚本放在 `static/search.js`（与 reading.js 同级）：`static/reader/`
		   由 build-reader-island 的 emptyOutDir 整体重建，手写文件放进去会被删。
	-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
  import ReadingIcon from "$lib/components/reading/ReadingIcon.svelte";

  const canonical = `${SITE.origin}/pages/search`;
</script>

<svelte:head>
  <title>搜索 · Gaubee</title>
  <meta name="description" content="在全部文章与短评中检索。" />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="搜索 · Gaubee" />
  <meta property="og:description" content="在全部文章与短评中检索。" />
  <meta property="og:url" content={canonical} />
  <meta name="robots" content="noindex,follow" />
</svelte:head>

<h1 class="visually-hidden">搜索</h1>

<section class="front-kicker search-kicker">
  <span>搜索 · 文章与短评</span>
  <a href="/"><ReadingIcon name="arrow-left" />返回头版</a>
</section>

<form class="search-form" data-search-form role="search" action="/pages/search" method="get">
  <label class="search-label" for="search-q">关键词</label>
  <div class="search-row">
    <input
      id="search-q"
      class="search-input"
      data-search-input
      type="search"
      name="q"
      placeholder="标题、正文、标签…"
      autocomplete="off"
      enterkeyhint="search"
    />
    <button class="search-submit" type="submit" data-search-submit>检索</button>
  </div>
  <p class="search-hint">
    支持中文与英文，空格分隔多个词。服务端匹配标题、标签与正文分词，结果按相关度排序
    （同分时按发布时间倒序）。
  </p>
</form>

<!-- 无 JS 明确降级：脚本缺席时检索不可用，给出可读说明而不是静默空壳 -->
<noscript>
  <div class="search-status">
    <p>当前浏览器未启用 JavaScript，站内检索不可用。可以直接从下方入口浏览全部内容。</p>
  </div>
</noscript>

<!-- 状态区：脚本按 data-search-state 切换（idle / loading / error / empty） -->
<div class="search-status" data-search-status data-search-state="idle" aria-live="polite">
  <p data-search-message>输入关键词后按回车。</p>
</div>

<!-- 结果列表：脚本填充（每条 = 一行报纸列表项，复用 .feed-item 的排版节奏） -->
<ul class="search-results" data-search-results hidden></ul>

<section class="search-browse">
  <h2 class="section-head"><span>或者直接浏览</span><a href="/pages">全部内容<ReadingIcon name="arrow-right" /></a></h2>
  <ul class="side-list">
    <li><a href="/pages">全部内容</a><span class="side-meta">按时间倒序</span></li>
    <li><a href="/pages/archive">归档</a><span class="side-meta">按年月</span></li>
    <li><a href="/pages/tags">标签</a><span class="side-meta">按主题</span></li>
  </ul>
</section>

<!--
  搜索驱动（生产）：csr=dev 不 hydration，本页唯一的交互脚本。
  static/search.js 由本页独占加载（头版/文章页不为搜索付字节）。
  用 {@html} 而不是 `<script>`：Svelte 只允许一个顶层 script 元素（已用于组件逻辑）。
-->
{@html '<script src="/search.js" defer></script>'}
