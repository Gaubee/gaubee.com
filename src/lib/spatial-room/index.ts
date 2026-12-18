/** 日期书架增强岛（2026-12）：SSG 内容接入、书册阅读状态与可取消的 GPU 生命周期。 */
import type { BookBlock } from "./book-content";
import { canEnhanceRoom, projectRoomItem } from "./model";
import {
  buildRoomShareUrl,
  isRoom3dSearch,
  parseRoomPage,
  withRoomView,
  withoutRoomView,
} from "./room-link";
import type { StudyCatalog, StudyEntry, StudyResult } from "./study-index";
import type { RoomEngine, RoomItem } from "./types";

type DeviceNavigator = Navigator & {
  deviceMemory?: number;
  connection?: EventTarget & { saveData?: boolean };
};

export interface RoomMountOptions {
  mode?: "home" | "article";
  underlay?: HTMLElement | null;
  onRequestExit?: () => void;
  onFatalError?: () => void;
  initialBookPath?: string | null;
  initialPageIndex?: number | null;
  sharePath?: string | null;
}

export interface RoomController {
  destroy(): void;
  engine(): RoomEngine | undefined;
}

const host = document.querySelector<HTMLElement>("[data-spatial-room]");
const home = document.querySelector<HTMLElement>(".stream-home");
if (host && home) mountRoom(host, home);

function mountRoom(
  host: HTMLElement,
  home: HTMLElement,
  mountOptions: RoomMountOptions = {},
): RoomController {
  const device = navigator as DeviceNavigator;
  const lifetime = new AbortController();
  const media = {
    motion: matchMedia("(prefers-reduced-motion: reduce)"),
    colors: matchMedia("(forced-colors: active)"),
    transparency: matchMedia("(prefers-reduced-transparency: reduce)"),
    print: matchMedia("print"),
  };
  const elements = [...home.querySelectorAll<HTMLElement>("[data-room-item]")];
  const current = home.querySelector<HTMLElement>("[data-room-current]");
  const controls = home.querySelector<HTMLElement>("[data-room-reading-controls]");
  const pagination = home.querySelector<HTMLElement>("[data-room-pagination]");
  const original = home.querySelector<HTMLAnchorElement>("[data-room-original]");
  const guide = home.querySelector<HTMLDetailsElement>("[data-room-guide]");
  const enter = home.querySelector<HTMLButtonElement>("[data-room-enter]");
  const cache = new Map<string, BookBlock[]>();
  let engine: RoomEngine | undefined;
  let pending: AbortController | undefined;
  let contentRequest: AbortController | undefined;
  let loadingId: string | null = null;
  let loadedBookId: string | null = null;
  let previousPhase: string | null = null;
  let idle: number | undefined;
  let idleIsTimeout = false;
  let hidden = false;
  let printing = false;
  let failed = false;
  let unsupportedWebGpu = false;
  let staticRequested = false;
  let selected: string | null = null;
  let studyCatalog: StudyCatalog = { articles: [], annuals: [], issues: [] };
  let studyControls: ReturnType<typeof import("./study-controls").mountStudyControls> | undefined;
  let coastOverlay: HTMLElement | null = null;
  let coastPrimary = false;
  let coastProbeStarted = false;
  let coastOpening = false;
  let coastDismissed = false;
  let activeChapter: StudyResult["chapter"];
  let catalogReady = false;
  const temporaryItems = new Map<string, RoomItem>();
  let displayedStudyIds = new Set<string>();

  function supportsRoom(): boolean {
    return (
      !hidden &&
      canEnhanceRoom({
        reducedMotion: media.motion.matches,
        forcedColors: media.colors.matches,
        reducedTransparency: media.transparency.matches,
        saveData: Boolean(device.connection?.saveData),
        memory: device.deviceMemory,
        printing: printing || media.print.matches,
      })
    );
  }

  function eligible(): boolean {
    return supportsRoom() && !failed && !staticRequested;
  }

  function syncEnterButton(): void {
    if (!enter) return;
    if (unsupportedWebGpu) {
      enter.hidden = true;
      return;
    }
    const state = home.dataset.roomState;
    const show = supportsRoom() && (state === "static" || state === "fallback");
    enter.hidden = !show;
    if (show) enter.textContent = failed ? "重试进入 3D 海景书房" : "进入 3D 海景书房";
  }

  function syncModeControls(): void {
    const locked = engine?.fpsLocked === true;
    const lockError = host.dataset.roomFpsError === "true";
    const fps = home.querySelector<HTMLButtonElement>('[data-room-action="fps"]');
    if (fps) {
      fps.setAttribute("aria-pressed", String(locked));
      fps.textContent = locked ? "释放鼠标" : "FPS 视角";
    }
    const status = home.querySelector<HTMLElement>("[data-room-fps-status]");
    if (status) {
      status.hidden = false;
      status.textContent = locked
        ? "FPS 视角：移动鼠标环视，WASD 移动，Shift 加速，点击地板自动寻路，回车/单击取书，Esc 释放鼠标。"
        : lockError
          ? "当前环境不允许锁定鼠标；可直接拖动画面环视、点击地板自动寻路，或用 WASD 移动、Shift 加速。"
          : "FPS 视角：双击画面或点“FPS 视角”锁定鼠标环视；拖动环视；点击地板自动寻路移动；WASD 移动，Shift 加速。";
    }
  }

  function items(): RoomItem[] {
    return [
      ...elements.flatMap((element) => {
        const item = projectRoomItem(
          element.dataset.roomItem ?? "",
          element.dataset.roomKind ?? "event",
          element.getBoundingClientRect(),
        );
        if (!item) return [];
        return [
          {
            ...item,
            title: element.querySelector("[data-reading-title]")?.textContent?.trim() ?? "",
            date: element.dataset.roomDate ?? element.querySelector("time")?.dateTime ?? "",
            source: element.querySelector("[data-source]")?.textContent?.trim() ?? "",
            summary:
              element.querySelector(".event-excerpt, .shelf-excerpt")?.textContent?.trim() ?? "",
          },
        ];
      }),
      ...temporaryItems.values(),
    ];
  }

  function cancelIdle(): void {
    if (idle === undefined) return;
    if (idleIsTimeout) clearTimeout(idle);
    else cancelIdleCallback(idle);
    idle = undefined;
  }

  function setStaticContentInert(inert: boolean): void {
    if (mountOptions.mode === "article") {
      if (mountOptions.underlay) mountOptions.underlay.inert = inert;
      return;
    }
    home.querySelectorAll<HTMLElement>(".stream-layout, .stream-more").forEach((element) => {
      element.inert = inert;
    });
  }

  function closeCoast(resume = true): void {
    if (!coastOverlay) return;
    const wasPrimary = coastPrimary;
    coastPrimary = false;
    coastOverlay.remove();
    coastOverlay = null;
    delete home?.dataset.roomCoast;
    delete host.dataset.roomCoast;
    if (wasPrimary && home?.dataset.roomState === "coast") {
      home.dataset.roomState = "static";
      setStaticContentInert(false);
      syncEnterButton();
    }
    if (resume) engine?.resume();
  }

  function enterRoomFromCoast(): void {
    coastDismissed = true;
    closeCoast(false);
    requestRoom();
  }

  async function openCoast(primary = false): Promise<void> {
    if (coastOverlay || coastOpening) return;
    coastOpening = true;
    try {
      const { createCoastOverlay } = await import("./coast-overlay");
      if (coastOverlay || (primary && coastDismissed)) return;
      coastPrimary = primary;
      const { element, focusPrimary } = createCoastOverlay(host.ownerDocument, {
        primary,
        onEnterRoom: enterRoomFromCoast,
        onClose: () => closeCoast(),
      });
      host.ownerDocument.body.appendChild(element);
      coastOverlay = element;
      home.dataset.roomCoast = "open";
      host.dataset.roomCoast = "open";
      if (primary) {
        home.dataset.roomState = "coast";
        setStaticContentInert(true);
        syncEnterButton();
      } else {
        engine?.pause();
      }
      focusPrimary();
    } finally {
      coastOpening = false;
    }
  }

  function shouldOpenCoastPrimary(): boolean {
    return mountOptions.mode !== "article" && !coastDismissed && !isRoom3dSearch(location.search);
  }

  async function openCoastPrimary(): Promise<void> {
    if (coastProbeStarted || coastOverlay || coastDismissed) return;
    if (!supportsRoom() || document.hidden) return;
    coastProbeStarted = true;
    try {
      const gpu = (
        navigator as Navigator & {
          gpu?: {
            requestAdapter(options?: Record<string, unknown>): Promise<unknown | null>;
          };
        }
      ).gpu;
      let adapter: unknown = null;
      if (gpu) {
        try {
          adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
        } catch {
          adapter = null;
        }
      }
      if (!supportsRoom() || document.hidden || coastDismissed) return;
      if (isRoom3dSearch(location.search)) {
        reconcile();
        return;
      }
      if (!gpu || !adapter) {
        unsupportedWebGpu = true;
        fallback();
        return;
      }
      await openCoast(true);
    } finally {
      coastProbeStarted = false;
    }
  }

  function stop(): void {
    closeCoast(false);
    const hadRoomFocus =
      host.contains(document.activeElement) ||
      Boolean(home.querySelector("[data-room-hud]")?.contains(document.activeElement));
    cancelIdle();
    pending?.abort();
    pending = undefined;
    contentRequest?.abort();
    contentRequest = undefined;
    loadingId = null;
    const room = engine;
    engine = undefined;
    studyControls?.destroy();
    studyControls = undefined;
    room?.destroy();
    delete home.dataset.roomReady;
    delete home.dataset.roomBookPhase;
    home.dataset.roomState = failed ? "fallback" : "static";
    setStaticContentInert(false);
    syncReadingState();
    syncEnterButton();
    if (hadRoomFocus && !hidden && !printing) {
      home.querySelector<HTMLAnchorElement>(".stream-intro-links a")?.focus();
    }
  }

  function fallback(): void {
    failed = true;
    stop();
    mountOptions.onFatalError?.();
  }

  function requestRoom(): void {
    if (!supportsRoom()) return;
    coastDismissed = true;
    closeCoast(false);
    failed = false;
    staticRequested = false;
    if (mountOptions.mode !== "article" && !isRoom3dSearch(location.search)) {
      history.pushState(null, "", withRoomView(location.href, true));
    }
    home.dataset.roomState = "loading";
    syncEnterButton();
    reconcile();
  }

  async function start(): Promise<void> {
    idle = undefined;
    if (document.hidden || !eligible() || engine || pending) return;
    const attempt = new AbortController();
    pending = attempt;
    home.dataset.roomState = "loading";
    syncEnterButton();
    try {
      // 3D 只走 WebGPU，不做 WebGL 回退；不支持 WebGPU 的浏览器直接保留 2D 模式。
      const gpu = (
        navigator as Navigator & {
          gpu?: {
            requestAdapter(options?: Record<string, unknown>): Promise<unknown | null>;
          };
        }
      ).gpu;
      let adapter: unknown = null;
      if (gpu) {
        try {
          adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
        } catch {
          adapter = null;
        }
      }
      if (attempt.signal.aborted || document.hidden || !eligible()) return;
      if (!gpu || !adapter) {
        unsupportedWebGpu = true;
        fallback();
        return;
      }

      if (!catalogReady) {
        const response = await fetch("/reader/catalog.json", {
          signal: AbortSignal.any([attempt.signal, AbortSignal.timeout(8000)]),
        });
        if (!response.ok) throw new Error(`目录 HTTP ${response.status}`);
        const rawCatalog: unknown = await response.json();
        if (attempt.signal.aborted || document.hidden || !eligible()) return;
        const { decodeStudyCatalog } = await import("./study-index");
        studyCatalog = decodeStudyCatalog(rawCatalog);
        if (
          !studyCatalog.annuals.length &&
          !studyCatalog.articles.length &&
          !studyCatalog.issues.length
        ) {
          throw new Error("藏书目录为空");
        }
        catalogReady = true;
      }
      if (attempt.signal.aborted || document.hidden || !eligible()) return;
      const [{ visibleStudyEntries }, { mountStudyControls }] = await Promise.all([
        import("./study-index"),
        import("./study-controls"),
      ]);
      displayedStudyIds = new Set(visibleStudyEntries(studyCatalog).map((entry) => entry.id));
      const { createRoomEngine } = await import("./engine");
      if (attempt.signal.aborted || document.hidden || !eligible()) return;
      const room = await createRoomEngine(host, {
        items:
          studyCatalog.annuals.length || studyCatalog.articles.length || studyCatalog.issues.length
            ? [...visibleStudyEntries(studyCatalog), ...temporaryItems.values()]
            : items(),
        maxPixelRatio: 2,
        dark: document.documentElement.classList.contains("dark"),
        selectedId: selected,
        signal: attempt.signal,
        onSelect: select,
        onActivate: (id) => void activate(id),
        onBookState: () => queueMicrotask(syncReadingState),
        onContextLost: fallback,
        onError: fallback,
        onComputerRequest: () => studyControls?.showComputer("desktop"),
      });
      if (attempt.signal.aborted || !eligible()) {
        room.destroy();
        return;
      }
      engine = room;
      studyControls = mountStudyControls(home, host, room, studyCatalog, {
        onRange: (entries) => {
          if (room.bookPhase !== "shelf") return false;
          displayedStudyIds = new Set(entries.map((entry) => entry.id));
          temporaryItems.clear();
          room.updateItems(entries);
          return true;
        },
        onRead: (result) => {
          void activate(result.book.id, result.chapter);
        },
      });
      home.dataset.roomReady = "true";
      home.dataset.roomState = "ready";
      setStaticContentInert(true);
      syncReadingState();
      syncModeControls();
      if (mountOptions.initialBookPath) {
        const targetPath = mountOptions.initialBookPath;
        const targetPage = mountOptions.initialPageIndex ?? null;
        void (async () => {
          const { resolveStudyResult } = await import("./study-index");
          const resolved = resolveStudyResult(studyCatalog, targetPath);
          const bookId = resolved?.book.id ?? targetPath;
          if (!displayedStudyIds.has(bookId)) {
            const entry = resolved?.book;
            if (!entry) return;
            if (!room.presentBook(entry, { returnToComputer: false })) return;
            temporaryItems.set(entry.id, entry);
          }
          await activate(bookId, resolved?.chapter, targetPage ?? undefined);
        })();
      }
    } catch (error) {
      if (!attempt.signal.aborted) {
        if ((error as { code?: string } | null)?.code === "webgpu-unavailable") {
          unsupportedWebGpu = true;
        }
        fallback();
      }
    } finally {
      if (pending === attempt) pending = undefined;
    }
  }

  function reconcile(): void {
    if (!eligible()) {
      stop();
      return;
    }
    if (document.hidden) {
      engine?.pause();
      return;
    }
    if (coastOverlay) return;
    if (shouldOpenCoastPrimary()) {
      void openCoastPrimary();
      return;
    }
    engine?.resume();
    if (engine || pending || idle !== undefined) return;
    // Start immediately once the module is evaluated; heavy AVIF/glTF decoding is already
    // asynchronous, and waiting for window load / fonts / idle only lengthened the 2D flash.
    void start();
  }

  function select(id: string | null): void {
    selected = id;
    syncReadingState();
  }

  function syncReadingState(): void {
    const id = engine?.openBookId ?? null;
    const phase = engine?.bookPhase ?? "shelf";
    if (engine) home.dataset.roomBookPhase = phase;
    else delete home.dataset.roomBookPhase;
    if (phase === "shelf" && previousPhase !== null && previousPhase !== "shelf") {
      studyControls?.refresh();
      if (engine?.computerFocused) studyControls?.showComputer();
    }
    previousPhase = phase;
    const reading = Boolean(id) && phase === "reading";
    if (!reading && engine && controls?.contains(document.activeElement)) host.focus();
    if (controls) controls.hidden = !reading;
    if (original) {
      original.hidden = !reading;
      if (id) original.href = activeChapter?.id ?? id;
      else original.removeAttribute("href");
    }
    if (pagination) {
      const page = (engine?.pageIndex ?? 0) + 1;
      const count = Math.max(1, engine?.pageCount ?? 1);
      const last = Math.min(count, page + (host.dataset.roomBookLayout === "spread" ? 1 : 0));
      pagination.textContent = reading
        ? loadingId === id
          ? "载入中"
          : `${page === last ? page : `${page}–${last}`} / ${count}`
        : "";
    }
    const entry = elements.find((element) => element.dataset.roomItem === (id ?? selected));
    const catalogEntry = [...studyCatalog.annuals, ...studyCatalog.issues].find(
      (item) => item.id === (id ?? selected),
    );
    const title =
      entry?.querySelector("[data-reading-title]")?.textContent?.trim() ?? catalogEntry?.title;
    if (current) current.textContent = title ?? "海景书房 · 文章与事件月刊";
    syncRoomTools();
    if (!id) {
      loadedBookId = null;
      activeChapter = undefined;
      temporaryItems.clear();
      if (loadingId) {
        contentRequest?.abort();
        contentRequest = undefined;
        loadingId = null;
      }
    }
  }

  async function activate(
    id: string,
    chapter?: StudyResult["chapter"],
    targetPageIndex?: number,
  ): Promise<void> {
    activeChapter = chapter;
    const room = engine;
    const entry = [...studyCatalog.annuals, ...studyCatalog.issues].find((item) => item.id === id);
    if (!room || (!entry && !elements.some((element) => element.dataset.roomItem === id))) return;
    if (!room.selectedId && room.openBookId !== id) room.setSelected(id);
    if (room.openBookId !== id) {
      if (room.bookPhase !== "shelf") return;
      if (!displayedStudyIds.has(id)) {
        const item = entry ?? temporaryItems.get(id);
        if (!item || !room.presentBook(item, { returnToComputer: room.computerFocused })) return;
        temporaryItems.set(id, item);
      }
      if (!room.openBookAt(id)) return;
    }
    if (guide) guide.open = false;
    syncReadingState();
    const applyTarget = (): void => {
      if (targetPageIndex !== undefined) room.gotoPage(targetPageIndex);
      else if (chapter) room.gotoChapter(chapter.title);
    };
    if (loadedBookId === id) {
      applyTarget();
      return;
    }
    const cached = cache.get(id);
    if (cached) {
      loadedBookId = id;
      room.setBookContent(id, cached);
      applyTarget();
      return;
    }
    if (loadingId === id && contentRequest && !contentRequest.signal.aborted) return;
    contentRequest?.abort();
    const request = new AbortController();
    contentRequest = request;
    loadingId = id;
    try {
      const url = new URL(id, location.origin);
      if (url.origin !== location.origin) throw new Error("书册不属于本站");
      const response = await fetch(url, { signal: request.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const parsed = new DOMParser().parseFromString(await response.text(), "text/html");
      const body = parsed.querySelector<HTMLElement>(".read-body");
      if (!body) throw new Error("正文不存在");
      const blocks: BookBlock[] = [];
      const title = parsed.querySelector(".article-head h1")?.textContent?.trim();
      const preview = parsed.querySelector(".article-dek")?.textContent?.trim();
      if (title) blocks.push({ type: "heading", level: 1, text: title });
      if (preview) blocks.push({ type: "quote", text: preview });
      const { extractBookContent } = await import("./book-content");
      blocks.push(...extractBookContent(body, url.href));
      if (blocks.length === 0) blocks.push({ type: "paragraph", text: "这本书暂时没有正文。" });
      if (request.signal.aborted || engine !== room) return;
      cache.set(id, blocks);
      // 月刊内容较长且体量大，只缓存一本；单篇文章保留小型 LRU。
      const limit = entry?.kind === "event-volume" || entry?.kind === "annual-volume" ? 1 : 4;
      while (cache.size > limit) cache.delete(cache.keys().next().value!);
      if (room.openBookId === id) {
        loadedBookId = id;
        room.setBookContent(id, blocks);
        applyTarget();
      }
    } catch {
      if (!request.signal.aborted && engine === room && room.openBookId === id) {
        room.setBookContent(id, [
          { type: "paragraph", text: "正文暂时无法载入。可使用下方的原文入口继续阅读。" },
        ]);
      }
    } finally {
      if (contentRequest === request) {
        contentRequest = undefined;
        loadingId = null;
      }
      syncReadingState();
    }
  }

  async function shareRoom(): Promise<void> {
    const room = engine;
    if (!room) return;
    const sharePath =
      mountOptions.sharePath ?? (mountOptions.mode === "article" ? location.pathname : null);
    const url = buildRoomShareUrl({
      origin: location.origin,
      pathname: location.pathname,
      sharePath,
      openBookPath: room.openBookId,
      pageIndex: room.openBookId ? room.pageIndex : null,
    });
    host.dataset.roomShareUrl = url;
    const status = home.querySelector<HTMLElement>("[data-room-share-status]");
    const announce = (text: string) => {
      if (status) {
        status.hidden = false;
        status.textContent = text;
      }
    };
    try {
      const share = navigator.share?.bind(navigator);
      if (share) {
        await share({ title: document.title, url });
        announce("已分享 3D 阅读链接");
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      announce("已复制 3D 阅读链接");
    } catch {
      try {
        const input = document.createElement("textarea");
        input.value = url;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        input.remove();
        announce("已复制 3D 阅读链接");
      } catch {
        announce("分享链接已生成，请手动复制");
      }
    }
  }

  function syncRoomTools(): void {
    const room = engine;
    for (const audioButton of home.querySelectorAll<HTMLButtonElement>(
      '[data-room-action="chime-audio"]',
    )) {
      const enabled = room?.chimeAudioEnabled ?? true;
      audioButton.setAttribute("aria-pressed", String(enabled));
      audioButton.textContent = enabled ? "风铃" : "风铃静音";
    }
    if (room) {
      const state = room.fishingState ?? "idle";
      const label =
        state === "idle"
          ? "钓鱼"
          : state === "casting"
            ? "抛竿中"
            : state === "waiting"
              ? "收竿"
              : state === "bite"
                ? "咬钩·提竿"
                : state === "reeling"
                  ? "收线中"
                  : state === "caught"
                    ? "已钓到"
                    : "鱼跑了";
      const interactive = state === "idle" || state === "waiting" || state === "bite";
      for (const fishingButton of home.querySelectorAll<HTMLButtonElement>(
        "[data-room-fishing-action]",
      )) {
        fishingButton.textContent = label;
        fishingButton.dataset.roomFishingState = state;
        fishingButton.setAttribute("aria-pressed", String(state !== "idle"));
        fishingButton.disabled = !interactive;
      }
    }
    const quick = home.querySelector<HTMLElement>("[data-room-quick-controls]");
    if (quick) quick.hidden = room?.bookPhase === "reading";
  }

  const options = { signal: lifetime.signal };
  home.querySelector("[data-room-hud]")?.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>("[data-room-action]");
      if (!button) return;
      const action = button.dataset.roomAction;
      if (action === "static") {
        staticRequested = true;
        stop();
        if (mountOptions.mode === "article") {
          mountOptions.onRequestExit?.();
        } else {
          if (isRoom3dSearch(location.search)) {
            history.replaceState(null, "", withoutRoomView(location.href));
          }
          home.querySelector<HTMLAnchorElement>(".stream-intro-links a")?.focus();
        }
      } else if (action === "computer") {
        studyControls?.showComputer("library");
      } else if (action === "coast") {
        void openCoast();
      } else if (action === "sea" || action === "look-sea") {
        engine?.lookAtSea();
      } else if (action === "fps") {
        engine?.toggleFpsControl();
        syncModeControls();
      } else if (action === "sensor") {
        if (engine) {
          void engine.enableSensor().then((state) => {
            const status = home.querySelector<HTMLElement>("[data-room-sensor-status]");
            if (status)
              status.textContent =
                state === "active"
                  ? "姿态控制已启用；转动设备可轻量调整视角。"
                  : state === "denied"
                    ? "姿态权限未获准；仍可用点击和拖动控制。"
                    : "此浏览器不支持姿态控制；点击操作仍完整可用。";
          });
        }
      } else if (action === "sensor-calibrate") {
        engine?.calibrateSensor();
        const status = home.querySelector<HTMLElement>("[data-room-sensor-status]");
        if (status) status.textContent = "已校准当前朝向。";
      } else if (action === "sensor-off") {
        engine?.disableSensor();
        const status = home.querySelector<HTMLElement>("[data-room-sensor-status]");
        if (status) status.textContent = "姿态控制已关闭。";
      } else if (action === "focus-reading") {
        engine?.focusReading();
      } else if (action === "zoom-in" || action === "zoom-out") {
        engine?.zoomReading(action === "zoom-in" ? 1 : -1);
      } else if (action === "share") {
        void shareRoom();
      } else if (action === "fishing") {
        engine?.toggleFishing?.();
      } else if (action === "chime-audio") {
        engine?.toggleChimeAudio?.();
      } else if (action === "chime-nudge") {
        engine?.nudgeChime?.();
      } else if (action === "close") {
        engine?.closeBook();
      } else if (action === "next" || action === "previous") {
        if (action === "next") engine?.nextPage();
        else engine?.prevPage();
      } else if (action === "next-book" || action === "previous-book") {
        engine?.cycleSelection(action === "next-book" ? 1 : -1);
      } else if (action === "take") {
        const id = engine?.selectedId;
        if (id) void activate(id);
      }
      syncReadingState();
      syncModeControls();
      syncRoomTools();
      if (
        action !== "static" &&
        action !== "computer" &&
        action !== "fps" &&
        action !== "coast" &&
        engine
      )
        host.focus({ preventScroll: true });
    },
    options,
  );
  enter?.addEventListener("click", requestRoom, options);
  host.addEventListener("roomfpschange", syncModeControls, options);
  window.addEventListener("resize", reconcile, options);
  Object.values(media).forEach((query) => query.addEventListener("change", reconcile, options));
  device.connection?.addEventListener("change", reconcile, options);
  document.addEventListener("visibilitychange", reconcile, options);
  window.addEventListener(
    "beforeprint",
    () => {
      printing = true;
      stop();
    },
    options,
  );
  window.addEventListener(
    "afterprint",
    () => {
      printing = false;
      reconcile();
    },
    options,
  );
  window.addEventListener(
    "pagehide",
    (event) => {
      hidden = true;
      stop();
      if (!event.persisted) {
        lifetime.abort();
        theme.disconnect();
      }
    },
    options,
  );
  window.addEventListener(
    "pageshow",
    () => {
      hidden = false;
      reconcile();
    },
    options,
  );
  const theme = new MutationObserver(() =>
    engine?.setTheme(document.documentElement.classList.contains("dark")),
  );
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  host.addEventListener("roomfishingchange", syncRoomTools, options);
  host.addEventListener("roomchimechange", syncRoomTools, options);
  syncEnterButton();
  syncModeControls();
  syncRoomTools();
  reconcile();
  return {
    destroy() {
      lifetime.abort();
      theme.disconnect();
      stop();
    },
    engine() {
      return engine;
    },
  };
}

/** 文章/月刊/年卷 2D 页上的 3D overlay（由 reader-island 动态加载后调用）。 */
export function openArticleRoom(
  underlay: HTMLElement | null,
  options: { onExit: () => void; onError?: () => void },
): { destroy(): void } {
  const root = document.createElement("div");
  root.className = "stream-home spatial-room-overlay";
  root.dataset.roomOverlay = "";
  root.style.cssText =
    "position:fixed;inset:0;z-index:60;margin:0;padding:0;overflow:hidden;background:var(--bg);";
  root.innerHTML = `
    <div class="spatial-room" data-spatial-room tabindex="0" role="application" aria-label="3D 海景书房：拖动或双击锁定环视，WASD 移动，点击地板寻路，点击书页翻页，滚动阅读杂志。">
      <span class="spatial-crosshair" aria-hidden="true"></span>
    </div>
    <div class="spatial-hud" data-room-hud>
      <p class="spatial-hud-current" data-room-current aria-live="polite">海景书房 · 3D 阅读</p>
      <div class="spatial-reading-controls" data-room-reading-controls hidden aria-label="书册阅读">
        <button type="button" data-room-action="zoom-out" aria-label="缩小书页">A−</button>
        <button type="button" data-room-action="zoom-in" aria-label="放大书页">A+</button>
        <button type="button" data-room-action="previous" aria-label="上一页">上一页</button>
        <span data-room-pagination aria-live="polite"></span>
        <button type="button" data-room-action="next" aria-label="下一页">下一页</button>
        <button type="button" data-room-action="sea" aria-label="抬眼看海">看海</button>
        <button type="button" data-room-action="share" aria-label="分享 3D 阅读链接">分享</button>
        <button type="button" data-room-action="fishing" data-room-fishing-action aria-label="钓鱼">钓鱼</button>
        <button type="button" data-room-action="chime-audio" data-room-chime-audio aria-pressed="true" aria-label="风铃声音">风铃</button>
        <button type="button" data-room-action="coast" aria-label="去海岸漫步">海岸</button>
        <button type="button" data-room-action="close" aria-label="合书放回">放回</button>
        <button type="button" data-room-action="static" aria-label="返回 2D 阅读">2D 阅读</button>
      </div>
      <div class="spatial-reading-controls spatial-quick-controls" data-room-quick-controls aria-label="空间工具">
        <button type="button" data-room-action="share">分享</button>
        <button type="button" data-room-action="fishing" data-room-fishing-action>钓鱼</button>
        <button type="button" data-room-action="chime-audio" data-room-chime-audio aria-pressed="true">风铃</button>
        <button type="button" data-room-action="coast">海岸</button>
        <button type="button" data-room-action="static">2D 阅读</button>
      </div>
      <details class="spatial-room-guide" name="room-tools" data-room-guide>
        <summary><span class="spatial-hud-orb" aria-hidden="true"></span>指引</summary>
        <div class="spatial-hud-panel">
          <p class="spatial-hud-help">FPS 视角：拖动环视，双击或点“FPS 视角”锁定鼠标；点击地板自动寻路；WASD 移动，Shift 加速；点击书页左右翻页；事件月刊用滚轮或纵向拖动阅读 3 列 4 开杂志，列底继续滚动自动移到下一列顶部。</p>
          <p class="spatial-hud-help" data-room-fps-status hidden></p>
          <div class="spatial-hud-actions" aria-label="镜头与工具">
            <button type="button" data-room-action="fps" aria-pressed="false">FPS 视角</button>
            <button type="button" data-room-action="chime-nudge">轻摇风铃</button>
            <button type="button" data-room-action="look-sea">看海</button>
            <button type="button" data-room-action="focus-reading">专注</button>
            <button type="button" data-room-action="coast">去海岸</button>
            <button type="button" data-room-action="sensor">启用姿态</button>
            <button type="button" data-room-action="sensor-calibrate">校准</button>
            <button type="button" data-room-action="sensor-off">关闭姿态</button>
          </div>
          <p data-room-sensor-status role="status">姿态控制需主动授权；拒绝或不可用时不影响点击与键盘。</p>
          <div class="spatial-hud-actions" aria-label="选择书册">
            <button type="button" data-room-action="previous-book">上一本</button>
            <button type="button" data-room-action="take">取书</button>
            <button type="button" data-room-action="next-book">下一本</button>
          </div>
        </div>
      </details>
      <p class="spatial-reading-controls spatial-hud-status" data-room-share-status role="status" hidden></p>
    </div>`;
  document.body.appendChild(root);
  const host = root.querySelector<HTMLElement>("[data-spatial-room]");
  if (!host) {
    root.remove();
    options.onError?.();
    return { destroy() {} };
  }
  const controller = mountRoom(host, root, {
    mode: "article",
    underlay,
    onRequestExit: options.onExit,
    onFatalError: options.onError,
    initialBookPath: location.pathname,
    initialPageIndex: parseRoomPage(location.search),
    sharePath: location.pathname,
  });
  return {
    destroy() {
      controller.destroy();
      root.remove();
    },
  };
}
