<!--
	Toc：文章目录（两种形态，由 variant 决定）。

	正交意图：
	1. 原始需求（2026-07-22，Milestone A 沿用）：宽屏右侧静态 TOC，
	   heading id 复用 marked-gfm-heading-id 的结果（headings.ts），
	   正文标题 id 与目录 href 必然一致。
	2. 滚动高亮由 static/reading.js 的 IntersectionObserver 接管（无框架）：
	   `/pages/*` 生产环境不 hydration，脚本必须能在纯 DOM 环境独立运行。
	3. 布局分工：
	   - variant="side"：宽屏右栏 sticky 目录（`.toc`，≤960px 由 CSS 隐藏）
	   - variant="inline"：窄屏折叠块（`.toc-collapsed`，>960px 由 CSS 隐藏）
	   两个变体放在不同 DOM 位置（正文前 / 正文右侧），窄屏接收起顺序才正确。
-->
<script lang="ts" module>
  export interface TocHeading {
    level: number;
    text: string;
    id: string;
  }
</script>

<script lang="ts">
  let {
    headings,
    variant = "side",
  }: { headings: TocHeading[]; variant?: "side" | "inline" } = $props();

  const hasHeadings = $derived(headings.length > 0);
</script>

{#if hasHeadings}
  {#if variant === "side"}
    <!-- 宽屏：右侧 sticky 目录（reading.js 观察其中链接做滚动高亮） -->
    <nav class="toc" data-article-toc aria-label="文章目录">
      <p class="toc-title">目录</p>
      <ol>
        {#each headings as heading (heading.id)}
          <li data-level={heading.level}>
            <a href={`#${heading.id}`}>{heading.text}</a>
          </li>
        {/each}
      </ol>
    </nav>
  {:else}
    <!-- 窄屏：折叠目录（纯 CSS 显隐；锚点点击后由 reading.js 收起） -->
    <details class="toc-collapsed">
      <summary>文章目录（{headings.length} 节）</summary>
      <div class="toc-inner">
        <ol>
          {#each headings as heading (heading.id)}
            <li data-level={heading.level}>
              <a href={`#${heading.id}`}>{heading.text}</a>
            </li>
          {/each}
        </ol>
      </div>
    </details>
  {/if}
{/if}
