<!--
  Toc：文章目录（两种形态，由 variant 决定）。

  正交意图：
  1. 目录在 ≥3 节时才出现（少于 3 节的短文不需要目录，避免装饰性噪声）。
  2. heading id 复用 marked-gfm-heading-id 的结果（headings.ts），正文标题 id
     与目录 href 必然一致。
  3. 滚动高亮由 static/reading.js 按「视口上方 34% 线」计算（无框架）：
     /pages/* 生产环境不 hydration，脚本必须能在纯 DOM 环境独立运行。
  4. 布局分工：
     - variant="side"：宽屏右栏（由 ArticleAside 承载）
     - variant="inline"：窄屏折叠块（.toc-collapsed，>1024px 由 CSS 隐藏）
  5. 编号与正文 h2 的 data-sec-num 同源（server 端算好 num）。
-->
<script lang="ts" module>
  export interface TocHeading {
    level: number;
    text: string;
    id: string;
    /** 章节编号：h2 为 "01"，h3 为 "01.2"；无编号时为空串。 */
    num: string;
  }
</script>

<script lang="ts">
  let {
    headings,
    variant = "side",
  }: { headings: TocHeading[]; variant?: "side" | "inline" } = $props();

  /** 少于 3 节不显示目录（保持 data hooks 只在真正渲染时出现）。 */
  const visible = $derived(headings.length >= 3);
</script>

{#if visible}
  {#if variant === "side"}
    <!-- 宽屏：右侧 sticky 目录（reading.js 观察其中链接做滚动高亮） -->
    <nav class="toc" data-article-toc aria-label="本文目录">
      <p class="toc-title">目录</p>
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
      <summary>目录 · {headings.length} 节</summary>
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
