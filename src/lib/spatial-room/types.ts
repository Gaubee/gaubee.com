/**
 * Framework-free contract for the first-person spatial archive room (2026-12 redesign).
 *
 * The engine is the visible primary surface: a native Gelatin WebGPU room whose event papers and
 * article book volumes are real meshes/textures in world space. Browsers without WebGPU stay
 * in the static 2D reading mode (there is no WebGL fallback). Nothing here depends on DOM rectangles: callers may keep passing the legacy
 * `x/y/width/height` fields, but the engine lays objects out in the room and never projects
 * them back onto the page.
 *
 * The SSG DOM stays available as the no-JS / no-GPU / assistive-technology path. The canvas is
 * the enhanced path only.
 */

import type { BookBlock } from "./book-content";
import type { BookPhase } from "./book-motion";
import type { ChapterTarget } from "./chapter-map";
import type { FishingCatch, FishingPhase } from "./fishing";
import type { PageFocus, PageTurnState } from "./page-turn";
export type {
  BookBlock,
  BookPhase,
  ChapterTarget,
  FishingCatch,
  FishingPhase,
  PageFocus,
  PageTurnState,
};

/** Legacy rectangle space marker. Kept for callers that still project DOM rects. */
export type RoomCoordinateSpace = "host" | "viewport" | "document";

/** Projection used by the 3D camera. */
export type RoomCameraMode = "perspective" | "orthographic";
export type RoomBackend = "webgpu";
export type RoomQuality = "cinema" | "standard";
/** Single FPS-style free-look interaction; the old click-only immersive mode was removed. */
export type RoomInteractionMode = "free";

/**
 * One chapter entry of a monthly event volume.
 *
 * `startBlock` is the stable source index into `BookBlock[]`; after pagination the engine maps
 * it to a page. A producer that already knows the page may pass `startPage`.
 */
export interface RoomChapter {
  id: string;
  title: string;
  /** Zero-based index into the source block sequence. */
  startBlock: number;
  /** Optional already-paginated zero-based page index. */
  startPage?: number;
}

/**
 * One archive object.
 *
 * `id` is the canonical link href (`<a href>`) of the corresponding readable content, so
 * selection, activation and navigation stay keyed by the real destination rather than an
 * engine-local counter.
 */
export interface RoomItem {
  /** Canonical link href of the corresponding DOM entry. */
  id: string;
  /**
   * Content kind from the source page. `article`/`book` becomes a spine-out book volume,
   * `event-volume` becomes a monthly issue on the cover-out magazine rack, `date`/`day`
   * becomes a date plaque, every other value becomes an event book.
   */
  kind: string;
  /**
   * Legacy DOM rectangle fields. They are optional and do **not** place the object: the
   * engine arranges archive objects in the seaside study. They remain accepted so existing
   * adapters keep compiling.
   */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  /** Legacy depth hint. Unused by the spatial layout. */
  depth?: number;
  /** Title drawn on the 3D content surface. */
  title?: string;
  /** Human-readable date label, e.g. `2026-12-14`. */
  date?: string;
  /** Source/kind label, e.g. `X 日报`, `GitHub`, `归档`. */
  source?: string;
  /** Short excerpt/summary drawn on the content surface. */
  summary?: string;
  /** Canonical URL. Defaults to `id` when it already looks like a path/href. */
  url?: string;
  /** Optional chapter label for a monthly event volume. */
  chapter?: string;
  /** Optional 0-based starting page for the volume/book. */
  page?: number;
  /** Optional chapter table used by computer search and `chapterTargets()`. */
  chapters?: readonly RoomChapter[];
  /**
   * Pre-paginated article body pages as plain text.
   *
   * The caller owns fetching and pagination: on article activation the engine opens the book
   * and calls `onActivate(id)`; when the fetch finishes it calls `setBookPages(id, pages)`.
   * Supplied pages are re-flowed to the actual 3D page capacity so no page tail is clipped.
   */
  pages?: readonly string[];
}

export type RoomEngineErrorCode =
  | "aborted"
  | "gpu-unavailable"
  | "webgpu-unavailable"
  | "init-failed"
  | "render-failed";

/** Structural view of the error thrown by `createRoomEngine`. */
export interface RoomEngineFailure extends Error {
  readonly code: RoomEngineErrorCode;
  readonly cause?: unknown;
}

/** A screen-space point in CSS pixels relative to the room host's top-left corner. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/**
 * Projected world-space laptop screen.
 *
 * `corners` are the four screen corners in the order seen on screen: top-left, top-right,
 * bottom-right, bottom-left. They are the real perspective projection of the 3D quad, so a
 * DOM screen component can use `clip-path: polygon(...)` or a four-corner transform instead
 * of pretending to be a fixed modal.
 */
export interface ComputerScreenQuad {
  corners: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint];
  /** World-space screen size in metres, for the DOM component's aspect ratio. */
  widget: { width: number; height: number };
  /** Room host size in CSS pixels at projection time. */
  viewport: { width: number; height: number };
}

export type ComputerMode = "idle" | "entering" | "active" | "leaving";

export interface PresentBookOptions {
  /** After the temporary volume is returned, focus the laptop again. Default `true` when opened from computer focus. */
  returnToComputer?: boolean;
}

export interface OpenBookTarget {
  pageIndex?: number;
  chapterId?: string;
  blockIndex?: number;
}

export interface RoomEngineOptions {
  /** Initial archive objects. */
  items?: readonly RoomItem[];
  /** Draw the darker archive palette. Default `false`. */
  dark?: boolean;
  /** Highlight one item by its `RoomItem.id` (the canonical href). */
  selectedId?: string | null;
  /**
   * Kept for compatibility with DOM-rect callers. The first-person engine lays objects out in
   * world space and does not project DOM rectangles, so `x/y/width/height` are ignored.
   */
  coordinateSpace?: RoomCoordinateSpace;
  /**
   * Camera projection. Default `"perspective"`. The camera is a hand-written first-person camera whose position/yaw/pitch persist
   * across resize; free mode additionally supports optional pointer-lock mouse look.
   */
  camera?: RoomCameraMode;
  /** Upper bound for device pixel ratio. Default `2`. */
  maxPixelRatio?: number;
  /**
   * Stop the continuous ticker and render only on demand. The caller should set this from
   * `prefers-reduced-motion`; camera moves and book opening still apply instantly.
   */
  reducedMotion?: boolean;
  /**
   * Accept WASD/arrow movement, R/F previous/next object cycling, Enter/Space activation,
   * Escape close and PageUp/PageDown paging while the room has keyboard focus. Default `true`.
   * Tab/Shift+Tab are left untouched so the focusable HUD stays reachable.
   */
  keyboard?: boolean;
  /** Cancels a pending asynchronous initialization and owns its lifetime. */
  signal?: AbortSignal;
  /** The GPU context/device was lost; the caller should treat the canvas as inert. */
  onContextLost?: () => void;
  /** The GPU context was restored; the engine redraws every content texture automatically. */
  onContextRestored?: () => void;
  /** A runtime render failure that could not be recovered. */
  onError?: (error: RoomEngineFailure) => void;
  /** Initialization progress in 0..100 with a short stage label (for the loading screen). */
  onProgress?: (percent: number, label: string) => void;
  /**
   * A 3D content object was hovered/focused in the canvas. `null` means the pointer left all
   * content. Programmatic `setSelected` does not echo this callback.
   */
  onSelect?: (id: string | null) => void;
  /**
   * A 3D content object was activated by pointer/touch/keyboard. Article objects have already
   * opened their book when this fires; callers fetch pages/blocks and then call
   * `setBookContent` (or the legacy `setBookPages`).
   */
  onActivate?: (id: string) => void;
  /**
   * The book phase, open book id or rendered page changed. The callback is deliberately
   * parameterless: HUD controllers read `bookPhase`, `openBookId`, `pageIndex` and `pageCount`
   * from the engine, so no duplicate state can drift. Called synchronously after state changes
   * (including animation phase transitions driven by the ticker).
   */
  onBookState?: () => void;
  /**
   * The laptop was activated. The engine has already started `focusComputer()`; the caller
   * opens its DOM screen component (mapped with `computerScreenQuad()` /
   * `subscribeComputerScreen`). Call `leaveComputer()` to close it.
   */
  onComputerRequest?: () => void;
  /**
   * Convenience subscription for the laptop screen projection. Same value as
   * `computerScreenQuad()`; called on creation, while the camera moves (only when a corner
   * shifts by at least half a CSS pixel), on resize/DPR/theme changes and with `null` when
   * the screen leaves the view.
   */
  onComputerScreen?: (quad: ComputerScreenQuad | null) => void;
}

/**
 * The engine surface. All methods are safe no-ops after `destroy()`.
 *
 * The canvas is the primary spatial surface, but stays `aria-hidden` and without a tab stop:
 * the semantic SSG DOM remains the accessible path. Keyboard shortcuts are active while the
 * focusable host or canvas has focus, or while the pointer is inside the room.
 *
 * The engine writes test/diagnostic dataset attributes on the host (removed on `destroy()`):
 * - `data-room-scene="world"`
 * - `data-room-world="world"` (content root is durable world space)
 * - `data-room-items`: world item count
 * - `data-room-surfaces`: textured content `Mesh3D` count (one per item)
 * - `data-room-book-surfaces`: open-book page plane count (2)
 * - `data-room-book-layout="spread|single"` (portrait shows one page)
 * - `data-room-textures`: live ContainerTexture count (one per item plus two book pages)
 * - `data-room-canvas-ready="true"` / `data-room-interactive="true|false"`
 * - `data-room-selected`: selected id (empty string = none)
 * - `data-room-book-open="true|false"` / `data-room-open-book`: open article id
 * - `data-room-book-phase`: `shelf|taking|opening|reading|closing|returning`
 * - `data-room-shelf-order`: JSON array of `{id,date}` in real shelf order
 * - `data-room-shelf-count`: placed book count
 * - `data-room-page-blocks`: JSON array of block types rendered on the visible pages
 * - `data-room-reading-bounds`: JSON `{x,y,width,height}` of the visible page spread
 * - `data-room-selected-hit`: JSON `{id,x,y,width,height}` of the selected spine's pickable bounds
 * - `data-room-page` / `data-room-page-count`: current page cursor and rendered page count
 * - `data-room-page-turn`: `idle|focus|turning` physical leaf/focus state
 * - `data-room-page-focus`: `left|right` portrait focal page
 * - `data-room-volume-order` / `data-room-volume-count`: cover-out monthly rack
 * - `data-room-computer` / `data-room-computer-quad`: laptop focus state and projected screen quad
 * - `data-room-html-backend` / `data-room-html-page-count`: `native-html|compat|loading`
 *   (`native-html` only after a real Chrome 157+ HTML-in-Canvas paint succeeded)
 * - `data-room-camera`: `x,y,z,yaw,pitch` (world space)
 * - `data-room-interaction`: always `free` (single FPS mode); `data-room-fps`: `true|false`; `data-room-fps-error`: `true` when pointer lock was rejected
 * - `data-room-page-backend`: `pending|native-html-canvas|html-foreignobject|canvas-compat`
 *   (native HTML-in-Canvas 2D page canvas, or the SVG foreignObject / Canvas2D texture fallback)
 * - `data-room-page-profile`: `desktop|tablet|phone` book typography profile
 * - `data-room-page-interaction`: `native-html-canvas|dom-fallback` live HTML page interaction path
 * - `data-room-page-overlay`: `active|hidden` projected page overlay for links/selection
 * - `data-room-walk`: `idle|walking`; `data-room-walk-path`: last planned A* floor path JSON
 * - `data-room-book-format`: `book|magazine`; `data-room-magazine-column` (1..3); `data-room-magazine-scroll` (layout px)
 * - `data-room-fishing` / `data-room-fishing-state`: `idle|casting|waiting|bite|reeling|caught|escaped`
 * - `data-room-fishing-catches` / `data-room-fishing-catch`: session count and last catch summary
 * - `data-room-chime-audio`: `on|off`; `data-room-chime-hits`: physical collision count
 * - `data-room-antialias`: `msaa|off`（读取 viewer 实际 MSAA 采样数）；`data-room-dpr`: active renderer pixel ratio
 * - `data-room-quality`: `cinema`（WebGPU 最高画质档）；`data-room-lighting`: 光照与后处理组合诊断
 * - `data-room-paper` / `data-room-book` / `data-room-date`: category counts (auxiliary only;
 *   use `data-room-items` / `data-room-surfaces` for the real spatial content count)
 */
export interface RoomEngine {
  readonly canvas: HTMLCanvasElement;
  readonly backend: RoomBackend;
  readonly quality: RoomQuality;
  readonly interactionMode: RoomInteractionMode;
  /** True while the canvas holds pointer lock in FPS-style free look. */
  readonly fpsLocked: boolean;
  /** True while the render loop is stopped (including reduced motion). */
  readonly paused: boolean;
  readonly destroyed: boolean;
  /** Currently highlighted object id, or `null`. */
  readonly selectedId: string | null;
  /** Article/event book being taken or read, or `null` while every book is shelved. */
  readonly openBookId: string | null;
  /** Single source of truth for the take/open/read/close/return animation. */
  readonly bookPhase: BookPhase;
  /** Current page cursor (0-based); landscape spreads begin on even page numbers. */
  readonly pageIndex: number;
  /** Number of rendered book pages after fitting the supplied text/blocks to the 3D page. */
  readonly pageCount: number;
  /** Portrait focal page (`left`/`right`); landscape always reports `left`. */
  readonly pageFocus: PageFocus;
  /** Single source of truth for the physical leaf/focus animation. */
  readonly pageTurnState: PageTurnState;
  /** Laptop focus state; `entering`/`active` both report `true` from `computerFocused`. */
  readonly computerMode: ComputerMode;
  readonly computerFocused: boolean;
  /** Current 3D fishing simulation phase (independent of book phase). */
  readonly fishingState: FishingPhase;
  readonly fishingCatches: number;
  readonly fishingLastCatch: FishingCatch | null;
  /** Whether synthesized wind-chime audio is enabled. */
  readonly chimeAudioEnabled: boolean;
  /** Whether the procedural coastal soundscape is enabled (wet/weather noise, birds, gulls, falls). */
  readonly ambientAudioEnabled: boolean;
  /** Ambient soundscape state: `off` | `locked` (awaiting first gesture) | `on`. */
  readonly ambientAudioState: string;
  updateItems(items: readonly RoomItem[]): void;
  setTheme(dark: boolean): void;
  setSelected(id: string | null): void;
  /**
   * Turns the camera toward the selected shelf item and, when it is far away, walks to a safe
   * viewing distance (never closer than ~1 m and never through furniture). Returns `false` when
   * nothing selectable is currently on the shelf. Intended for explicit HUD/index clicks; hover
   * or pointer selection should stay non-moving.
   */
  focusSelected(): boolean;
  /**
   * Replaces the structured body for one book. Blocks are kept in a small LRU (the open book and
   * the most recently used bodies), never duplicated across every shelf record. If that book is
   * open, its pages are re-laid out and redrawn.
   */
  setBookContent(id: string, blocks: readonly BookBlock[]): void;
  /**
   * Legacy plain-text pages. Kept for callers that have not migrated to `setBookContent`; the
   * strings become paragraph blocks, never a flattened page dump.
   */
  setBookPages(id: string, pages: readonly string[]): void;
  /** Opens a book in world space, takes it off its slot and moves the camera to its reading pose. */
  openBook(id: string): boolean;
  /**
   * Opens a book or temporary search result at a page/chapter/block. The target resolves once
   * pagination is available; `chapterId` uses `RoomItem.chapters`, `blockIndex` maps through
   * chapter starts, and a plain number is a zero-based page index.
   */
  openBookAt(id: string, target?: number | OpenBookTarget): boolean;
  /** Closes the open book: cover closes, the same volume returns to its slot, camera pose restores. */
  closeBook(): void;
  /** Advances one readable step (portrait focus first, then the physical leaf flip). */
  nextPage(): boolean;
  /** Starts/toggles/cancels the leisure fishing simulation; works while reading. */
  startFishing(): boolean;
  toggleFishing(): void;
  strikeFishing(): void;
  cancelFishing(): void;
  toggleChimeAudio(): void;
  nudgeChime(): void;
  /** Toggles the synthesized coastal soundscape (unlocks browser audio on first gesture). */
  toggleAmbientAudio(): void;
  /** Turns the camera (or returns from a book) toward the waterfall crag in the bay. */
  lookAtWaterfall(): void;
  /** Goes back one readable step. */
  prevPage(): boolean;
  /** Jumps to a zero-based page index while reading and commits any in-flight leaf. */
  gotoPage(index: number): void;
  /**
   * Finds the compat/native page whose heading matches `title` and jumps there. Returns false
   * when no heading matches; never guesses from a ratio.
   */
  gotoChapter(title: string): boolean;
  /** Resolved chapter starts for one book, used by computer search results. */
  chapterTargets(id: string): readonly ChapterTarget[];
  /**
   * Temporarily surfaces a search result that is not on the shelf. The volume rests on the
   * desk and can be read and returned without permanently filling the virtualised shelf.
   */
  presentBook(item: RoomItem, options?: PresentBookOptions): boolean;
  /** Moves along the camera's horizontal forward/right axes, in world units. Ignored while reading. */
  move(forward: number, strafe?: number): void;
  /** Adds yaw/pitch (radians) to the first-person camera. Ignored while reading. */
  turn(deltaYaw: number, deltaPitch?: number): void;
  /**
   * Constrained head look while reading: follows the page centre, then offsets the view by
   * `deltaYaw`/`deltaPitch` within a small seated range (look up at the sea and back down).
   */
  lookReading(deltaYaw: number, deltaPitch?: number): void;
  setInteractionMode(mode: RoomInteractionMode): void;
  /** Requests/releases pointer lock for FPS-style mouse look (Esc releases). */
  toggleFpsControl(): void;
  lookAtSea(): void;
  focusReading(): void;
  zoomReading(direction: -1 | 1): void;
  enableSensor(): Promise<string>;
  calibrateSensor(): void;
  disableSensor(): void;
  /** Travels to the laptop and enters computer focus. Ignored while a book is open. */
  focusComputer(): void;
  /** Leaves the laptop, restoring the pre-focus camera pose. */
  leaveComputer(): void;
  /** Current world-space screen projection, or `null` when the screen is behind the camera. */
  computerScreenQuad(): ComputerScreenQuad | null;
  /** Subscribes to screen projection updates; returns an unsubscribe function. */
  subscribeComputerScreen(listener: (quad: ComputerScreenQuad | null) => void): () => void;
  /**
   * Cycles the selected archive object and turns the camera to face it, without moving the
   * camera position. `1` is the next object, `-1` the previous one, wrapping at either end.
   * HUD previous/next buttons and the R/F keys use the same path; `onSelect` fires.
   */
  cycleSelection(delta: 1 | -1): void;
  render(): void;
  pause(): void;
  resume(): void;
  destroy(): void;
}
