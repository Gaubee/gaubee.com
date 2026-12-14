<!--
  Masthead：轻页头（2026-12-14 改版）。

  正交意图：
  1. 现代编辑感：桌面单行 72px，移动两行（56 + 48 = 104px，≤130px），
     去掉刊头线、期号条与报纸版式装饰，只保留品牌、导航、搜索与主题开关。
  2. 导航以内容形态划分：事件 / 文章 / 归档 / 关于；搜索保留视觉入口
     （/pages/search）。详情页由 (reader)/+layout.svelte 按 collection
     传入 active，因此「事件」「文章」能分别高亮。
  3. SSG 友好：纯模板，无生命周期、无客户端状态；主题与 TOC 由 static/reading.js 接管。
-->
<script lang="ts">
  import { SITE } from "$lib/site/site";
  import type { ReaderSection } from "./shared";
  import ReadingIcon from "./ReadingIcon.svelte";
  import ThemeToggle from "./ThemeToggle.svelte";

  /** 搜索入口路径（与路由 `/pages/search` 一致）。 */
  const SEARCH_HREF = "/pages/search";

  /** 当前页面标识（详情页按 collection 映射到 events / articles）。 */
  let { active = null }: { active?: ReaderSection | null } = $props();

  const sections = [
    { id: "events", href: "/events", label: "事件" },
    { id: "articles", href: "/articles", label: "文章" },
    { id: "archive", href: "/pages/archive", label: "归档" },
    { id: "about", href: "/pages/about", label: "关于" },
  ] as const;
</script>

<header class="site-head">
  <div class="site-head-inner">
    <!-- 刊名不用 h1：每页唯一 h1 属于页面内容；这里是站点 banner。 -->
    <a class="site-brand mast-name" href="/">
      <span class="site-brand-word">{SITE.name}</span><span class="site-brand-journal" aria-hidden="true">日报</span><span
        class="site-brand-dot"
        aria-hidden="true"
      ></span>
    </a>

    <nav class="site-nav mast-sections" aria-label="站内导航">
      {#each sections as section}
        <a href={section.href} aria-current={active === section.id ? "page" : undefined}>
          {section.label}
        </a>
      {/each}
    </nav>

    <div class="site-tools">
      <a class="site-search" href={SEARCH_HREF} aria-label="搜索">
        <ReadingIcon name="search" />
        <span class="site-search-label">搜索</span>
      </a>
      <ThemeToggle />
    </div>
  </div>
</header>
