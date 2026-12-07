<!--
	根布局（中性壳）：只做三件事 —— 元信息、启动屏退场、渲染 children。

	2026-12-08 报纸站 CSS 拆分：
	- 根不再 import app.css（Tailwind + shadcn 约 150KB，只有 SPA 工具需要）。
	- 阅读路由（/、/pages/**）只加载 reading.css（目标 gzip ≤25KB）。
	- SPA 工具路由（/app/*，由 [...path]/+layout.svelte 承载）自己 import app.css。
	两条链互不交叉，阅读页不会为工具站付样式税。

	favicon / PWA manifest / ModeWatcher 仍在此全局声明。
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { ModeWatcher } from "mode-watcher";
  import { registerSw } from "$lib/sw/register";
  import { dismissBoot } from "$lib/boot";

  let { children } = $props();

  // 注册 service worker（仅 production + browser，dev 不注册避免破坏 HMR）
  onMount(() => {
    void registerSw();
    // 根 layout 是阅读路由（SSG）与 SPA 的公共出口，兜底移除启动屏。
    // 进场动画由 SPA layout 负责（SSG 页面是直出 HTML，无需 blurIn）。
    dismissBoot();
  });
</script>

<svelte:head>
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
  <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <meta name="theme-color" content="#f7f0dd" />
  <!-- 首屏字体预加载：latin + 高频汉字段（其余切片由 unicode-range 按需拉取） -->
  <link rel="preload" href="/fonts/misans-regular.latin.woff2" as="font" type="font/woff2" crossorigin="" />
  <link rel="preload" href="/fonts/misans-regular.han-common.woff2" as="font" type="font/woff2" crossorigin="" />
</svelte:head>

{@render children?.()}

<ModeWatcher />
