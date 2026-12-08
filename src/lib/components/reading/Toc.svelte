<!--
	Toc：文章目录（两种形态，由 variant 决定）。

	正交意图：
	1. 原始需求（2026-07-22，Milestone A 沿用）：宽屏右侧静态 TOC，
	   heading id 复用 marked-gfm-heading-id 的结果（headings.ts），
	   正文标题 id 与目录 href 必然一致。
	2. 滚动高亮由 static/reading.js 按「视口上方 34% 线」计算（无框架）：
	   `/pages/*` 生产环境不 hydration，脚本必须能在纯 DOM 环境独立运行。
	   （不用 IntersectionObserver：可触发区太窄，程序化滚动会整段跳过。）
	3. 布局分工：
	   - variant="side"：宽屏右栏（由 ArticleAside 承载 `.toc`）
	   - variant="inline"：窄屏折叠块（`.toc-collapsed`，>960px 由 CSS 隐藏）
	4. 编号（Owner 视觉终检）：与正文 h2 的 CSS counter 同源，显示 01 / 01.1。
-->
<script lang="ts" module>
  export interface TocHeading {
    level: number;
    text: string;
    id: string;
    /** 报纸章节编号：h2 为 "01"，h3 为 "01.2"。 */
    num: string;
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
    <nav class="toc" data-article-toc aria-label="本期目录">
      <p class="toc-title">本期目录</p>
      <ol>
        {#each headings as heading (heading.id)}
          <li data-level={heading.level}>
            <a href={`#${heading.id}`}>
              <span class="toc-num" aria-hidden="true">{heading.num}</span>
              <span class="toc-text">{heading.text}</span>
            </a>
          </li>
        {/each}
      </ol>
    </nav>
  {:else}
    <!-- 窄屏：折叠目录（纯 CSS 显隐；锚点点击后由 reading.js 收起） -->
    <details class="toc-collapsed">
      <summary>本期目录（{headings.length} 节）</summary>
      <div class="toc-inner">
        <ol>
          {#each headings as heading (heading.id)}
            <li data-level={heading.level}>
              <a href={`#${heading.id}`}>
                <span class="toc-num" aria-hidden="true">{heading.num}</span>
                <span class="toc-text">{heading.text}</span>
              </a>
            </li>
          {/each}
        </ol>
      </div>
    </details>
  {/if}
{/if}
