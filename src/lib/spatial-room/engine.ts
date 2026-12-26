import { BookAtlasManager } from "./book-atlas";
import type { BookLayoutProfile, BookLayoutSettings, BookPage } from "./book-layout";
import {
  advanceBookMotion,
  closeBookMotion,
  DEFAULT_BOOK_MOTION_DURATIONS,
  SHELF_MOTION,
  takeBook,
  type BookMotionState,
} from "./book-motion";
import {
  bookDimensions,
  shelfBookKind,
  sortShelfEntries,
  type ShelfEntry,
  type ShelfSortResult,
} from "./bookshelf";
import { clampSphereToBounds, resolveSphereMotion, type Aabb } from "./camera-collision";
import { pageForChapterTarget, resolveChapterPages, type ChapterTarget } from "./chapter-map";
import { attachAnimalPasses } from "./coast-animal-pass";
import { coastHeightAt, SEA_LEVEL } from "./coast-terrain";
import { COAST_WATERFALL, attachWaterfallPass } from "./coast-waterfall";
import {
  advanceFishing,
  cancelFishing as cancelFishingSim,
  createFishingState,
  startFishing as startFishingSim,
  strikeFishing as strikeFishingSim,
  type FishingCatch,
  type FishingEvent,
  type FishingPhase,
  type FishingSimState,
} from "./fishing";
/**
 * Hawaii 海景露台书房（Gelatin 原生 WebGPU 版，2026-12-18）。
 *
 * 旧的 PixiJS / Three.js 场景全部迁移：本引擎使用 @gelatin/engine 原生 WebGPU、
 * 真实 CC0 Hawaii HDRI、真实 glTF 家具/植物、PBR 木地板/柚木/麻编毯与海面反射。
 * 开放的柚木露台、百叶遮阳棚、阅读躺椅、书房架与电脑桌重新搭建，
 * 保留书册取阅/阅读、电脑搜索、HUD、传感器与静态回退契约。
 */
import {
  BackSide,
  Box3,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  FrontSide,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Raycaster,
  RingGeometry,
  RoomRenderer,
  Scene,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
  type Material,
} from "./gelatin-runtime";
import {
  buildBookPageContent,
  buildBookPageCss,
  buildBookPageHtml,
  rasterizeHtmlPage,
} from "./html-pages";
import {
  leafBendRadians,
  leafCurvePoints,
  leafPivotAngle,
  leafTurnFaces,
  tapDirectionForFraction,
  tapDirectionForSide,
  type LeafTurnDirection,
} from "./page-leaf";
import { overlayMatrix3d, supportsNativeHtmlCanvas } from "./page-overlay";
import { attachPageSurfacePass } from "./page-surface-pass";
import { createPageTurnState, spreadStartOf, type PageTurnState } from "./page-turn";
import { fitReadingCamera } from "./reading-fit";
import { ROOM_FLOOR_Y } from "./room-layout";
import { loadRoomAssets, type ModelKey, type RoomAssets } from "./scene-assets";
import {
  createDummySpineTextures,
  createPageTexture,
  DARK_PAGE,
  LIGHT_PAGE,
  PAGE_CANVAS_SCALE,
  PAGE_LAYOUT_HEIGHT,
  PAGE_LAYOUT_WIDTH,
  PagePainter,
  type PageMeta,
  type PagePalette,
} from "./scene-pages";
import { createRoomWorld, type ShelfCell, type RoomWorld } from "./scene-world";
import { SensorController } from "./sensor-controller";
import type {
  BookBlock,
  BookPhase,
  ComputerMode,
  ComputerScreenQuad,
  OpenBookTarget,
  PageFocus,
  PresentBookOptions,
  RoomBackend,
  RoomEngine,
  RoomEngineErrorCode,
  RoomEngineFailure,
  RoomEngineOptions,
  RoomItem,
  RoomInteractionMode,
  RoomQuality,
  ScreenPoint,
} from "./types";
import { planWalkPath, type WalkPoint } from "./walk-navigation";

const CAMERA_BASE_FOV = 60;
const CAMERA_MAX_FOV = 82;
const CAMERA_NEAR = 0.05;
const CAMERA_FAR = 1400;
const MAX_PITCH = 1.15;
const CAMERA_RADIUS = 0.26;
const MOVE_SPEED = 2.2;
const AUTO_WALK_SPEED = 2.6;
const NAV_GRID = 0.16;
const SPRINT_MULTIPLIER = 1.9;
const DRAG_SENSITIVITY = 0.0042;
const FPS_SENSITIVITY = 0.0022;
const WHEEL_STEP = 0.006;
const TAP_MOVE_LIMIT = 6;
const MAX_BODY_CACHE = 4;
const MAX_LAYOUT_CACHE = 4;
// 渲染分辨率与设备 DPR 精确对齐（截至设备像素比上限 3），不再做起始降档或慢帧自动降分辨率。
const DPR_FLOOR = 1;

const BOOK_ANIM = {
  taking: 700,
  opening: 560,
  closing: 460,
  returning: 640,
};

const HOST_STATS_KEYS = [
  "roomScene",
  "roomWorld",
  "roomPaper",
  "roomBook",
  "roomDate",
  "roomItems",
  "roomSurfaces",
  "roomBookSurfaces",
  "roomBookLayout",
  "roomCanvasReady",
  "roomInteractive",
  "roomBookOpen",
  "roomTextures",
  "roomSelected",
  "roomOpenBook",
  "roomPage",
  "roomPageCount",
  "roomCamera",
  "roomBookPhase",
  "roomShelfOrder",
  "roomShelfCount",
  "roomPageBlocks",
  "roomReadingBounds",
  "roomReadingFontPx",
  "roomPageTurn",
  "roomPageFocus",
  "roomVolumeOrder",
  "roomVolumeCount",
  "roomComputer",
  "roomHtmlBackend",
  "roomHtmlPageCount",
  "roomRenderer",
  "roomQuality",
  "roomInteraction",
  "roomReadingZoom",
  "roomEnvironment",
  "roomSelectedHit",
  "roomComputerQuad",
  "roomDecor",
  "roomSpineTextures",
  "roomPageBackend",
  "roomFps",
  "roomDpr",
  "roomAntialias",
  "roomPageProfile",
  "roomPageInteraction",
  "roomPageOverlay",
  "roomWalk",
  "roomWalkPath",
  "roomMagazineColumn",
  "roomMagazineScroll",
  "roomBookFormat",
  "roomFishing",
  "roomFishingState",
  "roomFishingCatches",
  "roomFishingCatch",
  "roomChimeAudio",
  "roomChimeHits",
  "roomAmbientAudio",
  "roomBirds",
  "roomBirdIslands",
  "roomLaptopHit",
  "roomCoast",
  "roomCoastCull",
  "roomOcean",
  "roomVilla",
  "roomFoliage",
  "roomFoliageSky",
];

interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

interface VillaRuntimeModule {
  VILLA_BASE_URL: string;
  loadVillaSceneMaterials(
    baseUrl?: string,
    signal?: AbortSignal,
  ): Promise<{
    ordered: Record<string, unknown>[];
    byKey: Record<string, Record<string, unknown>>;
  }>;
  createVillaScene(options: {
    viewer: unknown;
    materials: {
      ordered: Record<string, unknown>[];
      byKey: Record<string, Record<string, unknown>>;
    };
    baseUrl?: string;
    signal?: AbortSignal;
  }): {
    root: unknown;
    attachCore(): Promise<void>;
    loadAnnex(): Promise<void>;
    readDiagnostics(): Promise<unknown>;
    readonly loaded: { core: boolean; annex: boolean };
    dispose(): void;
  };
}

let villaRuntimePromise: Promise<VillaRuntimeModule> | null = null;

/** villa-runtime.js 是稳定文件名入口：带 revision 查询串强制失效旧长缓存。 */
const VILLA_RUNTIME_REVISION = "2026-12-24-arrival";

/** 按需加载独立的别墅运行时入口（与主空间 chunk 分离，不挤占空间递归预算）。 */
function loadVillaRuntime(): Promise<VillaRuntimeModule> {
  if (!villaRuntimePromise) {
    const relative = "./" + "villa-runtime.js";
    const rev = "?v=" + VILLA_RUNTIME_REVISION;
    const url = new URL(relative, import.meta.url).href + rev;
    const fallback = "/reader/" + "villa-runtime.js" + rev;
    villaRuntimePromise = import(/* @vite-ignore */ url)
      .catch(() => import(/* @vite-ignore */ fallback))
      .then((mod) => {
        const runtime = mod as unknown as VillaRuntimeModule;
        if (typeof runtime.createVillaScene !== "function") {
          throw new Error("villa runtime entry has no createVillaScene");
        }
        return runtime;
      })
      .catch((error) => {
        villaRuntimePromise = null;
        throw error;
      });
  }
  return villaRuntimePromise;
}

interface VillaSceneLike {
  root: unknown;
  attachCore(): Promise<void>;
  loadAnnex(): Promise<void>;
  readDiagnostics(): Promise<unknown>;
  readonly loaded: { core: boolean; annex: boolean };
  dispose(): void;
}

/** 书架书格定位：书脊朝外时本地 +X 沿书架法线，封面朝外时本地 +Z 沿法线。 */
function shelfBookPlacement(
  cell: ShelfCell,
  dims: { width: number; height: number; thickness: number },
  coverOut: boolean,
): { position: Vector3; rotationY: number } {
  const { normal } = cell;
  if (coverOut) {
    return {
      position: new Vector3(
        cell.position.x - normal.x * (dims.thickness / 2),
        cell.position.y,
        cell.position.z - normal.z * (dims.thickness / 2),
      ),
      rotationY: Math.atan2(normal.x, normal.z),
    };
  }
  return {
    position: new Vector3(
      cell.position.x - normal.x * (dims.width / 2),
      cell.position.y,
      cell.position.z - normal.z * (dims.width / 2),
    ),
    rotationY: Math.atan2(-normal.z, normal.x),
  };
}

interface CameraTransition {
  from: Pose;
  to: Pose;
  elapsed: number;
  duration: number;
}

interface BookRecord {
  id: string;
  item: RoomItem;
  entry: ShelfEntry;
  root: Group;
  mesh: Mesh;
  spineMesh: Mesh;
  spineMaterial: MeshStandardMaterial;
  coverMaterial: MeshStandardMaterial;
  spineTexture: Texture;
  coverTexture: Texture;
  geometry: BoxGeometry;
  dims: { width: number; height: number; thickness: number };
  coverOut: boolean;
  presented: boolean;
  cell: ShelfCell | null;
  cellIndex: number;
  shelfPose: { position: Vector3; rotationY: number };
  returnToComputer: boolean;
}

type PageSurfaceKind = "left" | "right" | "leaf-front" | "leaf-back";

interface PageSurface {
  mesh: Mesh;
  canvas: HTMLCanvasElement;
  texture: CanvasTexture;
  material: MeshBasicMaterial;
  renderToken: number;
  kind: PageSurfaceKind;
  /** Visible overlay node: native HTML-in-canvas canvas or fallback plain DOM page. */
  overlay: HTMLElement;
  /** Page DOM element drawn by HTML-in-canvas (child of canvas) or DOM fallback. */
  pageDom: HTMLElement;
  native: boolean;
  waiters: Array<() => void>;
  overlayTransform: string;
  overlayVisible: boolean;
  overlayPress: { x: number; y: number; collapsed: boolean } | null;
}

interface LayoutCacheEntry {
  blocks: readonly BookBlock[];
  layout: ReturnType<PagePainter["layout"]>;
}

const LEAF_SEGMENTS = 28;

/** Spine-origin leaf geometry: u=0 at the spine, u=1 at the free edge. */
function createLeafGeometry(width: number, height: number, back: boolean): BufferGeometry {
  const segments = LEAF_SEGMENTS;
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const uvs = new Float32Array((segments + 1) * 2 * 2);
  const indices: number[] = [];
  for (let index = 0; index <= segments; index += 1) {
    const u = index / segments;
    const x = u * width;
    const textureU = back ? 1 - u : u;
    const top = index * 2;
    const bottom = top + 1;
    positions.set([x, height / 2, 0], top * 3);
    positions.set([x, -height / 2, 0], bottom * 3);
    uvs.set([textureU, 1], top * 2);
    uvs.set([textureU, 0], bottom * 2);
  }
  for (let index = 0; index < segments; index += 1) {
    const a = index * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.userData.leafWidth = width;
  geometry.userData.leafSegments = segments;
  geometry.computeBoundingSphere();
  return geometry;
}

function updateLeafGeometryCurve(geometry: BufferGeometry, width: number, bend: number): void {
  const segments = Number(geometry.userData.leafSegments ?? LEAF_SEGMENTS);
  const position = geometry.getAttribute("position");
  if (!position) return;
  const curve = leafCurvePoints(segments, width, bend);
  for (let index = 0; index <= segments; index += 1) {
    const point = curve[index]!;
    const top = index * 2;
    const bottom = top + 1;
    position.setX(top, point.x);
    position.setZ(top, point.z);
    position.setX(bottom, point.x);
    position.setZ(bottom, point.z);
  }
  position.needsUpdate = true;
  geometry.computeBoundingSphere();
}

interface LeafAnim {
  elapsed: number;
  duration: number;
  oldBase: number;
  newBase: number;
  direction: LeafTurnDirection;
  ready: boolean;
}

interface PendingTarget {
  pageIndex?: number;
  chapterId?: string;
  chapterTitle?: string;
  blockIndex?: number;
}

interface ProjectedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Explicit, catchable failure for callers that must fall back to static HTML. */
export class RoomEngineError extends Error implements RoomEngineFailure {
  readonly code: RoomEngineErrorCode;
  readonly cause?: unknown;

  constructor(code: RoomEngineErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "RoomEngineError";
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalizeAngle(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const twoPi = Math.PI * 2;
  return ((((value + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
}

function smooth(value: number): number {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

function lerpPose(from: Pose, to: Pose, t: number): Pose {
  const deltaYaw = normalizeAngle(to.yaw - from.yaw);
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    z: from.z + (to.z - from.z) * t,
    yaw: normalizeAngle(from.yaw + deltaYaw * t),
    pitch: from.pitch + (to.pitch - from.pitch) * t,
  };
}

function lookPose(position: Vector3, target: Vector3): Pose {
  const dx = target.x - position.x;
  const dy = target.y - position.y;
  const dz = target.z - position.z;
  const horizontal = Math.hypot(dx, dz);
  return {
    x: position.x,
    y: position.y,
    z: position.z,
    yaw: Math.atan2(dx, -dz),
    pitch: Math.atan2(dy, Math.max(0.0001, horizontal)),
  };
}

function forwardFromPose(pose: Pose): Vector3 {
  const cosPitch = Math.cos(pose.pitch);
  return new Vector3(
    Math.sin(pose.yaw) * cosPitch,
    Math.sin(pose.pitch),
    -Math.cos(pose.yaw) * cosPitch,
  );
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new RoomEngineError("aborted", "spatial room initialization was aborted");
  }
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'a, button, input, select, textarea, summary, [contenteditable="true"], [role="button"], [role="textbox"]',
    ),
  );
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
  );
}

function pagesToBlocks(pages: readonly string[]): BookBlock[] {
  return pages
    .filter((page): page is string => typeof page === "string")
    .map((page) => page.replace(/\r\n?/g, "\n").trim())
    .filter(Boolean)
    .map((text) => ({ type: "paragraph", text }));
}

function normalizeBlocks(blocks: readonly BookBlock[]): readonly BookBlock[] {
  return Array.isArray(blocks) ? blocks.filter(Boolean) : [];
}

/**
 * Starts the first-person Hawaii veranda archive room on `host`.
 * Throws `RoomEngineError` when WebGPU or the real environment assets are unavailable.
 */
export async function createRoomEngine(
  host: HTMLElement,
  options: RoomEngineOptions = {},
): Promise<RoomEngine> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new RoomEngineError("init-failed", "spatial room requires a browser DOM");
  }
  if (!host || host.nodeType !== 1) {
    throw new RoomEngineError("init-failed", "spatial room host must be an element");
  }
  throwIfAborted(options.signal);
  const engine = new GelatinRoomEngine(host, options);
  try {
    await engine.init();
  } catch (error) {
    engine.destroy();
    console.error("[spatial-room] init failed", error);
    if (error instanceof RoomEngineError) throw error;
    if (options.signal?.aborted) {
      throw new RoomEngineError("aborted", "spatial room initialization was aborted");
    }
    throw new RoomEngineError("init-failed", "spatial room initialization failed", error);
  }
  return engine;
}

class GelatinRoomEngine implements RoomEngine {
  readonly backend: RoomBackend = "webgpu";
  readonly canvas: HTMLCanvasElement;

  private readonly host: HTMLElement;
  private readonly options: RoomEngineOptions;
  private readonly maxPixelRatio: number;

  private renderer?: RoomRenderer;
  private scene?: Scene;
  private camera?: PerspectiveCamera;
  private assets?: RoomAssets;
  private world?: RoomWorld;
  private villa?: VillaSceneLike;
  private annexTimer = 0;
  private foliageSkyTimer = 0;

  private width = 1;
  private height = 1;
  private dpr = 1;
  private measuredDpr = 1;
  private software = false;
  private antialiasMode = "off";
  private frameMsAvg = 16.7;
  private ownedGeometries = new Set<BufferGeometry>();
  private ownedMaterials = new Set<Material>();
  private ownedTextures = new Set<Texture>();

  private pose: Pose = {
    x: 0.65,
    y: 1.58,
    z: -3.85,
    yaw: Math.PI + 0.28,
    pitch: -0.02,
  };
  private revertPose: Pose | null = null;
  private computerRevertPose: Pose | null = null;
  private cameraTransition: CameraTransition | null = null;

  private readingRoot?: Group;
  private bookCover?: Mesh;
  private bookPaperBlock?: Mesh;
  private magazineFolio?: Mesh;
  private leftPage?: PageSurface;
  private rightPage?: PageSurface;
  private leafDepth?: Group;
  private leafPivot?: Group;
  private leafFront?: PageSurface;
  private leafBack?: PageSurface;
  private readingLook = { yaw: 0, pitch: 0 };
  private readingZoom = 1;
  private leafAnim: LeafAnim | null = null;

  private readonly pagePainter = new PagePainter();
  private layoutProfile: BookLayoutProfile = "desktop";
  private nativePages = false;
  private overlayLayer?: HTMLElement;
  private pageStyleEl?: HTMLStyleElement;
  private overlayHold = false;
  private overlayHoldToken = 0;
  private overlayActive = false;
  private overlayPointerInside = false;
  private readonly blocksByItem = new Map<string, readonly BookBlock[]>();
  private readonly layoutCache = new Map<string, LayoutCacheEntry>();
  private readonly imageCache = new Map<string, HTMLImageElement>();
  private readonly imageLoading = new Set<string>();
  private readonly imageFailed = new Set<string>();
  private readonly pageRenderAbort = new AbortController();
  private readonly imageDataUrls = new Map<string, string | null>();
  private readonly imageDataLoading = new Map<string, Promise<string | null>>();
  private pageRenderBackend = "pending";

  private rawItems: RoomItem[] = [];
  private sorted: ShelfSortResult = { books: [], volumes: [], dates: [], order: [] };
  private readonly records = new Map<string, BookRecord>();
  private readonly presentedItems = new Map<string, RoomItem>();

  private selectedIdState: string | null = null;
  private openRecordId: string | null = null;
  private pageIndexState = 0;
  private pageFocusState: PageFocus = "left";
  private pageTurnPhase: "idle" | "focus" | "turning" = "idle";
  private leafDirection: 1 | -1 = 1;
  private leafFromCursor = 0;
  private leafToCursor = 0;
  /** 4开 event magazine reading state: one sheet, 3 columns, vertical scroll camera. */
  private magazineColumn = 0;
  private magazineScroll = 0;
  private fishingSim: FishingSimState = createFishingState();
  private fishingReturnPose: Pose | null = null;
  private lastChimeHits = -1;
  private motionState: BookMotionState = { ...SHELF_MOTION };
  private computerModeState: ComputerMode = "idle";
  private computerReturnFocus = false;
  private pendingTarget: PendingTarget | null = null;
  private readingLookAtSea = false;

  private dark = false;
  private pagePalette: PagePalette = LIGHT_PAGE;

  private interactionModeState: RoomInteractionMode = "free";
  private destroyedState = false;
  private userPaused = false;
  private contextLost = false;
  private reducedMotion = false;
  private keyboardEnabled = true;
  private raf: number | null = null;
  private lastFrame = 0;
  private ready = false;

  private pointerInside = false;
  private dragActive = false;
  private dragPointerId = -1;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragLastX = 0;
  private dragLastY = 0;
  private dragMoved = false;
  private pointerLocked = false;
  private pointerLockError = false;
  private heldKeys = new Set<string>();
  private obstacles: Aabb[] = [];
  private navPath: WalkPoint[] = [];
  private navIndex = 0;
  private navMarker?: Mesh;
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();

  private sensor?: SensorController;
  private sensorOffset = { yaw: 0, pitch: 0 };

  private selectionOutline?: LineSegments;
  private selectionGeometry?: EdgesGeometry;
  private selectionMaterial?: LineBasicMaterial;

  private dummyRoot?: Group;
  private dummyTextures: Texture[] = [];
  private dummyMaterials: MeshStandardMaterial[] = [];
  private readonly bookAtlas = new BookAtlasManager();
  private pageTurnPublished: PageTurnState = createPageTurnState();

  private readonly screenSubscribers = new Set<(quad: ComputerScreenQuad | null) => void>();
  private screenSignature = "";
  private lastCameraSignature = "";
  private cameraDirty = false;

  constructor(host: HTMLElement, options: RoomEngineOptions) {
    this.host = host;
    this.options = options;
    this.maxPixelRatio = clamp(options.maxPixelRatio ?? 2, 1, 3);
    this.selectedIdState = options.selectedId ?? null;
    this.dark = options.dark === true;
    this.pagePalette = this.dark ? DARK_PAGE : LIGHT_PAGE;
    this.reducedMotion = options.reducedMotion === true;
    this.keyboardEnabled = options.keyboard !== false;

    this.canvas = document.createElement("canvas");
    this.canvas.dataset.roomEngine = "gelatin";
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.style.display = "block";
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.touchAction = "none";
    this.canvas.style.outline = "none";
    this.host.appendChild(this.canvas);
  }

  // ----- RoomEngine properties ----------------------------------------------

  get qualityState(): RoomQuality {
    return this.software ? "standard" : "cinema";
  }
  get quality(): RoomQuality {
    return this.qualityState;
  }
  get interactionMode(): RoomInteractionMode {
    return this.interactionModeState;
  }
  get fpsLocked(): boolean {
    return this.pointerLocked;
  }
  get paused(): boolean {
    return this.userPaused || this.reducedMotion;
  }
  get destroyed(): boolean {
    return this.destroyedState;
  }
  get selectedId(): string | null {
    return this.selectedIdState;
  }
  get openBookId(): string | null {
    return this.openRecordId;
  }
  get bookPhase(): BookPhase {
    return this.motionState.phase;
  }
  get pageIndex(): number {
    return this.pageIndexState;
  }
  get pageCount(): number {
    return this.currentPageTotal();
  }
  get pageFocus(): PageFocus {
    return this.bookPortrait() ? this.pageFocusState : "left";
  }
  get pageTurnState(): PageTurnState {
    return this.pageTurnPublished;
  }
  get computerMode(): ComputerMode {
    return this.computerModeState;
  }
  get computerFocused(): boolean {
    return this.computerModeState === "entering" || this.computerModeState === "active";
  }
  get fishingState(): FishingPhase {
    return this.fishingSim.phase;
  }
  get fishingCatches(): number {
    return this.fishingSim.catches;
  }
  get fishingLastCatch(): FishingCatch | null {
    return this.fishingSim.lastCatch;
  }
  get chimeAudioEnabled(): boolean {
    return this.world?.chime?.audioEnabled ?? true;
  }

  // ----- Initialization ------------------------------------------------------

  async init(): Promise<void> {
    const report = (percent: number, label: string): void => {
      this.options.onProgress?.(Math.max(0, Math.min(100, percent)), label);
    };
    const yieldPaint = (): Promise<void> =>
      new Promise((resolve) => {
        const win = this.host.ownerDocument.defaultView;
        if (win?.requestAnimationFrame) win.requestAnimationFrame(() => resolve());
        else setTimeout(resolve, 0);
      });
    throwIfAborted(this.options.signal);
    this.measureHost();
    this.layoutProfile = this.computeLayoutProfile();
    this.pagePainter.setProfile(this.layoutProfile);
    this.pagePalette = this.dark ? DARK_PAGE : LIGHT_PAGE;
    this.software = false;
    const navigatorGpu = (
      navigator as Navigator & {
        gpu?: {
          requestAdapter(options?: Record<string, unknown>): Promise<unknown | null>;
        };
      }
    ).gpu;
    let adapter: unknown = null;
    if (navigatorGpu) {
      try {
        adapter = await navigatorGpu.requestAdapter({ powerPreference: "high-performance" });
      } catch (error) {
        throw new RoomEngineError("webgpu-unavailable", "WebGPU adapter request failed", error);
      }
    }
    throwIfAborted(this.options.signal);
    if (!adapter) {
      throw new RoomEngineError("webgpu-unavailable", "WebGPU is unavailable in this browser");
    }
    report(32, "准备书房视角");
    const renderer = new RoomRenderer();
    this.renderer = renderer;
    this.antialiasMode = "msaa";
    this.dpr = this.pixelRatio();
    renderer.setPixelRatio(this.dpr);
    renderer.setSize(this.width, this.height, false);
    renderer.outputColorSpace = SRGBColorSpace;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(
      this.fovForViewport(),
      this.width / Math.max(1, this.height),
      CAMERA_NEAR,
      CAMERA_FAR,
    );
    this.camera.position.set(this.pose.x, this.pose.y, this.pose.z);

    let assets: RoomAssets;
    report(34, "载入书房材质与模型");
    try {
      assets = await loadRoomAssets(renderer, this.options.signal, (done, total) => {
        const pct = 34 + Math.round((done / Math.max(1, total)) * 46);
        report(pct, `载入书房材质与模型 · ${done}/${total}`);
      });
    } catch (error) {
      console.error("[spatial-room] asset failure", error);
      if (this.options.signal?.aborted) {
        throw new RoomEngineError("aborted", "spatial room initialization was aborted");
      }
      throw new RoomEngineError("init-failed", "Environment asset loading failed", error);
    }
    if (this.destroyedState || this.options.signal?.aborted) {
      assets.dispose();
      throw new RoomEngineError("aborted", "spatial room initialization was aborted");
    }
    this.assets = assets;
    report(78, "载入别墅材质定义");
    let villaRuntime: VillaRuntimeModule;
    let villaMaterials: Awaited<ReturnType<VillaRuntimeModule["loadVillaSceneMaterials"]>>;
    try {
      villaRuntime = await loadVillaRuntime();
      villaMaterials = await villaRuntime.loadVillaSceneMaterials(undefined, this.options.signal);
    } catch (error) {
      console.error("[spatial-room] villa materials failure", error);
      if (this.options.signal?.aborted) {
        throw new RoomEngineError("aborted", "spatial room initialization was aborted");
      }
      throw new RoomEngineError("init-failed", "Villa material manifest failed", error);
    }
    if (this.destroyedState || this.options.signal?.aborted) {
      assets.dispose();
      throw new RoomEngineError("aborted", "spatial room initialization was aborted");
    }
    report(82, "生成海岸地形与植被");
    await yieldPaint();
    throwIfAborted(this.options.signal);
    if (this.destroyedState) {
      throw new RoomEngineError("aborted", "spatial room initialization was aborted");
    }
    this.world = createRoomWorld(renderer, this.scene, assets, {
      software: this.software,
    });
    report(87, "搭建别墅交互家具");
    // 手动移动/自动寻路都把家具碰撞盒视作从地面到头顶的障碍，避免从桌面/椅子下穿过。
    this.obstacles = this.world.colliders.map((box) => ({
      min: { x: box.min.x, y: -1, z: box.min.z },
      max: { x: box.max.x, y: 4, z: box.max.z },
    }));
    this.nativePages = supportsNativeHtmlCanvas();
    this.updatePageDomCss();
    this.createOverlayLayer();
    this.host.dataset.roomEnvironment = "procedural-coastal-atmo-v203";
    this.host.dataset.roomScene = "world";
    this.host.dataset.roomWorld = "world";
    this.host.dataset.roomRenderer = "webgpu";
    this.host.dataset.roomHtmlBackend = "compat";
    this.host.dataset.roomHtmlPageCount = "0";
    this.host.dataset.roomPageBackend = this.pageRenderBackend;

    this.buildReadingBook();
    this.buildSelectionOutline();
    this.buildNavigationMarker();
    this.buildDummies();
    this.applyThemeScene();
    this.updateItemsInternal(this.options.items ?? []);
    this.selectedIdState =
      this.selectedIdState && this.records.has(this.selectedIdState) ? this.selectedIdState : null;
    this.pose = this.defaultPose();
    this.applyCameraPose();
    this.refreshSelectionFrame();
    this.attachEvents();
    this.observeReady();
    this.host.dataset.roomQuality = this.quality;
    this.host.dataset.roomInteraction = this.interactionModeState;
    this.host.dataset.roomFps = "false";
    this.host.dataset.roomWalk = "idle";
    this.host.dataset.roomDpr = this.dpr.toFixed(4);
    this.host.dataset.roomAntialias = this.antialiasMode;
    this.host.dataset.roomPageProfile = this.layoutProfile;
    this.host.dataset.roomPageInteraction = this.nativePages
      ? "native-html-canvas"
      : "dom-fallback";
    this.host.dataset.roomPageOverlay = "hidden";
    this.host.dataset.roomBookLayout =
      this.bookPortrait() || this.isMagazineOpen() ? "single" : "spread";
    this.host.dataset.roomPageTurn = "idle";
    this.host.dataset.roomPageFocus = this.pageFocus;
    this.updateHostStats();
    report(90, "编译 WebGPU 管线与海岸");
    await yieldPaint();
    throwIfAborted(this.options.signal);
    try {
      await this.renderer!.mount(this.canvas, this.scene!, this.camera!, {
        ocean: {
          waterLevel: SEA_LEVEL,
          heightAt: coastHeightAt,
          shoreExtent: 420,
          shoreResolution: 256,
          shoreCenter: [0, 34],
        },
        materials: villaMaterials.ordered,
        attachPasses: (viewer) => {
          attachAnimalPasses(viewer);
          attachWaterfallPass(viewer);
          attachPageSurfacePass(
            viewer,
            [this.leftPage, this.rightPage, this.leafFront, this.leafBack]
              .filter((surface): surface is NonNullable<typeof surface> => Boolean(surface))
              .map((surface) => ({
                canvas: surface.canvas,
                mesh: surface.mesh,
                revision: () => surface.texture.version,
              })),
          );
        },
        signal: this.options.signal,
        onContextLost: () => {
          if (!this.destroyedState) this.handleContextLost(new Event("webglcontextlost"));
        },
      });
    } catch (error) {
      if (this.options.signal?.aborted) {
        throw new RoomEngineError("aborted", "spatial room initialization was aborted", error);
      }
      throw new RoomEngineError(
        "webgpu-unavailable",
        "WebGPU renderer initialization failed",
        error,
      );
    }
    if (this.destroyedState || this.options.signal?.aborted) {
      this.renderer?.dispose();
      throw new RoomEngineError("aborted", "spatial room initialization was aborted");
    }
    // 诊断以 viewer 实际 MSAA 采样数为准（而非预设字符串）。
    this.antialiasMode = this.renderer?.antialias ?? "off";
    report(94, "加载别墅建筑网格");
    try {
      const viewer = this.renderer?.getViewer?.();
      if (!viewer) throw new Error("viewer is not mounted");
      const villa = villaRuntime.createVillaScene({
        viewer,
        materials: villaMaterials,
        baseUrl: villaRuntime.VILLA_BASE_URL,
        signal: this.options.signal,
      });
      this.villa = villa;
      this.scene!.add(villa.root as never);
      await villa.attachCore();
    } catch (error) {
      if (this.options.signal?.aborted) {
        throw new RoomEngineError("aborted", "spatial room initialization was aborted", error);
      }
      console.error("[spatial-room] villa core failure", error);
      throw new RoomEngineError("init-failed", "Villa core scene failed to load", error);
    }
    if (this.destroyedState || this.options.signal?.aborted) {
      throw new RoomEngineError("aborted", "spatial room initialization was aborted");
    }
    if (this.reducedMotion) this.renderNow();
    else this.startTicker();
    report(98, "渲染第一帧");
    this.ready = true;
    this.host.dataset.roomCanvasReady = "true";
    this.setInteractive(true);
    this.notifyBookState();
    this.scheduleAnnexLoad();
    this.scheduleFoliageSkyMap();
    report(100, "准备就绪");
    this.options.signal?.addEventListener("abort", this.handleAbort, { once: true });
    if (import.meta.env.DEV) {
      (window as unknown as Record<string, unknown>).__roomEngine = this;
    }
  }

  private renderFrame(dt = 0): void {
    if (!this.renderer || !this.scene || !this.camera) return;
    this.renderer.render(this.scene, this.camera, dt);
    this.syncPageOverlays();
  }

  private requestShadowUpdate(): void {
    if (this.world?.sun) this.world.sun.shadow.needsUpdate = true;
  }

  private observeReady(): void {
    const fonts = this.host.ownerDocument.fonts;
    if (!fonts?.ready) return;
    void fonts.ready.then(() => {
      if (this.destroyedState) return;
      for (const record of this.records.values()) {
        this.refreshRecordMaterials(record);
      }
      if (this.openRecordId) this.renderReadingPages();
      this.updateHostStats();
      this.renderNow();
    });
  }

  private handleAbort = (): void => {
    this.destroy();
  };

  /** 首帧就绪后再空闲加载二层 annex 套房，避免阻塞首屏。 */
  private scheduleAnnexLoad(): void {
    const win = this.host.ownerDocument.defaultView;
    if (!win) return;
    win.clearTimeout(this.annexTimer);
    this.annexTimer = win.setTimeout(() => {
      this.annexTimer = 0;
      if (this.destroyedState || !this.villa) return;
      void this.villa.loadAnnex().then(() => {
        if (!this.destroyedState) this.updateHostStats();
      });
    }, 450);
  }

  /**
   * 首屏就绪后异步烘焙海岸地被/低矮灌丛的天空可见度图（`bakeScatterSkyMap`）：
   * 屋檐/挑檐/树冠正下方的散射叶片在环境天光上自然变暗（直射阳光与阴影不变），
   * 不会让沙滩与房屋脚下的草/灌木显得“自带发光”。高树冠层已在场景里
   * `receiveSkyMap:false` 主动排除，只作用于贴地植被。
   */
  private scheduleFoliageSkyMap(): void {
    const win = this.host.ownerDocument.defaultView;
    const viewer = this.renderer?.getViewer?.();
    if (!win || !viewer || this.software) return;
    if (viewer.backend !== "webgpu") return;
    win.clearTimeout(this.foliageSkyTimer);
    this.host.dataset.roomFoliageSky = "pending";
    this.foliageSkyTimer = win.setTimeout(() => {
      this.foliageSkyTimer = 0;
      if (this.destroyedState) return;
      const run = async (): Promise<void> => {
        if (this.destroyedState) return;
        try {
          const map = await viewer.bakeScatterSkyMap({
            bounds: [-46, -34, 46, 48],
            resolution: 96,
            samples: 16,
            strength: 0.85,
            maxDistance: 36,
            groundHeight: coastHeightAt,
          });
          if (this.destroyedState) return;
          this.host.dataset.roomFoliageSky = map ? "baked" : "off";
        } catch {
          if (!this.destroyedState) this.host.dataset.roomFoliageSky = "off";
        }
      };
      void run();
    }, 1400);
  }

  // ----- Assets / scene helpers ---------------------------------------------

  private applyThemeScene(): void {
    const renderer = this.renderer;
    const scene = this.scene;
    const world = this.world;
    if (!renderer || !scene || !world) return;
    if (this.dark) {
      renderer.toneMappingExposure = 0.62;
      scene.environmentIntensity = 0.36;
      world.sun.intensity = 1.15;
    } else {
      renderer.toneMappingExposure = 0.9;
      scene.environmentIntensity = 0.95;
      world.sun.intensity = 2.55;
    }
    this.pagePalette = this.dark ? DARK_PAGE : LIGHT_PAGE;
    if (world.ocean && world.ocean.material instanceof MeshStandardMaterial) {
      world.ocean.material.color.set(this.dark ? 0x0d5262 : 0x1b94a8);
    }
  }

  private measureHost(): void {
    const rect = this.host.getBoundingClientRect();
    this.width = Math.max(1, Math.round(this.host.clientWidth || rect.width || 1));
    this.height = Math.max(1, Math.round(this.host.clientHeight || rect.height || 1));
    const win = this.host.ownerDocument.defaultView;
    this.measuredDpr = Math.max(1, win?.devicePixelRatio ?? 1);
  }

  private pixelRatio(): number {
    if (!this.software) {
      // 1:1 对齐设备 devicePixelRatio（1440×900@2x → 2880×1800 画布），
      // 上限为配置的 maxPixelRatio（默认 2），保证 canvas 不被内部降采样拉伸。
      return clamp(Math.min(this.measuredDpr, this.maxPixelRatio), DPR_FLOOR, this.maxPixelRatio);
    }
    // 1x displays use a lighter internal resolution for software WebGL; high-DPR visual
    // receipts keep a crisper 1x canvas (still bounded below the configured device DPR).
    const budget = this.measuredDpr >= 1.5 ? 1_800_000 : 850_000;
    const budgetScale = Math.sqrt(budget / Math.max(1, this.width * this.height));
    return clamp(Math.min(this.measuredDpr, budgetScale, this.maxPixelRatio), 0.5, 1.25);
  }

  private applyPixelRatio(): void {
    if (!this.renderer) return;
    const ratio = this.pixelRatio();
    if (ratio === this.dpr) return;
    this.dpr = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.host.dataset.roomDpr = ratio.toFixed(4);
    this.refreshSelectionFrame();
    this.updateHostStats();
  }

  private adaptResolution(rawMs: number): void {
    // DPR 与设备精确对齐后不再自动降低渲染分辨率；仅记录平滑帧时间用于诊断。
    if (this.software || this.reducedMotion || this.destroyedState) return;
    if (rawMs > 250) return;
    this.frameMsAvg = this.frameMsAvg * 0.9 + rawMs * 0.1;
  }

  private fovForViewport(): number {
    const aspect = this.width / Math.max(1, this.height);
    if (aspect >= 1.25) return CAMERA_BASE_FOV;
    return clamp(CAMERA_BASE_FOV + (1.25 - aspect) * 30, CAMERA_BASE_FOV, CAMERA_MAX_FOV);
  }

  private bookPortrait(): boolean {
    return this.height > this.width;
  }

  private defaultPose(): Pose {
    const eyeY = ROOM_FLOOR_Y + 1.55;
    if (this.bookPortrait()) {
      // Portrait has a narrow horizontal FOV: stand in the stair aisle, turn slightly right so the
      // laptop desk stays inside the narrow frame while the sea remains ahead.
      return {
        x: 2.55,
        y: eyeY,
        z: -4.3,
        yaw: Math.PI - 0.22,
        pitch: -0.1,
      };
    }
    return {
      x: 2.55,
      y: eyeY,
      z: -4.3,
      yaw: Math.PI - 0.25,
      pitch: -0.085,
    };
  }

  // ----- Events ---------------------------------------------------------------

  private attachEvents(): void {
    const win = this.host.ownerDocument.defaultView;
    if (!win) return;
    win.addEventListener("resize", this.handleResize);
    this.canvas.addEventListener("webglcontextlost", this.handleContextLost);
    this.host.addEventListener("pointerenter", this.handlePointerEnter);
    this.host.addEventListener("pointerleave", this.handlePointerLeave);
    this.canvas.addEventListener("pointerdown", this.handlePointerDown);
    win.addEventListener("pointermove", this.handlePointerMove);
    win.addEventListener("pointerup", this.handlePointerUp);
    win.addEventListener("pointercancel", this.handlePointerUp);
    this.canvas.addEventListener("wheel", this.handleWheel, { passive: false });
    this.canvas.addEventListener("dblclick", this.handleDoubleClick);
    win.addEventListener("mousemove", this.handleLockedMouseMove);
    const doc = this.host.ownerDocument;
    doc.addEventListener("pointerlockchange", this.handlePointerLockChange);
    doc.addEventListener("pointerlockerror", this.handlePointerLockError);
    win.addEventListener("blur", this.handleWindowBlur);
    if (this.keyboardEnabled) {
      win.addEventListener("keydown", this.handleKeyDown);
      win.addEventListener("keyup", this.handleKeyUp);
    }
  }

  private detachEvents(): void {
    const win = this.host.ownerDocument.defaultView;
    if (!win) return;
    win.removeEventListener("resize", this.handleResize);
    this.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
    this.host.removeEventListener("pointerenter", this.handlePointerEnter);
    this.host.removeEventListener("pointerleave", this.handlePointerLeave);
    this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
    win.removeEventListener("pointermove", this.handlePointerMove);
    win.removeEventListener("pointerup", this.handlePointerUp);
    win.removeEventListener("pointercancel", this.handlePointerUp);
    this.canvas.removeEventListener("wheel", this.handleWheel);
    this.canvas.removeEventListener("dblclick", this.handleDoubleClick);
    win.removeEventListener("mousemove", this.handleLockedMouseMove);
    const doc = this.host.ownerDocument;
    doc.removeEventListener("pointerlockchange", this.handlePointerLockChange);
    doc.removeEventListener("pointerlockerror", this.handlePointerLockError);
    win.removeEventListener("blur", this.handleWindowBlur);
    win.removeEventListener("keydown", this.handleKeyDown);
    win.removeEventListener("keyup", this.handleKeyUp);
  }

  private handleResize = (): void => {
    if (this.destroyedState || !this.renderer || !this.camera) return;
    const previousPortrait = this.bookPortrait();
    this.measureHost();
    const ratio = this.pixelRatio();
    if (ratio !== this.dpr) {
      this.dpr = ratio;
      this.renderer.setPixelRatio(ratio);
    }
    this.renderer.setSize(this.width, this.height, false);
    this.frameMsAvg = 16.7;
    this.host.dataset.roomDpr = this.dpr.toFixed(4);
    this.camera.aspect = this.width / Math.max(1, this.height);
    this.camera.fov = this.fovForViewport();
    this.camera.updateProjectionMatrix();
    const profileChanged = this.syncLayoutProfile();
    if (this.openRecordId) {
      if (profileChanged) {
        this.layoutCache.clear();
        this.finishLeafImmediately();
        this.overlayHold = false;
        this.overlayHoldToken += 1;
      }
      const total = this.currentPageTotal();
      if (total > 0) this.pageIndexState = this.normalizePageIndex(this.pageIndexState, total);
      if (this.isMagazineOpen()) {
        this.magazineScroll = clamp(
          this.magazineScroll,
          this.magazineMinScroll(),
          this.magazineMaxScroll(),
        );
      }
      if (this.bookPortrait() !== previousPortrait) {
        this.pageTurnPhase = "idle";
        this.leafAnim = null;
        this.updateLeafCurl(0);
        this.applyLeafVisibility(false);
      }
      if (profileChanged) {
        this.pageFocusState = this.bookPortrait()
          ? this.pageIndexState % 2 === 0
            ? "left"
            : "right"
          : "left";
        void this.renderReadingPages();
      }
      if (this.isReadingPhase()) this.applyReadingCamera();
    }
    this.host.dataset.roomBookLayout =
      this.bookPortrait() || this.isMagazineOpen() ? "single" : "spread";
    this.host.dataset.roomPageFocus = this.pageFocus;
    this.refreshSelectionFrame();
    this.updateHostStats();
    this.renderNow();
  };

  private handleContextLost = (event: Event): void => {
    if (this.destroyedState) return;
    if (event.cancelable) event.preventDefault();
    this.contextLost = true;
    this.stopTicker();
    this.setInteractive(false);
    this.options.onContextLost?.();
  };

  private handlePointerEnter = (): void => {
    this.pointerInside = true;
  };

  private handlePointerLeave = (): void => {
    this.pointerInside = false;
    this.canvas.style.cursor = "";
  };

  private handleDoubleClick = (event: MouseEvent): void => {
    if (this.destroyedState || this.contextLost) return;
    if (this.motionState.phase !== "shelf" || this.computerFocused) return;
    event.preventDefault();
    this.requestFpsLock();
  };

  private handleLockedMouseMove = (event: MouseEvent): void => {
    if (!this.pointerLocked || this.destroyedState || this.contextLost) return;
    if (this.motionState.phase !== "shelf" || this.computerFocused) {
      return;
    }
    const dx = event.movementX || 0;
    const dy = event.movementY || 0;
    if (dx === 0 && dy === 0) return;
    this.cancelNavigation();
    this.cameraTransition = null;
    this.pose.yaw = normalizeAngle(this.pose.yaw + dx * FPS_SENSITIVITY);
    this.pose.pitch = clamp(this.pose.pitch - dy * FPS_SENSITIVITY, -MAX_PITCH, MAX_PITCH);
    this.clampPose();
    this.applyCameraPose();
  };

  private handlePointerLockChange = (): void => {
    const locked = this.host.ownerDocument.pointerLockElement === this.canvas;
    if (locked === this.pointerLocked) return;
    this.pointerLocked = locked;
    if (locked) {
      this.pointerLockError = false;
      delete this.host.dataset.roomFpsError;
      this.canvas.style.cursor = "";
    } else {
      this.heldKeys.clear();
    }
    if (this.ready) {
      this.host.dataset.roomFps = locked ? "true" : "false";
      this.host.dispatchEvent(new Event("roomfpschange"));
    }
  };

  private handlePointerLockError = (): void => {
    this.pointerLocked = false;
    this.pointerLockError = true;
    if (this.ready) {
      this.host.dataset.roomFps = "false";
      this.host.dataset.roomFpsError = "true";
      this.host.dispatchEvent(new Event("roomfpschange"));
    }
  };

  private requestFpsLock(): void {
    if (this.destroyedState || this.contextLost) return;
    if (this.motionState.phase !== "shelf" || this.computerFocused) return;
    const canvas = this.canvas as HTMLCanvasElement & {
      requestPointerLock?: () => Promise<void> | void;
    };
    if (typeof canvas.requestPointerLock !== "function") {
      this.pointerLockError = true;
      this.host.dataset.roomFpsError = "true";
      this.host.dispatchEvent(new Event("roomfpschange"));
      return;
    }
    this.pointerLockError = false;
    delete this.host.dataset.roomFpsError;
    try {
      const result = canvas.requestPointerLock();
      if (result && typeof (result as Promise<void>).catch === "function") {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      // Pointer lock unsupported; drag/WASD controls remain available.
    }
  }

  private exitFpsControl(): void {
    const doc = this.host.ownerDocument;
    if (doc.pointerLockElement === this.canvas) {
      try {
        doc.exitPointerLock();
      } catch {
        // ignore
      }
    }
    if (this.pointerLocked) {
      this.pointerLocked = false;
      if (this.ready) {
        this.host.dataset.roomFps = "false";
        this.host.dispatchEvent(new Event("roomfpschange"));
      }
    }
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (this.destroyedState || this.contextLost || event.button !== 0) return;
    this.world?.chime.unlockAudio();
    this.world?.ambient.unlock();
    this.dragActive = true;
    this.dragPointerId = event.pointerId;
    this.dragStartX = event.clientX;
    this.dragStartY = event.clientY;
    this.dragLastX = event.clientX;
    this.dragLastY = event.clientY;
    this.dragMoved = false;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // pointer capture is best-effort
    }
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (this.destroyedState || this.contextLost) return;
    if (this.pointerLocked) return;
    const rect = this.canvas.getBoundingClientRect();
    if (!this.dragActive) {
      if (event.pointerType === "mouse" && !isInteractiveTarget(event.target)) {
        this.updateHover(event.clientX, event.clientY);
      }
      return;
    }
    if (event.pointerId !== this.dragPointerId) return;
    const dx = event.clientX - this.dragLastX;
    const dy = event.clientY - this.dragLastY;
    this.dragLastX = event.clientX;
    this.dragLastY = event.clientY;
    const totalX = event.clientX - this.dragStartX;
    const totalY = event.clientY - this.dragStartY;
    if (totalX * totalX + totalY * totalY > TAP_MOVE_LIMIT * TAP_MOVE_LIMIT) {
      this.dragMoved = true;
    }
    if (dx === 0 && dy === 0) return;
    const phase = this.motionState.phase;
    if (phase === "reading" || phase === "opening" || phase === "closing") {
      if (this.isMagazineOpen()) {
        if (dy !== 0) this.scrollMagazine(-dy * 2.4);
        return;
      }
      this.lookReading(dx * DRAG_SENSITIVITY, -dy * DRAG_SENSITIVITY);
      return;
    }
    if (phase === "shelf" && !this.computerFocused) {
      this.turn(dx * DRAG_SENSITIVITY, -dy * DRAG_SENSITIVITY);
    }
    void rect;
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (!this.dragActive || event.pointerId !== this.dragPointerId) return;
    this.dragActive = false;
    this.dragPointerId = -1;
    try {
      this.canvas.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    if (this.destroyedState || this.contextLost || this.dragMoved) return;
    const phase = this.motionState.phase;
    if (phase === "shelf" && !this.computerFocused) {
      let clickX = event.clientX;
      let clickY = event.clientY;
      if (this.pointerLocked) {
        const rect = this.canvas.getBoundingClientRect();
        clickX = rect.left + rect.width / 2;
        clickY = rect.top + rect.height / 2;
      }
      const id = this.raycastBook(clickX, clickY);
      if (id) {
        const record = this.records.get(id);
        if (record) {
          this.selectRecord(id, true);
          this.activateRecord(record);
        }
      } else if (this.raycastLaptop(clickX, clickY)) {
        this.activateComputerFromPointer();
      } else if (this.raycastChime(clickX, clickY)) {
        this.nudgeChime();
      } else if (this.raycastFishingGear(clickX, clickY)) {
        if (this.fishingState === "idle") this.startFishing();
        else this.fishingAction();
      } else {
        this.navigateFromScreenPoint(clickX, clickY);
      }
    } else if (phase === "shelf" && this.computerFocused) {
      // Clicking the laptop body/keyboard while focused re-focuses the projected screen.
      if (this.raycastLaptop(event.clientX, event.clientY)) {
        this.options.onComputerRequest?.();
      }
    } else if (phase === "reading") {
      this.handleReadingTap(event.clientX, event.clientY);
    }
  };

  private handleReadingTap(clientX: number, clientY: number): void {
    void clientY;
    if (this.isMagazineOpen()) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const px = clientX - rect.left;
    const bounds = this.projectedPageBounds();
    const fraction = bounds && bounds.width > 0 ? (px - bounds.x) / bounds.width : px / rect.width;
    const direction = tapDirectionForFraction(clamp(fraction, 0, 1));
    if (direction < 0) this.prevPage();
    else this.nextPage();
  }

  private handleWheel = (event: WheelEvent): void => {
    if (this.destroyedState || this.contextLost) return;
    if (this.motionState.phase === "reading") {
      if (!event.ctrlKey && !event.metaKey) {
        if (this.isMagazineOpen()) {
          event.preventDefault();
          this.scrollMagazine(event.deltaY);
        }
        return;
      }
      event.preventDefault();
      this.zoomReading(event.deltaY < 0 ? 1 : -1);
      return;
    }
    if (this.motionState.phase !== "shelf" || this.computerFocused) return;
    event.preventDefault();
    this.move(-clamp(event.deltaY, -140, 140) * WHEEL_STEP, 0);
  };

  private handleWindowBlur = (): void => {
    this.heldKeys.clear();
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (this.destroyedState || this.contextLost || !this.keyboardEnabled) return;
    this.world?.chime.unlockAudio();
    this.world?.ambient.unlock();
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.code === "Escape" && this.pointerLocked) {
      event.preventDefault();
      this.exitFpsControl();
      return;
    }
    if (event.code === "Escape" && this.computerModeState !== "idle") {
      if (!isTextEntryTarget(event.target)) {
        event.preventDefault();
        this.leaveComputer();
      }
      return;
    }
    if (event.code === "Escape" && this.motionState.phase !== "shelf") {
      if (!isTextEntryTarget(event.target)) {
        event.preventDefault();
        this.closeBook();
      }
      return;
    }
    if (!this.isKeyboardActive(event.target)) return;
    if (this.computerFocused) return;
    if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
      if (this.motionState.phase === "shelf") this.heldKeys.add(event.code);
      return;
    }
    if (this.motionState.phase === "reading") {
      const yawStep = event.code === "ArrowLeft" || event.code === "KeyQ" ? -0.06 : 0;
      const yawRight = event.code === "ArrowRight" || event.code === "KeyE" ? 0.06 : 0;
      const pitchUp = event.code === "ArrowUp" || event.code === "KeyW" ? 0.05 : 0;
      const pitchDown = event.code === "ArrowDown" || event.code === "KeyS" ? -0.05 : 0;
      if (yawStep !== 0 || yawRight !== 0 || pitchUp !== 0 || pitchDown !== 0) {
        event.preventDefault();
        this.lookReading(yawStep + yawRight, pitchUp + pitchDown);
        return;
      }
    }
    const code = event.code;
    const movementKeys = new Set([
      "KeyW",
      "KeyS",
      "KeyA",
      "KeyD",
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "KeyQ",
      "KeyE",
    ]);
    if (movementKeys.has(code)) {
      if (this.motionState.phase !== "shelf") return;
      event.preventDefault();
      this.cancelNavigation();
      const firstPress = !this.heldKeys.has(code);
      this.heldKeys.add(code);
      if (firstPress || this.reducedMotion) {
        const step = event.shiftKey ? 0.44 : 0.24;
        const yawStep = 0.07;
        if (code === "KeyW" || code === "ArrowUp") this.move(step, 0);
        else if (code === "KeyS" || code === "ArrowDown") this.move(-step, 0);
        else if (code === "KeyA") this.move(0, -step);
        else if (code === "KeyD") this.move(0, step);
        else if (code === "ArrowLeft" || code === "KeyQ") this.turn(-yawStep, 0);
        else if (code === "ArrowRight" || code === "KeyE") this.turn(yawStep, 0);
      }
      return;
    }
    if (code === "Enter" || code === "Space") {
      if (this.motionState.phase === "reading") {
        event.preventDefault();
        this.nextPage();
        return;
      }
      if (this.motionState.phase !== "shelf") return;
      event.preventDefault();
      if (this.selectedIdState) {
        const record = this.records.get(this.selectedIdState);
        if (record) this.activateRecord(record);
      }
      return;
    }
    if (code === "KeyR" || code === "KeyF") {
      if (this.motionState.phase !== "shelf") return;
      event.preventDefault();
      this.cycleSelection(code === "KeyF" ? 1 : -1);
      return;
    }
    if (code === "Escape") {
      event.preventDefault();
      if (this.motionState.phase === "shelf") {
        this.cancelNavigation();
        this.selectRecord(null, true);
      } else if (this.motionState.phase !== "closing" && this.motionState.phase !== "returning") {
        this.closeBook();
      }
      return;
    }
    if (code === "PageDown" || code === "BracketRight") {
      if (this.motionState.phase !== "reading") return;
      event.preventDefault();
      this.nextPage();
      return;
    }
    if (code === "PageUp" || code === "BracketLeft") {
      if (this.motionState.phase !== "reading") return;
      event.preventDefault();
      this.prevPage();
    }
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.heldKeys.delete(event.code);
  };

  private isKeyboardActive(target: EventTarget | null): boolean {
    if (isInteractiveTarget(target)) return false;
    const doc = this.host.ownerDocument;
    const active = doc.activeElement;
    if (isInteractiveTarget(active)) return false;
    return (
      this.pointerLocked ||
      this.pointerInside ||
      this.overlayPointerInside ||
      active === this.canvas ||
      this.host.contains(active)
    );
  }

  // ----- Rendering & ticker ---------------------------------------------------

  private startTicker(): void {
    if (this.raf !== null || this.destroyedState || this.contextLost) return;
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private stopTicker(): void {
    if (this.raf !== null) {
      cancelAnimationFrame(this.raf);
      this.raf = null;
    }
  }

  private tick = (now: number): void => {
    if (this.destroyedState || this.contextLost || this.userPaused) return;
    this.raf = requestAnimationFrame(this.tick);
    const rawMs = now - this.lastFrame;
    const dt = clamp(rawMs / 1000, 0, 0.25);
    this.lastFrame = now;
    this.adaptResolution(rawMs);
    this.tickFrame(dt, now / 1000);
  };

  private tickFrame(dt: number, time: number): void {
    if (this.motionState.phase !== "shelf" && this.motionState.phase !== "reading") {
      const prev = this.motionState.phase;
      const result = advanceBookMotion(this.motionState, dt * 1000, BOOK_ANIM);
      this.motionState = result.state;
      if (result.state.phase !== prev) {
        this.handlePhaseChange(prev, result.state.phase);
      }
    }
    this.advanceCameraTransition(dt);
    this.advanceHeldKeys(dt);
    this.advanceNavigation(dt);
    this.advanceLeaf(dt);
    this.advanceFishing(dt);
    this.applyMotionVisuals();
    if (
      this.openRecordId &&
      (this.motionState.phase === "opening" || this.motionState.phase === "reading")
    ) {
      const pose = this.computeReadingPose();
      if (this.cameraTransition === null) {
        this.pose = pose;
        this.applyCameraPose();
      } else {
        this.cameraTransition.to = pose;
      }
    }
    this.world?.update(time, dt, this.camera!, this.software, this.fishingSim);
    // AudioContext.resume() 是异步的：环境音状态从 locked→on 时同步诊断与按钮。
    const ambientState = this.world?.ambient.state ?? "off";
    if (this.ready && this.host.dataset.roomAmbientAudio !== ambientState) {
      this.host.dataset.roomAmbientAudio = ambientState;
      this.host.dispatchEvent(new Event("roomambientchange"));
    }
    const chimeHits = this.world?.chime.hits ?? 0;
    if (chimeHits !== this.lastChimeHits) {
      this.lastChimeHits = chimeHits;
      this.updateHostStats();
      this.host.dispatchEvent(new Event("roomchimechange"));
    }
    this.renderFrame(dt);
    this.syncComputerQuad();
    if (this.cameraDirty) {
      this.cameraDirty = false;
      this.updateHostStats();
    }
  }

  private renderNow(): void {
    if (this.destroyedState || this.contextLost) return;
    if (!this.renderer || !this.scene || !this.camera || !this.world) return;
    this.applyMotionVisuals();
    this.world.update(performance.now() / 1000, 0, this.camera, this.software, this.fishingSim);
    this.renderFrame();
    this.syncComputerQuad();
    this.updateHostStats();
  }

  // ----- Camera ---------------------------------------------------------------

  private applyCameraPose(): void {
    const camera = this.camera;
    if (!camera) return;
    camera.position.set(this.pose.x, this.pose.y, this.pose.z);
    const forward = forwardFromPose(this.pose);
    const target = camera.position.clone().add(forward);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    const signature = [
      this.pose.x.toFixed(2),
      this.pose.y.toFixed(2),
      this.pose.z.toFixed(2),
      this.pose.yaw.toFixed(2),
      this.pose.pitch.toFixed(2),
    ].join(",");
    if (signature !== this.lastCameraSignature) {
      this.lastCameraSignature = signature;
      this.cameraDirty = true;
      this.host.dataset.roomCamera = `${this.pose.x.toFixed(3)},${this.pose.y.toFixed(3)},${this.pose.z.toFixed(3)},${this.pose.yaw.toFixed(3)},${this.pose.pitch.toFixed(3)}`;
    }
  }

  private clampPose(): void {
    const world = this.world;
    if (!world) return;
    const clamped = clampSphereToBounds(
      { x: this.pose.x, y: this.pose.y, z: this.pose.z },
      CAMERA_RADIUS,
      world.bounds,
    );
    this.pose.x = clamped.x;
    this.pose.z = clamped.z;
    this.pose.pitch = clamp(this.pose.pitch, -MAX_PITCH, MAX_PITCH);
    this.pose.yaw = normalizeAngle(this.pose.yaw);
  }

  private movePose(forward: number, strafe: number): void {
    const world = this.world;
    if (!world) return;
    const fx = Math.sin(this.pose.yaw);
    const fz = -Math.cos(this.pose.yaw);
    const rx = Math.cos(this.pose.yaw);
    const rz = Math.sin(this.pose.yaw);
    const delta = {
      x: (fx * forward + rx * strafe) * 1,
      y: 0,
      z: (fz * forward + rz * strafe) * 1,
    };
    const result = resolveSphereMotion(
      { x: this.pose.x, y: this.pose.y, z: this.pose.z },
      CAMERA_RADIUS,
      delta,
      this.obstacles.length > 0 ? this.obstacles : world.colliders,
      5,
    );
    this.pose.x = result.position.x;
    this.pose.z = result.position.z;
    this.clampPose();
  }

  private advanceHeldKeys(dt: number): void {
    if (!this.heldKeys.size || this.motionState.phase !== "shelf" || this.computerFocused) return;
    const stepDt = Math.min(dt, 0.05);
    const sprint =
      this.heldKeys.has("ShiftLeft") || this.heldKeys.has("ShiftRight") ? SPRINT_MULTIPLIER : 1;
    const speed = MOVE_SPEED * sprint;
    let forward = 0;
    let strafe = 0;
    let yaw = 0;
    if (this.heldKeys.has("KeyW") || this.heldKeys.has("ArrowUp")) forward += speed * stepDt;
    if (this.heldKeys.has("KeyS") || this.heldKeys.has("ArrowDown")) forward -= speed * stepDt;
    if (this.heldKeys.has("KeyA")) strafe -= speed * stepDt;
    if (this.heldKeys.has("KeyD")) strafe += speed * stepDt;
    if (this.heldKeys.has("ArrowLeft") || this.heldKeys.has("KeyQ")) yaw -= 1.7 * stepDt;
    if (this.heldKeys.has("ArrowRight") || this.heldKeys.has("KeyE")) yaw += 1.7 * stepDt;
    if (forward !== 0 || strafe !== 0) this.movePose(forward, strafe);
    if (yaw !== 0) {
      this.pose.yaw = normalizeAngle(this.pose.yaw + yaw);
      this.clampPose();
    }
    if (forward !== 0 || strafe !== 0 || yaw !== 0) this.applyCameraPose();
  }

  private buildNavigationMarker(): void {
    const geometry = this.trackGeometry(new RingGeometry(0.11, 0.18, 32));
    const material = this.ownMaterial(
      new MeshBasicMaterial({
        color: 0xffd18a,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: DoubleSide,
      }),
    );
    const marker = new Mesh(geometry, material);
    marker.name = "walk-target-marker";
    marker.rotation.x = -Math.PI / 2;
    marker.position.y = ROOM_FLOOR_Y + 0.026;
    marker.visible = false;
    marker.renderOrder = 2;
    marker.raycast = () => {};
    this.scene?.add(marker);
    this.navMarker = marker;
  }

  private navigateFromScreenPoint(clientX: number, clientY: number): boolean {
    if (this.destroyedState || this.contextLost) return false;
    if (
      this.motionState.phase !== "shelf" ||
      this.computerFocused ||
      this.computerModeState !== "idle"
    ) {
      return false;
    }
    const world = this.world;
    const camera = this.camera;
    if (!world || !camera) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, camera);
    const ray = this.raycaster.ray;
    if (!ray || ray.direction.y >= -1e-4) return false;
    const floorDistance = (ROOM_FLOOR_Y - ray.origin.y) / ray.direction.y;
    if (!Number.isFinite(floorDistance) || floorDistance <= 0) return false;
    const floorPoint = ray.origin.clone().addScaledVector(ray.direction, floorDistance);
    if (
      floorPoint.x < world.bounds.min.x ||
      floorPoint.x > world.bounds.max.x ||
      floorPoint.z < world.bounds.min.z ||
      floorPoint.z > world.bounds.max.z
    ) {
      return false;
    }
    const result = planWalkPath(
      { x: this.pose.x, z: this.pose.z },
      { x: floorPoint.x, z: floorPoint.z },
      {
        bounds: world.bounds,
        colliders: world.colliders,
        radius: CAMERA_RADIUS,
        grid: NAV_GRID,
      },
    );
    if (!result.complete || !result.target || result.points.length === 0) return false;
    const end = result.points[result.points.length - 1]!;
    if (Math.hypot(end.x - this.pose.x, end.z - this.pose.z) < 0.05) {
      this.cancelNavigation();
      return false;
    }
    this.navPath = result.points.map((point) => ({ x: point.x, z: point.z }));
    this.navIndex = this.navPath.length > 1 ? 1 : 0;
    this.heldKeys.clear();
    this.cameraTransition = null;
    if (this.navMarker) {
      this.navMarker.position.set(end.x, ROOM_FLOOR_Y + 0.026, end.z);
      this.navMarker.visible = true;
    }
    this.host.dataset.roomWalkPath = JSON.stringify(
      result.points.map((point) => ({
        x: Number(point.x.toFixed(2)),
        z: Number(point.z.toFixed(2)),
      })),
    );
    this.updateHostStats();
    this.renderNow();
    return true;
  }

  private advanceNavigation(dt: number): void {
    if (this.navPath.length === 0) return;
    if (
      this.motionState.phase !== "shelf" ||
      this.computerFocused ||
      this.computerModeState !== "idle"
    ) {
      this.cancelNavigation();
      return;
    }
    const stepDt = clamp(dt, 0, 0.12);
    let budget = AUTO_WALK_SPEED * stepDt;
    let moved = false;
    let finished = false;
    while (budget > 1e-5 && this.navIndex < this.navPath.length) {
      const target = this.navPath[this.navIndex]!;
      const dx = target.x - this.pose.x;
      const dz = target.z - this.pose.z;
      const distance = Math.hypot(dx, dz);
      if (distance <= 0.015) {
        this.pose.x = target.x;
        this.pose.z = target.z;
        this.navIndex += 1;
        moved = true;
        if (this.navIndex >= this.navPath.length) finished = true;
        continue;
      }
      const desiredYaw = Math.atan2(dx, -dz);
      const deltaYaw = normalizeAngle(desiredYaw - this.pose.yaw);
      this.pose.yaw = normalizeAngle(this.pose.yaw + deltaYaw * clamp(stepDt * 11, 0, 1));
      const travel = Math.min(budget, distance);
      this.pose.x += (dx / distance) * travel;
      this.pose.z += (dz / distance) * travel;
      budget -= travel;
      moved = true;
      if (travel >= distance - 1e-4) {
        this.pose.x = target.x;
        this.pose.z = target.z;
        this.navIndex += 1;
        if (this.navIndex >= this.navPath.length) finished = true;
      }
    }
    if (moved) {
      this.clampPose();
      this.applyCameraPose();
    }
    if (finished || this.navIndex >= this.navPath.length) this.cancelNavigation();
  }

  private cancelNavigation(): void {
    const hadNavigation = this.navPath.length > 0;
    this.navPath = [];
    this.navIndex = 0;
    if (this.navMarker) this.navMarker.visible = false;
    if (hadNavigation && this.ready) this.host.dataset.roomWalk = "idle";
  }

  private startCameraTransition(to: Pose, duration: number): void {
    const seconds = duration / 1000;
    if (this.reducedMotion || seconds <= 0) {
      this.pose = { ...to };
      this.cameraTransition = null;
      this.applyCameraPose();
      return;
    }
    this.cameraTransition = {
      from: { ...this.pose },
      to: { ...to },
      elapsed: 0,
      duration: seconds,
    };
  }

  private advanceCameraTransition(dt: number): void {
    const transition = this.cameraTransition;
    if (!transition) return;
    transition.elapsed += dt;
    const t = smooth(clamp(transition.elapsed / transition.duration, 0, 1));
    this.pose = lerpPose(transition.from, transition.to, t);
    this.applyCameraPose();
    if (transition.elapsed >= transition.duration) {
      this.pose = { ...transition.to };
      this.cameraTransition = null;
      this.applyCameraPose();
    }
  }

  // ----- Reading pages / book state ------------------------------------------

  private isReadingPhase(): boolean {
    return (
      this.motionState.phase === "reading" ||
      this.motionState.phase === "opening" ||
      this.motionState.phase === "closing"
    );
  }

  private currentPageTotal(): number {
    if (!this.openRecordId) return 0;
    const record = this.records.get(this.openRecordId);
    if (!record) return 0;
    return this.layoutFor(record).pages.length;
  }

  private pagesLength(): number {
    return Math.max(1, this.currentPageTotal());
  }

  private spreadBase(): number {
    if (this.isMagazineOpen())
      return clamp(this.pageIndexState, 0, Math.max(0, this.currentPageTotal() - 1));
    if (this.bookPortrait()) return Math.max(0, this.pageIndexState - (this.pageIndexState % 2));
    return spreadStartOf(this.pageIndexState, Math.max(1, this.currentPageTotal()));
  }

  private normalizePageIndex(index: number, total: number): number {
    const count = Math.max(1, total);
    const clamped = clamp(Math.floor(index), 0, count - 1);
    if (this.bookPortrait() || this.isMagazineOpen()) return clamped;
    return Math.max(0, Math.min(clamped - (clamped % 2), count - 1));
  }

  private handlePhaseChange(from: BookPhase, to: BookPhase): void {
    if (to !== "shelf") {
      this.exitFpsControl();
      this.cancelNavigation();
    }
    this.requestShadowUpdate();
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    if (to === "opening" && record) {
      if (record.root.parent) record.root.visible = false;
      this.ensurePainterVariant(record);
      this.configureReadingFormat(this.isMagazineRecord(record));
      this.magazineColumn = 0;
      this.magazineScroll = this.magazineMinScroll();
      this.showReadingRoot(true);
      this.resolvePendingTarget(record);
      void this.renderReadingPages();
    } else if (to === "reading" && record) {
      this.ensurePainterVariant(record);
      this.configureReadingFormat(this.isMagazineRecord(record));
      this.showReadingRoot(true);
      this.resolvePendingTarget(record);
      void this.renderReadingPages();
    } else if (to === "closing" && record) {
      this.showReadingRoot(true);
      if (this.revertPose)
        this.startCameraTransition(this.revertPose, BOOK_ANIM.closing + BOOK_ANIM.returning);
    } else if (to === "returning" && record) {
      this.showReadingRoot(false);
      if (!record.presented && record.root.parent) {
        record.root.visible = true;
        record.root.position.copy(requireWorld(this).reading.bookCenter);
        record.root.rotation.set(0, Math.PI / 2, 0);
      }
    } else if (to === "shelf") {
      this.finalizeReturn();
    }
    this.host.dataset.roomBookPhase = this.motionState.phase;
    this.host.dataset.roomBookLayout =
      this.bookPortrait() || this.isMagazineOpen() ? "single" : "spread";
    this.host.dataset.roomPageFocus = this.pageFocus;
    this.notifyBookState();
    this.updateHostStats();
    this.renderNow();
    void from;
  }

  private finalizeReturn(): void {
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    const returnComputer = record?.returnToComputer === true || this.computerReturnFocus;
    if (record) {
      record.root.visible = !record.presented;
      if (!record.presented && record.root.parent) {
        record.root.position.copy(record.shelfPose.position);
        record.root.rotation.set(0, record.shelfPose.rotationY, 0);
      }
      record.returnToComputer = false;
      if (returnComputer) this.presentedItems.delete(record.id);
    }
    this.showReadingRoot(false);
    this.cameraTransition = null;
    this.leafAnim = null;
    this.pageTurnPhase = "idle";
    this.overlayHold = false;
    this.overlayHoldToken += 1;
    this.updateLeafCurl(0);
    this.applyLeafVisibility(false);
    this.openRecordId = null;
    this.pageIndexState = 0;
    this.pageFocusState = "left";
    this.magazineColumn = 0;
    this.magazineScroll = this.magazineMinScroll();
    this.readingLook = { yaw: 0, pitch: 0 };
    this.readingZoom = 1;
    this.pendingTarget = null;
    this.computerReturnFocus = false;
    this.motionState = { ...SHELF_MOTION };
    if (this.revertPose) {
      this.pose = { ...this.revertPose };
      this.applyCameraPose();
    }
    if (returnComputer) {
      this.computerModeState = "active";
      this.computerRevertPose = { ...this.pose };
      this.computerReturnFocus = true;
    } else {
      this.computerModeState = "idle";
    }
    this.host.dataset.roomBookOpen = "false";
    delete this.host.dataset.roomOpenBook;
    delete this.host.dataset.roomReadingBounds;
    delete this.host.dataset.roomReadingFontPx;
    this.host.dataset.roomPage = "0";
    this.host.dataset.roomPageCount = "0";
    this.host.dataset.roomPageBlocks = "[]";
    this.host.dataset.roomPageTurn = "idle";
    this.host.dataset.roomPageFocus = "left";
    this.host.dataset.roomBookPhase = "shelf";
    this.syncComputerQuad();
  }

  private applyMotionVisuals(): void {
    const phase = this.motionState.phase;
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    if (!record) return;
    const elapsed = this.motionState.elapsed;
    if (phase === "taking" && !record.presented && record.root.parent) {
      const p = smooth(clamp(elapsed / BOOK_ANIM.taking, 0, 1));
      record.root.visible = true;
      const shelf = record.shelfPose.position;
      record.root.position.set(
        shelf.x + (requireWorld(this).reading.bookCenter.x - shelf.x) * p * 0.25,
        shelf.y + 0.12 * p,
        shelf.z + (requireWorld(this).reading.bookCenter.z - shelf.z) * p * 0.25,
      );
      record.root.rotation.y = record.shelfPose.rotationY - 0.28 * p;
    } else if (phase === "opening" || phase === "reading" || phase === "closing") {
      if (this.readingRoot) {
        this.readingRoot.visible = true;
        const p =
          phase === "opening"
            ? smooth(clamp(elapsed / BOOK_ANIM.opening, 0, 1))
            : phase === "closing"
              ? 1 - smooth(clamp(elapsed / BOOK_ANIM.closing, 0, 1))
              : 1;
        this.readingRoot.scale.setScalar(0.86 + 0.14 * p);
      }
    } else if (phase === "returning" && !record.presented && record.root.parent) {
      const p = smooth(clamp(elapsed / BOOK_ANIM.returning, 0, 1));
      this.showReadingRoot(false);
      record.root.visible = true;
      const center = requireWorld(this).reading.bookCenter;
      const shelf = record.shelfPose.position;
      record.root.position.set(
        center.x + (shelf.x - center.x) * p,
        center.y + (shelf.y - center.y) * p,
        center.z + (shelf.z - center.z) * p,
      );
      record.root.rotation.y = Math.PI / 2 + (record.shelfPose.rotationY - Math.PI / 2) * p;
    }
  }

  private showReadingRoot(visible: boolean): void {
    if (this.readingRoot) {
      this.readingRoot.visible = visible;
      if (!visible) this.readingRoot.scale.setScalar(1);
    }
    if (visible) {
      this.refreshReadingRootPose();
    }
  }

  private refreshReadingRootPose(): void {
    const root = this.readingRoot;
    const world = this.world;
    if (!root || !world) return;
    root.position.copy(world.reading.bookCenter);
    const target = world.reading.eye.clone();
    target.y += world.reading.lookUp;
    root.lookAt(target);
    root.updateMatrixWorld(true);
  }

  /** 4开 event magazines render as one large 3-column sheet; books stay a two-page spread. */
  private configureReadingFormat(magazine: boolean): void {
    const world = this.world;
    if (!world || !this.leftPage || !this.rightPage) return;
    const width = world.reading.pageWidth;
    const height = world.reading.pageHeight;
    if (magazine) {
      this.leftPage.mesh.position.set(0, 0, 0.002);
      // Keep the physical 4开 aspect close to the 1440×2000 layout.
      const layout = this.pagePainter.settings;
      const layoutRatio = layout.pageWidth / Math.max(1, layout.pageHeight);
      this.leftPage.mesh.scale.set(1.6, (1.6 * width) / (height * layoutRatio), 1);
      this.rightPage.mesh.visible = false;
      if (this.bookCover) this.bookCover.visible = false;
      if (this.bookPaperBlock) this.bookPaperBlock.visible = false;
      if (this.magazineFolio) this.magazineFolio.visible = false;
      this.leafDepth?.scale.set(1, 1, 1);
      this.applyLeafVisibility(false);
    } else {
      this.leftPage.mesh.position.set(-width / 2 - 0.003, 0, 0);
      this.leftPage.mesh.scale.set(1, 1, 1);
      this.rightPage.mesh.visible = true;
      this.rightPage.mesh.position.set(width / 2 + 0.003, 0, 0);
      this.rightPage.mesh.scale.set(1, 1, 1);
      if (this.bookCover) this.bookCover.visible = true;
      if (this.bookPaperBlock) this.bookPaperBlock.visible = true;
      if (this.magazineFolio) this.magazineFolio.visible = false;
      this.leafDepth?.scale.set(1, 1, 0.24);
    }
    this.leftPage.mesh.updateMatrixWorld(true);
    this.rightPage.mesh.updateMatrixWorld(true);
  }

  private buildReadingBook(): void {
    const world = requireWorld(this);
    const root = new Group();
    root.name = "reading-book";
    this.scene?.add(root);
    this.readingRoot = root;
    const width = world.reading.pageWidth;
    const height = world.reading.pageHeight;

    // dark cloth cover + paper block behind the two real page surfaces
    const coverMat = this.ownMaterial(
      new MeshStandardMaterial({ color: 0x143a3b, roughness: 0.82, metalness: 0.04 }),
    );
    const cover = new Mesh(
      this.trackGeometry(new BoxGeometry(width * 2 + 0.05, height + 0.05, 0.012)),
      coverMat,
    );
    cover.position.set(0, 0, -0.021);
    cover.castShadow = true;
    root.add(cover);
    this.bookCover = cover;
    const paperMat = this.ownMaterial(
      new MeshStandardMaterial({ color: 0xefe5d2, roughness: 0.92 }),
    );
    const paperBlock = new Mesh(
      this.trackGeometry(new BoxGeometry(width * 2 + 0.004, height + 0.004, 0.012)),
      paperMat,
    );
    paperBlock.position.set(0, 0, -0.012);
    root.add(paperBlock);
    this.bookPaperBlock = paperBlock;
    const folioMat = this.ownMaterial(
      new MeshStandardMaterial({ color: 0x1c4444, roughness: 0.86, metalness: 0.03 }),
    );
    const folio = new Mesh(
      this.trackGeometry(new BoxGeometry(width * 1.74, height * 1.84, 0.012)),
      folioMat,
    );
    folio.position.set(0, 0, -0.012);
    folio.visible = false;
    folio.castShadow = true;
    root.add(folio);
    this.magazineFolio = folio;

    const left = this.createPageSurface("left");
    const right = this.createPageSurface("right");
    left.mesh.position.set(-width / 2 - 0.003, 0, 0);
    right.mesh.position.set(width / 2 + 0.003, 0, 0);
    root.add(left.mesh, right.mesh);
    this.leftPage = left;
    this.rightPage = right;

    const depth = new Group();
    depth.position.set(0, 0, 0.018);
    // 限制翻页离面深度，避免近距离阅读时整页甩向镜头造成透视放大。
    depth.scale.set(1, 1, 0.24);
    root.add(depth);
    this.leafDepth = depth;
    const pivot = new Group();
    depth.add(pivot);
    this.leafPivot = pivot;
    const front = this.createPageSurface("leaf-front");
    const back = this.createPageSurface("leaf-back");
    // Spine-origin geometries: both faces share pivot-local coordinates and curve together.
    front.mesh.position.set(0, 0, 0.001);
    back.mesh.position.set(0, 0, -0.001);
    pivot.add(front.mesh, back.mesh);
    this.leafFront = front;
    this.leafBack = back;
    this.applyLeafVisibility(false);
    root.visible = false;
    this.refreshReadingRootPose();
  }

  private createPageSurface(kind: PageSurfaceKind): PageSurface {
    const world = requireWorld(this);
    const { canvas, texture } = createPageTexture();
    this.trackTexture(texture);
    const material = this.ownMaterial(
      new MeshBasicMaterial({
        map: texture,
        toneMapped: false,
        side: kind === "leaf-back" ? BackSide : FrontSide,
      }),
    );
    const geometry = this.trackGeometry(
      kind === "leaf-front" || kind === "leaf-back"
        ? createLeafGeometry(
            world.reading.pageWidth,
            world.reading.pageHeight,
            kind === "leaf-back",
          )
        : new PlaneGeometry(world.reading.pageWidth, world.reading.pageHeight),
    );
    const mesh = new Mesh(geometry, material);
    mesh.name = `reading-page-${kind}`;
    mesh.frustumCulled = false;
    // 由 page-surface-pass 独立绘制，避免引擎纹理数组的 mip 采样让翻页发糊。
    mesh.userData.gelatinSkipRender = true;

    let overlay: HTMLElement;
    let pageDom: HTMLElement;
    if (this.nativePages) {
      canvas.classList.add("spatial-page-overlay");
      canvas.setAttribute("content", "drawable");
      canvas.setAttribute("layoutsubtree", "");
      canvas.style.width = `${PAGE_LAYOUT_WIDTH}px`;
      canvas.style.height = `${PAGE_LAYOUT_HEIGHT}px`;
      pageDom = this.host.ownerDocument.createElement("div");
      pageDom.className = "book-page";
      pageDom.setAttribute("drawable", "");
      pageDom.dataset.pageDom = kind;
      pageDom.style.position = "absolute";
      pageDom.style.left = "0";
      pageDom.style.top = "0";
      canvas.appendChild(pageDom);
      overlay = canvas;
      canvas.addEventListener("paint", () => this.handleNativePagePaint(surface));
    } else {
      const fallbackDom = this.host.ownerDocument.createElement("div");
      fallbackDom.className = "book-page";
      fallbackDom.dataset.pageDom = kind;
      pageDom = fallbackDom;
      overlay = fallbackDom;
    }
    const surface: PageSurface = {
      mesh,
      canvas,
      texture,
      material,
      renderToken: 0,
      kind,
      overlay,
      pageDom,
      native: this.nativePages,
      waiters: [],
      overlayTransform: "",
      overlayVisible: false,
      overlayPress: null,
    };
    this.setupPageOverlayElement(surface);
    this.bindPageOverlayInteractions(surface);
    this.overlayLayer?.appendChild(overlay);
    return surface;
  }

  private setupPageOverlayElement(surface: PageSurface): void {
    const { overlay, kind } = surface;
    overlay.dataset.pageSurface = kind;
    overlay.style.position = "absolute";
    overlay.style.left = "0";
    overlay.style.top = "0";
    overlay.style.width = `${this.pagePainter.settings.pageWidth}px`;
    overlay.style.height = `${this.pagePainter.settings.pageHeight}px`;
    overlay.style.maxWidth = "none";
    overlay.style.maxHeight = "none";
    overlay.style.transformOrigin = "0 0";
    overlay.style.opacity = "0";
    overlay.style.pointerEvents = "none";
    overlay.style.display = "block";
    overlay.style.willChange = "transform";
    overlay.inert = true;
    if (kind === "left" || kind === "right") {
      overlay.dataset.roomPageSide = kind;
    } else {
      overlay.setAttribute("aria-hidden", "true");
    }
  }

  private bindPageOverlayInteractions(surface: PageSurface): void {
    const overlay = surface.overlay;
    overlay.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !this.isPageOverlayActive()) {
        surface.overlayPress = null;
        return;
      }
      const selection = this.host.ownerDocument.defaultView?.getSelection();
      surface.overlayPress = {
        x: event.clientX,
        y: event.clientY,
        collapsed: !selection || selection.isCollapsed,
      };
    });
    overlay.addEventListener("pointermove", (event) => {
      const press = surface.overlayPress;
      if (!press || !this.isMagazineOpen() || event.pointerType === "mouse") return;
      const dy = event.clientY - press.y;
      if (Math.abs(dy) < 2) return;
      this.scrollMagazine(-dy * 2.4);
      surface.overlayPress = { ...press, x: event.clientX, y: event.clientY, collapsed: false };
    });
    overlay.addEventListener("click", (event) => this.handlePageOverlayClick(surface, event));
    overlay.addEventListener("pointerenter", () => {
      this.overlayPointerInside = true;
      this.pointerInside = true;
    });
    overlay.addEventListener("pointerleave", () => {
      this.overlayPointerInside = false;
    });
    overlay.addEventListener("wheel", (event) => this.handleWheel(event), { passive: false });
  }

  private handlePageOverlayClick(surface: PageSurface, event: MouseEvent): void {
    const press = surface.overlayPress;
    surface.overlayPress = null;
    if (this.destroyedState || !this.isPageOverlayActive()) return;
    const target = event.target instanceof Element ? event.target : null;
    const anchor = target?.closest<HTMLAnchorElement>("a[href]");
    if (anchor) {
      if (event.button !== 0) return;
      const href = anchor.href || anchor.getAttribute("href");
      if (!href) return;
      event.preventDefault();
      const win = this.host.ownerDocument.defaultView;
      if (!win) return;
      const newTab =
        anchor.target === "_blank" ||
        this.isExternalHref(href) ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey;
      if (newTab) win.open(href, "_blank", "noopener,noreferrer");
      else win.location.assign(href);
      return;
    }
    if (!press || event.button !== 0) return;
    const selection = this.host.ownerDocument.defaultView?.getSelection();
    if (!press.collapsed || (selection && !selection.isCollapsed)) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) return;
    event.preventDefault();
    if (this.isMagazineOpen()) {
      this.host.focus({ preventScroll: true });
      return;
    }
    const portrait = this.bookPortrait();
    if (!portrait) {
      if (surface.kind === "left" || surface.kind === "right") {
        const direction = tapDirectionForSide(surface.kind);
        if (direction < 0) this.prevPage();
        else this.nextPage();
      }
    } else if (surface.kind === this.pageFocusState) {
      const rect = surface.overlay.getBoundingClientRect();
      const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
      const direction = tapDirectionForFraction(ratio);
      if (direction < 0) this.prevPage();
      else this.nextPage();
    } else if (surface.kind === "right") {
      this.nextPage();
    } else {
      this.prevPage();
    }
    this.host.focus({ preventScroll: true });
  }

  private isPageOverlayActive(): boolean {
    return (
      Boolean(this.overlayLayer) &&
      Boolean(this.openRecordId) &&
      this.motionState.phase === "reading" &&
      this.pageTurnPhase !== "turning" &&
      !this.overlayHold
    );
  }

  private projectPageOverlayMatrix(surface: PageSurface): string | null {
    const camera = this.camera;
    const world = this.world;
    if (!camera || !world) return null;
    camera.updateMatrixWorld(true);
    surface.mesh.updateWorldMatrix(true, false);
    const width = world.reading.pageWidth;
    const height = world.reading.pageHeight;
    const layoutWidth = this.pagePainter.settings.pageWidth;
    const layoutHeight = this.pagePainter.settings.pageHeight;
    const locals: Array<[number, number]> = [
      [-width / 2, height / 2],
      [width / 2, height / 2],
      [width / 2, -height / 2],
      [-width / 2, -height / 2],
    ];
    const target: Array<[number, number]> = [];
    for (const [x, y] of locals) {
      const worldCorner = surface.mesh.localToWorld(new Vector3(x, y, 0));
      const viewZ = worldCorner.clone().applyMatrix4(camera.matrixWorldInverse).z;
      if (!Number.isFinite(viewZ) || viewZ >= -CAMERA_NEAR) return null;
      const projected = worldCorner.project(camera);
      if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y)) return null;
      target.push([
        (projected.x * 0.5 + 0.5) * this.width,
        (-projected.y * 0.5 + 0.5) * this.height,
      ]);
    }
    return overlayMatrix3d(layoutWidth, layoutHeight, target);
  }

  private syncPageOverlays(): void {
    if (!this.overlayLayer) return;
    const magazine = this.isMagazineOpen();
    const active = this.isPageOverlayActive();
    for (const surface of [this.leftPage, this.rightPage]) {
      if (!surface) continue;
      const surfaceActive = active && (!magazine || surface === this.leftPage);
      const overlay = surface.overlay;
      const matrix = surfaceActive ? this.projectPageOverlayMatrix(surface) : null;
      if (matrix && surfaceActive) {
        if (surface.overlayTransform !== matrix) {
          overlay.style.transform = matrix;
          surface.overlayTransform = matrix;
        }
        if (!surface.overlayVisible) {
          overlay.style.opacity = "1";
          overlay.style.pointerEvents = "auto";
          overlay.inert = false;
          overlay.removeAttribute("aria-hidden");
          surface.overlayVisible = true;
        }
      } else if (surface.overlayVisible) {
        overlay.style.opacity = "0";
        overlay.style.pointerEvents = "none";
        overlay.inert = true;
        overlay.setAttribute("aria-hidden", "true");
        surface.overlayVisible = false;
      }
    }
    if (!active) {
      const doc = this.host.ownerDocument;
      const selection = doc.defaultView?.getSelection();
      const anchor = selection?.anchorNode ?? null;
      if (selection && !selection.isCollapsed && anchor && this.overlayLayer.contains(anchor)) {
        selection.removeAllRanges();
      }
    }
    const activeNow =
      active && Boolean(this.leftPage?.overlayVisible || this.rightPage?.overlayVisible);
    if (this.overlayActive !== activeNow) {
      this.overlayActive = activeNow;
      if (this.ready) this.host.dataset.roomPageOverlay = activeNow ? "active" : "hidden";
    }
  }

  private applyLeafVisibility(visible: boolean): void {
    if (this.leafPivot) this.leafPivot.visible = visible;
  }

  // ----- Render asset trackers ----------------------------------------------

  private trackGeometry<T extends BufferGeometry>(geometry: T): T {
    this.ownedGeometries.add(geometry);
    return geometry;
  }

  private ownMaterial<T extends Material>(material: T): T {
    this.ownedMaterials.add(material);
    return material;
  }

  private trackTexture<T extends Texture>(texture: T): T {
    this.ownedTextures.add(texture);
    return texture;
  }

  // ----- Page painting --------------------------------------------------------

  private blocksFor(record: BookRecord): readonly BookBlock[] {
    let blocks = this.blocksByItem.get(record.id);
    if (!blocks && record.item.pages && record.item.pages.length > 0) {
      blocks = pagesToBlocks(record.item.pages);
      this.touchBody(record.id, blocks);
    }
    return blocks ?? EMPTY_BLOCKS;
  }

  private touchBody(id: string, blocks: readonly BookBlock[]): void {
    this.blocksByItem.delete(id);
    this.blocksByItem.set(id, blocks);
    for (const key of [...this.blocksByItem.keys()]) {
      if (this.blocksByItem.size <= MAX_BODY_CACHE) break;
      if (key === this.openRecordId) continue;
      this.blocksByItem.delete(key);
    }
  }

  private isMagazineRecord(record: BookRecord | null): boolean {
    return record?.item.kind === "event-volume";
  }

  private isMagazineOpen(): boolean {
    const record = this.openRecordId ? (this.records.get(this.openRecordId) ?? null) : null;
    return this.isMagazineRecord(record);
  }

  private ensurePainterVariant(record: BookRecord): boolean {
    const magazine = this.isMagazineRecord(record);
    if (this.pagePainter.variant === (magazine ? "magazine" : "book")) return false;
    this.pagePainter.setVariant(this.layoutProfile, magazine ? "magazine" : "book");
    this.layoutCache.clear();
    this.updatePageDomCss();
    return true;
  }

  private ensureSurfaceFormat(surface: PageSurface): void {
    const settings = this.pagePainter.settings;
    const width = settings.pageWidth;
    const height = settings.pageHeight;
    const targetWidth = Math.round(width * PAGE_CANVAS_SCALE);
    const targetHeight = Math.round(height * PAGE_CANVAS_SCALE);
    if (surface.canvas.width !== targetWidth) surface.canvas.width = targetWidth;
    if (surface.canvas.height !== targetHeight) surface.canvas.height = targetHeight;
    surface.overlay.style.width = `${width}px`;
    surface.overlay.style.height = `${height}px`;
    if (surface.pageDom !== surface.overlay) {
      surface.pageDom.style.width = `${width}px`;
      surface.pageDom.style.height = `${height}px`;
    }
    surface.overlayTransform = "";
  }

  private magazineMetrics(): {
    settings: BookLayoutSettings;
    columns: number;
    gap: number;
    columnWidth: number;
    columnHeight: number;
  } {
    const settings = this.pagePainter.settings;
    const columns = Math.max(1, Math.floor(settings.columns ?? 1));
    const gap = settings.columnGap ?? 0;
    const inner = settings.pageWidth - settings.paddingLeft - settings.paddingRight;
    const columnWidth = Math.max(80, (inner - gap * (columns - 1)) / columns);
    const columnHeight = settings.pageHeight - settings.paddingTop - settings.paddingBottom;
    return { settings, columns, gap, columnWidth, columnHeight };
  }

  private magazinePxPerLayout(): number {
    const bodySize = Math.max(8, this.pagePainter.settings.fonts.body.size);
    const targetFont = this.width <= 600 ? 17.5 : 18.5;
    return targetFont / bodySize;
  }

  /**
   * Vertical camera window over a magazine sheet. `scroll` is the sheet-space Y of
   * the viewport top; negative values put the sheet's top edge below the camera
   * top (leaving a distant-view band above) and maxScroll stops with a deck/scene
   * band below the sheet bottom, above the bottom HUD safe area.
   */
  private magazineFrame(): {
    visibleHeight: number;
    minScroll: number;
    maxScroll: number;
  } {
    const { settings } = this.magazineMetrics();
    const pxPerLayout = Math.max(0.2, this.magazinePxPerLayout());
    const visibleHeight = this.height / pxPerLayout;
    const topMargin = (this.height * 0.24) / pxPerLayout;
    const bottomMargin = (this.height * 0.26) / pxPerLayout;
    const minScroll = -topMargin;
    const maxScroll = Math.max(minScroll, settings.pageHeight + bottomMargin - visibleHeight);
    return { visibleHeight, minScroll, maxScroll };
  }

  private magazineMinScroll(): number {
    return this.magazineFrame().minScroll;
  }

  private magazineMaxScroll(): number {
    return this.magazineFrame().maxScroll;
  }

  private layoutFor(record: BookRecord): ReturnType<PagePainter["layout"]> {
    this.ensurePainterVariant(record);
    const blocks = this.blocksFor(record);
    const cached = this.layoutCache.get(record.id);
    if (cached && cached.blocks === blocks) return cached.layout;
    const layout = this.pagePainter.layout(blocks);
    this.layoutCache.delete(record.id);
    this.layoutCache.set(record.id, { blocks, layout });
    for (const key of [...this.layoutCache.keys()]) {
      if (this.layoutCache.size <= MAX_LAYOUT_CACHE) break;
      if (key === this.openRecordId) continue;
      this.layoutCache.delete(key);
    }
    return layout;
  }

  private imageFor(src: string): HTMLImageElement | null {
    const cached = this.imageCache.get(src);
    if (cached) return cached;
    if (this.imageFailed.has(src) || this.imageLoading.has(src)) return null;
    if (!/^https?:/i.test(src)) return null;
    this.imageLoading.add(src);
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      this.imageLoading.delete(src);
      this.imageCache.set(src, image);
      if (this.destroyedState) return;
      if (this.openRecordId) this.renderReadingPages();
      this.renderNow();
    };
    image.onerror = () => {
      this.imageLoading.delete(src);
      this.imageFailed.add(src);
    };
    image.src = src;
    return null;
  }

  private preloadImages(record: BookRecord): void {
    const layout = this.layoutFor(record);
    for (const page of layout.pages) {
      for (const item of page.items) {
        if (item.type === "image") this.imageFor(item.src);
      }
    }
  }

  private computeLayoutProfile(): BookLayoutProfile {
    if (!this.bookPortrait()) return "desktop";
    return this.width >= 600 ? "tablet" : "phone";
  }

  private syncLayoutProfile(): boolean {
    const next = this.computeLayoutProfile();
    if (next === this.layoutProfile) return false;
    this.layoutProfile = next;
    this.pagePainter.setVariant(next, this.isMagazineOpen() ? "magazine" : "book");
    this.layoutCache.clear();
    this.updatePageDomCss();
    this.host.dataset.roomPageProfile = next;
    return true;
  }

  private updatePageDomCss(): void {
    if (!this.pageStyleEl) {
      this.pageStyleEl = this.host.ownerDocument.createElement("style");
      this.pageStyleEl.dataset.roomPageStyle = "";
      this.host.ownerDocument.head.appendChild(this.pageStyleEl);
    }
    this.pageStyleEl.textContent = buildBookPageCss(this.pagePalette, this.pagePainter.settings);
  }

  private createOverlayLayer(): void {
    const doc = this.host.ownerDocument;
    const layer = doc.createElement("div");
    layer.className = "spatial-page-layer";
    layer.dataset.roomPageLayer = "";
    layer.setAttribute("role", "region");
    layer.setAttribute("aria-label", "书页内容");
    layer.style.position = "fixed";
    layer.style.inset = "0";
    layer.style.zIndex = "15";
    layer.style.overflow = "hidden";
    layer.style.pointerEvents = "none";
    (this.host.parentElement ?? this.host).appendChild(layer);
    this.overlayLayer = layer;
  }

  private isExternalHref(href: string): boolean {
    try {
      const win = this.host.ownerDocument.defaultView;
      const origin = win?.location.origin ?? "https://gaubee.com";
      return new URL(href, origin).origin !== origin;
    } catch {
      return false;
    }
  }

  private setPageRenderBackend(backend: string): void {
    if (this.pageRenderBackend === backend) return;
    this.pageRenderBackend = backend;
    if (this.destroyedState) return;
    this.host.dataset.roomPageBackend = backend;
    this.host.dataset.roomHtmlBackend = backend === "native-html-canvas" ? "native-html" : "compat";
  }

  private requestSurfacePaint(canvas: HTMLCanvasElement): void {
    const target = canvas as HTMLCanvasElement & { requestPaint?: () => void };
    if (typeof target.requestPaint === "function") target.requestPaint();
  }

  private handleNativePagePaint(surface: PageSurface): void {
    if (this.destroyedState || !surface.native || !surface.pageDom) return;
    const ctx = surface.canvas.getContext("2d");
    if (!ctx) return;
    try {
      const settings = this.pagePainter.settings;
      const scaleX = surface.canvas.width / Math.max(1, settings.pageWidth);
      const scaleY = surface.canvas.height / Math.max(1, settings.pageHeight);
      ctx.reset();
      ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      (
        ctx as CanvasRenderingContext2D & {
          drawElementImage: (
            element: Element,
            dx: number,
            dy: number,
            dw?: number,
            dh?: number,
          ) => void;
        }
      ).drawElementImage(surface.pageDom, 0, 0, settings.pageWidth, settings.pageHeight);
    } catch (error) {
      console.warn("[spatial-room] native HTML-in-canvas paint failed", error);
    }
    surface.texture.needsUpdate = true;
    this.setPageRenderBackend("native-html-canvas");
    const waiters = surface.waiters.splice(0);
    for (const resolve of waiters) resolve();
  }

  private waitForNativePaint(surface: PageSurface): Promise<void> {
    return new Promise<void>((resolve) => {
      surface.waiters.push(resolve);
      const win = this.host.ownerDocument.defaultView;
      if (!win) return;
      win.setTimeout(() => {
        const index = surface.waiters.indexOf(resolve);
        if (index >= 0) {
          surface.waiters.splice(index, 1);
          resolve();
        }
      }, 600);
    });
  }

  private updateLeafCurl(
    progress: number,
    direction: LeafTurnDirection = this.leafDirection,
  ): void {
    const width = this.world?.reading.pageWidth ?? 0.21;
    const bend = leafBendRadians(progress, direction);
    for (const surface of [this.leafFront, this.leafBack]) {
      if (!surface) continue;
      updateLeafGeometryCurve(surface.mesh.geometry as BufferGeometry, width, bend);
    }
  }

  private paintPagePlaceholder(canvas: HTMLCanvasElement, palette: PagePalette): void {
    const targetWidth = canvas.width;
    const targetHeight = canvas.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = palette.paper;
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.restore();
  }

  private rememberImageDataUrl(src: string, value: string | null): void {
    this.imageDataUrls.delete(src);
    this.imageDataUrls.set(src, value);
    while (this.imageDataUrls.size > 12) {
      const oldest = this.imageDataUrls.keys().next().value;
      if (oldest === undefined) break;
      this.imageDataUrls.delete(oldest);
    }
  }

  private imageDataUrl(src: string): Promise<string | null> {
    if (this.imageDataUrls.has(src)) return Promise.resolve(this.imageDataUrls.get(src) ?? null);
    const pending = this.imageDataLoading.get(src);
    if (pending) return pending;
    const task = (async () => {
      try {
        const response = await fetch(src, {
          mode: "cors",
          credentials: "omit",
          signal: this.pageRenderAbort.signal,
        });
        if (!response.ok) throw new Error(`image HTTP ${response.status}`);
        const blob = await response.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = () => reject(reader.error ?? new Error("image read failed"));
          reader.readAsDataURL(blob);
        });
        if (!dataUrl.startsWith("data:image/")) throw new Error("not an image");
        this.rememberImageDataUrl(src, dataUrl);
        return dataUrl;
      } catch {
        if (!this.destroyedState) this.rememberImageDataUrl(src, null);
        return null;
      } finally {
        this.imageDataLoading.delete(src);
      }
    })();
    this.imageDataLoading.set(src, task);
    return task;
  }

  private async rasterizePage(
    surface: PageSurface,
    token: number,
    page: BookPage | null,
    meta: PageMeta,
    palette: PagePalette,
  ): Promise<void> {
    const images: Record<string, string> = {};
    if (page) {
      await Promise.all(
        page.items.map(async (item) => {
          if (item.type !== "image") return;
          const dataUrl = await this.imageDataUrl(item.src);
          if (dataUrl) images[item.src] = dataUrl;
        }),
      );
    }
    if (this.destroyedState || token !== surface.renderToken) return;
    const settings = this.pagePainter.settings;
    try {
      const html = buildBookPageHtml({
        page,
        meta,
        palette,
        settings,
        images,
        isExternalLink: (href) => this.isExternalHref(href),
      });
      this.ensureSurfaceFormat(surface);
      await rasterizeHtmlPage(surface.canvas, html, {
        width: settings.pageWidth,
        height: settings.pageHeight,
        scale: PAGE_CANVAS_SCALE,
      });
      if (this.destroyedState || token !== surface.renderToken) return;
      this.setPageRenderBackend("html-foreignobject");
      surface.texture.needsUpdate = true;
      this.renderFrame();
    } catch (error) {
      if (this.destroyedState || token !== surface.renderToken) return;
      console.warn("[spatial-room] HTML page rasterization failed; using canvas fallback", error);
      this.setPageRenderBackend("canvas-compat");
      this.pagePainter.renderPage(surface.canvas, page, meta, palette, (src) => this.imageFor(src));
      surface.texture.needsUpdate = true;
      this.renderFrame();
    }
  }

  private paintPage(
    surface: PageSurface,
    pageIndex: number,
    record: BookRecord,
    total: number,
  ): Promise<void> {
    const token = surface.renderToken + 1;
    surface.renderToken = token;
    this.ensurePainterVariant(record);
    this.ensureSurfaceFormat(surface);
    const layout = this.layoutFor(record);
    const page = layout.pages[pageIndex] ?? null;
    const meta: PageMeta = {
      title: record.item.title ?? record.id,
      date: record.item.date ?? "",
      source: record.item.source ?? "",
      pageNumber: pageIndex + 1,
      pageCount: Math.max(1, total),
    };
    const palette = this.pagePalette;
    const settings = this.pagePainter.settings;
    const external = (href: string) => this.isExternalHref(href);
    if (this.nativePages) {
      const pageDom = surface.pageDom;
      pageDom.innerHTML = buildBookPageContent({
        page,
        meta,
        palette,
        settings,
        resolveImage: (src) => src,
        isExternalLink: external,
      });
      for (const image of Array.from(pageDom.querySelectorAll("img"))) {
        const repaint = () => {
          if (!this.destroyedState) this.requestSurfacePaint(surface.canvas);
        };
        image.addEventListener("load", repaint, { once: true });
        image.addEventListener("error", repaint, { once: true });
      }
      const painted = this.waitForNativePaint(surface);
      this.requestSurfacePaint(surface.canvas);
      return painted;
    }
    if (surface.pageDom) {
      surface.pageDom.innerHTML = buildBookPageContent({
        page,
        meta,
        palette,
        settings,
        resolveImage: (src) => src,
        isExternalLink: external,
      });
    }
    this.paintPagePlaceholder(surface.canvas, palette);
    surface.texture.needsUpdate = true;
    return this.rasterizePage(surface, token, page, meta, palette);
  }

  private renderReadingPages(override?: { left?: number; right?: number }): Promise<void> {
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    if (!record || !this.leftPage || !this.rightPage) return Promise.resolve();
    const layout = this.layoutFor(record);
    const total = Math.max(1, layout.pages.length);
    if (this.isMagazineRecord(record)) {
      const index = clamp(this.pageIndexState, 0, Math.max(0, total - 1));
      return this.paintPage(this.leftPage, index, record, total).then(() => undefined);
    }
    const base = this.spreadBase();
    const leftIndex = override?.left ?? base;
    const rightIndex = override?.right ?? base + 1;
    return Promise.all([
      this.paintPage(this.leftPage, leftIndex, record, total),
      this.paintPage(this.rightPage, rightIndex, record, total),
    ]).then(() => undefined);
  }

  private pageTurnSnapshot(): PageTurnState {
    const total = this.currentPageTotal();
    const magazine = this.isMagazineOpen();
    const perView = this.bookPortrait() || magazine ? 1 : 2;
    const cursor = magazine
      ? clamp(this.pageIndexState, 0, Math.max(0, total - 1))
      : spreadStartOf(this.pageIndexState, Math.max(1, total));
    const snapshot = this.pageTurnPublished;
    const progress =
      this.pageTurnPhase === "turning" && this.leafAnim
        ? clamp(this.leafAnim.elapsed / this.leafAnim.duration, 0, 1)
        : 0;
    return {
      ...snapshot,
      phase: this.pageTurnPhase,
      cursor,
      focus: this.pageFocus,
      progress,
      direction: this.leafDirection,
      fromCursor: this.leafAnim?.oldBase ?? cursor,
      toCursor: this.leafAnim?.newBase ?? cursor,
      fromFocus: this.pageFocus,
      toFocus: this.pageFocus,
      queued: 0,
      perView,
      pageCount: Math.max(0, total),
    };
  }

  // ----- Reading camera -------------------------------------------------------

  private pageWorldCorners(side: "left" | "right"): Vector3[] {
    const surface = side === "left" ? this.leftPage : this.rightPage;
    const world = this.world;
    if (!surface || !world) return [];
    const w = world.reading.pageWidth / 2;
    const h = world.reading.pageHeight / 2;
    surface.mesh.updateWorldMatrix(true, false);
    const local = [
      new Vector3(-w, h, 0),
      new Vector3(w, h, 0),
      new Vector3(w, -h, 0),
      new Vector3(-w, -h, 0),
    ];
    return local.map((point) => surface.mesh.localToWorld(point.clone()));
  }

  private computeReadingPose(): Pose {
    const world = requireWorld(this);
    if (this.isMagazineOpen() && this.leftPage) {
      const surface = this.leftPage;
      surface.mesh.updateWorldMatrix(true, false);
      const { settings, columns, gap, columnWidth } = this.magazineMetrics();
      const column = clamp(this.magazineColumn, 0, columns - 1);
      const pxPerLayout = this.magazinePxPerLayout();
      const frame = this.magazineFrame();
      const scroll = clamp(this.magazineScroll, frame.minScroll, frame.maxScroll);
      const u =
        (settings.paddingLeft + column * (columnWidth + gap) + columnWidth / 2) /
        settings.pageWidth;
      const v = (scroll + frame.visibleHeight / 2) / settings.pageHeight;
      const local = new Vector3(
        (u - 0.5) * world.reading.pageWidth,
        (0.5 - v) * world.reading.pageHeight,
        0,
      );
      const target = surface.mesh.localToWorld(local);
      const normal = new Vector3(0, 0, 1).transformDirection(surface.mesh.matrixWorld).normalize();
      const pageWorldWidth = world.reading.pageWidth * Math.abs(surface.mesh.scale.x);
      const columnWorldWidth = pageWorldWidth * (columnWidth / settings.pageWidth);
      const columnScreenWidth = columnWidth * pxPerLayout;
      const visibleWorldWidth = columnWorldWidth * (this.width / Math.max(1, columnScreenWidth));
      const aspect = this.width / Math.max(1, this.height);
      const vfov = (this.fovForViewport() * Math.PI) / 180;
      const zoom = clamp(this.readingZoom, 0.78, 1.42);
      const distance = clamp(
        visibleWorldWidth / Math.max(0.01, 2 * Math.tan(vfov / 2) * aspect) / zoom,
        0.08,
        3,
      );
      const position = target.clone().addScaledVector(normal, distance);
      const base = lookPose(position, target);
      return {
        x: position.x,
        y: position.y,
        z: position.z,
        yaw: normalizeAngle(base.yaw + this.readingLook.yaw),
        pitch: clamp(base.pitch + this.readingLook.pitch, -MAX_PITCH, MAX_PITCH),
      };
    }
    const single = this.bookPortrait();
    const focusSide: PageFocus = single ? this.pageFocusState : "left";
    const corners = single
      ? this.pageWorldCorners(focusSide === "left" ? "left" : "right")
      : [...this.pageWorldCorners("left"), ...this.pageWorldCorners("right")];
    const viewport = { width: this.width, height: Math.max(1, this.height) };
    const aspect = viewport.width / Math.max(1, viewport.height);
    const inset = Math.max(10, Math.min(26, viewport.width * 0.035));
    const fit = fitReadingCamera({
      points: corners,
      eye: { x: world.reading.eye.x, y: world.reading.eye.y, z: world.reading.eye.z },
      fovDegrees: this.fovForViewport(),
      aspect,
      viewport,
      safe: { top: 48, bottom: 76, left: inset, right: inset },
      minDistance: 0.28,
      maxDistance: 2.45,
    });
    const target = fit.target;
    const zoom = clamp(this.readingZoom, 0.78, 1.42);
    const position = {
      x: target.x + (fit.position.x - target.x) / zoom,
      y: target.y + (fit.position.y - target.y) / zoom,
      z: target.z + (fit.position.z - target.z) / zoom,
    };
    const yaw = normalizeAngle(fit.yaw + this.readingLook.yaw);
    const pitch = clamp(fit.pitch + this.readingLook.pitch, -MAX_PITCH, MAX_PITCH);
    return { x: position.x, y: position.y, z: position.z, yaw, pitch };
  }

  private applyReadingCamera(options: { animate?: boolean; duration?: number } = {}): void {
    if (!this.openRecordId) return;
    if (this.readingLookAtSea && this.readingLook.pitch < 0.35) {
      // explicit HUD lookAtSea sets full pitch; the flag is cleared by focusReading
    }
    const pose = this.computeReadingPose();
    if (options.animate && !this.reducedMotion && !this.userPaused) {
      this.startCameraTransition(pose, options.duration ?? 380);
      this.updateHostStats();
      return;
    }
    this.pose = pose;
    this.cameraTransition = null;
    this.applyCameraPose();
    this.updateHostStats();
    this.renderNow();
  }

  private projectedPageBounds(): ProjectedRect | null {
    if (!this.openRecordId || !this.isReadingPhase() || !this.camera) return null;
    this.camera.updateMatrixWorld(true);
    const single = this.bookPortrait() || this.isMagazineOpen();
    const sides: Array<"left" | "right"> = single
      ? [this.isMagazineOpen() ? "left" : this.pageFocusState === "left" ? "left" : "right"]
      : ["left", "right"];
    const points: ScreenPoint[] = [];
    for (const side of sides) {
      for (const corner of this.pageWorldCorners(side)) {
        const projected = corner.clone().project(this.camera);
        if (!Number.isFinite(projected.x) || !Number.isFinite(projected.y)) continue;
        points.push({
          x: (projected.x * 0.5 + 0.5) * this.width,
          y: (-projected.y * 0.5 + 0.5) * this.height,
        });
      }
    }
    if (!points.length) return null;
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return {
      x: Math.round(minX * 10) / 10,
      y: Math.round(minY * 10) / 10,
      width: Math.round((maxX - minX) * 10) / 10,
      height: Math.round((maxY - minY) * 10) / 10,
    };
  }

  private projectedPageFontPx(): number | null {
    const camera = this.camera;
    if (!this.openRecordId || !this.isReadingPhase() || !camera) return null;
    if (this.isMagazineOpen()) {
      return (
        this.pagePainter.settings.fonts.body.size *
        this.magazinePxPerLayout() *
        Math.max(0.78, this.readingZoom)
      );
    }
    camera.updateMatrixWorld(true);
    const side: "left" | "right" = this.bookPortrait()
      ? this.pageFocusState === "left"
        ? "left"
        : "right"
      : "left";
    const corners = this.pageWorldCorners(side);
    if (corners.length < 4) return null;
    const projected = corners.map((corner) => corner.clone().project(camera));
    const ys = projected.map((point) => (-point.y * 0.5 + 0.5) * this.height);
    const pageHeightPx = Math.max(...ys) - Math.min(...ys);
    const bodyFontSize = this.pagePainter.settings.fonts.body.size;
    return (bodyFontSize * pageHeightPx) / Math.max(1, this.pagePainter.settings.pageHeight);
  }

  // ----- Page stepping --------------------------------------------------------

  private finishLeafImmediately(): void {
    if (this.leafAnim) {
      this.leafAnim = null;
      this.applyLeafVisibility(false);
      this.leafPivot?.rotation.set(0, 0, 0);
      this.updateLeafCurl(0);
    }
    this.pageTurnPhase = "idle";
  }

  private advanceLeaf(dt: number): void {
    const anim = this.leafAnim;
    if (!anim || !this.leafPivot || !anim.ready) return;
    anim.elapsed += dt * 1000;
    const t = clamp(anim.elapsed / anim.duration, 0, 1);
    this.leafPivot.rotation.y = leafPivotAngle(t, anim.direction);
    this.updateLeafCurl(t, anim.direction);
    if (anim.elapsed >= anim.duration) {
      this.finishLeafImmediately();
      this.host.dataset.roomPageTurn = "idle";
      const holdToken = ++this.overlayHoldToken;
      this.overlayHold = true;
      this.syncPageOverlays();
      this.notifyBookState();
      this.updateHostStats();
      void this.renderReadingPages().then(() => {
        if (this.destroyedState || holdToken !== this.overlayHoldToken) return;
        this.overlayHold = false;
        this.syncPageOverlays();
        this.notifyBookState();
        this.updateHostStats();
        this.renderNow();
      });
    }
  }

  private startLeafTurn(oldIndex: number, targetIndex: number, direction: LeafTurnDirection): void {
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    if (!record || !this.leafFront || !this.leafBack || !this.leafPivot) return;
    const layout = this.layoutFor(record);
    const total = Math.max(1, layout.pages.length);
    const oldBase = spreadStartOf(oldIndex, total);
    const newBase = spreadStartOf(targetIndex, total);
    const faces = leafTurnFaces(oldBase, newBase, direction);
    const anim: LeafAnim = {
      elapsed: 0,
      duration: 560,
      oldBase,
      newBase,
      direction,
      ready: false,
    };
    this.leafAnim = anim;
    this.leafPivot.rotation.set(0, leafPivotAngle(0, direction), 0);
    this.updateLeafCurl(0, direction);
    this.applyLeafVisibility(false);
    this.pageTurnPhase = "turning";
    this.leafDirection = direction;
    this.leafFromCursor = oldBase;
    this.leafToCursor = newBase;
    this.host.dataset.roomPageTurn = "turning";
    this.overlayHold = false;
    this.overlayHoldToken += 1;
    const paints = [
      this.paintPage(this.leafFront, faces.leafFront, record, total),
      this.paintPage(this.leafBack, faces.leafBack, record, total),
      // 翻动时纸叶下方提前铺好目标背景页，落页后无缝提交静态对开。
      this.renderReadingPages({
        left: faces.backgroundLeft,
        right: faces.backgroundRight,
      }),
    ];
    void Promise.all(paints).then(() => {
      if (this.destroyedState || this.leafAnim !== anim) return;
      anim.ready = true;
      this.applyLeafVisibility(true);
      this.leafPivot?.rotation.set(0, leafPivotAngle(0, direction), 0);
      this.updateLeafCurl(0, direction);
      this.renderNow();
    });
  }

  private reloadMagazinePage(column: number, scroll: number): void {
    const total = this.currentPageTotal();
    this.magazineColumn = clamp(column, 0, Math.max(0, this.magazineMetrics().columns - 1));
    const frame = this.magazineFrame();
    this.magazineScroll = clamp(scroll, frame.minScroll, frame.maxScroll);
    this.overlayHoldToken += 1;
    this.overlayHold = true;
    this.syncPageOverlays();
    const holdToken = this.overlayHoldToken;
    void this.renderReadingPages().then(() => {
      if (this.destroyedState || holdToken !== this.overlayHoldToken) return;
      this.overlayHold = false;
      this.syncPageOverlays();
      this.notifyBookState();
      this.updateHostStats();
      this.renderNow();
    });
    void total;
  }

  /** Wheel/touch vertical scrolling inside the 4开 magazine columns. */
  private scrollMagazine(deltaY: number): boolean {
    if (!this.isMagazineOpen() || this.motionState.phase !== "reading") return false;
    if (!Number.isFinite(deltaY) || deltaY === 0) return false;
    const { columns } = this.magazineMetrics();
    const frame = this.magazineFrame();
    const pxPerLayout = Math.max(0.2, this.magazinePxPerLayout());
    let column = clamp(this.magazineColumn, 0, columns - 1);
    let scroll = this.magazineScroll + deltaY / pxPerLayout;
    const total = this.currentPageTotal();
    const overshoot = 8;
    let pageChanged = false;
    if (scroll > frame.maxScroll + overshoot) {
      if (column < columns - 1) {
        column += 1;
        scroll = frame.minScroll;
      } else if (this.pageIndexState + 1 < total) {
        this.pageIndexState += 1;
        this.pageFocusState = "left";
        column = 0;
        scroll = frame.minScroll;
        pageChanged = true;
      } else {
        scroll = frame.maxScroll;
      }
    } else if (scroll < frame.minScroll - overshoot) {
      if (column > 0) {
        column -= 1;
        scroll = frame.maxScroll;
      } else if (this.pageIndexState > 0) {
        this.pageIndexState -= 1;
        this.pageFocusState = "left";
        column = columns - 1;
        scroll = frame.maxScroll;
        pageChanged = true;
      } else {
        scroll = frame.minScroll;
      }
    }
    scroll = clamp(scroll, frame.minScroll, frame.maxScroll);
    this.magazineColumn = column;
    this.magazineScroll = scroll;
    if (pageChanged) {
      this.finishLeafImmediately();
      this.reloadMagazinePage(column, scroll);
      this.applyReadingCamera({ animate: true, duration: 300 });
      this.syncPageTurn();
      this.notifyBookState();
      this.updateHostStats();
      this.renderNow();
      return true;
    }
    this.host.dataset.roomMagazineColumn = String(column + 1);
    this.host.dataset.roomMagazineScroll = scroll.toFixed(1);
    this.applyReadingCamera({ animate: true, duration: 180 });
    this.updateHostStats();
    this.renderNow();
    return true;
  }

  private stepPage(direction: 1 | -1): boolean {
    if (this.motionState.phase !== "reading") return false;
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    if (!record) return false;
    this.finishLeafImmediately();
    if (this.isMagazineRecord(record)) {
      const total = this.currentPageTotal();
      if (total <= 0) return false;
      const target = clamp(this.pageIndexState + direction, 0, total - 1);
      if (target === this.pageIndexState) return false;
      this.pageIndexState = target;
      this.pageFocusState = "left";
      this.reloadMagazinePage(0, this.magazineMinScroll());
      this.pageTurnPublished = {
        ...this.pageTurnPublished,
        focus: "left",
        direction,
        cursor: target,
      };
      this.applyReadingCamera({ animate: true, duration: 380 });
      this.syncPageTurn();
      this.notifyBookState();
      this.updateHostStats();
      this.renderNow();
      return true;
    }
    const total = this.currentPageTotal();
    if (total <= 0) return false;
    const wasPortrait = this.bookPortrait();
    const oldIndex = this.pageIndexState;
    const step = wasPortrait ? 1 : 2;
    let target = wasPortrait
      ? oldIndex + direction
      : spreadStartOf(oldIndex, total) + direction * 2;
    if (!wasPortrait) target = Math.floor(target / 2) * 2;
    target = clamp(target, 0, total - 1);
    if (!wasPortrait) target = Math.floor(target / 2) * 2;
    if (target === oldIndex) return false;
    this.pageIndexState = target;
    this.pageFocusState = wasPortrait ? (target % 2 === 0 ? "left" : "right") : "left";
    const sameSpread = wasPortrait && Math.floor(oldIndex / 2) === Math.floor(target / 2);
    const crossesSpread = !sameSpread;
    if (crossesSpread && total > 1) {
      this.startLeafTurn(oldIndex, target, direction);
    } else {
      this.finishLeafImmediately();
      this.overlayHoldToken += 1;
      this.overlayHold = false;
      void this.renderReadingPages();
    }
    this.pageTurnPublished = {
      ...this.pageTurnPublished,
      focus: this.pageFocusState,
      direction,
    };
    this.applyReadingCamera({ animate: true, duration: 420 });
    this.syncPageTurn();
    this.notifyBookState();
    this.updateHostStats();
    this.renderNow();
    return true;
  }

  private syncPageTurn(): void {
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    const total = record ? Math.max(1, this.currentPageTotal()) : 0;
    this.pageTurnPublished = this.pageTurnSnapshot();
    this.host.dataset.roomPageTurn = this.pageTurnPhase;
    this.host.dataset.roomPageFocus = this.pageFocus;
    this.host.dataset.roomPageCount = record ? String(total) : "0";
    this.host.dataset.roomPage = record ? String(this.pageIndexState) : "0";
    this.host.dataset.roomBookLayout =
      this.bookPortrait() || this.isMagazineOpen() ? "single" : "spread";
  }

  private visiblePageNumbers(): number[] {
    if (!this.openRecordId) return [];
    const total = this.currentPageTotal();
    if (total <= 0) return [];
    if (this.bookPortrait()) return [clamp(this.pageIndexState, 0, total - 1)];
    const base = spreadStartOf(this.pageIndexState, total);
    return [base, base + 1].filter((index) => index >= 0 && index < total);
  }

  private visibleBlockTypes(): string[] {
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    if (!record) return [];
    const layout = this.layoutFor(record);
    const types = new Set<string>();
    for (const index of this.visiblePageNumbers()) {
      for (const type of layout.pages[index]?.blockTypes ?? []) types.add(type);
    }
    return [...types];
  }

  // ----- Hover / raycast / selection -----------------------------------------

  private updateHover(clientX: number, clientY: number): void {
    if (this.motionState.phase !== "shelf" || this.computerFocused || this.dragActive) return;
    const id = this.raycastBook(clientX, clientY);
    if (id) {
      this.canvas.style.cursor = "";
      if (id !== this.selectedIdState) this.selectRecord(id, true);
      return;
    }
    const interactive =
      this.raycastLaptop(clientX, clientY) ||
      this.raycastChime(clientX, clientY) ||
      this.raycastFishingGear(clientX, clientY);
    this.canvas.style.cursor = interactive ? "pointer" : "";
  }

  private raycastBook(clientX: number, clientY: number): string | null {
    const camera = this.camera;
    if (!camera) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, camera);
    const targets: Object3D[] = [];
    for (const record of this.records.values()) {
      if (record.presented || !record.root.visible) continue;
      targets.push(record.mesh);
    }
    const hits = this.raycaster.intersectObjects(targets, false);
    if (!hits.length) return null;
    let object: Object3D | null = hits[0]?.object ?? null;
    while (object) {
      if (object.userData.bookId) return String(object.userData.bookId);
      object = object.parent;
    }
    return null;
  }

  private raycastFishingGear(clientX: number, clientY: number): boolean {
    const camera = this.camera;
    const meshes = this.world?.fishing.hitMeshes ?? [];
    if (!camera || meshes.length === 0) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, camera);
    const hits = this.raycaster.intersectObjects(meshes, false);
    return hits.some((hit) => Boolean(hit.object.userData.fishingGear));
  }

  private raycastChime(clientX: number, clientY: number): boolean {
    const camera = this.camera;
    const meshes = this.world?.chime.hitMeshes ?? [];
    if (!camera || meshes.length === 0) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, camera);
    const hits = this.raycaster.intersectObjects(meshes, false);
    return hits.length > 0;
  }

  private raycastLaptop(clientX: number, clientY: number): boolean {
    const camera = this.camera;
    const meshes = this.world?.laptop.hitMeshes ?? [];
    if (!camera || meshes.length === 0) return false;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, camera);
    const hits = this.raycaster.intersectObjects(meshes, false);
    return hits.length > 0;
  }

  private activateComputerFromPointer(): void {
    if (this.destroyedState || this.contextLost) return;
    if (this.computerFocused) {
      this.options.onComputerRequest?.();
      return;
    }
    this.focusComputer();
    this.options.onComputerRequest?.();
  }

  private raycastPage(clientX: number, clientY: number): "left" | "right" | null {
    const camera = this.camera;
    if (!camera || !this.leftPage || !this.rightPage) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.ndc, camera);
    const hits = this.raycaster.intersectObjects([this.leftPage.mesh, this.rightPage.mesh], false);
    if (!hits.length) return null;
    return hits[0]?.object === this.leftPage.mesh ? "left" : "right";
  }

  private selectRecord(id: string | null, notify: boolean): void {
    const next = id && this.records.has(id) ? id : null;
    if (next === this.selectedIdState) return;
    this.selectedIdState = next;
    this.refreshSelectionFrame();
    this.updateHostStats();
    this.renderNow();
    if (notify) this.options.onSelect?.(next);
  }

  private activateRecord(record: BookRecord): void {
    if (this.destroyedState || this.motionState.phase !== "shelf") return;
    this.openBook(record.id);
    this.options.onActivate?.(record.id);
  }

  private focusRecord(record: BookRecord): void {
    if (this.motionState.phase !== "shelf" || !record.cell) return;
    this.cancelNavigation();
    const center = record.root.position;
    const dx = center.x - this.pose.x;
    const dy = center.y - this.pose.y;
    const dz = center.z - this.pose.z;
    const horizontal = Math.hypot(dx, dz);
    if (horizontal < 0.001) return;
    this.pose.yaw = normalizeAngle(Math.atan2(dx, -dz));
    this.pose.pitch = clamp(Math.atan2(dy, Math.max(0.0001, horizontal)), -MAX_PITCH, MAX_PITCH);
    this.cameraTransition = null;
    this.applyCameraPose();
  }

  private buildSelectionOutline(): void {
    const unit = new BoxGeometry(1, 1, 1);
    const edges = new EdgesGeometry(unit);
    unit.dispose();
    this.selectionGeometry = this.trackGeometry(edges);
    this.selectionMaterial = this.ownMaterial(
      new LineBasicMaterial({ color: 0xffd18a, transparent: true, opacity: 0.95 }),
    );
    const outline = new LineSegments(this.selectionGeometry, this.selectionMaterial);
    outline.visible = false;
    outline.renderOrder = 5;
    outline.raycast = () => {};
    this.scene?.add(outline);
    this.selectionOutline = outline;
  }

  private refreshSelectionFrame(): void {
    const outline = this.selectionOutline;
    if (!outline) return;
    const record = this.selectedIdState ? this.records.get(this.selectedIdState) : null;
    if (
      !record ||
      record.presented ||
      !record.cell ||
      this.motionState.phase !== "shelf" ||
      this.computerFocused
    ) {
      outline.visible = false;
      return;
    }
    outline.visible = record.root.visible;
    outline.position.copy(record.root.position);
    outline.rotation.copy(record.root.rotation);
    outline.scale.set(
      record.dims.width * 1.035,
      record.dims.height * 1.035,
      record.dims.thickness * 1.15,
    );
  }

  // ----- Book records ---------------------------------------------------------

  private resolveEntry(item: RoomItem): ShelfEntry {
    const result = sortShelfEntries([item]);
    return result.books[0] ?? result.volumes[0] ?? result.dates[0]!;
  }

  private bookDims(entry: ShelfEntry): { width: number; height: number; thickness: number } {
    const base = bookDimensions(entry);
    if (entry.bookKind === "volume") {
      const height = clamp(base.height * 0.76, 0.24, 0.3);
      return { width: height * 0.72, height, thickness: clamp(base.thickness, 0.012, 0.022) };
    }
    if (entry.bookKind === "date") {
      return { width: 0.16, height: 0.22, thickness: 0.02 };
    }
    const height = clamp(base.height * 0.47, 0.24, 0.31);
    return {
      width: height * 0.72,
      height,
      thickness: clamp(base.thickness * 0.45, 0.022, 0.045),
    };
  }

  private createRecord(
    item: RoomItem,
    entry: ShelfEntry,
    cell: ShelfCell | null,
    cellIndex: number,
    presented = false,
  ): BookRecord {
    const dims = this.bookDims(entry);
    const coverOut = entry.bookKind === "volume";
    const spineTexture = this.bookAtlas.textureFor("spine", item.id, entry);
    const coverTexture = this.bookAtlas.textureFor("cover", item.id, entry);
    const anisotropy = Math.min(16, this.renderer?.getMaxAnisotropy?.() ?? 4);
    spineTexture.anisotropy = anisotropy;
    coverTexture.anisotropy = anisotropy;
    const spineMaterial = this.ownMaterial(
      new MeshStandardMaterial({
        map: spineTexture,
        color: 0xffffff,
        roughness: 0.66,
        metalness: 0.03,
        envMapIntensity: 0.85,
      }),
    );
    const coverMaterial = this.ownMaterial(
      new MeshStandardMaterial({
        map: coverTexture,
        color: 0xffffff,
        roughness: 0.76,
        metalness: 0.02,
        envMapIntensity: 0.78,
      }),
    );
    const geometry = this.trackGeometry(new BoxGeometry(dims.width, dims.height, dims.thickness));
    const mesh = new Mesh(geometry, coverMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `archive-book-${item.id}`;
    const root = new Group();
    root.userData.bookId = item.id;
    root.add(mesh);
    // A separate single-draw spine overlay keeps the title crisp without a 6-material box.
    const spineGeometry = this.trackGeometry(
      new PlaneGeometry(Math.max(0.012, dims.thickness), dims.height),
    );
    const spineMesh = new Mesh(spineGeometry, spineMaterial);
    spineMesh.rotation.y = Math.PI / 2;
    spineMesh.position.x = dims.width / 2 + 0.0008;
    spineMesh.castShadow = false;
    spineMesh.receiveShadow = true;
    mesh.add(spineMesh);
    const position = new Vector3();
    let rotationY = 0;
    if (cell) {
      const placement = shelfBookPlacement(cell, dims, coverOut);
      position.copy(placement.position);
      rotationY = placement.rotationY;
      root.position.copy(position);
      root.rotation.set(0, rotationY, 0);
    }
    root.visible = Boolean(cell) && !presented;
    if (!presented) this.scene?.add(root);
    const record: BookRecord = {
      id: item.id,
      item,
      entry,
      root,
      mesh,
      spineMesh,
      spineMaterial,
      coverMaterial,
      spineTexture,
      coverTexture,
      geometry,
      dims,
      coverOut,
      presented,
      cell,
      cellIndex,
      shelfPose: { position: position.clone(), rotationY },
      returnToComputer: false,
    };
    this.records.set(record.id, record);
    return record;
  }

  private refreshRecordMaterials(record: BookRecord): void {
    const spine = this.bookAtlas.textureFor("spine", record.id, record.entry);
    const cover = this.bookAtlas.textureFor("cover", record.id, record.entry);
    const anisotropy = Math.min(16, this.renderer?.getMaxAnisotropy?.() ?? 4);
    spine.anisotropy = anisotropy;
    cover.anisotropy = anisotropy;
    this.ownedTextures.delete(record.spineTexture);
    this.ownedTextures.delete(record.coverTexture);
    record.spineTexture = spine;
    record.coverTexture = cover;
    record.spineMaterial.map = spine;
    record.coverMaterial.map = cover;
    record.spineMaterial.needsUpdate = true;
    record.coverMaterial.needsUpdate = true;
  }

  private disposeRecord(record: BookRecord): void {
    record.root.removeFromParent();
    record.geometry.dispose();
    this.ownedGeometries.delete(record.geometry);
    const spineGeometry = record.spineMesh.geometry as BufferGeometry;
    spineGeometry.dispose();
    this.ownedGeometries.delete(spineGeometry);
    for (const material of [record.spineMaterial, record.coverMaterial]) {
      material.dispose();
      this.ownedMaterials.delete(material);
    }
    this.bookAtlas.release("spine", record.id);
    this.bookAtlas.release("cover", record.id);
    this.records.delete(record.id);
  }

  private buildDummies(): void {
    const root = new Group();
    root.name = "shelf-companion-books";
    this.scene?.add(root);
    this.dummyRoot = root;
    this.dummyTextures = createDummySpineTextures().map((texture) => this.trackTexture(texture));
    this.dummyMaterials = this.dummyTextures.map((texture) =>
      this.ownMaterial(
        new MeshStandardMaterial({
          map: texture,
          roughness: 0.8,
          metalness: 0.02,
          envMapIntensity: 0.7,
        }),
      ),
    );
  }

  private rebuildDummies(): void {
    const root = this.dummyRoot;
    if (!root) return;
    for (const child of [...root.children]) {
      child.removeFromParent();
      if ("geometry" in child && child.geometry instanceof BufferGeometry) {
        child.geometry.dispose();
        this.ownedGeometries.delete(child.geometry);
      }
    }
    const buckets: Array<Array<{ matrix: Matrix4; color: number }>> = [[], []];
    const dummy = new Object3D();
    const cellCount = this.world?.shelfCells.length ?? 0;
    for (let cellIndex = 0; cellIndex < cellCount; cellIndex += 1) {
      const record = [...this.records.values()].find(
        (entry) =>
          entry.cellIndex === cellIndex && entry.cell && !entry.coverOut && !entry.presented,
      );
      if (!record) continue;
      const cell = record.cell;
      if (!cell) continue;
      const offsets = [-0.07, -0.028, 0.014, 0.056, 0.098];
      for (let dummyIndex = 0; dummyIndex < offsets.length; dummyIndex += 1) {
        const height = record.dims.height * (0.96 - dummyIndex * 0.02);
        const thickness = 0.03 + dummyIndex * 0.0025;
        const offset = offsets[dummyIndex]!;
        dummy.position.set(
          cell.position.x - cell.normal.x * (record.dims.width / 2) + cell.lateral.x * offset,
          cell.position.y - 0.006,
          cell.position.z - cell.normal.z * (record.dims.width / 2) + cell.lateral.z * offset,
        );
        dummy.scale.set(record.dims.width, height, thickness);
        dummy.rotation.set(0, Math.atan2(-cell.normal.z, cell.normal.x), 0);
        dummy.updateMatrix();
        buckets[dummyIndex % 2]!.push({
          matrix: dummy.matrix.clone(),
          color: 0xffffff,
        });
      }
    }
    for (let bucketIndex = 0; bucketIndex < buckets.length; bucketIndex += 1) {
      const instances = buckets[bucketIndex]!;
      const material = this.dummyMaterials[bucketIndex % this.dummyMaterials.length];
      if (!instances.length || !material) continue;
      const geometry = this.trackGeometry(new BoxGeometry(1, 1, 1));
      const mesh = new InstancedMesh(geometry, material, instances.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      for (let index = 0; index < instances.length; index += 1) {
        mesh.setMatrixAt(index, instances[index]!.matrix);
        mesh.setColorAt(index, new Color(instances[index]!.color));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      root.add(mesh);
    }
  }

  private updateItemsInternal(items: readonly RoomItem[]): void {
    this.rawItems = Array.isArray(items) ? [...items] : [];
    const sorted = sortShelfEntries(this.rawItems);
    this.sorted = sorted;
    const allEntries = [...sorted.books, ...sorted.volumes, ...sorted.dates];
    const entryById = new Map(allEntries.map((entry) => [entry.id, entry]));
    const cells = this.world?.shelfCells ?? [];
    const nextIds = new Set(sorted.order);

    // presented items that are now part of the shelf stop being temporary
    for (const id of [...this.presentedItems.keys()]) {
      if (nextIds.has(id)) this.presentedItems.delete(id);
    }

    for (const record of [...this.records.values()]) {
      if (nextIds.has(record.id)) continue;
      if (this.presentedItems.has(record.id)) continue;
      if (this.openRecordId === record.id) continue;
      this.disposeRecord(record);
    }

    let cellIndex = 0;
    const usedCells = new Set<number>();
    for (const id of sorted.order) {
      const entry = entryById.get(id);
      if (!entry) continue;
      const rawItem = this.rawItems.find((item) => item.id === id) ?? {
        id,
        kind: entry.kind,
        title: entry.title,
        date: entry.date,
      };
      if (cellIndex >= cells.length) break;
      const cell = cells[cellIndex]!;
      const existing = this.records.get(id);
      const coverOut = entry.bookKind === "volume";
      if (existing && !existing.presented && existing.coverOut === coverOut) {
        const dims = this.bookDims(entry);
        const sameShape =
          Math.abs(existing.dims.width - dims.width) < 0.001 &&
          Math.abs(existing.dims.height - dims.height) < 0.001 &&
          Math.abs(existing.dims.thickness - dims.thickness) < 0.001;
        if (sameShape) {
          const previousSignature = [
            existing.entry.title,
            existing.entry.date,
            existing.entry.summary,
            existing.entry.kind,
          ].join("\u0001");
          const nextSignature = [entry.title, entry.date, entry.summary, entry.kind].join("\u0001");
          existing.item = { ...existing.item, ...rawItem, id };
          existing.entry = entry;
          if (existing.cell !== cell || this.openRecordId !== id) {
            existing.cell = cell;
            existing.cellIndex = cellIndex;
            const placement = shelfBookPlacement(cell, existing.dims, coverOut);
            const position = placement.position;
            const rotationY = placement.rotationY;
            existing.shelfPose = { position: position.clone(), rotationY };
            if (this.openRecordId !== id) {
              existing.root.position.copy(position);
              existing.root.rotation.set(0, rotationY, 0);
            }
          }
          if (previousSignature !== nextSignature) this.refreshRecordMaterials(existing);
          cellIndex += 1;
          continue;
        }
      }
      if (existing && !existing.presented && this.openRecordId !== id) this.disposeRecord(existing);
      if (this.records.has(id)) {
        cellIndex += 1;
        continue;
      }
      this.createRecord(rawItem, entry, cell, cellIndex, false);
      cellIndex += 1;
    }

    // keep temporary search-result books
    for (const [id, item] of this.presentedItems) {
      if (this.records.has(id)) continue;
      const entry = this.resolveEntry(item);
      this.createRecord(item, entry, null, -1, true);
    }

    this.rebuildDummies();
    if (this.openRecordId && this.motionState.phase === "shelf") {
      // shelf range changed while open should not happen; keep identity safe
    }
    if (this.selectedIdState && !this.records.has(this.selectedIdState)) {
      this.selectedIdState = null;
    }
    this.refreshSelectionFrame();
    this.requestShadowUpdate();
    this.updateHostStats();
  }

  // ----- Public RoomEngine methods -------------------------------------------

  updateItems(items: readonly RoomItem[]): void {
    if (this.destroyedState) return;
    this.updateItemsInternal(items);
    this.renderNow();
  }

  setTheme(dark: boolean): void {
    if (this.destroyedState) return;
    this.dark = dark;
    this.applyThemeScene();
    this.updatePageDomCss();
    for (const record of this.records.values()) this.refreshRecordMaterials(record);
    if (this.openRecordId) void this.renderReadingPages();
    this.renderNow();
  }

  setSelected(id: string | null): void {
    if (this.destroyedState) return;
    this.selectRecord(id, false);
  }

  focusSelected(): boolean {
    if (this.destroyedState || this.motionState.phase !== "shelf") return false;
    const record = this.selectedIdState ? this.records.get(this.selectedIdState) : null;
    if (!record || !record.cell || record.presented) return false;
    this.focusRecord(record);
    this.updateHostStats();
    this.renderNow();
    return true;
  }

  setBookContent(id: string, blocks: readonly BookBlock[]): void {
    if (this.destroyedState) return;
    const normalized = normalizeBlocks(blocks);
    if (normalized.length === 0) return;
    this.touchBody(id, normalized);
    this.layoutCache.delete(id);
    const record = this.records.get(id);
    if (!record) return;
    const oldSignature = `${record.entry.title}\u0001${record.entry.date}`;
    record.item = {
      ...record.item,
      title: record.item.title ?? record.entry.title,
      date: record.item.date ?? record.entry.date,
    };
    void oldSignature;
    if (this.openRecordId === id) {
      const resolved = this.resolvePendingTarget(record);
      if (resolved !== null) {
        this.pageIndexState = this.normalizePageIndex(resolved, this.currentPageTotal());
        this.pageFocusState = this.bookPortrait()
          ? this.pageIndexState % 2 === 0
            ? "left"
            : "right"
          : "left";
      } else {
        this.pageIndexState = this.normalizePageIndex(this.pageIndexState, this.currentPageTotal());
      }
      void this.renderReadingPages();
      if (this.isReadingPhase() && this.cameraTransition === null) {
        this.applyReadingCamera({
          animate: this.motionState.phase === "reading",
          duration: 360,
        });
      }
      this.syncPageTurn();
      this.notifyBookState();
      this.updateHostStats();
      this.renderNow();
    }
  }

  setBookPages(id: string, pages: readonly string[]): void {
    if (this.destroyedState) return;
    const blocks = pagesToBlocks(pages);
    if (blocks.length === 0) return;
    this.setBookContent(id, blocks);
  }

  openBook(id: string): boolean {
    if (this.destroyedState) return false;
    const record = this.records.get(id);
    if (!record) return false;
    if (this.motionState.phase !== "shelf") {
      return this.motionState.bookId === id;
    }
    if (this.computerFocused) {
      this.computerReturnFocus = true;
      record.returnToComputer = true;
      this.computerModeState = "idle";
    } else {
      this.computerReturnFocus = false;
      record.returnToComputer = false;
    }
    this.cancelNavigation();
    this.exitFpsControl();
    this.pageTurnPhase = "idle";
    this.leafAnim = null;
    this.overlayHold = false;
    this.overlayHoldToken += 1;
    this.updateLeafCurl(0);
    this.applyLeafVisibility(false);
    this.motionState = takeBook(this.motionState, id);
    this.openRecordId = id;
    this.revertPose = { ...this.pose };
    this.pendingTarget = null;
    this.pageIndexState = record.item.page ?? 0;
    this.pageFocusState = "left";
    this.readingLook = { yaw: 0, pitch: 0 };
    this.readingZoom = 1;
    this.readingLookAtSea = false;
    this.selectedIdState = id;
    this.refreshSelectionFrame();
    this.refreshReadingRootPose();
    this.renderReadingPages();
    this.startCameraTransition(this.computeReadingPose(), BOOK_ANIM.taking + BOOK_ANIM.opening);
    this.host.dataset.roomBookOpen = "true";
    this.host.dataset.roomOpenBook = id;
    this.host.dataset.roomBookPhase = "taking";
    this.host.dataset.roomBookLayout =
      this.bookPortrait() || this.isMagazineOpen() ? "single" : "spread";
    this.host.dataset.roomPageFocus = this.pageFocus;
    this.syncPageTurn();
    this.notifyBookState();
    this.updateHostStats();
    this.renderNow();
    if (this.reducedMotion) this.settleMotion();
    return true;
  }

  openBookAt(id: string, target?: number | OpenBookTarget): boolean {
    if (this.destroyedState) return false;
    const record = this.records.get(id);
    if (!record) return false;
    if (target !== undefined) {
      this.pendingTarget =
        typeof target === "number"
          ? { pageIndex: Math.max(0, Math.floor(target)) }
          : {
              ...(target.pageIndex !== undefined
                ? { pageIndex: Math.max(0, Math.floor(target.pageIndex)) }
                : {}),
              ...(target.chapterId !== undefined ? { chapterId: target.chapterId } : {}),
              ...(target.blockIndex !== undefined ? { blockIndex: target.blockIndex } : {}),
            };
    }
    if (this.openRecordId === id) {
      if (target !== undefined) this.resolvePendingTarget(record);
      return true;
    }
    return this.openBook(id);
  }

  closeBook(): void {
    if (this.destroyedState) return;
    const next = closeBookMotion(this.motionState);
    if (next === this.motionState) return;
    const prev = this.motionState.phase;
    this.motionState = next;
    this.finishLeafImmediately();
    this.pendingTarget = null;
    if (next.phase !== prev) this.handlePhaseChange(prev, next.phase);
    this.host.dataset.roomPageTurn = "idle";
    this.notifyBookState();
    this.updateHostStats();
    this.renderNow();
    if (this.reducedMotion) this.settleMotion();
  }

  nextPage(): boolean {
    return this.stepPage(1);
  }

  prevPage(): boolean {
    return this.stepPage(-1);
  }

  private advanceFishing(dt: number): void {
    if (this.destroyedState || !Number.isFinite(dt) || dt <= 0) return;
    const result = advanceFishing(this.fishingSim, dt * 1000);
    this.fishingSim = result.state;
    if (result.events.length > 0) this.handleFishingEvents(result.events);
  }

  private handleFishingEvents(events: readonly FishingEvent[]): void {
    if (!events.length) return;
    if (this.ready) {
      this.updateHostStats();
      this.host.dispatchEvent(new Event("roomfishingchange"));
    }
    this.renderNow();
  }

  private fishingAction(): void {
    if (this.destroyedState || this.contextLost) return;
    const phase = this.fishingSim.phase;
    if (phase === "bite") this.strikeFishing();
    else if (phase === "idle") this.startFishing();
    else if (phase === "waiting") this.cancelFishing();
  }

  startFishing(): boolean {
    if (this.destroyedState || this.contextLost) return false;
    if (this.fishingSim.phase !== "idle") return false;
    const result = startFishingSim(this.fishingSim);
    this.fishingSim = result.state;
    if (this.motionState.phase === "shelf" && !this.computerFocused && this.world) {
      this.cancelNavigation();
      this.cameraTransition = null;
      this.fishingReturnPose = { ...this.pose };
      const pose = lookPose(this.world.fishingPose.position, this.world.fishingPose.target);
      this.startCameraTransition(pose, 520);
    }
    this.handleFishingEvents(result.events);
    return true;
  }

  toggleFishing(): void {
    this.fishingAction();
  }

  strikeFishing(): void {
    if (this.destroyedState || this.contextLost) return;
    if (this.fishingSim.phase !== "bite") return;
    const result = strikeFishingSim(this.fishingSim);
    this.fishingSim = result.state;
    this.handleFishingEvents(result.events);
  }

  cancelFishing(): void {
    if (this.destroyedState || this.contextLost) return;
    if (this.fishingSim.phase === "idle") return;
    const result = cancelFishingSim(this.fishingSim);
    this.fishingSim = result.state;
    if (this.fishingReturnPose) {
      if (this.motionState.phase === "shelf" && !this.computerFocused) {
        const pose = this.fishingReturnPose;
        this.fishingReturnPose = null;
        this.startCameraTransition(pose, 460);
      } else if (this.isReadingPhase()) {
        this.revertPose = this.fishingReturnPose;
        this.fishingReturnPose = null;
      }
    }
    this.handleFishingEvents(result.events);
  }

  toggleChimeAudio(): void {
    if (this.destroyedState || this.contextLost) return;
    const chime = this.world?.chime;
    if (!chime) return;
    chime.unlockAudio();
    chime.toggleAudio();
    this.updateHostStats();
    this.host.dispatchEvent(new Event("roomchimechange"));
  }

  get ambientAudioEnabled(): boolean {
    return this.world?.ambient.enabled ?? true;
  }

  get ambientAudioState(): string {
    return this.world?.ambient.state ?? "off";
  }

  toggleAmbientAudio(): void {
    if (this.destroyedState || this.contextLost) return;
    const ambient = this.world?.ambient;
    if (!ambient) return;
    ambient.toggle();
    this.updateHostStats();
    this.host.dispatchEvent(new Event("roomambientchange"));
  }

  lookAtWaterfall(): void {
    if (this.destroyedState || this.contextLost || !this.world) return;
    const [px, py, pz] = COAST_WATERFALL.view.position;
    const [tx, ty, tz] = COAST_WATERFALL.view.target;
    const targetPose = lookPose(new Vector3(px, py, pz), new Vector3(tx, ty, tz));
    if (this.isReadingPhase()) {
      // 合书返回时把相机落到瀑布视角（closing 阶段按 revertPose 过渡）。
      this.revertPose = targetPose;
      this.closeBook();
      return;
    }
    if (this.motionState.phase !== "shelf" || this.computerFocused) return;
    this.cancelNavigation();
    this.cameraTransition = null;
    this.fishingReturnPose = null;
    this.startCameraTransition(targetPose, 620);
    this.updateHostStats();
    this.renderNow();
  }

  nudgeChime(): void {
    if (this.destroyedState || this.contextLost) return;
    const chime = this.world?.chime;
    if (!chime) return;
    chime.unlockAudio();
    chime.nudge();
    this.updateHostStats();
    this.host.dispatchEvent(new Event("roomchimechange"));
  }

  gotoPage(index: number): void {
    if (this.destroyedState) return;
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    if (!record) return;
    const total = this.currentPageTotal();
    if (total <= 0) {
      this.pendingTarget = { pageIndex: Math.max(0, Math.floor(index)) };
      return;
    }
    this.finishLeafImmediately();
    this.pageIndexState = this.normalizePageIndex(index, total);
    this.pageFocusState = this.isMagazineRecord(record)
      ? "left"
      : this.bookPortrait()
        ? this.pageIndexState % 2 === 0
          ? "left"
          : "right"
        : "left";
    if (this.isMagazineRecord(record)) {
      this.magazineColumn = 0;
      this.magazineScroll = this.magazineMinScroll();
    }
    this.overlayHoldToken += 1;
    this.overlayHold = true;
    this.syncPageOverlays();
    const holdToken = this.overlayHoldToken;
    void this.renderReadingPages().then(() => {
      if (this.destroyedState || holdToken !== this.overlayHoldToken) return;
      this.overlayHold = false;
      this.syncPageOverlays();
      this.notifyBookState();
      this.updateHostStats();
      this.renderNow();
    });
    this.applyReadingCamera({ animate: true, duration: 420 });
    this.syncPageTurn();
    this.notifyBookState();
    this.updateHostStats();
    this.renderNow();
  }

  gotoChapter(title: string): boolean {
    if (this.destroyedState) return false;
    const record = this.openRecordId ? this.records.get(this.openRecordId) : null;
    if (!record) return false;
    this.pendingTarget = { chapterTitle: title };
    const resolved = this.resolvePendingTarget(record);
    if (resolved === null) return false;
    this.pageIndexState = this.normalizePageIndex(resolved, this.currentPageTotal());
    this.pageFocusState = this.isMagazineRecord(record)
      ? "left"
      : this.bookPortrait()
        ? this.pageIndexState % 2 === 0
          ? "left"
          : "right"
        : "left";
    if (this.isMagazineRecord(record)) {
      this.magazineColumn = 0;
      this.magazineScroll = this.magazineMinScroll();
    }
    this.overlayHoldToken += 1;
    this.overlayHold = true;
    this.syncPageOverlays();
    const holdToken = this.overlayHoldToken;
    void this.renderReadingPages().then(() => {
      if (this.destroyedState || holdToken !== this.overlayHoldToken) return;
      this.overlayHold = false;
      this.syncPageOverlays();
      this.notifyBookState();
      this.updateHostStats();
      this.renderNow();
    });
    if (this.isReadingPhase()) this.applyReadingCamera({ animate: true, duration: 420 });
    this.syncPageTurn();
    this.notifyBookState();
    this.updateHostStats();
    this.renderNow();
    return true;
  }

  chapterTargets(id: string): readonly ChapterTarget[] {
    const record = this.records.get(id);
    if (!record) return [];
    const chapters = record.item.chapters ?? [];
    if (chapters.length === 0) return [];
    const layout = this.layoutFor(record);
    const pageText = layout.pages.map((page) =>
      page.items.flatMap((item) => {
        if (item.type === "text") return [item.lines.map((line) => line.text).join(" ")];
        if (item.type === "code") return [item.lines.map((line) => line.text).join(" ")];
        return [];
      }),
    );
    return resolveChapterPages(chapters, {
      pageCount: Math.max(1, layout.pages.length),
      pageText,
      totalBlocks: Math.max(1, this.blocksFor(record).length),
    });
  }

  presentBook(item: RoomItem, options: PresentBookOptions = {}): boolean {
    if (this.destroyedState) return false;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    if (!id) return false;
    const existing = this.records.get(id);
    if (existing && !existing.presented) {
      existing.item = { ...existing.item, ...item, id };
      return true;
    }
    this.presentedItems.set(id, { ...item, id });
    if (!existing) {
      const entry = this.resolveEntry({ ...item, id });
      this.createRecord({ ...item, id }, entry, null, -1, true);
    }
    const record = this.records.get(id);
    if (record) record.returnToComputer = options.returnToComputer ?? true;
    this.updateHostStats();
    return true;
  }

  lookReading(deltaYaw: number, deltaPitch = 0): void {
    if (!this.openRecordId || !this.isReadingPhase()) return;
    this.readingLook.yaw = clamp(this.readingLook.yaw + deltaYaw, -0.55, 0.55);
    this.readingLook.pitch = clamp(this.readingLook.pitch + deltaPitch, -0.32, 0.58);
    this.readingLookAtSea = false;
    this.applyReadingCamera();
  }

  setInteractionMode(mode: RoomInteractionMode): void {
    if (this.destroyedState || mode !== "free") return;
    this.interactionModeState = "free";
    this.host.dataset.roomInteraction = "free";
    this.updateHostStats();
  }

  toggleFpsControl(): void {
    if (this.destroyedState || this.contextLost) return;
    if (this.pointerLocked) this.exitFpsControl();
    else this.requestFpsLock();
  }

  lookAtSea(): void {
    if (this.destroyedState) return;
    if (this.isReadingPhase()) {
      this.readingLook = { yaw: 0, pitch: 0.42 };
      this.readingLookAtSea = true;
      this.applyReadingCamera({ animate: true, duration: 380 });
    } else if (this.motionState.phase === "shelf" && !this.computerFocused) {
      this.cancelNavigation();
      this.cameraTransition = null;
      this.pose.yaw = Math.PI;
      this.pose.pitch = 0.015;
      this.clampPose();
      this.applyCameraPose();
      this.updateHostStats();
      this.renderNow();
    }
  }

  focusReading(): void {
    if (this.destroyedState || !this.openRecordId || !this.isReadingPhase()) return;
    this.readingZoom = 1;
    this.readingLook = { yaw: 0, pitch: 0 };
    this.readingLookAtSea = false;
    this.sensorOffset = { yaw: 0, pitch: 0 };
    this.sensor?.calibrate();
    this.applyReadingCamera({ animate: true, duration: 320 });
  }

  zoomReading(direction: -1 | 1): void {
    if (this.destroyedState || !this.openRecordId || !this.isReadingPhase()) return;
    this.readingZoom = clamp(this.readingZoom + direction * 0.12, 0.78, 1.42);
    this.host.dataset.roomReadingZoom = this.readingZoom.toFixed(2);
    this.applyReadingCamera({ animate: true, duration: 220 });
  }

  async enableSensor(): Promise<string> {
    if (this.destroyedState) return "unsupported";
    if (!this.sensor) {
      const win = this.host.ownerDocument.defaultView;
      if (!win) return "unsupported";
      this.sensor = new SensorController(win, {
        onTarget: ({ yaw, pitch }) => {
          if (this.destroyedState) return;
          const deltaYaw = clamp(yaw - this.sensorOffset.yaw, -0.08, 0.08);
          const deltaPitch = clamp(pitch - this.sensorOffset.pitch, -0.08, 0.08);
          this.sensorOffset = { yaw, pitch };
          if (this.isReadingPhase()) {
            this.lookReading(deltaYaw, deltaPitch);
          } else if (this.motionState.phase === "shelf" && !this.computerFocused) {
            this.turn(deltaYaw, deltaPitch);
          }
        },
      });
    }
    return await this.sensor.requestPermission();
  }

  calibrateSensor(): void {
    this.sensorOffset = { yaw: 0, pitch: 0 };
    this.sensor?.calibrate();
  }

  disableSensor(): void {
    this.sensor?.stop();
    this.sensorOffset = { yaw: 0, pitch: 0 };
  }

  focusComputer(): void {
    if (this.destroyedState || this.motionState.phase !== "shelf") return;
    if (this.computerFocused || this.computerModeState === "leaving") return;
    this.cancelNavigation();
    this.exitFpsControl();
    this.computerRevertPose = { ...this.pose };
    this.computerModeState = "entering";
    this.cameraTransition = null;
    this.startCameraTransition(this.computerPose(), 820);
    this.host.dataset.roomComputer = this.computerModeState;
    this.syncComputerQuad(true);
    this.renderNow();
  }

  leaveComputer(): void {
    if (this.destroyedState || this.computerModeState === "idle") return;
    this.computerModeState = "leaving";
    this.cameraTransition = null;
    this.startCameraTransition(this.computerRevertPose ?? this.defaultPose(), 720);
    this.host.dataset.roomComputer = this.computerModeState;
    this.syncComputerQuad(true);
    this.renderNow();
  }

  computerScreenQuad(): ComputerScreenQuad | null {
    return this.projectComputerScreen();
  }

  subscribeComputerScreen(listener: (quad: ComputerScreenQuad | null) => void): () => void {
    this.screenSubscribers.add(listener);
    listener(this.projectComputerScreen());
    return () => {
      this.screenSubscribers.delete(listener);
    };
  }

  move(forward: number, strafe = 0): void {
    if (
      this.destroyedState ||
      this.motionState.phase !== "shelf" ||
      this.computerFocused ||
      this.computerModeState === "leaving"
    ) {
      return;
    }
    this.cancelNavigation();
    this.cameraTransition = null;
    this.movePose(forward, strafe);
    this.applyCameraPose();
    this.updateHostStats();
    this.renderNow();
  }

  turn(deltaYaw: number, deltaPitch = 0): void {
    if (
      this.destroyedState ||
      this.motionState.phase !== "shelf" ||
      this.computerFocused ||
      this.computerModeState === "leaving"
    ) {
      return;
    }
    this.cancelNavigation();
    this.cameraTransition = null;
    this.pose.yaw = normalizeAngle(this.pose.yaw + deltaYaw);
    this.pose.pitch = clamp(this.pose.pitch + deltaPitch, -MAX_PITCH, MAX_PITCH);
    this.clampPose();
    this.applyCameraPose();
    this.updateHostStats();
    this.renderNow();
  }

  render(): void {
    if (this.destroyedState) return;
    this.renderNow();
  }

  pause(): void {
    if (this.destroyedState) return;
    this.userPaused = true;
    this.cancelNavigation();
    this.exitFpsControl();
    this.heldKeys.clear();
    this.stopTicker();
    this.setInteractive(false);
  }

  resume(): void {
    if (this.destroyedState) return;
    this.userPaused = false;
    this.frameMsAvg = 16.7;
    this.setInteractive(!this.contextLost);
    if (this.reducedMotion) {
      this.renderNow();
      return;
    }
    if (!this.contextLost) this.startTicker();
  }

  cycleSelection(delta: 1 | -1): void {
    if (this.destroyedState || this.motionState.phase !== "shelf") return;
    const records = [...this.records.values()].filter((record) => record.cell && !record.presented);
    if (records.length === 0) return;
    const current = this.selectedIdState
      ? records.findIndex((record) => record.id === this.selectedIdState)
      : -1;
    const nextIndex =
      current < 0
        ? delta > 0
          ? 0
          : records.length - 1
        : (current + delta + records.length) % records.length;
    const record = records[nextIndex];
    if (!record) return;
    this.selectRecord(record.id, true);
    this.focusRecord(record);
    this.updateHostStats();
    this.renderNow();
  }

  destroy(): void {
    if (this.destroyedState) return;
    this.destroyedState = true;
    this.stopTicker();
    const doc = this.host.ownerDocument;
    if (doc.pointerLockElement === this.canvas) {
      try {
        doc.exitPointerLock();
      } catch {
        // ignore
      }
    }
    this.pointerLocked = false;
    this.detachEvents();
    this.options.signal?.removeEventListener("abort", this.handleAbort);
    this.sensor?.stop();
    this.sensor = undefined;
    this.navPath = [];
    this.navIndex = 0;
    this.heldKeys.clear();
    this.pageRenderAbort.abort();
    this.imageLoading.clear();
    this.imageFailed.clear();
    this.imageCache.clear();
    this.imageDataUrls.clear();
    this.imageDataLoading.clear();
    this.screenSubscribers.clear();
    this.options.onComputerScreen?.(null);

    for (const record of [...this.records.values()]) this.disposeRecord(record);
    this.records.clear();
    this.presentedItems.clear();
    this.blocksByItem.clear();
    this.layoutCache.clear();

    this.selectionOutline?.removeFromParent();
    if (this.selectionGeometry) this.selectionGeometry.dispose();
    this.selectionMaterial?.dispose();
    this.selectionOutline = undefined;

    this.readingRoot?.removeFromParent();
    this.readingRoot = undefined;
    this.leftPage = undefined;
    this.rightPage = undefined;
    this.leafFront = undefined;
    this.leafBack = undefined;
    this.leafPivot = undefined;
    this.leafDepth = undefined;

    this.overlayLayer?.remove();
    this.overlayLayer = undefined;
    this.pageStyleEl?.remove();
    this.pageStyleEl = undefined;

    this.dummyRoot?.removeFromParent();
    this.dummyRoot = undefined;
    for (const texture of this.dummyTextures) texture.dispose();
    this.dummyTextures = [];
    for (const material of this.dummyMaterials) material.dispose();
    this.dummyMaterials = [];

    for (const geometry of this.ownedGeometries) geometry.dispose();
    for (const material of this.ownedMaterials) material.dispose();
    for (const texture of this.ownedTextures) texture.dispose();
    this.ownedGeometries.clear();
    this.ownedMaterials.clear();
    this.ownedTextures.clear();

    const win = this.host.ownerDocument.defaultView;
    if (win && this.annexTimer) {
      win.clearTimeout(this.annexTimer);
      this.annexTimer = 0;
    }
    if (win && this.foliageSkyTimer) {
      win.clearTimeout(this.foliageSkyTimer);
      this.foliageSkyTimer = 0;
    }
    this.villa?.dispose();
    this.villa = undefined;
    this.world?.dispose();
    this.world = undefined;
    this.assets?.dispose();
    this.assets = undefined;
    this.renderer?.dispose();
    this.renderer = undefined;
    this.scene = undefined;
    this.camera = undefined;
    this.clearHostStats();
    this.canvas.remove();
  }

  // ----- Helpers for targets/camera/state ------------------------------------

  private settleMotion(): void {
    let guard = 0;
    while (
      this.motionState.phase !== "shelf" &&
      this.motionState.phase !== "reading" &&
      guard < 8
    ) {
      guard += 1;
      const prev = this.motionState.phase;
      const result = advanceBookMotion(this.motionState, 100_000, BOOK_ANIM);
      this.motionState = result.state;
      if (result.state.phase !== prev) this.handlePhaseChange(prev, result.state.phase);
    }
    this.cameraTransition = null;
    if (this.openRecordId && this.isReadingPhase()) {
      this.pose = this.computeReadingPose();
      this.applyCameraPose();
    } else if (this.revertPose && this.motionState.phase === "shelf") {
      this.pose = { ...this.revertPose };
      this.applyCameraPose();
    }
    this.updateHostStats();
    this.renderNow();
  }

  private resolvePendingTarget(record: BookRecord): number | null {
    const target = this.pendingTarget;
    if (!target) return null;
    const layout = this.layoutFor(record);
    const pages = layout.pages;
    if (pages.length === 0) return null;
    const total = pages.length;
    let page: number | null = null;
    if (target.pageIndex !== undefined) {
      page = clamp(target.pageIndex, 0, total - 1);
    } else if (target.chapterId !== undefined || target.chapterTitle !== undefined) {
      const chapters = record.item.chapters ?? [];
      if (chapters.length > 0) {
        const pageText = pages.map((itemPage) =>
          itemPage.items.flatMap((item) => {
            if (item.type === "text") return [item.lines.map((line) => line.text).join(" ")];
            if (item.type === "code") return [item.lines.map((line) => line.text).join(" ")];
            return [];
          }),
        );
        const targets = resolveChapterPages(chapters, {
          pageCount: total,
          pageText,
          totalBlocks: Math.max(1, this.blocksFor(record).length),
        });
        const wanted = [];
        if (target.chapterId !== undefined) {
          wanted.push(targets.find((entry) => entry.id === target.chapterId));
        }
        if (target.chapterTitle !== undefined) {
          wanted.push(
            targets.find((entry) => entry.title.trim() === target.chapterTitle?.trim()),
            targets.find((entry) =>
              entry.title
                .replace(/\s+/g, "")
                .includes(target.chapterTitle?.replace(/\s+/g, "") ?? ""),
            ),
          );
        }
        const found = wanted.find((entry): entry is ChapterTarget => entry !== undefined);
        if (found) page = found.pageIndex;
        if (page === null && target.chapterId !== undefined) {
          page = pageForChapterTarget(targets, { chapterId: target.chapterId });
        }
      }
      if (page === null && target.chapterTitle !== undefined) {
        const needle = target.chapterTitle.replace(/\s+/g, "").trim();
        if (needle) {
          for (let index = 0; index < pages.length; index += 1) {
            const text = pages[index]?.items
              .flatMap((item) => {
                if (item.type === "text") return item.lines.map((line) => line.text);
                return [];
              })
              .join("")
              .replace(/\s+/g, "");
            if (text && text.includes(needle)) {
              page = index;
              break;
            }
          }
        }
      }
      if (page === null && target.blockIndex !== undefined) {
        const blocks = Math.max(1, this.blocksFor(record).length);
        page = clamp(Math.floor((target.blockIndex / blocks) * total), 0, total - 1);
      }
    } else if (target.blockIndex !== undefined) {
      const blocks = Math.max(1, this.blocksFor(record).length);
      page = clamp(Math.floor((target.blockIndex / blocks) * total), 0, total - 1);
    }
    if (
      page !== null ||
      (target.chapterTitle === undefined &&
        target.chapterId === undefined &&
        target.blockIndex === undefined)
    ) {
      this.pendingTarget = null;
    }
    return page === null ? null : clamp(page, 0, total - 1);
  }

  private computerPose(): Pose {
    const world = this.world;
    if (!world) return this.defaultPose();
    const target = world.laptop.center.clone();
    const position = target.clone();
    position.z -= 0.5;
    position.y += 0.05;
    return lookPose(position, target);
  }

  private projectLaptopHit(): { x: number; y: number } | null {
    const quad = this.projectComputerScreen();
    if (!quad) return null;
    const cx = quad.corners.reduce((sum, corner) => sum + corner.x, 0) / 4;
    const cy = quad.corners.reduce((sum, corner) => sum + corner.y, 0) / 4;
    if (cx < 0 || cy < 0 || cx > this.width || cy > this.height) return null;
    return { x: Math.round(cx * 10) / 10, y: Math.round(cy * 10) / 10 };
  }

  private projectComputerScreen(): ComputerScreenQuad | null {
    const world = this.world;
    const camera = this.camera;
    if (!world || !camera) return null;
    camera.updateMatrixWorld(true);
    world.laptop.screen.updateWorldMatrix(true, false);
    const w = world.laptop.screenWidth / 2;
    const h = world.laptop.screenHeight / 2;
    const worldCorners = [
      new Vector3(-w, h, 0),
      new Vector3(w, h, 0),
      new Vector3(w, -h, 0),
      new Vector3(-w, -h, 0),
    ].map((point) => world.laptop.screen.localToWorld(point.clone()));
    const cameraForward = camera.getWorldDirection(new Vector3());
    for (const corner of worldCorners) {
      if (corner.clone().sub(camera.position).dot(cameraForward) <= 0.02) return null;
    }
    const projected = worldCorners.map((corner) => {
      const p = corner.clone().project(camera);
      return {
        x: (p.x * 0.5 + 0.5) * this.width,
        y: (-p.y * 0.5 + 0.5) * this.height,
      };
    });
    const sortedByY = [...projected].sort((a, b) => a.y - b.y);
    const top = sortedByY.slice(0, 2).sort((a, b) => a.x - b.x);
    const bottom = sortedByY.slice(2, 4).sort((a, b) => a.x - b.x);
    const corners: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] = [
      top[0]!,
      top[1]!,
      bottom[1]!,
      bottom[0]!,
    ];
    return {
      corners,
      widget: { width: 800, height: 500 },
      viewport: { width: this.width, height: this.height },
    };
  }

  private syncComputerQuad(force = false): void {
    if (this.destroyedState) return;
    const quad = this.computerModeState === "idle" ? null : this.projectComputerScreen();
    const signature = quad
      ? quad.corners.map((corner) => `${corner.x.toFixed(1)},${corner.y.toFixed(1)}`).join(";")
      : "null";
    if (!force && signature === this.screenSignature) return;
    this.screenSignature = signature;
    if (quad) this.host.dataset.roomComputerQuad = JSON.stringify(quad);
    else delete this.host.dataset.roomComputerQuad;
    for (const listener of this.screenSubscribers) listener(quad);
    this.options.onComputerScreen?.(quad);
    if (this.computerModeState === "entering" && this.cameraTransition === null) {
      this.computerModeState = "active";
      this.host.dataset.roomComputer = "active";
    }
    if (this.computerModeState === "leaving" && this.cameraTransition === null) {
      this.computerModeState = "idle";
      this.host.dataset.roomComputer = "idle";
    }
  }

  private selectedHit():
    | (ProjectedRect & { id: string; labelWidth: number; labelHeight: number })
    | null {
    const record = this.selectedIdState ? this.records.get(this.selectedIdState) : null;
    const camera = this.camera;
    if (
      !record ||
      !record.cell ||
      record.presented ||
      this.motionState.phase !== "shelf" ||
      !record.root.visible ||
      !camera
    ) {
      return null;
    }
    camera.updateMatrixWorld(true);
    record.root.updateMatrixWorld(true);
    const box = new Box3();
    box.setFromObject(record.root);
    const corners = [
      [box.min.x, box.min.y, box.min.z],
      [box.min.x, box.min.y, box.max.z],
      [box.min.x, box.max.y, box.min.z],
      [box.min.x, box.max.y, box.max.z],
      [box.max.x, box.min.y, box.min.z],
      [box.max.x, box.min.y, box.max.z],
      [box.max.x, box.max.y, box.min.z],
      [box.max.x, box.max.y, box.max.z],
    ].map(([x, y, z]) => new Vector3(x, y, z));
    const points: ScreenPoint[] = [];
    for (const corner of corners) {
      const p = corner.clone().project(camera);
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.z > 1 || p.z < -1) continue;
      points.push({
        x: (p.x * 0.5 + 0.5) * this.width,
        y: (-p.y * 0.5 + 0.5) * this.height,
      });
    }
    if (!points.length) return null;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    return {
      id: record.id,
      x: Math.round(minX * 10) / 10,
      y: Math.round(minY * 10) / 10,
      width: Math.round(width * 10) / 10,
      height: Math.round(height * 10) / 10,
      labelWidth: Math.round(width * 0.45 * 10) / 10,
      labelHeight: Math.round(height * 0.82 * 10) / 10,
    };
  }

  // ----- Diagnostics ---------------------------------------------------------

  private updateHostStats(): void {
    if (this.destroyedState) return;
    const records = [...this.records.values()];
    const shelfRecords = records.filter((record) => record.cell && !record.presented);
    const bookRecords = shelfRecords.filter((record) => !record.coverOut);
    const volumeRecords = shelfRecords.filter((record) => record.coverOut);
    const openRecord = this.openRecordId ? this.records.get(this.openRecordId) : null;
    const visiblePages = this.visiblePageNumbers();
    const reading = openRecord && this.isReadingPhase() ? this.projectedPageBounds() : null;
    const fontPx = reading ? this.projectedPageFontPx() : null;
    const selectedHit = this.selectedHit();
    const quad = this.computerMode === "idle" ? null : this.projectComputerScreen();
    const dates = new Map<string, string>();
    for (const entry of [...this.sorted.books, ...this.sorted.volumes, ...this.sorted.dates]) {
      dates.set(entry.id, entry.date);
    }
    const shelfOrder = JSON.stringify(
      this.sorted.order.map((id) => ({ id, date: dates.get(id) ?? "" })),
    );
    const volumeOrder = JSON.stringify(
      this.sorted.volumes.map((entry) => ({ id: entry.id, date: entry.date })),
    );
    const pageTotal = openRecord ? this.currentPageTotal() : 0;
    this.syncPageTurn();
    this.host.dataset.roomPaper = "0";
    this.host.dataset.roomBook = String(bookRecords.length);
    this.host.dataset.roomDate = "0";
    this.host.dataset.roomItems = String(shelfRecords.length);
    this.host.dataset.roomSurfaces = String(shelfRecords.length);
    this.host.dataset.roomBookSurfaces = openRecord && this.isReadingPhase() ? "2" : "0";
    this.host.dataset.roomBookLayout =
      this.bookPortrait() || this.isMagazineOpen() ? "single" : "spread";
    this.host.dataset.roomTextures = String(records.length + (openRecord ? 4 : 0));
    this.host.dataset.roomSelected = this.selectedIdState ?? "";
    this.host.dataset.roomOpenBook = this.openRecordId ?? "";
    this.host.dataset.roomBookOpen = this.openRecordId ? "true" : "false";
    this.host.dataset.roomPage = openRecord ? String(this.pageIndexState) : "0";
    this.host.dataset.roomPageCount = String(pageTotal);
    this.host.dataset.roomShelfOrder = shelfOrder;
    this.host.dataset.roomShelfCount = String(shelfRecords.length);
    this.host.dataset.roomVolumeOrder = volumeOrder;
    this.host.dataset.roomVolumeCount = String(volumeRecords.length);
    this.host.dataset.roomBookPhase = this.motionState.phase;
    this.host.dataset.roomPageBlocks = JSON.stringify(openRecord ? this.visibleBlockTypes() : []);
    this.host.dataset.roomPageTurn = this.pageTurnPhase;
    this.host.dataset.roomPageFocus = this.pageFocus;
    this.host.dataset.roomComputer = this.computerModeState;
    this.host.dataset.roomHtmlBackend = "compat";
    this.host.dataset.roomHtmlPageCount = "0";
    this.host.dataset.roomRenderer = "webgpu";
    this.host.dataset.roomQuality = this.quality;
    this.host.dataset.roomInteraction = this.interactionModeState;
    this.host.dataset.roomFps = this.pointerLocked ? "true" : "false";
    this.host.dataset.roomWalk = this.navPath.length > 0 ? "walking" : "idle";
    this.host.dataset.roomBookFormat = this.isMagazineOpen() ? "magazine" : "book";
    if (this.isMagazineOpen()) {
      this.host.dataset.roomMagazineColumn = String(this.magazineColumn + 1);
      this.host.dataset.roomMagazineScroll = this.magazineScroll.toFixed(1);
    }
    this.host.dataset.roomReadingZoom = this.readingZoom.toFixed(2);
    this.host.dataset.roomEnvironment = "procedural-coastal-atmo-v203";
    this.host.dataset.roomLighting = "coastal-atmo-ibl+csm-shadow+ssr+ssao+ssgi+msaa4";
    this.host.dataset.roomPageBackend = this.pageRenderBackend;
    this.host.dataset.roomPageProfile = this.layoutProfile;
    this.host.dataset.roomPageInteraction = this.nativePages
      ? "native-html-canvas"
      : "dom-fallback";
    this.host.dataset.roomPageOverlay = this.overlayActive ? "active" : "hidden";
    this.host.dataset.roomDpr = this.dpr.toFixed(4);
    this.antialiasMode = this.renderer?.antialias ?? this.antialiasMode;
    this.host.dataset.roomAntialias = this.antialiasMode;
    this.host.dataset.roomFishing = this.fishingSim.phase;
    this.host.dataset.roomFishingState = this.fishingSim.phase;
    this.host.dataset.roomFishingCatches = String(this.fishingSim.catches);
    if (this.fishingSim.lastCatch) {
      const caught = this.fishingSim.lastCatch;
      this.host.dataset.roomFishingCatch = `${caught.species.name},${caught.sizeCm}cm,${caught.weightKg}kg`;
    } else {
      delete this.host.dataset.roomFishingCatch;
    }
    this.host.dataset.roomChimeAudio = this.world?.chime.audioEnabled ? "on" : "off";
    this.host.dataset.roomChimeHits = String(this.world?.chime.hits ?? 0);
    this.host.dataset.roomAmbientAudio = this.world?.ambient.state ?? "off";
    this.host.dataset.roomBirds = String(this.world?.wildlife.birdCount ?? 0);
    this.host.dataset.roomBirdIslands = String(this.world?.wildlife.islandCount ?? 0);
    this.host.dataset.roomOcean = this.renderer?.oceanBackend ?? "none";
    const coastStats = this.world?.coast.stats;
    this.host.dataset.roomCoast = coastStats
      ? `terrain:${coastStats.terrainTriangles},rocks:${coastStats.rockCount},palms:${coastStats.palmCount},bushes:${coastStats.bushCount},trees:${coastStats.treeCount},fish:${coastStats.fishCount}`
      : "";
    const foliage = this.world?.coast.foliage;
    if (foliage) {
      this.host.dataset.roomFoliage = `layers:${foliage.layers},near:${foliage.nearInstances},far:${foliage.farInstances},instances:${foliage.instances},species:${foliage.species.split(",").length}`;
    } else {
      delete this.host.dataset.roomFoliage;
    }
    const coastCull = this.world?.coast.cull;
    if (coastCull) {
      this.host.dataset.roomCoastCull = `${coastCull.visibleChunks}/${coastCull.chunkCount}:${coastCull.visibleTriangles}/${coastCull.totalTriangles}`;
    } else {
      delete this.host.dataset.roomCoastCull;
    }
    this.host.dataset.roomVilla = this.villa
      ? this.villa.loaded.annex
        ? "core+annex"
        : this.villa.loaded.core
          ? "core"
          : "loading"
      : "none";
    const laptopHit = this.motionState.phase === "shelf" ? this.projectLaptopHit() : null;
    if (laptopHit) this.host.dataset.roomLaptopHit = JSON.stringify(laptopHit);
    else delete this.host.dataset.roomLaptopHit;
    this.host.dataset.roomDecor =
      "fused-coast-study,ultra-water-terrain,iffth-ocean,basalt-sea-stacks,palms,understory,cloud-forest,reef-fish,villa-nova,sundeck,infinity-pool,shelf,reading-lounge,desk,macbook,plants,seabirds,fishing-gear,wind-chimes,fishing-pier,waterfall,ambient-soundscape";
    this.host.dataset.roomSpineTextures = String(records.length);
    if (reading) {
      this.host.dataset.roomReadingBounds = JSON.stringify(reading);
      if (fontPx) this.host.dataset.roomReadingFontPx = fontPx.toFixed(2);
    } else {
      delete this.host.dataset.roomReadingBounds;
      delete this.host.dataset.roomReadingFontPx;
    }
    if (selectedHit) this.host.dataset.roomSelectedHit = JSON.stringify(selectedHit);
    else delete this.host.dataset.roomSelectedHit;
    if (quad) this.host.dataset.roomComputerQuad = JSON.stringify(quad);
    else delete this.host.dataset.roomComputerQuad;
    this.cameraDirty = false;
    void visiblePages;
  }

  private clearHostStats(): void {
    this.lastCameraSignature = "";
    for (const key of HOST_STATS_KEYS) delete this.host.dataset[key];
    delete this.host.dataset.roomCanvasReady;
    delete this.host.dataset.roomInteractive;
    delete this.host.dataset.roomScene;
    delete this.host.dataset.roomWorld;
    delete this.host.dataset.roomRenderer;
    delete this.host.dataset.roomHtmlBackend;
    delete this.host.dataset.roomHtmlPageCount;
    delete this.host.dataset.roomEngine;
    delete this.host.dataset.roomEnvironment;
    delete this.host.dataset.roomLighting;
    delete this.host.dataset.roomPageBackend;
    delete this.host.dataset.roomFpsError;
  }

  private setInteractive(interactive: boolean): void {
    if (!this.ready) return;
    this.host.dataset.roomInteractive = interactive ? "true" : "false";
  }

  private notifyBookState(): void {
    if (this.destroyedState) return;
    this.options.onBookState?.();
  }
}

const EMPTY_BLOCKS: readonly BookBlock[] = Object.freeze([]);

function requireWorld(engine: GelatinRoomEngine): RoomWorld {
  const world = (engine as unknown as { world?: RoomWorld }).world;
  if (!world) throw new Error("spatial room world is not ready");
  return world;
}
