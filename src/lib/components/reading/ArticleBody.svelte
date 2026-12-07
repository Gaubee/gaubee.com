<!--
	ArticleBody：文章正文容器（Markdown 预渲染 HTML）。

	正交意图：
	1. 原始需求（Owner 2026-12-08）：正文 17px/1.9、首行缩进 2em、
	   中文两端对齐；表格/代码块横向滚动；图片补 width/height 与 lazy。
	2. HTML 由构建期 render.ts 生成（SSG，SEO 关键），本组件只负责容器、
	   媒体增强钩子（data-reader-media）与 island 脚本加载。
	3. .read-body 命名空间与 reading.css 对应，不依赖 Tailwind / prose。
-->
<script lang="ts">
  import { dev } from "$app/environment";

  let {
    html,
    /** 是否注入 reader island（媒体增强：photoswipe/xvideo/xhighlight）。 */
    island = true,
  }: { html: string; island?: boolean } = $props();
</script>

<div class="read-body" data-syntax-theme="gaubee" data-reader-media>
  {@html html}
</div>

{#if !dev && island}
  <!-- 生产环境不 hydration：加载独立打包的媒体增强岛（含 photoswipe CSS）。 -->
  {@html '<script type="module" src="/reader/reader-island.js"></script>'}
{/if}
