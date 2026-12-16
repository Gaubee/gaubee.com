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
// Local tiny copies keep reader-island and the spatial room entry free of a shared
// static chunk, so reduced-motion / static readers never fetch the 3D engine chunk.
const ROOM_VIEW_PARAM = "view";
const ROOM_VIEW_VALUE = "3d";
const ROOM_PAGE_PARAM = "page";

function isRoom3dSearch(search: string): boolean {
  try {
    return (
      (new URLSearchParams(search).get(ROOM_VIEW_PARAM) ?? "").trim().toLowerCase() ===
      ROOM_VIEW_VALUE
    );
  } catch {
    return false;
  }
}

function withRoomView(href: string, enabled: boolean): string {
  const url = new URL(href);
  if (enabled) url.searchParams.set(ROOM_VIEW_PARAM, ROOM_VIEW_VALUE);
  else {
    url.searchParams.delete(ROOM_VIEW_PARAM);
    url.searchParams.delete(ROOM_PAGE_PARAM);
  }
  return url.toString();
}

function withoutRoomView(href: string): string {
  return withRoomView(href, false);
}

const ENHANCED = "readerEnhanced";

function enhance(container: HTMLElement): void {
  if (container.dataset[ENHANCED] === "1") return;
  container.dataset[ENHANCED] = "1";

  // 三个 action 都是纯 DOM 的，与 Svelte 运行时无关。
  photoswipe(container);
  xvideo(container);
  xhighlight(container);
}

interface ArticleRoomModule {
  openArticleRoom?: (
    underlay: HTMLElement | null,
    options: { onExit: () => void; onError?: () => void },
  ) => { destroy(): void };
}

let articleRoom: { destroy(): void } | null = null;
let articleRoomLoading = false;
let savedScrollY = 0;
let savedOverflow = "";
let webGpuSupport: Promise<boolean> | null = null;

function webGpuAvailable(): Promise<boolean> {
  webGpuSupport ??= (async () => {
    const gpu = (
      navigator as Navigator & {
        gpu?: {
          requestAdapter(options?: Record<string, unknown>): Promise<unknown | null>;
        };
      }
    ).gpu;
    if (!gpu) return false;
    try {
      return Boolean(await gpu.requestAdapter({ powerPreference: "high-performance" }));
    } catch {
      return false;
    }
  })();
  return webGpuSupport;
}

function articleUnderlay(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".paper-root") ?? document.body;
}

function restoreArticleUnderlay(): void {
  const underlay = articleUnderlay();
  if (underlay) underlay.inert = false;
  document.body.style.overflow = savedOverflow;
  window.scrollTo(0, savedScrollY);
}

async function enterArticleRoom(): Promise<void> {
  if (articleRoom || articleRoomLoading) return;
  const underlay = articleUnderlay();
  if (!underlay) return;
  if (!(await webGpuAvailable())) {
    if (isRoom3dSearch(location.search)) {
      history.replaceState(null, "", withoutRoomView(location.href));
    }
    return;
  }
  articleRoomLoading = true;
  savedScrollY = window.scrollY;
  savedOverflow = document.body.style.overflow;
  underlay.inert = true;
  document.body.style.overflow = "hidden";
  try {
    const url = "/reader/spatial-room.js";
    const mod = (await import(/* @vite-ignore */ url)) as ArticleRoomModule;
    if (typeof mod.openArticleRoom !== "function") throw new Error("3D room module unavailable");
    articleRoom = mod.openArticleRoom(underlay, {
      onExit: () => exitArticleRoom(true),
      onError: () => exitArticleRoom(true),
    });
  } catch (error) {
    console.warn("[reader-island] 3D room unavailable", error);
    restoreArticleUnderlay();
    if (isRoom3dSearch(location.search)) {
      history.replaceState(null, "", withoutRoomView(location.href));
    }
  } finally {
    articleRoomLoading = false;
  }
}

function exitArticleRoom(updateUrl: boolean): void {
  if (articleRoom) {
    articleRoom.destroy();
    articleRoom = null;
  }
  restoreArticleUnderlay();
  if (updateUrl && isRoom3dSearch(location.search)) {
    if (history.state && (history.state as { room3dFrom2d?: boolean }).room3dFrom2d) {
      history.back();
    } else {
      history.replaceState(null, "", withoutRoomView(location.href));
    }
  }
}

function syncArticleRoomFromUrl(): void {
  if (isRoom3dSearch(location.search)) {
    void enterArticleRoom();
  } else if (articleRoom) {
    exitArticleRoom(false);
  }
}

function initArticleRoomLink(): void {
  if (!document.querySelector("[data-article-page]")) return;
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("[data-room-enter-3d]");
    if (!link) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    void (async () => {
      if (!(await webGpuAvailable())) return;
      if (!isRoom3dSearch(location.search)) {
        history.pushState({ room3dFrom2d: true }, "", withRoomView(location.href, true));
      }
      void enterArticleRoom();
    })();
  });
  window.addEventListener("popstate", syncArticleRoomFromUrl);
  syncArticleRoomFromUrl();
}

function boot(): void {
  document
    .querySelectorAll<HTMLElement>("[data-reader-media]")
    .forEach((container) => enhance(container));
  initArticleRoomLink();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
