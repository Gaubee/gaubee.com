<!--
	Masthead：报纸刊头。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：报纸式刊头 —— 刊名 + 期号条 + 栏目标签行
	   + 4px double 刊头线。米黄纸、深红刊名、墨色栏目。
	2. 导航是**内容站导航**：头版 / 全部 / 归档 / 标签 / 关于。编辑器入口已迁出
	   （工具站 /app/* 不再出现在公共阅读导航）。
	3. 搜索入口（Milestone B 起为真实入口，见 /pages/search）：按需检索，
	   首开不加载索引；本组件仍保持纯模板（无生命周期、无客户端状态）。

	SSG 友好：纯模板组件，无生命周期、无客户端状态。
-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
  import ThemeToggle from "./ThemeToggle.svelte";

  /** 搜索入口路径（与路由 `/pages/search` 一致；单独提出来便于将来改路径）。 */
  const SEARCH_HREF = "/pages/search";

  /** 当前页面标识（用于栏目高亮）。 */
  let {
    active = "front",
  }: { active?: "front" | "feed" | "archive" | "tags" | "about" } = $props();

  const sections = [
    { id: "front", href: "/", label: "头版" },
    { id: "feed", href: "/pages", label: "全部内容" },
    { id: "archive", href: "/pages/archive", label: "归档" },
    { id: "tags", href: "/pages/tags", label: "标签" },
    { id: "about", href: "/pages/about", label: "关于" },
  ] as const;
</script>

<header class="mast">
  <!-- 刊名不用 h1：每页唯一 h1 属于页面内容（文章标题 / 栏目标题），
       刊名是站点 banner，用 div 避免和内容标题抢层级。 -->
  <div class="mast-name">
    <!--
      视觉复核 P2-6：刊名整体 0.3em 字距会把拉丁词拆成「G a u b e e」。
      拉丁部分单独用 .mast-name-latin 收紧字距（保留少量 tracking），
      中文「日报」继续用 0.3em 的中式刊头字距。
    -->
    <a href="/">
      <span class="mast-name-latin">{SITE.name}</span>
      <span class="mast-name-cjk">日报</span>
    </a>
  </div>

  <div class="mast-strip">
    <a href="/pages" aria-label="全部内容">全部内容</a>
    <span>内容站 · 静态生成</span>
  </div>

  <p class="mast-iss">文章与短评 · 每日工程与生活观察</p>

  <nav class="mast-sections" aria-label="站内导航">
    {#each sections as section}
      <a href={section.href} aria-current={active === section.id ? "page" : undefined}>
        {section.label}
      </a>
    {/each}
  </nav>

  <div class="mast-tools">
    <a class="mast-search" href={SEARCH_HREF}>
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m15.5 15.5 4.5 4.5" stroke-linecap="round" />
      </svg>
      <span>搜索</span>
    </a>
    <ThemeToggle />
  </div>

  <div class="mast-rule"></div>
</header>
