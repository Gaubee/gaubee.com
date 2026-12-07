/**
 * NavController 内核 —— 多区域 tab 路由状态机。
 *
 * 核心思想：
 * - 单条浏览器 URL 编码三个虚拟 area（main / bottom / pop）的 location。
 * - 所有状态变更走纯函数 reducer（reduceKernel），返回 KernelTransition
 * - Tab = 应用路由 id（动态，由 AppManager 注册）。
 *
 * 框架无关：不依赖任何 UI 框架。
 */

// ---------------------------------------------------------------------------
// TabRegistry：动态 Tab 注册表
// ---------------------------------------------------------------------------

export interface TabRegistry {
  /** 所有已注册 tab。 */
  allTabs: readonly string[];
  /** 默认 main 区 tab。 */
  defaultMainTabs: readonly string[];
  /** 默认 bottom 区 tab。 */
  defaultBottomTabs: readonly string[];
  /** pop 区路由。 */
  popRoutes: readonly string[];
}

/** 兼容性：旧静态 TabId 现为动态 string。 */
export type TabId = string;

/** 等价于 TanStack Router 的 HistoryLocation。 */
export interface HistoryLocation {
  href: string;
  pathname: string;
  search: string;
  hash: string;
  state: HistoryLocationState;
}

export interface HistoryLocationState {
  key: string;
  [key: string]: unknown;
}

/** pop 区路由集合（目前只有通知是浮层应用；搜索已于 2026-11-26 改为 main 独立应用）。 */
export const POP_ROUTES = ["/app/notifications"] as const;
export type PopRoute = (typeof POP_ROUTES)[number];

export interface NavLayout {
  mainTabs: TabId[];
  bottomTabs: TabId[];
  /** 固定在任务栏的应用（entry route）。pinned 应用不受 QUIT_APP 移除，刷新后保留。 */
  pinnedTabs: TabId[];
}

interface PersistedNavLayout extends NavLayout {
  updatedAt: number;
}

/** 视图层消费的完整导航状态快照。 */
export interface NavState extends NavLayout {
  mainLocation: HistoryLocation;
  bottomLocation: HistoryLocation;
  popLocation: HistoryLocation;
  /** bottom 区是否展开（location 非 '/'）。 */
  bottomActive: boolean;
  /** pop 区是否展开（location 非 '/'）。 */
  popActive: boolean;
}

export type Area = "main" | "bottom" | "pop";
type BrowserAction = "PUSH" | "REPLACE";
type RouterAction = "PUSH" | "REPLACE" | "BACK";
type PersistEffect = "none" | "local";

interface UrlHistoryState {
  main?: unknown;
  bottom?: unknown;
  pop?: unknown;
}

export interface KernelState extends PersistedNavLayout {
  mainLocation: HistoryLocation;
  bottomLocation: HistoryLocation;
  popLocation: HistoryLocation;
  /**
   * per-app 场景记忆（iPadOS 应用恢复语义）。
   * key = 应用 entry route（Dock 身份），value = 该应用最后停留的 location。
   * 切换应用（FOCUS_APP）时保存当前、恢复目标；应用内 NAVIGATE 时更新当前。
   * 仅内存（不持久化），刷新丢失——同 iPadOS 后台杀进程。
   */
  appScenes: Record<string, HistoryLocation>;
}

/** reducer 输出：新状态 + 副作用预算（不执行副作用）。 */
interface KernelTransition {
  nextState: KernelState;
  changed: boolean;
  /** 是否要 push/replace 浏览器 history。 */
  urlAction?: BrowserAction;
  /** 哪些 area 的位置变了，需要通知订阅者重新渲染。 */
  notify: Array<{ area: Area; type: RouterAction }>;
  /** 是否要持久化到 localStorage。 */
  persist: PersistEffect;
}

type KernelEvent =
  | {
      type: "NAVIGATE";
      sourceArea: Area;
      action: BrowserAction;
      location: HistoryLocation;
    }
  | {
      type: "POPSTATE";
      mainLocation: HistoryLocation;
      bottomLocation: HistoryLocation;
      popLocation: HistoryLocation;
    }
  | { type: "MOVE_TAB"; tabId: TabId; targetArea: "main" | "bottom" }
  | { type: "REORDER"; area: "main" | "bottom"; tabIds: TabId[] }
  | { type: "CLOSE_TAB"; tabId: TabId }
  | {
      /** 聚焦某应用（任务栏图标点击）。
       * 语义（iPadOS Dock）：恢复该应用最后场景，不重置到入口；
       * 切焦点用 REPLACE 不入历史栈。仅在 main 区内聚焦。 */
      type: "FOCUS_APP";
      tabId: TabId;
    }
  | {
      /** 打开应用（桌面图标点击）：若不在任务栏则加入（按 appDefaultArea 决定 main/bottom），
       *  再聚焦。与 FOCUS_APP 区别：会确保 tab 存在。 */
      type: "OPEN_APP";
      tabId: TabId;
    }
  | {
      /** 退出应用：从任务栏移除（非 pinned）。若是当前激活，location 回
       *  DESKTOP_PATH（SPA 桌面 /app；根 `/` 已是阅读站头版）。pinned 应用拒绝退出。 */
      type: "QUIT_APP";
      tabId: TabId;
    }
  | { type: "PIN_TAB"; tabId: TabId }
  | { type: "UNPIN_TAB"; tabId: TabId }
  | { type: "ACTIVATE_BOTTOM"; location: HistoryLocation }
  | { type: "DEACTIVATE_BOTTOM" }
  | { type: "ACTIVATE_POP"; location: HistoryLocation }
  | { type: "DEACTIVATE_POP" }
  | { type: "APPLY_LAYOUT"; layout: PersistedNavLayout; force?: boolean };

type BehaviorEvent = KernelEvent | { type: "BOOTSTRAP" };

type KernelBehaviorPlugin = (ctx: {
  prevState: KernelState;
  nextState: KernelState;
  event: BehaviorEvent;
}) => KernelState;

// ---------------------------------------------------------------------------
// 常量
// ---------------------------------------------------------------------------

const PERSIST_DEBOUNCE_MS = 300;
const STORAGE_KEY = "gaubee:os:nav-layout";

/**
 * SPA 桌面路径（复核 P1-2，2026-12-08）。
 *
 * 历史背景：根 `/` 曾是 SPA 桌面（DesktopView）。Milestone A 把 `/` 改成静态报纸
 * 头版（阅读站），SPA 桌面迁到 `/app`。`AreaOutlet` 只把 `/app` 认作桌面层。
 *
 * 如果状态机仍把「没有激活应用」表达成 `mainLocation = "/"`（QUIT_APP /
 * CLOSE_TAB / 初始态 / bottom、pop 清空），浏览器就会导航到阅读站头版，
 * 而阅读站没有 `/app` 的桌面层 —— 表现为「退出应用后 URL 变 `/` 并 404」。
 * 因此所有「回桌面」语义统一用本常量。
 *
 * 注意：bottom / pop 的「无内容」仍然用 `/`（它们不是导航目的地，只是空槽标记，
 * 见 buildCanonicalUrl 的 `_b`/`_p` 判定），不能混用。
 */
export const DESKTOP_PATH = "/app";

// 动态 TabRegistry，从外部注入
// 默认值使用新路径（notifications 为 pop 浮层；搜索已于 2026-11-26 改为 main 应用）
const DEFAULT_ALL_TABS = [
  "/app/articles",
  "/app/event",
  "/app/settings",
  "/app/github",
  "/app/terminal",
] as const;

let tabRegistry: TabRegistry = {
  allTabs: [...DEFAULT_ALL_TABS],
  defaultMainTabs: ["/app/articles", "/app/event", "/app/settings"],
  defaultBottomTabs: ["/app/github", "/app/terminal"],
  popRoutes: ["/app/notifications"],
};

/** 兼容性导出：旧静态常量（指向 tabRegistry 默认值）。
 * @deprecated 使用 setTabRegistry/getTabRegistry 替代
 */
export const ALL_TABS: readonly TabId[] = tabRegistry.allTabs;
export const DEFAULT_MAIN_TABS: readonly TabId[] = tabRegistry.defaultMainTabs;
export const DEFAULT_BOTTOM_TABS: readonly TabId[] = tabRegistry.defaultBottomTabs;

/** 设置 TabRegistry（应用注册时调用）。 */
export function setTabRegistry(registry: TabRegistry): void {
  tabRegistry = registry;
}

/** 获取当前 TabRegistry。 */
export function getTabRegistry(): TabRegistry {
  return tabRegistry;
}

/**
 * 路由域解析器：给定任意 path，返回它归属应用的 entry route（Dock tabId）。
 * 用于让 Dock 图标在应用的任意子场景下都正确高亮（聚焦激活）。
 * 默认 null → 退化到 tabRegistry 前缀匹配（只认 entry route）。
 * AppManager 初始化时注入一个查路由域表的实现（见 route-domain.ts）。
 */
let appRouteResolver: ((path: string) => TabId | null) | null = null;

/** 注入路由域解析器（AppManager 初始化时调用）。 */
export function setAppRouteResolver(resolver: ((path: string) => TabId | null) | null): void {
  appRouteResolver = resolver;
}

/**
 * History 适配器：把 URL + state 写入浏览器历史。
 *
 * 默认 null → 退化到 window.history.pushState/replaceState（会有 SvelteKit 警告）。
 * SvelteKit 项目应注入 $app/navigation 的 pushState/replaceState 实现（见
 * nav-controller-instance.ts），避免与 SvelteKit router 冲突。
 */
export type HistoryAction = "PUSH" | "REPLACE";
export interface HistoryAdapter {
  push(url: string, state: UrlHistoryState): void;
  replace(url: string, state: UrlHistoryState): void;
}

let historyAdapter: HistoryAdapter | null = null;

/** 注入 history 适配器（SvelteKit 项目初始化时调用）。 */
export function setHistoryAdapter(adapter: HistoryAdapter | null): void {
  historyAdapter = adapter;
}

/** 读 history.state（兼容 SvelteKit 包装与原生结构）。 */
function readHistoryState(): UrlHistoryState | null {
  const raw = window.history.state as Record<string, unknown> | UrlHistoryState | null;
  if (!raw) return null;
  // SvelteKit pushState 把 state 包在 'sveltekit:states' key 里
  const skState = (raw as Record<string, unknown>)["sveltekit:states"];
  if (skState && typeof skState === "object") {
    return skState as UrlHistoryState;
  }
  // 原生结构（测试或未注入适配器时）
  return raw as UrlHistoryState;
}

// ---------------------------------------------------------------------------
// 工具函数
// ---------------------------------------------------------------------------

function isTabId(value: string): value is TabId {
  return tabRegistry.allTabs.includes(value);
}

function normalizeTabList(value: unknown): TabId[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is TabId => typeof item === "string" && isTabId(item));
}

function parsePersistedLayout(value: unknown): PersistedNavLayout | null {
  if (typeof value !== "object" || value == null) return null;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.mainTabs) || !Array.isArray(record.bottomTabs)) return null;
  return {
    mainTabs: normalizeTabList(record.mainTabs),
    bottomTabs: normalizeTabList(record.bottomTabs),
    // 兼容老数据（无 pinnedTabs 字段 → 默认空）
    pinnedTabs: Array.isArray(record.pinnedTabs) ? normalizeTabList(record.pinnedTabs) : [],
    updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : 0,
  };
}

function toHistoryLocationState(state: unknown, fallbackKey: string): HistoryLocationState {
  if (typeof state !== "object" || state == null) {
    return { key: fallbackKey };
  }
  const record = state as Record<string, unknown>;
  const key = typeof record.key === "string" ? record.key : fallbackKey;
  return { ...record, key };
}

/** 把字符串 href 解析为 HistoryLocation（不依赖浏览器 origin）。 */
export function parseHref(href: string, state?: unknown): HistoryLocation {
  const url = new URL(href, "http://nav.local");
  const normalizedHref = `${url.pathname}${url.search}${url.hash}`;
  const key = Math.random().toString(36).slice(2);
  return {
    href: normalizedHref,
    pathname: url.pathname || "/",
    search: url.search,
    hash: url.hash,
    state: toHistoryLocationState(state, key),
  };
}

function pathToTabId(path: string): TabId | null {
  // 优先查路由域表（识别应用子场景，让 Dock 图标在任意子场景下高亮）
  if (appRouteResolver) {
    const resolved = appRouteResolver(path);
    if (resolved) return resolved;
  }
  // fallback：entry route 前缀匹配（resolver 未注入时）
  for (const tab of tabRegistry.allTabs) {
    if (path === tab || path.startsWith(tab + "/")) {
      return tab;
    }
  }
  return null;
}

function activeTabForArea(state: KernelState, area: Area): TabId | null {
  if (area === "pop") return null;
  const location = area === "main" ? state.mainLocation : state.bottomLocation;
  const tabs = area === "main" ? state.mainTabs : state.bottomTabs;
  const tabId = pathToTabId(location.pathname);
  if (!tabId) return null;
  return tabs.includes(tabId) ? tabId : null;
}

export function isPopPath(path: string): boolean {
  return POP_ROUTES.some((route) => path === route || path.startsWith(route + "/"));
}

/** 给定一个路径，判断它属于哪个 area（pop 优先，再看 bottom tab，否则 main）。 */
export function areaForPath(layout: NavLayout, path: string): Area {
  if (isPopPath(path)) return "pop";
  const tabId = pathToTabId(path);
  if (tabId && layout.bottomTabs.includes(tabId)) return "bottom";
  return "main";
}

/** 合并 layout：去重 + mainTabs/bottomTabs 互斥（不再强制 ALL_TABS 全覆盖）。
 * 任务栏模型（2026-07-23 重构）：任务栏默认空，只有 OPEN_APP 打开或 PIN 的应用才出现。
 * 废除原"强制把所有已安装应用补进任务栏"的不变量。 */
function mergeLayout(layout: NavLayout): NavLayout {
  const placed = new Set<TabId>();
  const mainTabs: TabId[] = [];
  const bottomTabs: TabId[] = [];

  for (const tab of layout.mainTabs) {
    if (!placed.has(tab)) {
      mainTabs.push(tab);
      placed.add(tab);
    }
  }
  for (const tab of layout.bottomTabs) {
    if (!placed.has(tab)) {
      bottomTabs.push(tab);
      placed.add(tab);
    }
  }
  // pinnedTabs 去重（不改变 main/bottom 归属，仅清理重复）
  const pinnedTabs: TabId[] = [];
  const pinnedSeen = new Set<TabId>();
  for (const tab of layout.pinnedTabs ?? []) {
    if (!pinnedSeen.has(tab)) {
      pinnedTabs.push(tab);
      pinnedSeen.add(tab);
    }
  }
  return { mainTabs, bottomTabs, pinnedTabs };
}

function sanitizeMainLocation(
  location: HistoryLocation,
  mainTabs: readonly TabId[],
): HistoryLocation {
  // URL-first 模型：location 合法性由 resolveMainView（视图解析器）判断，
  // 不再用 mainTabs 作为白名单清洗。无效 URL 走 NotFound 中间件处理。
  // mainTabs 参数保留（normalizeState 调用签名兼容），但不再使用。
  void mainTabs;
  return location;
}

function sanitizeBottomLocation(
  location: HistoryLocation,
  bottomTabs: readonly TabId[],
): HistoryLocation {
  if (bottomTabs.length === 0) return parseHref("/");
  if (location.pathname === "/") return parseHref("/", location.state);
  const tabId = pathToTabId(location.pathname);
  if (!tabId || !bottomTabs.includes(tabId)) {
    return parseHref("/");
  }
  return location;
}

function sanitizePopLocation(location: HistoryLocation): HistoryLocation {
  if (location.pathname === "/") return parseHref("/", location.state);
  if (!isPopPath(location.pathname)) return parseHref("/");
  return location;
}

function normalizeState(state: KernelState): KernelState {
  const merged = mergeLayout({
    mainTabs: state.mainTabs,
    bottomTabs: state.bottomTabs,
    pinnedTabs: state.pinnedTabs,
  });
  return {
    ...state,
    mainTabs: merged.mainTabs,
    bottomTabs: merged.bottomTabs,
    pinnedTabs: merged.pinnedTabs,
    mainLocation: sanitizeMainLocation(state.mainLocation, merged.mainTabs),
    bottomLocation: sanitizeBottomLocation(state.bottomLocation, merged.bottomTabs),
    popLocation: sanitizePopLocation(state.popLocation),
  };
}

// ---------------------------------------------------------------------------
// URL 序列化（单条浏览器 URL ↔ 三份虚拟 location）
// ---------------------------------------------------------------------------

/**
 * 浏览器 URL → 三份 area location。
 * - main 走 pathname + 剩余 search params。
 * - bottom 走 `?_b=<encoded href>`。
 * - pop 走 `?_p=<encoded href>`。
 * - 深链接推断：若 URL 直接指向 bottom/pop 路径且没传 _b/_p，推断归属。
 */
export function parseBrowserLocation(
  loc: Location,
  layout: NavLayout,
): {
  main: HistoryLocation;
  bottom: HistoryLocation;
  pop: HistoryLocation;
} {
  const url = new URL(loc.href);
  const rawBottomHref = url.searchParams.get("_b");
  const rawPopHref = url.searchParams.get("_p");
  url.searchParams.delete("_b");
  url.searchParams.delete("_p");

  const historyState = readHistoryState();
  let main = parseHref(`${url.pathname}${url.search}${url.hash}`, historyState?.main);
  let bottom = parseHref(rawBottomHref ?? "/", historyState?.bottom);
  let pop = parseHref(rawPopHref ?? "/", historyState?.pop);

  // 深链接推断：URL 直接指向 bottom/pop 路径但没有显式 _b/_p。
  if (!rawBottomHref && !rawPopHref) {
    const inferredArea = areaForPath(layout, main.pathname);
    if (inferredArea === "bottom") {
      bottom = main;
      main = parseHref(DESKTOP_PATH, historyState?.main);
    } else if (inferredArea === "pop") {
      pop = main;
      main = parseHref(DESKTOP_PATH, historyState?.main);
    }
  }

  return {
    main: sanitizeMainLocation(main, layout.mainTabs),
    bottom: sanitizeBottomLocation(bottom, layout.bottomTabs),
    pop: sanitizePopLocation(pop),
  };
}

/** KernelState → 单条浏览器 URL。 */
export function buildCanonicalUrl(state: KernelState): string {
  const url = new URL(state.mainLocation.href, window.location.origin);
  url.searchParams.delete("_b");
  url.searchParams.delete("_p");

  if (state.bottomTabs.length > 0 && state.bottomLocation.pathname !== "/") {
    url.searchParams.set("_b", state.bottomLocation.href);
  }
  if (state.popLocation.pathname !== "/") {
    url.searchParams.set("_p", state.popLocation.href);
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

// ---------------------------------------------------------------------------
// 持久化（localStorage）
// ---------------------------------------------------------------------------

function readLocalStorage(): PersistedNavLayout | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return parsePersistedLayout(JSON.parse(raw));
  } catch {
    return null;
  }
}

function writeLocalStorage(layout: PersistedNavLayout): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// 行为插件（reducer 之后的软性补全）
// ---------------------------------------------------------------------------

/** 拖动当前激活的 tab 到另一区域时，把它当前 location 一起带过去。 */
const carryActiveOnMovePlugin: KernelBehaviorPlugin = ({ prevState, nextState, event }) => {
  if (event.type !== "MOVE_TAB") return nextState;
  const sourceArea: Area = prevState.bottomTabs.includes(event.tabId) ? "bottom" : "main";
  const sourceActiveTab = activeTabForArea(prevState, sourceArea);
  if (sourceActiveTab !== event.tabId) return nextState;

  const sourceLocation = sourceArea === "main" ? prevState.mainLocation : prevState.bottomLocation;
  const carriedLocation = parseHref(sourceLocation.href, sourceLocation.state);

  if (event.targetArea === "main") {
    return { ...nextState, mainLocation: carriedLocation };
  }
  return { ...nextState, bottomLocation: carriedLocation };
};

/**
 * URL-first 任务栏同步：main location 命中的 tabView 应用若不在 mainTabs，自动加入。
 *
 * 取代旧 bootstrap 深链接拉起补丁，系统性覆盖运行时所有场景：
 * - 直接访问 /app/github/repo/x（URL 表达 github 应用激活）→ /app/github 进 mainTabs
 * - navigateMain 到某应用 → 该应用进 mainTabs（Dock 高亮）
 * - 应用已在 mainTabs → 无操作（幂等）
 *
 * 仅 tabView 应用生效（pathToTabId 走路由域反查，deepLinkView 应用的 entry route
 * 不在 tabRegistry.allTabs，不会被误加入任务栏）。
 */
const syncTabsFromUrlPlugin: KernelBehaviorPlugin = ({ nextState }) => {
  const mainApp = pathToTabId(nextState.mainLocation.pathname);
  if (mainApp && tabRegistry.allTabs.includes(mainApp) && !nextState.mainTabs.includes(mainApp)) {
    return { ...nextState, mainTabs: [...nextState.mainTabs, mainApp] };
  }
  return nextState;
};

const BUILTIN_BEHAVIOR_PLUGINS: readonly KernelBehaviorPlugin[] = [
  carryActiveOnMovePlugin,
  syncTabsFromUrlPlugin,
];

function applyBehaviorPlugins(
  prevState: KernelState,
  nextState: KernelState,
  event: BehaviorEvent,
): KernelState {
  let current = nextState;
  for (const plugin of BUILTIN_BEHAVIOR_PLUGINS) {
    current = plugin({ prevState, nextState: current, event });
  }
  return current;
}

// ---------------------------------------------------------------------------
// reducer（纯函数）
// ---------------------------------------------------------------------------

function areTabsEqual(a: readonly TabId[], b: readonly TabId[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((tab, index) => tab === b[index]);
}

function locationHrefChanged(prev: KernelState, next: KernelState, area: Area): boolean {
  const prevLoc =
    area === "main"
      ? prev.mainLocation
      : area === "bottom"
        ? prev.bottomLocation
        : prev.popLocation;
  const nextLoc =
    area === "main"
      ? next.mainLocation
      : area === "bottom"
        ? next.bottomLocation
        : next.popLocation;
  return prevLoc.href !== nextLoc.href;
}

/** 在 transition.notify 基础上，补充因 location href 变化而需要通知的 area。 */
function appendLocationNotifications(
  base: Array<{ area: Area; type: RouterAction }>,
  prev: KernelState,
  next: KernelState,
): Array<{ area: Area; type: RouterAction }> {
  const result = [...base];
  const seen = new Set(base.map((n) => n.area));
  const areas: Area[] = ["main", "bottom", "pop"];
  for (const area of areas) {
    if (!seen.has(area) && locationHrefChanged(prev, next, area)) {
      result.push({ area, type: "REPLACE" });
    }
  }
  return result;
}

export function reduceKernel(state: KernelState, event: KernelEvent): KernelTransition {
  switch (event.type) {
    case "NAVIGATE": {
      const targetArea =
        event.sourceArea === "pop" ? "pop" : areaForPath(state, event.location.pathname);
      const baseState =
        targetArea === "main"
          ? { ...state, mainLocation: event.location }
          : targetArea === "bottom"
            ? { ...state, bottomLocation: event.location }
            : { ...state, popLocation: event.location };
      // 应用内导航：更新该应用的场景记忆（用于 FOCUS_APP 恢复）
      const appId = pathToTabId(event.location.pathname);
      const nextState =
        appId && targetArea !== "pop"
          ? {
              ...baseState,
              appScenes: {
                ...baseState.appScenes,
                [appId]: event.location,
              },
            }
          : baseState;
      return {
        nextState,
        changed: true,
        urlAction: event.action,
        notify: targetArea === event.sourceArea ? [] : [{ area: targetArea, type: event.action }],
        persist: "none",
      };
    }

    case "FOCUS_APP": {
      // Dock 图标点击：恢复该应用最后场景（无记忆则 entry route）。
      // 切焦点用 REPLACE 不入历史栈（应用内导航才 PUSH）。
      const tabId = event.tabId;
      const remembered = state.appScenes[tabId];
      const targetLocation = remembered ?? parseHref(tabId);
      if (targetLocation.href === state.mainLocation.href) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      return {
        nextState: { ...state, mainLocation: targetLocation },
        changed: true,
        urlAction: "REPLACE",
        notify: [{ area: "main", type: "REPLACE" }],
        persist: "none",
      };
    }

    case "OPEN_APP": {
      // 打开应用：若不在任务栏则加入（按 defaultArea 决定 main/bottom），再聚焦。
      const tabId = event.tabId;
      // 防御：hiddenFromNav 路径不在 tabRegistry.allTabs，不应走 OPEN_APP
      // （会污染 mainTabs/bottomTabs 并持久化）。调用方应走 navigateMain（deep link）。
      if (!tabRegistry.allTabs.includes(tabId)) {
        return { nextState: state, changed: false, notify: [], persist: "none" };
      }
      const targetArea: "main" | "bottom" = tabRegistry.defaultBottomTabs.includes(tabId)
        ? "bottom"
        : "main";
      const tabs = targetArea === "main" ? state.mainTabs : state.bottomTabs;
      let nextState = state;
      if (!tabs.includes(tabId)) {
        nextState =
          targetArea === "main"
            ? { ...state, mainTabs: [...state.mainTabs, tabId] }
            : { ...state, bottomTabs: [...state.bottomTabs, tabId] };
      }
      // 聚焦：恢复场景（无记忆则 entry route）。main 区 REPLACE；bottom 区激活展开。
      const remembered = state.appScenes[tabId];
      const targetLocation = remembered ?? parseHref(tabId);
      if (targetArea === "main") {
        nextState = { ...nextState, mainLocation: targetLocation };
        return {
          nextState,
          changed: true,
          urlAction: "REPLACE",
          notify: [{ area: "main", type: "REPLACE" }],
          persist: "local",
        };
      }
      // bottom 应用：激活（展开底栏）
      nextState = { ...nextState, bottomLocation: targetLocation };
      return {
        nextState,
        changed: true,
        urlAction: "PUSH",
        notify: [{ area: "bottom", type: "PUSH" }],
        persist: "local",
      };
    }

    case "QUIT_APP": {
      // 退出应用：从任务栏移除（pinned 拒绝）。若是当前激活，location 回 DESKTOP_PATH。
      const tabId = event.tabId;
      if (state.pinnedTabs.includes(tabId)) {
        // pinned 应用不可退出
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      const inMain = state.mainTabs.includes(tabId);
      const inBottom = state.bottomTabs.includes(tabId);
      if (!inMain && !inBottom) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      let nextState = state;
      let notify: Array<{ area: Area; type: RouterAction }> = [];
      if (inMain) {
        const mainTabs = state.mainTabs.filter((t) => t !== tabId);
        nextState = { ...nextState, mainTabs };
        // 若是当前激活的 main tab，location 回 SPA 桌面（DESKTOP_PATH，见 P1-2）
        if (pathToTabId(state.mainLocation.pathname) === tabId) {
          nextState = { ...nextState, mainLocation: parseHref(DESKTOP_PATH) };
          notify = [{ area: "main", type: "REPLACE" }];
        }
      }
      if (inBottom) {
        const bottomTabs = state.bottomTabs.filter((t) => t !== tabId);
        nextState = { ...nextState, bottomTabs };
        if (pathToTabId(state.bottomLocation.pathname) === tabId) {
          nextState = { ...nextState, bottomLocation: parseHref("/") };
        }
      }
      return {
        nextState,
        changed: true,
        urlAction: "REPLACE",
        notify,
        persist: "local",
      };
    }

    case "PIN_TAB": {
      const tabId = event.tabId;
      if (state.pinnedTabs.includes(tabId)) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      return {
        nextState: { ...state, pinnedTabs: [...state.pinnedTabs, tabId] },
        changed: true,
        notify: [],
        persist: "local",
      };
    }

    case "UNPIN_TAB": {
      const tabId = event.tabId;
      if (!state.pinnedTabs.includes(tabId)) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      return {
        nextState: {
          ...state,
          pinnedTabs: state.pinnedTabs.filter((t) => t !== tabId),
        },
        changed: true,
        notify: [],
        persist: "local",
      };
    }

    case "POPSTATE": {
      // 后退：location 由浏览器历史决定，同步更新 appScenes 记忆
      const appScenes = { ...state.appScenes };
      const mainApp = pathToTabId(event.mainLocation.pathname);
      if (mainApp) appScenes[mainApp] = event.mainLocation;
      const bottomApp = pathToTabId(event.bottomLocation.pathname);
      if (bottomApp) appScenes[bottomApp] = event.bottomLocation;
      return {
        nextState: {
          ...state,
          mainLocation: event.mainLocation,
          bottomLocation: event.bottomLocation,
          popLocation: event.popLocation,
          appScenes,
        },
        changed: true,
        notify: [
          { area: "main", type: "BACK" },
          { area: "bottom", type: "BACK" },
          { area: "pop", type: "BACK" },
        ],
        persist: "none",
      };
    }

    case "MOVE_TAB": {
      const sourceArea: Area = state.bottomTabs.includes(event.tabId) ? "bottom" : "main";
      if (sourceArea === event.targetArea) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      const mainTabs = state.mainTabs.filter((tab) => tab !== event.tabId);
      const bottomTabs = state.bottomTabs.filter((tab) => tab !== event.tabId);
      const nextMainTabs = event.targetArea === "main" ? [...mainTabs, event.tabId] : mainTabs;
      const nextBottomTabs =
        event.targetArea === "bottom" ? [...bottomTabs, event.tabId] : bottomTabs;

      let mainLocation = state.mainLocation;
      let bottomLocation = state.bottomLocation;
      const sourceLocation = sourceArea === "main" ? state.mainLocation : state.bottomLocation;
      if (pathToTabId(sourceLocation.pathname) === event.tabId) {
        // main 区让位 = 回 SPA 桌面（P1-2）；bottom 让位只是清空槽位
        if (sourceArea === "main") mainLocation = parseHref(DESKTOP_PATH);
        else bottomLocation = parseHref("/");
      }

      return {
        nextState: {
          ...state,
          mainTabs: nextMainTabs,
          bottomTabs: nextBottomTabs,
          mainLocation,
          bottomLocation,
        },
        changed: true,
        urlAction: "REPLACE",
        notify: [
          { area: "main", type: "REPLACE" },
          { area: "bottom", type: "REPLACE" },
        ],
        persist: "local",
      };
    }

    case "REORDER": {
      const currentTabs = event.area === "main" ? state.mainTabs : state.bottomTabs;
      const set = new Set(currentTabs);
      const ordered = event.tabIds.filter((tab) => set.has(tab));
      for (const tab of currentTabs) {
        if (!ordered.includes(tab)) ordered.push(tab);
      }
      if (areTabsEqual(currentTabs, ordered)) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      const nextState =
        event.area === "main" ? { ...state, mainTabs: ordered } : { ...state, bottomTabs: ordered };
      return { nextState, changed: true, notify: [], persist: "local" };
    }

    case "CLOSE_TAB": {
      const inBottom = state.bottomTabs.includes(event.tabId);
      const inMain = state.mainTabs.includes(event.tabId);
      if (!inBottom && !inMain) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      if (inBottom) {
        if (pathToTabId(state.bottomLocation.pathname) !== event.tabId) {
          return {
            nextState: state,
            changed: false,
            notify: [],
            persist: "none",
          };
        }
        return {
          nextState: { ...state, bottomLocation: parseHref("/") },
          changed: true,
          urlAction: "REPLACE",
          notify: [],
          persist: "none",
        };
      }
      if (pathToTabId(state.mainLocation.pathname) !== event.tabId) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      return {
        nextState: { ...state, mainLocation: parseHref(DESKTOP_PATH) },
        changed: true,
        urlAction: "REPLACE",
        notify: [],
        persist: "none",
      };
    }

    case "ACTIVATE_BOTTOM": {
      if (areaForPath(state, event.location.pathname) !== "bottom") {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      return {
        nextState: { ...state, bottomLocation: event.location },
        changed: true,
        urlAction: "PUSH",
        notify: [{ area: "bottom", type: "PUSH" }],
        persist: "none",
      };
    }

    case "DEACTIVATE_BOTTOM": {
      if (state.bottomLocation.pathname === "/") {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      return {
        nextState: { ...state, bottomLocation: parseHref("/") },
        changed: true,
        urlAction: "REPLACE",
        notify: [],
        persist: "none",
      };
    }

    case "ACTIVATE_POP": {
      if (!isPopPath(event.location.pathname)) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      return {
        nextState: { ...state, popLocation: event.location },
        changed: true,
        urlAction: "PUSH",
        notify: [{ area: "pop", type: "PUSH" }],
        persist: "none",
      };
    }

    case "DEACTIVATE_POP": {
      if (state.popLocation.pathname === "/") {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      return {
        nextState: { ...state, popLocation: parseHref("/") },
        changed: true,
        urlAction: "REPLACE",
        notify: [],
        persist: "none",
      };
    }

    case "APPLY_LAYOUT": {
      const merged = mergeLayout(event.layout);
      const changed =
        event.layout.updatedAt !== state.updatedAt ||
        !areTabsEqual(state.mainTabs, merged.mainTabs) ||
        !areTabsEqual(state.bottomTabs, merged.bottomTabs) ||
        !areTabsEqual(state.pinnedTabs, merged.pinnedTabs);
      if (!changed || (!event.force && event.layout.updatedAt <= state.updatedAt)) {
        return {
          nextState: state,
          changed: false,
          notify: [],
          persist: "none",
        };
      }
      return {
        nextState: {
          ...state,
          mainTabs: merged.mainTabs,
          bottomTabs: merged.bottomTabs,
          pinnedTabs: merged.pinnedTabs,
          updatedAt: event.layout.updatedAt,
        },
        changed: true,
        urlAction: "REPLACE",
        notify: [
          { area: "main", type: "REPLACE" },
          { area: "bottom", type: "REPLACE" },
        ],
        persist: "local",
      };
    }
  }
}

// ---------------------------------------------------------------------------
// NavController 类（外部 store）
// ---------------------------------------------------------------------------

export type NavListener = () => void;

function createInitialState(): KernelState {
  return {
    // 任务栏模型：默认空，只有 OPEN_APP 打开或 PIN 的应用才出现
    mainTabs: [],
    bottomTabs: [],
    pinnedTabs: [],
    updatedAt: 0,
    // 默认 location 为 SPA 桌面（DESKTOP_PATH；根 `/` 已是阅读站头版）
    mainLocation: parseHref(DESKTOP_PATH),
    bottomLocation: parseHref("/"),
    popLocation: parseHref("/"),
    appScenes: {},
  };
}

export class NavController {
  private state: KernelState;
  private listeners = new Set<NavListener>();
  /** snapshot 缓存：避免每次 getSnapshot 都新建对象导致 useSyncExternalStore 无限渲染。 */
  private snapshotCache: NavState | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private popstateHandler: (() => void) | null = null;

  constructor() {
    this.state = createInitialState();
  }

  /** 在浏览器环境初始化：从 localStorage 恢复 + parseBrowserLocation + 注册 popstate。
   * 注意：必须在 setTabRegistry 后调用，否则初始状态为空。
   */
  init(): void {
    if (typeof window === "undefined") return;

    // 0. 重新创建初始状态（setTabRegistry 之后）
    this.state = createInitialState();

    // 1. 从 localStorage 恢复 layout（任务栏 tabs + pinned），location 留给 URL 决定。
    const persisted = readLocalStorage();
    if (persisted) {
      // 过滤掉不再 tabRegistry.allTabs 中的旧 tab（路径变更后兼容）
      const valid = (list: readonly TabId[]) => list.filter((t) => tabRegistry.allTabs.includes(t));
      this.state = {
        ...this.state,
        mainTabs: valid(persisted.mainTabs),
        bottomTabs: valid(persisted.bottomTabs),
        pinnedTabs: valid(persisted.pinnedTabs),
        updatedAt: persisted.updatedAt,
      };
    }

    // 2. 从浏览器 URL 解析三份 area location。
    const parsed = parseBrowserLocation(window.location, this.state);
    this.state = {
      ...this.state,
      mainLocation: parsed.main,
      bottomLocation: parsed.bottom,
      popLocation: parsed.pop,
    };

    // 2.5 初始化 per-app 场景记忆：把首屏 main/bottom location 记入对应应用。
    //    URL-first 模型下，任务栏（mainTabs）的 URL 同步由 syncTabsFromUrlPlugin
    //    在 step 3 的行为插件链统一处理，此处只管场景记忆。
    {
      const scenes: Record<string, HistoryLocation> = {};
      const mainApp = pathToTabId(parsed.main.pathname);
      if (mainApp) scenes[mainApp] = parsed.main;
      const bottomApp = pathToTabId(parsed.bottom.pathname);
      if (bottomApp) scenes[bottomApp] = parsed.bottom;
      if (Object.keys(scenes).length > 0) {
        this.state = { ...this.state, appScenes: scenes };
      }
    }

    // 3. 行为插件（BOOTSTRAP）+ normalize。
    this.state = applyBehaviorPlugins(this.state, this.state, {
      type: "BOOTSTRAP",
    });
    this.state = normalizeState(this.state);

    // 3.5 空任务栏 = 桌面背景层（location 为 DESKTOP_PATH，不再强制跳 mainTabs[0]）。
    // 注意：根 `/` 自 Milestone A 起是阅读站头版，SPA 桌面是 `/app`。

    // 4. 把 URL 规范化为 canonical 形式（深链接推断结果写回 URL）。
    const canonical = buildCanonicalUrl(this.state);
    if (
      canonical !== `${window.location.pathname}${window.location.search}${window.location.hash}`
    ) {
      const state = this.buildHistoryState();
      if (historyAdapter) {
        historyAdapter.replace(canonical, state);
      } else {
        window.history.replaceState(state, "", canonical);
      }
    }

    // 5. 注册 popstate 监听。
    this.popstateHandler = () => this.handlePopState();
    window.addEventListener("popstate", this.popstateHandler);

    // 6. 通知所有订阅者（init 后状态已变更，清空缓存并触发更新）。
    this.notifyListeners();
  }

  destroy(): void {
    if (this.popstateHandler) {
      window.removeEventListener("popstate", this.popstateHandler);
      this.popstateHandler = null;
    }
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.listeners.clear();
  }

  // ---- 订阅 ----

  subscribe(listener: NavListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 返回缓存的 NavState 快照（引用稳定，直到下次变更）。 */
  getSnapshot(): NavState {
    if (this.snapshotCache) return this.snapshotCache;
    this.snapshotCache = this.deriveSnapshot();
    return this.snapshotCache;
  }

  private deriveSnapshot(): NavState {
    const s = this.state;
    return {
      mainTabs: [...s.mainTabs],
      bottomTabs: [...s.bottomTabs],
      pinnedTabs: [...s.pinnedTabs],
      mainLocation: s.mainLocation,
      bottomLocation: s.bottomLocation,
      popLocation: s.popLocation,
      bottomActive: s.bottomLocation.pathname !== "/",
      popActive: s.popLocation.pathname !== "/",
    };
  }

  private notifyListeners(): void {
    // 清空 snapshot 缓存，让下次 getSnapshot 重新派生。
    this.snapshotCache = null;
    for (const listener of this.listeners) {
      listener();
    }
  }

  // ---- dispatch（单一入口） ----

  private dispatch(event: KernelEvent): void {
    const transition = reduceKernel(this.state, event);
    if (!transition.changed) return;

    const prevState = this.state;
    let nextState = applyBehaviorPlugins(prevState, transition.nextState, event);
    nextState = normalizeState(nextState);
    this.state = nextState;

    // 持久化
    if (transition.persist === "local") {
      this.schedulePersist();
    }

    // URL 同步
    const effectiveUrlAction =
      transition.urlAction ??
      (locationHrefChanged(prevState, this.state, "main") ||
      locationHrefChanged(prevState, this.state, "bottom") ||
      locationHrefChanged(prevState, this.state, "pop")
        ? "REPLACE"
        : undefined);
    if (effectiveUrlAction) {
      this.syncToUrl(effectiveUrlAction);
    }

    // 通知订阅者
    this.notifyListeners();
  }

  private buildHistoryState(): UrlHistoryState {
    return {
      main: this.state.mainLocation.state,
      bottom: this.state.bottomLocation.state,
      pop: this.state.popLocation.state,
    };
  }

  private syncToUrl(action: BrowserAction): void {
    const url = buildCanonicalUrl(this.state);
    const state = this.buildHistoryState();
    if (historyAdapter) {
      // SvelteKit：用 $app/navigation 的 pushState/replaceState（避免与 router 冲突）
      if (action === "PUSH") {
        historyAdapter.push(url, state);
      } else {
        historyAdapter.replace(url, state);
      }
    } else {
      // fallback：原生 history API（测试或未注入适配器）
      if (action === "PUSH") {
        window.history.pushState(state, "", url);
      } else {
        window.history.replaceState(state, "", url);
      }
    }
  }

  private handlePopState(): void {
    const parsed = parseBrowserLocation(window.location, this.state);
    this.dispatch({
      type: "POPSTATE",
      mainLocation: parsed.main,
      bottomLocation: parsed.bottom,
      popLocation: parsed.pop,
    });
  }

  private schedulePersist(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      writeLocalStorage({
        mainTabs: this.state.mainTabs,
        bottomTabs: this.state.bottomTabs,
        pinnedTabs: this.state.pinnedTabs,
        updatedAt: Date.now(),
      });
    }, PERSIST_DEBOUNCE_MS);
  }

  // ---- 语义化 API（UI 调用） ----

  /** 导航到某个 location（来源 area 由路径推断）。 */
  navigate(sourceArea: Area, path: string, action: BrowserAction = "PUSH"): void {
    this.dispatch({
      type: "NAVIGATE",
      sourceArea,
      action,
      location: parseHref(path),
    });
  }

  /** main 区导航（便捷方法）。 */
  navigateMain(path: string, action: BrowserAction = "PUSH"): void {
    this.navigate("main", path, action);
  }

  /** 聚焦某应用（Dock 图标点击）：恢复其最后场景，不重置到入口。
   *  与 navigateMain 的区别：切焦点用 REPLACE 不入栈，且优先用 per-app 记忆。
   *  tabId = 应用 entry route（Dock 身份）。 */
  focusApp(tabId: TabId): void {
    this.dispatch({ type: "FOCUS_APP", tabId });
  }

  /** 打开应用（桌面图标点击）：确保进任务栏 + 聚焦。
   *  与 focusApp 区别：会加入任务栏（若不在）。桌面启动器点击应走此 API。 */
  openApp(tabId: TabId): void {
    this.dispatch({ type: "OPEN_APP", tabId });
  }

  /** 退出应用：从任务栏移除（pinned 拒绝）+ view 销毁。 */
  quitApp(tabId: TabId): void {
    this.dispatch({ type: "QUIT_APP", tabId });
  }

  /** 固定应用到任务栏（pinned，退出时不移除，刷新后保留）。 */
  pinTab(tabId: TabId): void {
    this.dispatch({ type: "PIN_TAB", tabId });
  }

  /** 取消固定应用。 */
  unpinTab(tabId: TabId): void {
    this.dispatch({ type: "UNPIN_TAB", tabId });
  }

  /** 判断某应用是否 pinned。 */
  isPinned(tabId: TabId): boolean {
    return this.state.pinnedTabs.includes(tabId);
  }

  /** 激活 bottom 区（展开 + 导航到 location）。 */
  activateBottom(path: string): void {
    this.dispatch({ type: "ACTIVATE_BOTTOM", location: parseHref(path) });
  }

  /** 收起 bottom 区。 */
  deactivateBottom(): void {
    this.dispatch({ type: "DEACTIVATE_BOTTOM" });
  }

  /** 激活 pop 区（打开弹层 + 导航到 location）。 */
  activatePop(path: string): void {
    this.dispatch({ type: "ACTIVATE_POP", location: parseHref(path) });
  }

  /** 关闭 pop 区。 */
  deactivatePop(): void {
    this.dispatch({ type: "DEACTIVATE_POP" });
  }

  /** 在 main/bottom 之间迁移 tab。 */
  moveTab(tabId: TabId, targetArea: "main" | "bottom"): void {
    this.dispatch({ type: "MOVE_TAB", tabId, targetArea });
  }

  /** 重排某 area 的 tab 列表。 */
  reorder(area: "main" | "bottom", tabIds: TabId[]): void {
    this.dispatch({ type: "REORDER", area, tabIds });
  }

  /** 关闭 tab（如果是活动 tab，对应 area 回到 '/'）。 */
  closeTab(tabId: TabId): void {
    this.dispatch({ type: "CLOSE_TAB", tabId });
  }

  /** 应用一份持久化的 layout（例如从 localStorage 恢复）。 */
  applyLayout(layout: PersistedNavLayout, force = false): void {
    this.dispatch({ type: "APPLY_LAYOUT", layout, force });
  }

  // ---- 只读访问器（给 area outlet / nav 渲染用） ----

  getMainLocation(): HistoryLocation {
    return this.state.mainLocation;
  }
  getBottomLocation(): HistoryLocation {
    return this.state.bottomLocation;
  }
  getPopLocation(): HistoryLocation {
    return this.state.popLocation;
  }
  get mainTabs(): readonly TabId[] {
    return this.state.mainTabs;
  }
  get bottomTabs(): readonly TabId[] {
    return this.state.bottomTabs;
  }
}
