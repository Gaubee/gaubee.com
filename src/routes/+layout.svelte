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
  <!--
    字体预加载与 reading 站 theme-color 已下沉到 (reader)/+layout.svelte
    （复核 P2）：SPA 工具不请求 MiSans，只有阅读页付这笔首屏开销。
  -->
</svelte:head>

{@render children?.()}

<ModeWatcher />
