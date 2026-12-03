/**
 * 阅读站媒体增强岛（reader island）。
 *
 * 生产环境 `/pages/*` 关闭了 hydration（`csr = dev`），Svelte action 不会运行。
 * 这个独立入口由构建脚本打包到 `static/reader-island.js`，文章页在 !dev 时以
 * `<script type="module">` 加载，把同一套 DOM action 应用到预渲染的正文容器。
 *
 * 只增强带 `data-reader-media` 的容器：
 * - photoswipe：图片点击全屏查看
 * - xvideo：X 视频卡片换成原生播放器
 * - xhighlight：推文代码块高亮
 *
 * 幂等：同一容器只增强一次；模块被重复 import 也不会重复绑定。
 */
import { photoswipe } from "$lib/photoswipe/action";
import { xhighlight } from "$lib/player/x-highlight";
import { xvideo } from "$lib/player/x-video";

const ENHANCED = "readerEnhanced";

function enhance(container: HTMLElement): void {
  if (container.dataset[ENHANCED] === "1") return;
  container.dataset[ENHANCED] = "1";

  // 三个 action 都是纯 DOM 的，与 Svelte 运行时无关。
  photoswipe(container);
  xvideo(container);
  xhighlight(container);
}

function boot(): void {
  document
    .querySelectorAll<HTMLElement>("[data-reader-media]")
    .forEach((container) => enhance(container));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
