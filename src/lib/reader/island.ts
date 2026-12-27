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
    options: { onExit: () => void; onEntered?: () => void; onError?: () => void },
  ) =>
    | { destroy(): void; enter(): void }
    | Promise<{ destroy(): void; enter(): void }>;
}

interface ArticleRoomHandle {
  destroy(): void;
  enter(): void;
}

let articleRoom: ArticleRoomHandle | null = null;
let articleRoomPreload: Promise<ArticleRoomHandle | null> | null = null;
let articleRoomVisible = false;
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

/**
 * 后台预加载 3D 引擎：overlay 保持隐藏，2D 文章继续可读可点。
 * 预加载不更新地址栏；只有用户点击入口或 ?view=3d 深链才真正切入。
 */
function preloadArticleRoom(): Promise<ArticleRoomHandle | null> {
  if (articleRoom) return Promise.resolve(articleRoom);
  if (articleRoomPreload) return articleRoomPreload;
  const underlay = articleUnderlay();
  if (!underlay) return Promise.resolve(null);
  articleRoomPreload = (async () => {
    try {
      if (!(await webGpuAvailable())) return null;
      const url = "/reader/spatial-room.js";
      const mod = (await import(/* @vite-ignore */ url)) as ArticleRoomModule;
      if (typeof mod.openArticleRoom !== "function") throw new Error("3D room module unavailable");
      const handle = (await mod.openArticleRoom(underlay, {
        onEntered: () => {
          articleRoomVisible = true;
          savedScrollY = window.scrollY;
          savedOverflow = document.body.style.overflow;
        },
        onExit: () => exitArticleRoom(true),
        onError: () => exitArticleRoom(true),
      })) as ArticleRoomHandle;
      articleRoom = handle;
      return handle;
    } catch (error) {
      console.warn("[reader-island] 3D room preload unavailable", error);
      return null;
    } finally {
      // 保留 articleRoomPreload 以免重复尝试；出错时为 null 入口直接回落 2D。
    }
  })();
  return articleRoomPreload;
}

async function enterArticleRoom(): Promise<void> {
  if (articleRoomVisible) return;
  const handle = await preloadArticleRoom();
  if (!handle) {
    if (isRoom3dSearch(location.search)) {
      history.replaceState(null, "", withoutRoomView(location.href));
    }
    return;
  }
  if (!articleRoomVisible) {
    savedScrollY = window.scrollY;
    savedOverflow = document.body.style.overflow;
  }
  handle.enter();
}

function exitArticleRoom(updateUrl: boolean): void {
  articleRoomVisible = false;
  if (articleRoom) {
    articleRoom.destroy();
    articleRoom = null;
  }
  articleRoomPreload = null;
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
  } else if (articleRoomVisible) {
    exitArticleRoom(false);
  }
}

function initArticleRoomLink(): void {
  if (!document.querySelector("[data-article-page]")) return;
  // 首屏文章内容先可读：等 load 后再在后台预加载 3D 场景。
  if (document.readyState === "complete") {
    void preloadArticleRoom();
  } else {
    window.addEventListener("load", () => void preloadArticleRoom(), { once: true });
  }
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
