import { mkdir } from "node:fs/promises";
import path from "node:path";

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";

const SPATIAL_ENTRY = "/reader/spatial-room.js";
const ENGINE_CHUNK = /\/reader\/chunk-[^/]+\.js$/;
const CATALOG_PATH = "/reader/catalog.json";
/**
 * 引擎从构建期目录取有限可见范围（`visibleStudyEntries`）上架：
 * 最新 12 篇文章 + 最新 6 期事件月刊。
 * 首屏 DOM 只保留 5 篇文章 + 3 期月刊的语义回退条目，不能再拿来当书架全量。
 */
const SHELF_ARTICLE_LIMIT = 12;
const SHELF_ISSUE_LIMIT = 6;
const SCREENSHOT_DIR = path.resolve(
  process.env.SPATIAL_ROOM_SCREENSHOT_DIR ??
    "tests/jules-scratch/spatial-room/bookshelf-2026-12-14",
);
const VIEWPORTS = [
  { label: "390x844-touch", width: 390, height: 844, touch: true },
  { label: "744x1024-touch", width: 744, height: 1024, touch: true },
  { label: "1024x768", width: 1024, height: 768, touch: false },
  { label: "1440x900", width: 1440, height: 900, touch: false },
] as const;

/**
 * 固定文章 HTML：只替换当前文章 canonical 的 fetch 响应，不导航。
 * `.article-head h1` / `.article-dek` / `.read-body` 与生产 SSG 同构；
 * 正文覆盖 heading、paragraph、代码、图片与表格，图片使用真实存在的 /pwa-192.png。
 */
const STRUCTURED_BOOK_FIXTURE = `<!doctype html>
<html lang="zh-CN">
  <head><meta charset="utf-8"><title>结构化书页夹具</title></head>
  <body>
    <header class="article-head"><h1 data-reading-title>结构化书页夹具</h1></header>
    <p class="article-dek">标题、代码、图片与表格都应出现在真实 3D 页面上。</p>
    <main>
      <div class="read-body" data-syntax-theme="gaubee" data-reader-media>
        <h2>夹具二级标题</h2>
        <p>第一段正文，用于确认段落块按真实排版进入书页。</p>
        <div class="code-block" data-lang="ts">
          <span class="code-lang" aria-hidden="true">ts</span>
          <pre class="shiki"><code><span class="line">const answer = 42;</span>
<span class="line">console.log(answer);</span></code></pre>
        </div>
        <figure>
          <img src="/pwa-192.png" alt="本地图片" width="800" height="450" />
          <figcaption>本地图片</figcaption>
        </figure>
        <div class="table-block">
          <table>
            <thead><tr><th>列 A</th><th>列 B</th></tr></thead>
            <tbody><tr><td>值 1</td><td>值 2</td></tr></tbody>
          </table>
        </div>
        <p>结尾段落。</p>
        <p>补充段落一：让夹具跨页，确保逐页收集时不会漏掉图片与表格。</p>
        <p>补充段落二：真实排版应保持标题、代码、图片和表格的结构。</p>
        <p>补充段落三：书页翻动后仍应看到结构化内容而不是纯文本流。</p>
        <p>补充段落四：竖屏单页布局用于逐页验证 block 类型。</p>
        <p>补充段落五：测试只替换 canonical fetch，不导航离开首页。</p>
        <p>补充段落六：最后一段用于收尾分页。</p>
      </div>
    </main>
  </body>
</html>`;

const INTERACTION_BOOK_FIXTURE = `<!doctype html>
<html lang="zh-CN">
  <head><meta charset="utf-8"><title>交互书页夹具</title></head>
  <body>
    <header class="article-head"><h1 data-reading-title>HTML 书页交互夹具</h1></header>
    <p class="article-dek">链接、文本选择与拟真翻页验证。</p>
    <main>
      <div class="read-body">
        <h2>交互验证</h2>
        <p>这是一段带链接的正文：<a href="https://example.com/demo">打开外部链接</a> 以及 <a href="/events">站内事件索引</a>。拖选这段文字应当能选中文本而不触发翻页。</p>
        ${Array.from(
          { length: 50 },
          (_, index) =>
            `<p>第 ${index + 1} 段补充正文，用于生成足够多的书页以验证点击翻页、镜头平滑过渡和底部按钮翻页。这一段需要足够长才会占据多行，从而增加页数与翻页场景的真实性。</p>`,
        ).join("\n")}
      </div>
    </main>
  </body>
</html>`;

interface RoomItemInfo {
  id: string;
  kind: string;
  date: string;
}

/** `/reader/catalog.json` 中真正上架的一本书（日期为 SSG 日历日）。 */
interface CatalogShelfEntry {
  id: string;
  kind: "article" | "annual-volume" | "event-volume";
  date: string;
}

interface HudState {
  controlsHidden: boolean | null;
  controlsVisible: boolean;
  originalHidden: boolean | null;
  originalHref: string | null;
  originalVisible: boolean;
  guideOpen: boolean | null;
  summaryVisible: boolean;
  currentText: string;
  currentVisible: boolean;
  currentWhiteSpace: string;
  pagination: string;
  visibleActions: string[];
}

interface HitInfo {
  id: string | null;
  hit: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const CHROME_CHANNEL = process.env.SPATIAL_ROOM_CHANNEL === "chrome";
const WEBGPU_ARGS =
  process.platform === "darwin"
    ? ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=metal", "--enable-gpu"]
    : [
        "--enable-unsafe-webgpu",
        "--ignore-gpu-blocklist",
        "--enable-features=Vulkan",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
      ];

test.use({
  ...(CHROME_CHANNEL ? { channel: "chrome" } : {}),
  launchOptions: {
    args: WEBGPU_ARGS,
  },
});

function collectRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname === SPATIAL_ENTRY || ENGINE_CHUNK.test(pathname)) requests.push(pathname);
  });
  return requests;
}

/** 读取 host 优先、home 兜底的诊断属性（新引擎可能把同一诊断写在任一节点）。 */
async function readRoomAttribute(page: Page, name: string): Promise<string | null> {
  return page.evaluate((attribute) => {
    const host = document.querySelector<HTMLElement>("[data-spatial-room]");
    const home = document.querySelector<HTMLElement>(".stream-home");
    return host?.getAttribute(attribute) ?? home?.getAttribute(attribute) ?? null;
  }, name);
}

async function readNumberAttribute(page: Page, name: string): Promise<number | null> {
  const raw = await readRoomAttribute(page, name);
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

async function readPhase(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const home = document.querySelector<HTMLElement>(".stream-home");
    const host = document.querySelector<HTMLElement>("[data-spatial-room]");
    return (
      home?.getAttribute("data-room-book-phase") ??
      host?.getAttribute("data-room-book-phase") ??
      null
    );
  });
}

async function waitForRoom(page: Page): Promise<void> {
  // 首页 `/` 默认直接加载融合海岸与书房的唯一 WebGPU 场景。
  await page.goto("/", { waitUntil: "networkidle" });
  const host = page.locator("[data-spatial-room]");
  await expect(host).toHaveAttribute("data-room-canvas-ready", "true", {
    timeout: 45_000,
  });
  await expect(host).toHaveAttribute("data-room-interactive", "true");
  await expect(page.locator(".stream-home")).toHaveAttribute("data-room-ready", "true");
  await expect.poll(() => readPhase(page), { timeout: 15_000 }).toBe("shelf");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

async function roomItems(page: Page): Promise<RoomItemInfo[]> {
  return page.locator("[data-room-item]").evaluateAll((nodes) =>
    nodes.map((node) => {
      const element = node as HTMLElement;
      const time = element.querySelector("time");
      return {
        id: element.dataset.roomItem ?? "",
        kind: element.dataset.roomKind ?? "",
        date: element.dataset.roomDate ?? time?.getAttribute("datetime") ?? "",
      };
    }),
  );
}

/**
 * 读取 `/reader/catalog.json` 的当前可见范围，作为书架期望。
 *
 * 排序口径与 `decodeStudyCatalog` 一致（日期新到旧）；范围口径与
 * `visibleStudyEntries` 一致（12 篇文章 + 6 期月刊）。首屏 DOM 的
 * `[data-room-item]` 只是语义回退子集，不能代表整架书。
 */
async function loadCatalogShelf(page: Page): Promise<CatalogShelfEntry[]> {
  const response = await page.request.get(CATALOG_PATH);
  expect(response.status(), `${CATALOG_PATH} 必须由构建产出（200）`).toBe(200);
  const catalog = (await response.json()) as {
    articles?: unknown;
    annuals?: unknown;
    issues?: unknown;
  };

  function entries(value: unknown, kind: CatalogShelfEntry["kind"]): CatalogShelfEntry[] {
    if (!Array.isArray(value)) return [];
    return value
      .flatMap((raw): CatalogShelfEntry[] => {
        if (!raw || typeof raw !== "object") return [];
        const record = raw as Record<string, unknown>;
        const id = typeof record.id === "string" ? record.id.trim() : "";
        const date = typeof record.date === "string" ? record.date.trim() : "";
        return id && date ? [{ id, kind, date }] : [];
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  return [
    ...entries(catalog.annuals, "annual-volume").slice(0, SHELF_ARTICLE_LIMIT),
    ...entries(catalog.issues, "event-volume").slice(0, SHELF_ISSUE_LIMIT),
  ];
}

/** 与 `src/lib/spatial-room/bookshelf.ts` 的日期解析保持同一 UTC 口径。 */
function parseShelfDate(value: string): number | null {
  const text = value.trim();
  const day = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(text);
  if (day) {
    const month = Number(day[2]);
    const date = Number(day[3]);
    if (month < 1 || month > 12 || date < 1 || date > 31) return null;
    return Date.UTC(Number(day[1]), month - 1, date);
  }

  const monthOnly = /^(\d{4})-(\d{2})$/.exec(text);
  if (monthOnly) {
    const month = Number(monthOnly[2]);
    if (month < 1 || month > 12) return null;
    return Date.UTC(Number(monthOnly[1]), month - 1, 1);
  }

  const yearOnly = /^(\d{4})$/.exec(text);
  return yearOnly ? Date.UTC(Number(yearOnly[1]), 0, 1) : null;
}

/** 与引擎一致的稳定排序：日期新到旧，同日保持调用方/DOM 顺序。 */
function expectedShelfOrder(items: ReadonlyArray<{ id: string; date: string }>): string[] {
  const entries = items.map((item, index) => ({
    id: item.id,
    index,
    sortDate: parseShelfDate(item.date),
  }));
  entries.sort((a, b) => {
    if (a.sortDate !== null && b.sortDate !== null) {
      if (a.sortDate !== b.sortDate) return b.sortDate - a.sortDate;
      return a.index - b.index;
    }
    if (a.sortDate !== null) return -1;
    if (b.sortDate !== null) return 1;
    return a.index - b.index;
  });
  return entries.map((entry) => entry.id);
}

function entryId(entry: unknown): string | null {
  if (typeof entry === "string") return entry || null;
  if (entry && typeof entry === "object") {
    const record = entry as Record<string, unknown>;
    const id = record.id ?? record.href ?? record.bookId;
    return typeof id === "string" && id ? id : null;
  }
  return null;
}

function parseShelfOrder(raw: string | null): string[] {
  if (raw === null || raw.trim() === "") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.flatMap((entry) => {
        const id = entryId(entry);
        return id ? [id] : [];
      });
    }
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      if (Array.isArray(record.order)) {
        return record.order.flatMap((entry) => {
          const id = entryId(entry);
          return id ? [id] : [];
        });
      }
      if (Array.isArray(record.ids)) {
        return record.ids.flatMap((entry) => {
          const id = entryId(entry);
          return id ? [id] : [];
        });
      }
    }
  } catch {
    // 兼容逗号分隔的旧形状，主契约仍是 JSON。
  }
  return raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

async function waitForShelfDiagnostics(page: Page, count: number): Promise<void> {
  await expect
    .poll(() => readNumberAttribute(page, "data-room-shelf-count"), { timeout: 10_000 })
    .toBe(count);
  await expect
    .poll(
      async () => parseShelfOrder(await readRoomAttribute(page, "data-room-shelf-order")).length,
      { timeout: 10_000 },
    )
    .toBe(count);
}

function parseBlockTypes(raw: string | null): string[] {
  if (raw === null || raw.trim() === "") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.flatMap((entry) => {
        if (typeof entry === "string") return entry ? [entry] : [];
        if (entry && typeof entry === "object") {
          const record = entry as Record<string, unknown>;
          const type = record.type ?? record.blockType;
          return typeof type === "string" && type ? [type] : [];
        }
        return [];
      });
    }
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      if (Array.isArray(record.types)) {
        return record.types.flatMap((entry) =>
          typeof entry === "string" ? (entry ? [entry] : []) : [],
        );
      }
      if (Array.isArray(record.blocks)) {
        return record.blocks.flatMap((entry) => blockTypeOf(entry));
      }
    }
  } catch {
    // 回退到空格/逗号分隔；诊断契约首选 JSON 数组。
  }
  return raw.split(/[\s,|]+/).filter(Boolean);
}

function blockTypeOf(entry: unknown): string[] {
  if (typeof entry === "string") return entry ? [entry] : [];
  if (entry && typeof entry === "object") {
    const record = entry as Record<string, unknown>;
    const type = record.type ?? record.blockType;
    return typeof type === "string" && type ? [type] : [];
  }
  return [];
}

function parseRect(raw: string | null): Rect | null {
  if (raw === null || raw.trim() === "") return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length >= 4) {
      const [x, y, width, height] = parsed.map(Number);
      return [x, y, width, height].every(Number.isFinite) ? { x, y, width, height } : null;
    }
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      const x = Number(record.x ?? record.left);
      const y = Number(record.y ?? record.top);
      const width = Number(record.width ?? record.w);
      const height = Number(record.height ?? record.h);
      return [x, y, width, height].every(Number.isFinite) ? { x, y, width, height } : null;
    }
  } catch {
    // 回退到逗号分隔的四元组。
  }
  const values = raw.split(",").map(Number);
  if (values.length >= 4 && values.every(Number.isFinite)) {
    const [x, y, width, height] = values;
    return { x, y, width, height };
  }
  return null;
}

function parseHit(raw: string | null): HitInfo {
  if (raw === null || raw.trim() === "") return { id: null, hit: false };
  const trimmed = raw.trim();
  if (trimmed === "true") return { id: null, hit: true };
  if (trimmed === "false" || trimmed === "null") return { id: null, hit: false };
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === "string") {
      return { id: /^(\/|https?:)/.test(parsed) ? parsed : null, hit: true };
    }
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      const id = record.id ?? record.bookId ?? record.href;
      const x = Number(record.x ?? record.screenX ?? record.clientX);
      const y = Number(record.y ?? record.screenY ?? record.clientY);
      const width = Number(record.width ?? record.w);
      const height = Number(record.height ?? record.h);
      return {
        id: typeof id === "string" && /^(\/|https?:)/.test(id) ? id : null,
        hit: true,
        ...(Number.isFinite(x) ? { x } : {}),
        ...(Number.isFinite(y) ? { y } : {}),
        ...(Number.isFinite(width) ? { width } : {}),
        ...(Number.isFinite(height) ? { height } : {}),
      };
    }
  } catch {
    if (/^(\/|https?:)/.test(trimmed)) return { id: trimmed, hit: true };
    return { id: null, hit: true };
  }
  return { id: null, hit: false };
}

async function hudState(page: Page): Promise<HudState> {
  return page.evaluate(() => {
    const isVisible = (element: Element | null): boolean => {
      if (!(element instanceof HTMLElement) || element.hidden || element.closest("[hidden]")) {
        return false;
      }
      const closedDetails = element.closest("details:not([open])");
      if (closedDetails && !element.closest("summary")) return false;
      const style = getComputedStyle(element);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        element.getClientRects().length > 0
      );
    };
    const controls = document.querySelector<HTMLElement>("[data-room-reading-controls]");
    const original = document.querySelector<HTMLAnchorElement>("[data-room-original]");
    const guide = document.querySelector<HTMLDetailsElement>("[data-room-guide]");
    const current = document.querySelector<HTMLElement>("[data-room-current]");
    const pagination = document.querySelector<HTMLElement>("[data-room-pagination]");
    const summary = guide?.querySelector("summary") ?? null;

    return {
      controlsHidden: controls ? Boolean(controls.hidden) : null,
      controlsVisible: isVisible(controls),
      originalHidden: original ? Boolean(original.hidden) : null,
      originalHref: original?.getAttribute("href") ?? null,
      originalVisible: isVisible(original),
      guideOpen: guide?.open ?? null,
      summaryVisible: isVisible(summary),
      currentText: current?.textContent?.trim() ?? "",
      currentVisible: isVisible(current),
      currentWhiteSpace: current ? getComputedStyle(current).whiteSpace : "",
      pagination: pagination?.textContent?.trim() ?? "",
      visibleActions: [...document.querySelectorAll("[data-room-action]")]
        .filter((element) => isVisible(element))
        .map((element) => (element as HTMLElement).dataset.roomAction ?? ""),
    };
  });
}

function samePath(href: string | null, bookId: string): boolean {
  if (!href) return false;
  try {
    const base = "http://spatial-room.test";
    return new URL(href, base).pathname === new URL(bookId, base).pathname;
  } catch {
    return false;
  }
}

async function expectShelfHud(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const hud = await hudState(page);
        return (
          hud.controlsHidden === true && hud.originalHidden === true && hud.guideOpen === false
        );
      },
      { timeout: 5_000 },
    )
    .toBe(true);
  const hud = await hudState(page);
  expect(hud.controlsHidden, "reading controls must be hidden on the shelf").toBe(true);
  expect(hud.controlsVisible).toBe(false);
  expect(hud.originalHidden, "original link must be hidden on the shelf").toBe(true);
  expect(hud.originalVisible).toBe(false);
  expect(hud.guideOpen, "guide must default to collapsed").toBe(false);
  expect(hud.summaryVisible, "collapsed guide summary must stay visible").toBe(true);
  expect(hud.currentVisible, "the one-line current title must be visible").toBe(true);
  expect(hud.currentWhiteSpace, "shelf HUD title must stay on one line").toBe("nowrap");
  expect(hud.currentText.length).toBeGreaterThan(0);
  expect(
    hud.visibleActions.every((action) => ["share", "fishing", "chime-audio"].includes(action)),
    "shelf must only expose quick tools, never reading actions",
  ).toBe(true);
  expect(hud.visibleActions).not.toContain("next");
  expect(hud.visibleActions).not.toContain("close");
}

async function expectReadingHud(page: Page, bookId: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const hud = await hudState(page);
        return hud.controlsVisible && hud.originalVisible;
      },
      { timeout: 5_000 },
    )
    .toBe(true);
  const hud = await hudState(page);
  expect(hud.controlsHidden, "reading controls must be visible while reading").toBe(false);
  expect(hud.controlsVisible).toBe(true);
  expect(hud.originalHidden).toBe(false);
  expect(hud.originalVisible).toBe(true);
  expect(samePath(hud.originalHref, bookId), `original href ${hud.originalHref} ≠ ${bookId}`).toBe(
    true,
  );
  expect(hud.guideOpen, "guide stays collapsed while reading").toBe(false);
  expect(hud.pagination).toMatch(/\d+\s*\/\s*\d+/);
  expect(hud.visibleActions).toEqual(expect.arrayContaining(["previous", "next", "close"]));
}

/** 页面级静态内容在 3D ready 后必须是裁剪、不可点击的 1px 语义容器。 */
async function expectStaticContentHidden(page: Page): Promise<void> {
  const state = await page.evaluate(() => {
    const describe = (element: Element | null) => {
      if (!element) return null;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return {
        clipPath: style.clipPath,
        display: style.display,
        visibility: style.visibility,
        pointerEvents: style.pointerEvents,
        width: rect.width,
        height: rect.height,
      };
    };
    return {
      ready: document.querySelector(".stream-home")?.getAttribute("data-room-ready") === "true",
      intro: describe(document.querySelector(".stream-intro")),
      layout: describe(document.querySelector(".stream-layout")),
      more: describe(document.querySelector(".stream-more")),
      bodyOverflow: getComputedStyle(document.body).overflow,
    };
  });

  expect(state.ready).toBe(true);
  for (const [name, region] of [
    ["intro", state.intro],
    ["layout", state.layout],
  ] as const) {
    expect(region, `${name} missing`).not.toBeNull();
    if (!region) continue;
    const clipped = /inset\([^)]*50%/.test(region.clipPath);
    const notRendered = region.display === "none" || region.visibility === "hidden";
    expect(
      clipped || notRendered,
      `${name} must be clipped or not rendered while the room is ready`,
    ).toBe(true);
    if (clipped) {
      expect(region.width, `${name} must not occupy visual width`).toBeLessThanOrEqual(2);
      expect(region.height, `${name} must not occupy visual height`).toBeLessThanOrEqual(2);
    }
    expect(region.pointerEvents, `${name} must not be clickable`).toBe("none");
  }
  if (state.more) expect(state.more.pointerEvents).toBe("none");
  expect(["hidden", "clip"]).toContain(state.bodyOverflow);
}

async function selectItem(page: Page, id: string): Promise<void> {
  const host = page.locator("[data-spatial-room]");
  await host.focus();
  for (let attempt = 0; attempt < 64; attempt += 1) {
    if ((await host.getAttribute("data-room-selected")) === id) return;
    await page.keyboard.press("f");
    await page.waitForTimeout(20);
  }
  await expect(host).toHaveAttribute("data-room-selected", id);
}

async function selectFirstBook(page: Page): Promise<string> {
  const host = page.locator("[data-spatial-room]");
  await host.focus();
  await page.keyboard.press("f");
  const id = await host.getAttribute("data-room-selected");
  expect(id, "F did not select a room book").toBeTruthy();
  return id ?? "";
}

async function collectPhases(page: Page, until: string, timeout = 20_000): Promise<string[]> {
  const phases: string[] = [];
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const phase = await readPhase(page);
    if (phase && phases[phases.length - 1] !== phase) phases.push(phase);
    if (phase === until) return phases;
    await page.waitForTimeout(40);
  }
  throw new Error(`timed out waiting for ${until}; saw ${phases.join(" → ") || "nothing"}`);
}

async function takeSelectedBook(page: Page): Promise<string[]> {
  await page.keyboard.press("Enter");
  return collectPhases(page, "reading");
}

async function closeBookViaHud(page: Page): Promise<string[]> {
  await page.locator('[data-room-action="close"]').click();
  return collectPhases(page, "shelf");
}

async function readCamera(page: Page): Promise<number[] | null> {
  const raw = await readRoomAttribute(page, "data-room-camera");
  if (raw === null || raw.trim() === "") return null;
  const values = raw.split(",").map(Number);
  return values.every(Number.isFinite) ? values : null;
}

function angleDistance(a: number, b: number): number {
  const delta = Math.abs(a - b) % (Math.PI * 2);
  return Math.min(delta, Math.PI * 2 - delta);
}

function cameraChanged(before: number[] | null, after: number[] | null): boolean {
  if (!before || !after) return false;
  const position = Math.hypot(
    (before[0] ?? 0) - (after[0] ?? 0),
    (before[1] ?? 0) - (after[1] ?? 0),
    (before[2] ?? 0) - (after[2] ?? 0),
  );
  return (
    position > 0.05 ||
    angleDistance(before[3] ?? 0, after[3] ?? 0) > 0.03 ||
    Math.abs((before[4] ?? 0) - (after[4] ?? 0)) > 0.03
  );
}

function expectCameraClose(
  actual: number[] | null,
  expected: number[] | null,
  tolerance = 0.08,
): void {
  expect(actual, "missing data-room-camera after returning").not.toBeNull();
  expect(expected, "missing data-room-camera before taking").not.toBeNull();
  if (!actual || !expected) return;
  for (let index = 0; index < 3; index += 1) {
    expect(
      Math.abs((actual[index] ?? 0) - (expected[index] ?? 0)),
      `camera axis ${index} was not restored`,
    ).toBeLessThanOrEqual(tolerance);
  }
  expect(angleDistance(actual[3] ?? 0, expected[3] ?? 0)).toBeLessThanOrEqual(0.05);
  expect(Math.abs((actual[4] ?? 0) - (expected[4] ?? 0))).toBeLessThanOrEqual(0.05);
}

async function waitForCameraSettled(page: Page, timeout = 6_000): Promise<void> {
  const deadline = Date.now() + timeout;
  let last = await readCamera(page);
  while (Date.now() < deadline) {
    await page.waitForTimeout(120);
    const current = await readCamera(page);
    if (last && current && !cameraChanged(last, current)) return;
    last = current;
  }
}

async function canvasBox(
  page: Page,
): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.locator("[data-spatial-room] canvas").boundingBox();
  expect(box, "room canvas has no box").not.toBeNull();
  if (!box) throw new Error("room canvas has no box");
  return box;
}

async function selectedBookPoint(page: Page): Promise<{ x: number; y: number }> {
  const selected = await page.locator("[data-spatial-room]").getAttribute("data-room-selected");
  const hit = parseHit(await readRoomAttribute(page, "data-room-selected-hit"));
  if (
    selected &&
    hit.id === selected &&
    hit.x !== undefined &&
    hit.y !== undefined &&
    hit.width !== undefined &&
    hit.height !== undefined &&
    hit.width > 0 &&
    hit.height > 0
  ) {
    return { x: hit.x + hit.width / 2, y: hit.y + hit.height / 2 };
  }
  const box = await canvasBox(page);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function clickBook(page: Page): Promise<void> {
  const point = await selectedBookPoint(page);
  await page.mouse.click(point.x, point.y);
  await expect.poll(() => readPhase(page), { timeout: 20_000 }).not.toBe("shelf");
}

async function tapBook(page: Page): Promise<void> {
  const point = await selectedBookPoint(page);
  await page.touchscreen.tap(point.x, point.y);
  await expect.poll(() => readPhase(page), { timeout: 20_000 }).not.toBe("shelf");
}

async function waitForPageChange(
  page: Page,
  previous: number | null,
  timeout = 3_000,
): Promise<boolean> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const current = await readNumberAttribute(page, "data-room-page");
    if (current !== null && current !== previous) return true;
    await page.waitForTimeout(60);
  }
  return false;
}

async function waitForBookContent(page: Page, minimumPages = 2): Promise<void> {
  await expect
    .poll(() => readNumberAttribute(page, "data-room-page-count"), { timeout: 20_000 })
    .toBeGreaterThanOrEqual(minimumPages);
  await expect
    .poll(
      async () => parseBlockTypes(await readRoomAttribute(page, "data-room-page-blocks")).length,
      { timeout: 10_000 },
    )
    .toBeGreaterThan(0);
}

async function expectReadingWithinViewport(page: Page): Promise<void> {
  const bounds = JSON.parse(
    (await readRoomAttribute(page, "data-room-reading-bounds")) ?? "null",
  ) as { x?: number; y?: number; width?: number; height?: number } | null;
  const viewport = page.viewportSize();
  expect(bounds).not.toBeNull();
  expect(viewport).not.toBeNull();
  if (!bounds || !viewport) return;
  expect(bounds.y).toBeGreaterThanOrEqual(40);
  expect((bounds.y ?? 0) + (bounds.height ?? 0)).toBeLessThanOrEqual(viewport.height - 64);
}

async function collectPageBlockTypes(page: Page, maxPages = 6): Promise<Set<string>> {
  const types = new Set<string>();
  const seen = new Set<number>();
  for (let index = 0; index < maxPages; index += 1) {
    const cursor = await readNumberAttribute(page, "data-room-page");
    if (cursor === null || seen.has(cursor)) break;
    seen.add(cursor);
    for (const type of parseBlockTypes(await readRoomAttribute(page, "data-room-page-blocks"))) {
      types.add(type);
    }
    if (index === maxPages - 1) break;
    await page.locator('[data-room-action="next"]').click();
    if (!(await waitForPageChange(page, cursor))) break;
  }
  return types;
}

async function firstShelfBook(page: Page): Promise<RoomItemInfo> {
  const entries = await loadCatalogShelf(page);
  const annual = entries.find((entry) => entry.kind === "annual-volume") ?? entries[0];
  expect(annual, "shelf annual article volume not found").toBeTruthy();
  if (!annual) throw new Error("shelf annual article volume not found");
  return { id: annual.id, kind: "article", date: annual.date };
}

async function canvasImage(page: Page): Promise<Buffer> {
  return page.locator("[data-spatial-room] canvas").screenshot({ animations: "disabled" });
}

async function changedPixels(before: Buffer, after: Buffer): Promise<number> {
  const a = await sharp(before).raw().toBuffer({ resolveWithObject: true });
  const b = await sharp(after).raw().toBuffer({ resolveWithObject: true });
  expect(a.info.width).toBe(b.info.width);
  expect(a.info.height).toBe(b.info.height);
  let changed = 0;
  for (let index = 0; index < a.data.length; index += 4) {
    if (
      Math.abs(a.data[index] - b.data[index]) +
        Math.abs(a.data[index + 1] - b.data[index + 1]) +
        Math.abs(a.data[index + 2] - b.data[index + 2]) >
      24
    ) {
      changed += 1;
    }
  }
  return changed / (a.info.width * a.info.height);
}

async function saveCanvas(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const image = await canvasImage(page);
  await testInfo.attach(name, { body: image, contentType: "image/png" });
  const stats = await sharp(image).stats();
  expect(
    stats.channels.slice(0, 3).some((channel) => channel.stdev > 2),
    `${name} canvas is blank`,
  ).toBe(true);
}

async function saveReceipt(page: Page, name: string): Promise<void> {
  await mkdir(SCREENSHOT_DIR, { recursive: true });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, name),
    animations: "disabled",
  });
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.label} real spatial room`, () => {
    test.use({
      viewport: { width: viewport.width, height: viewport.height },
      ...(viewport.touch ? { hasTouch: true } : {}),
    });

    test("starts the same interactive bookshelf without a width or pointer gate", async ({
      page,
    }, testInfo) => {
      test.setTimeout(90_000);
      const requests = collectRequests(page);
      await waitForRoom(page);

      const host = page.locator("[data-spatial-room]");
      const canvas = host.locator("canvas");
      await expect
        .poll(() => readRoomAttribute(page, "data-room-environment"), { timeout: 30_000 })
        .toMatch(/^(procedural-coastal-atmo-v203|procedural)$/);
      const state = await host.evaluate((node) => {
        const canvas = node.querySelector("canvas");
        return {
          items: Number(node.getAttribute("data-room-items") ?? 0),
          surfaces: Number(node.getAttribute("data-room-surfaces") ?? 0),
          interactive: node.getAttribute("data-room-interactive"),
          ready: node.getAttribute("data-room-canvas-ready"),
          pointerEvents: canvas ? getComputedStyle(canvas).pointerEvents : "none",
          renderer: node.getAttribute("data-room-renderer") ?? "",
          quality: node.getAttribute("data-room-quality") ?? "",
          antialias: node.getAttribute("data-room-antialias") ?? "",
          environment: node.getAttribute("data-room-environment") ?? "",
          width: canvas?.width ?? 0,
          height: canvas?.height ?? 0,
        };
      });
      await testInfo.attach(`${viewport.label}-room-state.json`, {
        body: JSON.stringify(state, null, 2),
        contentType: "application/json",
      });

      const items = await roomItems(page);
      const shelfEntries = await loadCatalogShelf(page);
      await waitForShelfDiagnostics(page, shelfEntries.length);
      const shelfOrder = parseShelfOrder(await readRoomAttribute(page, "data-room-shelf-order"));
      const shelfCount = await readNumberAttribute(page, "data-room-shelf-count");

      expect(state.ready).toBe("true");
      expect(state.interactive).toBe("true");
      expect(state.items, "world content items were not created").toBeGreaterThan(0);
      expect(state.surfaces, "no independently textured Mesh3D content surfaces").toBeGreaterThan(
        0,
      );
      expect(state.pointerEvents).toBe("auto");
      expect(state.width).toBeGreaterThan(0);
      expect(state.height).toBeGreaterThan(0);
      expect(state.renderer).toBe("webgpu");
      expect(state.quality).toBe("cinema");
      expect(state.antialias).toBe("msaa");
      expect(await readPhase(page)).toBe("shelf");
      expect(items.length, "SSG fallback shelf must still expose recent books").toBeGreaterThan(1);
      expect(shelfEntries.length, "catalog visible range must expose shelf books").toBeGreaterThan(
        1,
      );
      expect(
        shelfCount,
        "data-room-shelf-count must count the catalog visible range, not the DOM subset",
      ).toBe(shelfEntries.length);
      expect(
        shelfOrder,
        "data-room-shelf-order must list the catalog visible range, not the DOM subset",
      ).toHaveLength(shelfEntries.length);
      expect(new Set(shelfOrder)).toEqual(new Set(shelfEntries.map((entry) => entry.id)));
      await expectShelfHud(page);
      await expectStaticContentHidden(page);
      await expect(canvas).toBeVisible();
      await expect(host).toHaveAttribute("tabindex", "0");
      expect(requests.some((path) => ENGINE_CHUNK.test(path))).toBe(true);
      await saveCanvas(page, testInfo, `${viewport.label}-room.png`);

      const overflow = await page.evaluate(() => ({
        client: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      }));
      expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1);
    });
  });
}

test.describe("bookshelf order and taking lifecycle", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("orders the catalog visible range newest-first with stable same-day ties", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await waitForRoom(page);
    // 书架全量来自构建期目录；DOM 只保留首屏语义回退子集。
    const entries = await loadCatalogShelf(page);
    await waitForShelfDiagnostics(page, entries.length);
    expect(entries.length).toBeGreaterThan(1);
    expect(
      entries.every((entry) => entry.id.length > 0),
      "every book needs a canonical id",
    ).toBe(true);
    expect(new Set(entries.map((entry) => entry.id)).size, "book ids must be unique").toBe(
      entries.length,
    );
    expect(
      entries.every((entry) => parseShelfDate(entry.date) !== null),
      "catalog shelf books need parseable dates",
    ).toBe(true);

    const expected = expectedShelfOrder(entries);
    const rawOrder = await readRoomAttribute(page, "data-room-shelf-order");
    expect(rawOrder, "data-room-shelf-order is missing").toBeTruthy();
    const serialized = parseShelfOrder(rawOrder);
    expect(serialized, "shelf order must be newest-first with stable same-day ties").toEqual(
      expected,
    );

    const shelfCount = await readNumberAttribute(page, "data-room-shelf-count");
    expect(shelfCount, "data-room-shelf-count must match the catalog visible range").toBe(
      entries.length,
    );
    expect(new Set(serialized)).toEqual(new Set(entries.map((entry) => entry.id)));

    const dateById = new Map(entries.map((entry) => [entry.id, parseShelfDate(entry.date)]));
    for (let index = 1; index < serialized.length; index += 1) {
      const previous = dateById.get(serialized[index - 1]);
      const current = dateById.get(serialized[index]);
      expect(previous, `missing date for ${serialized[index - 1]}`).not.toBeNull();
      expect(current, `missing date for ${serialized[index]}`).not.toBeNull();
      if (
        previous === null ||
        previous === undefined ||
        current === null ||
        current === undefined
      ) {
        continue;
      }
      expect(current, "shelf dates must not increase from new to old").toBeLessThanOrEqual(
        previous,
      );
    }
  });

  test("takes a book through taking/opening/reading and returns through closing/returning", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await waitForRoom(page);
    const bookId = await selectFirstBook(page);

    const opening = await takeSelectedBook(page);
    expect(opening, "taking phase was skipped").toContain("taking");
    expect(opening, "opening phase was skipped").toContain("opening");
    expect(opening[opening.length - 1]).toBe("reading");
    expect(await readPhase(page)).toBe("reading");
    await expectReadingHud(page, bookId);
    await waitForBookContent(page, 1);

    const closing = await closeBookViaHud(page);
    expect(closing, "closing phase was skipped").toContain("closing");
    expect(closing, "returning phase was skipped").toContain("returning");
    expect(closing[closing.length - 1]).toBe("shelf");
    expect(await readPhase(page)).toBe("shelf");
    await expectShelfHud(page);
  });

  test("focuses the camera for reading and restores it after the book returns", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await waitForRoom(page);
    const bookId = await selectFirstBook(page);
    const before = await readCamera(page);
    expect(before, "data-room-camera is missing before taking").not.toBeNull();

    await takeSelectedBook(page);
    await expectReadingHud(page, bookId);
    await waitForBookContent(page, 1);
    const reading = await readCamera(page);
    expect(cameraChanged(before, reading), "reading camera did not focus the open book").toBe(true);

    const bounds = parseRect(await readRoomAttribute(page, "data-room-reading-bounds"));
    expect(bounds, "data-room-reading-bounds is missing while reading").not.toBeNull();
    if (bounds) {
      expect(bounds.width, "reading bounds width must be positive").toBeGreaterThan(0);
      expect(bounds.height, "reading bounds height must be positive").toBeGreaterThan(0);
    }

    await closeBookViaHud(page);
    const after = await readCamera(page);
    expectCameraClose(after, before);
  });

  test("a real pointer hit on the focused book takes it down", async ({ page }) => {
    test.setTimeout(120_000);
    await waitForRoom(page);
    const bookId = await selectFirstBook(page);
    await clickBook(page);
    await expect.poll(() => readPhase(page), { timeout: 20_000 }).toBe("reading");

    const host = page.locator("[data-spatial-room]");
    const selected = await host.getAttribute("data-room-selected");
    expect(selected, "pointer take did not leave a selected book").toBeTruthy();
    expect(selected, "pointer hit must keep the camera-focused book").toBe(bookId);
    if (selected) {
      await expectReadingHud(page, selected);
      await waitForBookContent(page, 1);
      const hit = parseHit(await readRoomAttribute(page, "data-room-selected-hit"));
      if (hit.id) {
        expect(hit.id, "data-room-selected-hit must match the opened book").toBe(selected);
      }
    }

    await closeBookViaHud(page);
    await expectShelfHud(page);
  });

  test("Escape returns the HUD to shelf state without stale reading controls", async ({ page }) => {
    test.setTimeout(120_000);
    await waitForRoom(page);
    const bookId = await selectFirstBook(page);
    await takeSelectedBook(page);
    await expectReadingHud(page, bookId);
    await waitForBookContent(page, 1);

    await page.keyboard.press("Escape");
    await expect.poll(() => readPhase(page), { timeout: 20_000 }).toBe("shelf");
    await expectShelfHud(page);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    expect(await readPhase(page)).toBe("shelf");
    await expectShelfHud(page);
    expect(await page.locator("[data-spatial-room]").getAttribute("data-room-interactive")).toBe(
      "true",
    );
  });
});

test.describe("first-person camera movement", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("keyboard movement and pointer drag move the first-person camera", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    await waitForRoom(page);
    const host = page.locator("[data-spatial-room]");
    const canvas = host.locator("canvas");
    await host.focus();
    const before = await canvasImage(page);
    await page.keyboard.press("w");
    await page.waitForTimeout(150);
    const moved = await canvasImage(page);
    expect(
      await changedPixels(before, moved),
      "first-person movement did not change world projection",
    ).toBeGreaterThan(0.001);
    await testInfo.attach("first-person-move.png", { body: moved, contentType: "image/png" });

    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 20, { steps: 4 });
    await page.mouse.up();
    const turned = await canvasImage(page);
    expect(
      await changedPixels(moved, turned),
      "drag-to-look did not change the camera view",
    ).toBeGreaterThan(0.001);
  });

  test("single FPS mode keeps pointer-lock look and reports an explicit fallback", async ({
    page,
  }) => {
    await waitForRoom(page);
    const host = page.locator("[data-spatial-room]");
    const status = page.locator("[data-room-fps-status]");
    await page.locator("[data-room-guide] > summary").click();
    expect(await host.getAttribute("data-room-interaction")).toBe("free");
    await expect(page.locator("[data-room-mode]")).toHaveCount(0);
    await expect(page.locator('[data-room-action="mode-free"]')).toHaveCount(0);
    await expect(page.locator('[data-room-action="mode-immersive"]')).toHaveCount(0);
    await expect(status).toBeVisible();
    await expect(status).toContainText("点击地板自动寻路");
    await page.locator('[data-room-action="fps"]').click();
    await expect
      .poll(async () => {
        if ((await host.getAttribute("data-room-fps")) === "true") return "locked";
        if ((await host.getAttribute("data-room-fps-error")) === "true") return "error";
        return "pending";
      })
      .not.toBe("pending");
    if ((await host.getAttribute("data-room-fps")) === "true") {
      await expect(page.locator('[data-room-action="fps"]')).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.keyboard.press("Escape");
      await expect(host).toHaveAttribute("data-room-fps", "false");
    } else {
      await expect(status).toContainText("不允许锁定鼠标");
      await expect(page.locator('[data-room-action="fps"]')).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    }
    await host.focus();
    await page.keyboard.press("v");
    await expect(host).toHaveAttribute("data-room-interaction", "free");
  });

  test("clicking the floor auto-walks along an A* path to the target", async ({ page }) => {
    test.setTimeout(90_000);
    await waitForRoom(page);
    const host = page.locator("[data-spatial-room]");
    const box = await host.locator("canvas").boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    const before = await readCamera(page);
    expect(before).not.toBeNull();
    await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.72);
    await expect
      .poll(() => host.getAttribute("data-room-walk"), { timeout: 5_000 })
      .toBe("walking");
    const rawPath = await host.getAttribute("data-room-walk-path");
    expect(rawPath, "A* path should be published for diagnostics").toBeTruthy();
    const path = JSON.parse(rawPath ?? "[]") as Array<{ x: number; z: number }>;
    expect(path.length).toBeGreaterThanOrEqual(2);
    await expect.poll(() => host.getAttribute("data-room-walk"), { timeout: 20_000 }).toBe("idle");
    const after = await readCamera(page);
    expect(after).not.toBeNull();
    expect(cameraChanged(before, after), "auto-walk did not move the camera").toBe(true);
    if (after) {
      const target = path[path.length - 1]!;
      expect(after[0]).toBeCloseTo(target.x, 1);
      expect(after[2]).toBeCloseTo(target.z, 1);
    }
  });

  test("manual WASD input cancels floor auto-walk", async ({ page }) => {
    await waitForRoom(page);
    const host = page.locator("[data-spatial-room]");
    const box = await host.locator("canvas").boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.click(box.x + box.width * 0.55, box.y + box.height * 0.72);
    await expect
      .poll(() => host.getAttribute("data-room-walk"), { timeout: 5_000 })
      .toBe("walking");
    await host.focus();
    await page.keyboard.press("w");
    await expect.poll(() => host.getAttribute("data-room-walk"), { timeout: 3_000 }).toBe("idle");
  });
});

test.describe("scene computer search", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("projects the screen, searches an event, opens its chapter and returns to the computer", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await waitForRoom(page);
    const response = await page.request.get("/reader/catalog.json");
    expect(response.ok()).toBe(true);
    const catalog = (await response.json()) as {
      issues: Array<{
        id: string;
        members: Array<{ id: string; title: string; date: string }>;
      }>;
    };
    const issue = catalog.issues[0];
    const chapter = issue?.members.at(-1);
    expect(issue).toBeTruthy();
    expect(chapter).toBeTruthy();
    if (!issue || !chapter) return;

    await page.route("**/api/search", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          results: [
            {
              href: chapter.id.replace(/^\/pages/, ""),
              title: chapter.title,
              date: Date.parse(`${chapter.date}T00:00:00Z`),
              excerpt: "事件搜索结果",
              appName: "事件",
            },
          ],
        }),
      }),
    );

    await page.locator("[data-room-index] > summary").click();
    await page.locator('[data-room-action="computer"]').click();
    const screen = page.locator(".study-computer-screen");
    await expect(screen).toBeVisible();
    const input = screen.locator("input[type=search]");
    await expect(input).toBeFocused();
    const projected = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>(".study-computer-screen");
      const host = document.querySelector<HTMLElement>("[data-spatial-room]");
      const quad = JSON.parse(host?.getAttribute("data-room-computer-quad") ?? "null") as {
        corners?: Array<{ x: number; y: number }>;
      } | null;
      return {
        transform: panel?.style.transform ?? "",
        quad,
        width: innerWidth,
        height: innerHeight,
      };
    });
    expect(projected.transform).toMatch(/^matrix3d\(/);
    expect(projected.quad?.corners).toHaveLength(4);
    for (const corner of projected.quad?.corners ?? []) {
      expect(corner.x).toBeGreaterThanOrEqual(0);
      expect(corner.x).toBeLessThanOrEqual(projected.width);
      expect(corner.y).toBeGreaterThanOrEqual(0);
      expect(corner.y).toBeLessThanOrEqual(projected.height);
    }

    await input.fill(chapter.title);
    await screen.getByRole("button", { name: "检索", exact: true }).click();
    const result = screen.locator("ol button").first();
    await expect(result).toContainText(chapter.title);
    await result.click();
    await expect.poll(() => readPhase(page), { timeout: 30_000 }).toBe("reading");
    await expect(page.locator("[data-spatial-room]")).toHaveAttribute(
      "data-room-open-book",
      issue.id,
    );
    await expect
      .poll(() => readNumberAttribute(page, "data-room-page"), { timeout: 30_000 })
      .toBeGreaterThan(0);
    await expect(page.locator("[data-room-original]")).toHaveAttribute("href", chapter.id);

    await closeBookViaHud(page);
    await expect(screen).toBeVisible();
    await expect(input).toBeFocused();
    await expect(result).toBeVisible();
  });
});

test.describe("touch camera movement", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("touch drag turns the camera in free observation mode", async ({ page }) => {
    test.setTimeout(90_000);
    await waitForRoom(page);
    const canvas = page.locator("[data-spatial-room] canvas");
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    const before = await canvasImage(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y, id: 1 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x + 64, y: y + 16, id: 1 }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const after = await canvasImage(page);
    expect(
      await changedPixels(before, after),
      "touch drag did not turn the first-person camera",
    ).toBeGreaterThan(0.001);
    await cdp.detach();
  });
});

test.describe("structured book pages", () => {
  test.use({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });

  test("renders heading, code, image and table blocks from a fixed article fixture", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await waitForRoom(page);
    const article = await firstShelfBook(page);
    const matcher = (url: URL) => url.pathname === article.id;
    await page.route(matcher, (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: STRUCTURED_BOOK_FIXTURE,
      }),
    );

    await selectItem(page, article.id);
    await takeSelectedBook(page);
    await expectReadingHud(page, article.id);
    await waitForBookContent(page, 2);
    const nativeCanvas = await page.evaluate(
      () =>
        typeof (CanvasRenderingContext2D.prototype as unknown as { drawElementImage?: unknown })
          .drawElementImage === "function",
    );
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-backend"), { timeout: 15_000 })
      .toBe(nativeCanvas ? "native-html-canvas" : "html-foreignobject");
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-interaction"), { timeout: 15_000 })
      .toBe(nativeCanvas ? "native-html-canvas" : "dom-fallback");
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-overlay"), { timeout: 15_000 })
      .toBe("active");

    const blockTypes = await collectPageBlockTypes(page, 24);
    for (const expected of ["heading", "paragraph", "code", "image", "table"]) {
      expect(
        blockTypes.has(expected),
        `structured pages missing ${expected}; saw ${[...blockTypes].join(", ")}`,
      ).toBe(true);
    }

    await saveCanvas(page, testInfo, "structured-fixture-reading.png");
    await closeBookViaHud(page);
    await expectShelfHud(page);
    await page.unroute(matcher);
  });

  test("live HTML pages keep links, text selection, pointer flip and HUD flip working", async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    await waitForRoom(page);
    const article = await firstShelfBook(page);
    const matcher = (url: URL) => url.pathname === article.id;
    await page.route(matcher, (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: INTERACTION_BOOK_FIXTURE,
      }),
    );
    await selectItem(page, article.id);
    await takeSelectedBook(page);
    await expectReadingHud(page, article.id);
    await waitForBookContent(page, 3);

    const nativeCanvas = await page.evaluate(
      () =>
        typeof (CanvasRenderingContext2D.prototype as unknown as { drawElementImage?: unknown })
          .drawElementImage === "function",
    );
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-interaction"), { timeout: 15_000 })
      .toBe(nativeCanvas ? "native-html-canvas" : "dom-fallback");
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-backend"), { timeout: 15_000 })
      .toBe(nativeCanvas ? "native-html-canvas" : "html-foreignobject");
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-overlay"), { timeout: 15_000 })
      .toBe("active");
    await waitForCameraSettled(page);

    const fontPx = await readNumberAttribute(page, "data-room-reading-font-px");
    expect(fontPx, "desktop reading font size should be reported").not.toBeNull();
    if (fontPx !== null) {
      expect(fontPx, "desktop body text should be dense but readable").toBeGreaterThanOrEqual(14);
      expect(fontPx, "desktop body text should not be poster-sized").toBeLessThanOrEqual(17);
    }

    const linkPoint = await page.evaluate(() => {
      const overlays = [
        ...document.querySelectorAll<HTMLElement>("[data-room-page-layer] > [data-room-page-side]"),
      ];
      for (const overlay of overlays) {
        const anchor = overlay.querySelector<HTMLAnchorElement>("a.book-link");
        if (!anchor) continue;
        const rect = anchor.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        const x = rect.x + rect.width / 2;
        const y = rect.y + rect.height / 2;
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
        const hit = document.elementFromPoint(x, y);
        return {
          x,
          y,
          href: anchor.href,
          hit: Boolean(hit && hit.closest("a") === anchor),
        };
      }
      return null;
    });
    expect(linkPoint, "a visible book link must exist in the live page").not.toBeNull();
    expect(linkPoint?.href).toBe("https://example.com/demo");
    expect(linkPoint?.hit, "link hit-testing must reach the live anchor").toBe(true);
    if (linkPoint) {
      const popupPromise = page.context().waitForEvent("page", { timeout: 10_000 });
      await page.mouse.click(linkPoint.x, linkPoint.y);
      const popup = await popupPromise;
      await expect.poll(() => popup.url(), { timeout: 10_000 }).toBe("https://example.com/demo");
      await popup.close();
    }

    const drag = await page.evaluate(() => {
      const overlay = document.querySelector<HTMLElement>(
        '[data-room-page-layer] > [data-room-page-side="left"]',
      );
      const paragraph = overlay?.querySelector<HTMLElement>("p.text-item:not(.is-list)");
      if (!paragraph) return null;
      const rect = paragraph.getBoundingClientRect();
      return {
        x1: rect.x + rect.width * 0.05,
        y1: rect.y + rect.height * 0.25,
        x2: rect.x + rect.width * 0.9,
        y2: rect.y + rect.height * 0.65,
      };
    });
    expect(drag, "paragraph for text selection not found").not.toBeNull();
    if (drag) {
      await page.mouse.move(drag.x1, drag.y1);
      await page.mouse.down();
      await page.mouse.move(drag.x2, drag.y2, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(150);
      const selection = await page.evaluate(() => window.getSelection()?.toString() ?? "");
      expect(selection.length, "dragging on page text must select real text").toBeGreaterThan(4);
      expect(
        await readNumberAttribute(page, "data-room-page"),
        "selection must not turn the page",
      ).toBe(0);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, "html-live-selection.png") });
    }

    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    const rightPoint = await page.evaluate(() => {
      const overlay = document.querySelector<HTMLElement>(
        '[data-room-page-layer] > [data-room-page-side="right"]',
      );
      const rect = overlay?.getBoundingClientRect();
      return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height * 0.78 } : null;
    });
    expect(rightPoint).not.toBeNull();
    if (rightPoint) {
      await page.mouse.click(rightPoint.x, rightPoint.y);
      await expect
        .poll(() => readNumberAttribute(page, "data-room-page"), { timeout: 10_000 })
        .toBe(2);
      await expect
        .poll(() => readRoomAttribute(page, "data-room-page-overlay"), { timeout: 10_000 })
        .toBe("active");
    }

    await page.locator('[data-room-action="next"]').click();
    await expect
      .poll(() => readNumberAttribute(page, "data-room-page"), { timeout: 10_000 })
      .toBe(4);
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-overlay"), { timeout: 10_000 })
      .toBe("active");
    await testInfo.attach("html-live-reading.png", {
      body: await canvasImage(page),
      contentType: "image/png",
    });

    await closeBookViaHud(page);
    await expectShelfHud(page);
    await page.unroute(matcher);
  });

  test("opens a real homepage article without leaving / and paginates real pages", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await waitForRoom(page);
    const article = await firstShelfBook(page);
    await selectItem(page, article.id);
    await takeSelectedBook(page);
    await expectReadingHud(page, article.id);
    await waitForBookContent(page, 3);

    expect(new URL(page.url()).pathname, "opening a book must not navigate away from /").toBe("/");
    const blocks = parseBlockTypes(await readRoomAttribute(page, "data-room-page-blocks"));
    expect(blocks.length, "real article page blocks must not be empty").toBeGreaterThan(0);

    await saveCanvas(page, testInfo, "real-article-reading.png");
    const before = await readNumberAttribute(page, "data-room-page");
    await page.locator('[data-room-action="next"]').click();
    expect(await waitForPageChange(page, before), "real article page did not turn").toBe(true);
    await saveCanvas(page, testInfo, "real-article-page-2.png");

    await closeBookViaHud(page);
    await expectShelfHud(page);
  });
});

test.describe("touch and reading layout", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("tap takes a focused book and the reading bar flips a single page", async ({ page }) => {
    test.setTimeout(120_000);
    await waitForRoom(page);
    const article = await firstShelfBook(page);
    await selectItem(page, article.id);
    await tapBook(page);
    await expect.poll(() => readPhase(page), { timeout: 20_000 }).toBe("reading");

    const selected = await page.locator("[data-spatial-room]").getAttribute("data-room-selected");
    expect(selected, "touch take did not leave a selected book").toBeTruthy();
    expect(selected, "touch tap must keep the camera-focused book").toBe(article.id);
    if (selected) await expectReadingHud(page, selected);
    expect(await readRoomAttribute(page, "data-room-book-layout")).toBe("single");
    expect(
      await readNumberAttribute(page, "data-room-reading-font-px"),
      "portrait body text should remain at least 17 CSS pixels on screen",
    ).toBeGreaterThanOrEqual(17);
    await waitForBookContent(page, 3);

    const before = await readNumberAttribute(page, "data-room-page");
    await page.locator('[data-room-action="next"]').tap();
    expect(await waitForPageChange(page, before), "touch page turn did not advance").toBe(true);
    const after = await readNumberAttribute(page, "data-room-page");
    expect(Math.abs((after ?? 0) - (before ?? 0)), "portrait must advance one page").toBe(1);

    await page.locator('[data-room-action="close"]').tap();
    await expect.poll(() => readPhase(page), { timeout: 20_000 }).toBe("shelf");
    await expectShelfHud(page);
  });

  test("portrait page focus change animates the camera instead of jumping", async ({ page }) => {
    test.setTimeout(120_000);
    await waitForRoom(page);
    const article = await firstShelfBook(page);
    await selectItem(page, article.id);
    await takeSelectedBook(page);
    await expectReadingHud(page, article.id);
    await waitForBookContent(page, 2);
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-overlay"), { timeout: 15_000 })
      .toBe("active");
    await page.waitForTimeout(600);
    const before = await readCamera(page);
    expect(before).not.toBeNull();
    await page.evaluate(() => {
      const host = document.querySelector<HTMLElement>("[data-spatial-room]");
      const state = window as unknown as {
        __roomCameraSamples?: string[];
        __roomSampleStop?: () => void;
      };
      state.__roomCameraSamples = [];
      const started = performance.now();
      let stopped = false;
      state.__roomSampleStop = () => {
        stopped = true;
      };
      const sample = () => {
        if (stopped) return;
        const camera = host?.dataset.roomCamera;
        if (camera && state.__roomCameraSamples?.at(-1) !== camera) {
          state.__roomCameraSamples?.push(camera);
        }
        if (performance.now() - started < 900) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await page.locator('[data-room-action="next"]').tap();
    await expect
      .poll(() => readNumberAttribute(page, "data-room-page"), { timeout: 10_000 })
      .toBe(1);
    await page.waitForTimeout(800);
    const samples = await page.evaluate(() => {
      const state = window as unknown as {
        __roomCameraSamples?: string[];
        __roomSampleStop?: () => void;
      };
      state.__roomSampleStop?.();
      return state.__roomCameraSamples ?? [];
    });
    const after = await readCamera(page);
    expect(after).not.toBeNull();
    expect(
      samples.length,
      "portrait page focus switch should interpolate through intermediate camera poses",
    ).toBeGreaterThanOrEqual(3);
    if (before && after && samples.length > 0) {
      expect(samples[0]).not.toBe(samples[samples.length - 1] ?? "");
      expect(cameraChanged(before, after)).toBe(true);
    }
  });

  test("landscape spreads two pages and portrait switches to one page", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await waitForRoom(page);
    const article = await firstShelfBook(page);

    await selectItem(page, article.id);
    await takeSelectedBook(page);
    await expectReadingHud(page, article.id);
    await waitForBookContent(page, 4);
    expect(await readRoomAttribute(page, "data-room-book-layout")).toBe("spread");
    await expectReadingWithinViewport(page);
    const spreadStart = await readNumberAttribute(page, "data-room-page");
    await page.locator('[data-room-action="next"]').click();
    expect(await waitForPageChange(page, spreadStart)).toBe(true);
    const spreadNext = await readNumberAttribute(page, "data-room-page");
    expect(
      Math.abs((spreadNext ?? 0) - (spreadStart ?? 0)),
      "landscape must advance two pages",
    ).toBe(2);
    await closeBookViaHud(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator("[data-spatial-room]")).toHaveAttribute(
      "data-room-interactive",
      "true",
    );
    await expectShelfHud(page);
    await selectItem(page, article.id);
    await takeSelectedBook(page);
    await expectReadingHud(page, article.id);
    await waitForBookContent(page, 2);
    expect(await readRoomAttribute(page, "data-room-book-layout")).toBe("single");
    await expectReadingWithinViewport(page);
    const singleStart = await readNumberAttribute(page, "data-room-page");
    await page.locator('[data-room-action="next"]').click();
    expect(await waitForPageChange(page, singleStart)).toBe(true);
    const singleNext = await readNumberAttribute(page, "data-room-page");
    expect(Math.abs((singleNext ?? 0) - (singleStart ?? 0)), "portrait must advance one page").toBe(
      1,
    );
    await closeBookViaHud(page);
  });
});

test.describe("semantic fallback and lifecycle", () => {
  test("no-JS keeps the complete static event and article paths", async ({ browser }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const requests = collectRequests(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".stream-feed .event-entry").first()).toBeVisible();
    await expect(page.locator(".article-shelf .shelf-entry").first()).toBeVisible();
    await expect(page.locator('.stream-intro-links a[href="/events"]')).toBeVisible();
    await expect(page.locator('.stream-intro-links a[href="/articles"]')).toBeVisible();
    expect(requests).toEqual([]);
    await context.close();
  });

  test("reduced motion retains the semantic static path", async ({ browser }) => {
    const context = await browser.newContext({
      reducedMotion: "reduce",
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    const requests = collectRequests(page);
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator(".stream-feed .event-entry").first()).toBeVisible();
    const engineChunks = await page.evaluate(async (paths) => {
      const loaded: string[] = [];
      for (const path of new Set(paths)) {
        if (!/\/reader\/chunk-[^/]+\.js$/.test(path)) continue;
        const text = await (await fetch(path)).text();
        if (text.includes("webgpu-iffth-shore")) loaded.push(path);
      }
      return loaded;
    }, requests);
    expect(engineChunks, "reduced motion 不应加载书房引擎 chunk").toEqual([]);
    await context.close();
  });

  test("intro index links do not stop the enhanced room", async ({ page }) => {
    await waitForRoom(page);
    await page.locator('.stream-intro-links a[href="/events"]').focus();
    await page.waitForTimeout(300);
    await expect(page.locator(".stream-home")).toHaveAttribute("data-room-state", "ready");
    await expect(page.locator("[data-spatial-room]")).toHaveAttribute(
      "data-room-interactive",
      "true",
    );
    await expect(page.locator("[data-spatial-room] canvas")).toHaveCount(1);
    expect(await readPhase(page)).toBe("shelf");
  });

  test("semantic reading stays inert until the user explicitly exits the room", async ({
    page,
  }) => {
    await waitForRoom(page);
    await expect
      .poll(() => page.locator(".stream-layout").evaluate((node) => (node as HTMLElement).inert))
      .toBe(true);
    await page.locator("[data-room-guide] > summary").click();
    await page.locator('[data-room-action="static"]').click();
    await expect(page.locator(".stream-home")).toHaveAttribute("data-room-state", "static");
    await expect(page.locator("[data-spatial-room] canvas")).toHaveCount(0);
    await expect(page.locator(".stream-feed .event-entry").first()).toBeVisible();
    await expect(page.locator("[data-room-page-layer]")).toHaveCount(0);
    expect(
      await page.locator(".stream-layout").evaluate((node) => (node as HTMLElement).inert),
    ).toBe(false);
    expect(
      await page.evaluate(() => Boolean(document.activeElement?.closest(".stream-intro-links"))),
      "static exit should move focus to the visible site index",
    ).toBe(true);

    const enter = page.locator("[data-room-enter]");
    await expect(enter).toBeVisible();
    await expect(enter).toHaveText("进入 3D 海景书房");
    await enter.click();
    await expect(page.locator(".stream-home")).toHaveAttribute("data-room-state", "ready", {
      timeout: 45_000,
    });
    await expect(page.locator("[data-spatial-room]")).toHaveAttribute(
      "data-room-canvas-ready",
      "true",
    );
    await expect(enter).toBeHidden();
    expect(await readPhase(page)).toBe("shelf");
  });

  test("homepage opens one fused Ultra Water coast-study WebGPU world directly", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const requests = collectRequests(page);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const host = page.locator("[data-spatial-room]");
    await expect(host).toHaveAttribute("data-room-canvas-ready", "true", {
      timeout: 45_000,
    });
    await expect(page.locator(".stream-home")).toHaveAttribute("data-room-state", "ready");
    await expect(page.locator(".stream-home")).toHaveAttribute("data-room-ready", "true");
    await expect(host).toHaveAttribute("data-room-interactive", "true");
    // 单一世界：没有海岸覆盖层、iframe 或独立切换入口。
    await expect(page.locator("[data-coast-overlay]")).toHaveCount(0);
    await expect(page.locator("[data-spatial-room] iframe")).toHaveCount(0);
    await expect(page.locator("[data-spatial-room] canvas")).toHaveCount(1);
    await expect(page.locator('[data-room-action="coast"]')).toHaveCount(0);
    await expect(host).toHaveAttribute("data-room-ocean", "webgpu-iffth-shore");
    await expect(host).toHaveAttribute(
      "data-room-coast",
      /^terrain:\d+,rocks:\d+,palms:\d+,bushes:\d+,trees:\d+,fish:\d+$/,
    );
    await expect(host).toHaveAttribute("data-room-decor", /fused-coast-study/);
    await expect(host).toHaveAttribute("data-room-decor", /ultra-water-terrain/);
    await expect(host).toHaveAttribute("data-room-decor", /iffth-ocean/);
    await expect(host).toHaveAttribute("data-room-decor", /villa-nova/);
    await expect(host).toHaveAttribute("data-room-environment", "procedural-coastal-atmo-v203");
    await expect(host).toHaveAttribute("data-room-coast-cull", /^\d+\/\d+:\d+\/\d+$/);
    // Villa Nova 采用 meshlet CLOD 分包：core 首屏加载，annex 延迟加载。
    await expect(host).toHaveAttribute("data-room-villa", /^(core|core\+annex)$/);
    await expect
      .poll(() => host.getAttribute("data-room-villa"), { timeout: 15_000 })
      .toBe("core+annex");
    expect(requests.some((path) => ENGINE_CHUNK.test(path))).toBe(true);
    expect(requests.some((path) => path.includes("ultra-water"))).toBe(false);
    await expectShelfHud(page);
  });

  test("background loading keeps 2D readable; progress card, mini-game and dark theme cleanup after ready", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.route("**/reader/catalog.json", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 650));
      await route.continue();
    });
    await page.route(/\/reader3d\/(models|textures)\//, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      await route.continue();
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const loader = page.locator("[data-room-loader]");
    await expect(loader).toBeVisible({ timeout: 15_000 });
    // 后台加载期间：2D 事件流可见可读，语义内容未 inert（不阻塞浏览）。
    await expect(page.locator(".stream-feed .event-entry").first()).toBeVisible();
    await expect
      .poll(() => page.locator(".stream-layout").evaluate((node) => (node as HTMLElement).inert))
      .toBe(false);
    await expect(loader.locator('[role="progressbar"]')).toBeVisible();
    const initial = Number(await loader.getAttribute("data-room-loading-progress"));
    expect(initial).toBeGreaterThanOrEqual(0);
    expect(initial).toBeLessThan(100);
    await expect(loader).toHaveAttribute("data-room-loading-label", /\S+/);
    // 亮色下进度卡为浅色底（主题变量），暗色下切为深色底（适配 dark class）。
    const lightCard = await loader.locator(".rl-card").evaluate((node) => {
      const bg = getComputedStyle(node).backgroundColor.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
      return (bg[0]! + bg[1]! + bg[2]!) / 3;
    });
    await page.emulateMedia({ colorScheme: "dark" });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expect
      .poll(() =>
        loader.locator(".rl-card").evaluate((node) => {
          const bg = getComputedStyle(node).backgroundColor.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
          return (bg[0]! + bg[1]! + bg[2]!) / 3;
        }),
      )
      .toBeLessThan(lightCard);
    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate(() => document.documentElement.classList.remove("dark"));
    // 展开小游戏并验证独立 chunk（只在展开时按需加载）。
    await loader.locator("[data-rl-more] summary").click();
    const gameCanvas = loader.locator("canvas");
    await expect(gameCanvas).toBeVisible({ timeout: 10_000 });
    expect(await gameCanvas.getAttribute("aria-label")).toContain("贝壳");
    const box = await gameCanvas.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.8);
      await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.8, { steps: 6 });
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowRight");
    }
    await expect
      .poll(async () => Number(await loader.getAttribute("data-room-loading-progress")), {
        timeout: 15_000,
      })
      .toBeGreaterThan(initial);
    const gameChunk = await page.evaluate(async () => {
      const urls = performance
        .getEntriesByType("resource")
        .map((entry) => entry.name)
        .filter((name) => /\/reader\/chunk-[A-Za-z0-9_-]+\.js$/.test(name));
      for (const url of [...new Set(urls)]) {
        const response = await fetch(url);
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength > 10 * 1024) continue;
        const text = new TextDecoder().decode(buffer);
        if (text.includes("加载等待小游戏")) {
          return { url, bytes: buffer.byteLength };
        }
      }
      return null;
    });
    expect(gameChunk, "等待小游戏应作为独立 chunk 加载").not.toBeNull();
    expect(gameChunk!.bytes, "小游戏 chunk 原始体积不得超过 10KB").toBeLessThanOrEqual(10 * 1024);
    await expect(page.locator("[data-spatial-room]")).toHaveAttribute(
      "data-room-canvas-ready",
      "true",
      { timeout: 60_000 },
    );
    await expect(loader).toHaveCount(0);
    await expect(page.locator(".stream-home")).toHaveAttribute("data-room-state", "ready");
    await expect(page.locator("[data-spatial-room]")).toHaveAttribute(
      "data-room-coast",
      /trees:\d+/,
    );
    expect(pageErrors).toEqual([]);
  });

  test("user scrolling 2D during background load is not interrupted by auto-enter", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.route("**/reader/catalog.json", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 650));
      await route.continue();
    });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("[data-room-loader]")).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => window.scrollTo(0, 500));
    await page.evaluate(() => {
      document
        .querySelector(".stream-home")
        ?.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true }));
    });
    await expect
      .poll(() => page.locator(".stream-home").getAttribute("data-room-preloaded"), {
        timeout: 60_000,
      })
      .toBe("true");
    await expect(page.locator(".stream-home")).toHaveAttribute("data-room-state", "static");
    await expect(page.locator("[data-room-enter]")).toBeVisible();
    await expect(page.locator(".stream-layout")).not.toHaveAttribute("inert", "true");
    expect(await page.evaluate(() => window.scrollY)).toBe(500);
    // 预加载已就绪：点击进入 3D 应瞬时切换（不再等待引擎初始化）。
    const t0 = Date.now();
    await page.locator("[data-room-enter]").click();
    await expect(page.locator(".stream-home")).toHaveAttribute("data-room-ready", "true", {
      timeout: 8_000,
    });
    expect(Date.now() - t0).toBeLessThan(5_000);
    await expect(page.locator("[data-spatial-room]")).toHaveAttribute(
      "data-room-canvas-ready",
      "true",
    );
  });

  test("missing WebGPU goes straight to 2D without a WebGL fallback", async ({ page }) => {
    const requests = collectRequests(page);
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "gpu", {
        get: () => undefined,
        configurable: true,
      });
    });
    await page.goto("/", { waitUntil: "networkidle" });
    const home = page.locator(".stream-home");
    await expect(home).toHaveAttribute("data-room-state", "fallback");
    await expect(page.locator("[data-spatial-room] canvas")).toHaveCount(0);
    await expect(page.locator(".stream-feed .event-entry").first()).toBeVisible();
    await expect(page.locator("[data-room-page-layer]")).toHaveCount(0);
    await expect(page.locator("[data-room-enter]")).toBeHidden();
    // 入口拆分出静态闭包 chunk（mountRoom），不能仅凭 chunk 文件名判引擎；
    // 以 chunk 内容是否含引擎标志 `webgpu-iffth-shore` 为准。
    const engineChunks = () =>
      page.evaluate(async (paths) => {
        const loaded: string[] = [];
        for (const path of new Set(paths)) {
          if (!/\/reader\/chunk-[^/]+\.js$/.test(path)) continue;
          const response = await fetch(path);
          const text = await response.text();
          if (text.includes("webgpu-iffth-shore")) loaded.push(path);
        }
        return loaded;
      }, requests);
    expect(await engineChunks(), "WebGPU 缺失时不应加载书房引擎 chunk").toEqual([]);
    await page.waitForTimeout(500);
    expect(await engineChunks(), "WebGPU 缺失时不应加载书房引擎 chunk").toEqual([]);
  });

  test("WebGPU adapter rejection stays in 2D mode", async ({ page }) => {
    const requests = collectRequests(page);
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "gpu", {
        get: () => ({ requestAdapter: async () => null }),
        configurable: true,
      });
    });
    await page.goto("/", { waitUntil: "networkidle" });
    const home = page.locator(".stream-home");
    await expect(home).toHaveAttribute("data-room-state", "fallback");
    await expect(page.locator("[data-spatial-room] canvas")).toHaveCount(0);
    await expect(page.locator(".stream-feed .event-entry").first()).toBeVisible();
    await expect(page.locator("[data-room-enter]")).toBeHidden();
    const engineChunks = await page.evaluate(async (paths) => {
      const loaded: string[] = [];
      for (const path of new Set(paths)) {
        if (!/\/reader\/chunk-[^/]+\.js$/.test(path)) continue;
        const text = await (await fetch(path)).text();
        if (text.includes("webgpu-iffth-shore")) loaded.push(path);
      }
      return loaded;
    }, requests);
    expect(engineChunks, "adapter 拒绝时不应加载书房引擎 chunk").toEqual([]);
  });

  test("article ?view=3d stays in 2D when WebGPU is missing", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, "gpu", {
        get: () => undefined,
        configurable: true,
      });
    });
    await page.goto("/pages/article/articles/0060.ai-lifeform?view=3d", {
      waitUntil: "networkidle",
    });
    await expect(page.locator("[data-room-overlay]")).toHaveCount(0);
    await expect(page.locator("[data-article-page] .read-body")).toBeVisible();
    await expect(page).toHaveURL(/\/pages\/article\/articles\/0060\.ai-lifeform$/);
  });

  test("catalog 404 falls back to the static homepage without retrying", async ({ page }) => {
    let catalogRequests = 0;
    const requests = collectRequests(page);
    await page.route(
      (url) => url.pathname === CATALOG_PATH,
      (route) => {
        catalogRequests += 1;
        return route.fulfill({
          status: 404,
          contentType: "application/json; charset=utf-8",
          body: "{}",
        });
      },
    );
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const home = page.locator(".stream-home");
    await expect(home).toHaveAttribute("data-room-state", "fallback", { timeout: 20_000 });
    await expect(page.locator("[data-spatial-room] canvas")).toHaveCount(0);
    await expect(page.locator(".stream-feed .event-entry").first()).toBeVisible();
    await expect(page.locator("[data-room-page-layer]")).toHaveCount(0);
    expect(
      await page.locator(".stream-layout").evaluate((node) => (node as HTMLElement).inert),
      "静态回退必须恢复可交互的语义内容",
    ).toBe(false);
    const engineChunks = () =>
      page.evaluate(async (paths) => {
        const loaded: string[] = [];
        for (const path of new Set(paths)) {
          if (!/\/reader\/chunk-[^/]+\.js$/.test(path)) continue;
          const text = await (await fetch(path)).text();
          if (text.includes("webgpu-iffth-shore")) loaded.push(path);
        }
        return loaded;
      }, requests);
    expect(catalogRequests, "目录 404 后不应重试").toBe(1);
    // 加载屏/小游戏可作为独立小 chunk 先出现，但书房引擎 chunk 绝不能开始下载。
    expect(await engineChunks(), "目录 404 后不应加载书房引擎 chunk").toEqual([]);
    await page.waitForTimeout(500);
    expect(catalogRequests, "目录 404 后不应被重新拉取").toBe(1);
    expect(await engineChunks(), "目录 404 后不应加载书房引擎 chunk").toEqual([]);
  });

  test("context loss destroys the canvas and restores static content", async ({ page }) => {
    await waitForRoom(page);
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>("[data-spatial-room] canvas");
      canvas?.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    });
    const home = page.locator(".stream-home");
    await expect(home).toHaveAttribute("data-room-state", "fallback", { timeout: 20_000 });
    await expect(page.locator("[data-spatial-room] canvas")).toHaveCount(0);
    await expect(page.locator(".stream-feed .event-entry").first()).toBeVisible();
    await expect(page.locator("[data-room-page-layer]")).toHaveCount(0);
  });

  test("DPR changes rebuild spine labels at book scale", async ({ page }) => {
    await waitForRoom(page);
    await selectFirstBook(page);
    const host = page.locator("[data-spatial-room]");
    const before = JSON.parse((await host.getAttribute("data-room-selected-hit")) ?? "null") as {
      id?: string;
      width?: number;
      height?: number;
      labelWidth?: number;
      labelHeight?: number;
    } | null;
    expect(before?.id).toBeTruthy();
    expect(before?.labelWidth).toBeGreaterThan(0);
    expect(before?.labelHeight).toBeGreaterThan(0);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1.5,
      mobile: false,
    });
    await expect
      .poll(async () => {
        const hit = JSON.parse((await host.getAttribute("data-room-selected-hit")) ?? "null") as
          | typeof before
          | null;
        return hit?.labelWidth ?? 0;
      })
      .toBeGreaterThan(0);
    const after = JSON.parse((await host.getAttribute("data-room-selected-hit")) ?? "null") as
      | typeof before
      | null;
    expect(after?.id).toBe(before?.id);
    expect(after?.labelWidth).toBeLessThan(120);
    // Isometric side projection is taller than wide; keep its visible bounds to <18% of
    // the 900px viewport rather than imposing the old 120px portrait-like ceiling.
    expect(after?.labelHeight).toBeLessThan(162);
    await cdp.detach();
  });

  test("resize through narrow and wide viewports preserves the same room canvas", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await waitForRoom(page);
    const canvas = page.locator("[data-spatial-room] canvas");
    await canvas.evaluate((node) => ((node as HTMLCanvasElement).dataset.identity = "stable"));
    for (const size of [
      { width: 900, height: 900 },
      { width: 390, height: 844 },
      { width: 744, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(size);
      await expect(canvas).toHaveCount(1);
      await expect(page.locator("[data-spatial-room]")).toHaveAttribute(
        "data-room-interactive",
        "true",
      );
      await expect
        .poll(() => canvas.evaluate((node) => Math.round(node.getBoundingClientRect().width)))
        .toBeGreaterThan(size.width - 2);
      expect(await canvas.getAttribute("data-identity")).toBe("stable");
      await expectShelfHud(page);
    }
  });
});

test.describe("magazine, annual books, leisure and deep links", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("4开 magazine uses 3 columns and scrolling moves the camera to the next column top", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await waitForRoom(page);
    const entries = await loadCatalogShelf(page);
    const issue = entries.find((entry) => entry.kind === "event-volume");
    expect(issue, "monthly event magazine missing from catalog").toBeTruthy();
    if (!issue) return;
    await selectItem(page, issue.id);
    await takeSelectedBook(page);
    await expectReadingHud(page, issue.id);
    await waitForBookContent(page, 2);
    await expect
      .poll(() => readRoomAttribute(page, "data-room-book-format"), { timeout: 15_000 })
      .toBe("magazine");
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-overlay"), { timeout: 15_000 })
      .toBe("active");
    expect(await readRoomAttribute(page, "data-room-book-layout")).toBe("single");
    const fontPx = await readNumberAttribute(page, "data-room-reading-font-px");
    expect(fontPx ?? 0).toBeGreaterThanOrEqual(16.5);
    const pageBefore = (await readNumberAttribute(page, "data-room-page")) ?? 0;
    expect(await readNumberAttribute(page, "data-room-magazine-column")).toBe(1);
    const topScroll = await page.evaluate(() =>
      Number(
        document.querySelector("[data-spatial-room]")?.getAttribute("data-room-magazine-scroll") ??
          0,
      ),
    );
    expect(topScroll, "column top should leave a distant-view band above the sheet").toBeLessThan(
      0,
    );
    const cameraBefore = await readCamera(page);
    const box = await page.locator("[data-spatial-room] canvas").first().boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    // Two large wheel increments scroll to the bottom band (sheet bottom above the HUD)
    // and continue into the top of column 2 (distant-view band above the sheet).
    await page.mouse.wheel(0, 1400);
    await page.waitForTimeout(120);
    await page.mouse.wheel(0, 1400);
    await expect
      .poll(() => readNumberAttribute(page, "data-room-magazine-column"), { timeout: 6_000 })
      .toBe(2);
    const scrollAt2 = await page.evaluate(() =>
      Number(
        document.querySelector("[data-spatial-room]")?.getAttribute("data-room-magazine-scroll") ??
          0,
      ),
    );
    expect(scrollAt2, "column 2 should start at the top with exterior band").toBeLessThan(0);
    expect(await readNumberAttribute(page, "data-room-page")).toBe(pageBefore);
    const cameraAfter = await readCamera(page);
    expect(cameraBefore && cameraAfter && cameraChanged(cameraBefore, cameraAfter)).toBe(true);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "magazine-column-2.png") });
    await page.mouse.wheel(0, 1400);
    await page.waitForTimeout(120);
    await page.mouse.wheel(0, 1400);
    await expect
      .poll(() => readNumberAttribute(page, "data-room-magazine-column"), { timeout: 6_000 })
      .toBe(3);
    await page.locator('[data-room-action="next"]').click();
    await expect
      .poll(() => readNumberAttribute(page, "data-room-page"), { timeout: 12_000 })
      .toBe(pageBefore + 1);
    await expect
      .poll(() => readNumberAttribute(page, "data-room-magazine-column"), { timeout: 6_000 })
      .toBe(1);
    await page.locator('[data-room-action="close"]').click();
    await expect.poll(() => readPhase(page), { timeout: 20_000 }).toBe("shelf");
  });

  test("inline-start/end clicks flip books and reverse page turns animate", async ({ page }) => {
    test.setTimeout(150_000);
    await waitForRoom(page);
    const article = await firstShelfBook(page);
    await selectItem(page, article.id);
    await takeSelectedBook(page);
    await expectReadingHud(page, article.id);
    await waitForBookContent(page, 3);
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-overlay"), { timeout: 15_000 })
      .toBe("active");
    await page.waitForTimeout(500);
    const right = page.locator('[data-room-page-side="right"]').first();
    const rightBox = await right.boundingBox();
    expect(rightBox).not.toBeNull();
    if (!rightBox) return;
    const startPage = (await readNumberAttribute(page, "data-room-page")) ?? 0;
    await page.mouse.click(rightBox.x + rightBox.width * 0.55, rightBox.y + rightBox.height * 0.82);
    await expect
      .poll(() => readNumberAttribute(page, "data-room-page"), { timeout: 12_000 })
      .toBe(startPage + 2);
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-turn"), { timeout: 8_000 })
      .toBe("idle");
    await page.mouse.click(rightBox.x + rightBox.width * 0.55, rightBox.y + rightBox.height * 0.82);
    await expect
      .poll(() => readNumberAttribute(page, "data-room-page"), { timeout: 12_000 })
      .toBe(startPage + 4);
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-turn"), { timeout: 8_000 })
      .toBe("idle");
    const left = page.locator('[data-room-page-side="left"]').first();
    const leftBox = await left.boundingBox();
    expect(leftBox).not.toBeNull();
    if (!leftBox) return;
    await page.mouse.click(leftBox.x + leftBox.width * 0.55, leftBox.y + leftBox.height * 0.82);
    await expect
      .poll(() => readNumberAttribute(page, "data-room-page"), { timeout: 12_000 })
      .toBe(startPage + 2);
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-turn"), { timeout: 8_000 })
      .toBe("turning");
    await expect
      .poll(() => readRoomAttribute(page, "data-room-page-turn"), { timeout: 10_000 })
      .toBe("idle");
    await page.locator('[data-room-action="close"]').click();
    await expect.poll(() => readPhase(page), { timeout: 20_000 }).toBe("shelf");
  });

  test("seabirds, fused coast, fishing while reading and wind chime collisions", async ({
    page,
  }) => {
    test.setTimeout(200_000);
    await waitForRoom(page);
    expect(await readNumberAttribute(page, "data-room-birds")).toBeGreaterThan(10);
    const coast = await readRoomAttribute(page, "data-room-coast");
    expect(coast).toMatch(/terrain:\d+,rocks:\d+,palms:\d+,bushes:\d+,trees:\d+,fish:\d+/);
    const decor = await readRoomAttribute(page, "data-room-decor");
    expect(decor).toContain("fused-coast-study");
    expect(decor).toContain("ultra-water-terrain");
    expect(decor).toContain("basalt-sea-stacks");
    expect(decor).toContain("palms");
    expect(decor).toContain("reef-fish");
    expect(decor).toContain("cloud-forest");
    expect(decor).toContain("seabirds");
    expect(decor).toContain("fishing-gear");
    expect(decor).toContain("wind-chimes");
    const guide = page.locator("[data-room-guide]");
    await guide.locator("summary").click();
    await page.locator('[data-room-guide] [data-room-action="chime-nudge"]').click();
    await expect
      .poll(async () => (await readNumberAttribute(page, "data-room-chime-hits")) ?? 0, {
        timeout: 8_000,
      })
      .toBeGreaterThan(0);
    await page.locator('[data-room-quick-controls] [data-room-action="chime-audio"]').click();
    expect(await readRoomAttribute(page, "data-room-chime-audio")).toBe("off");
    await page.locator('[data-room-quick-controls] [data-room-action="chime-audio"]').click();
    expect(await readRoomAttribute(page, "data-room-chime-audio")).toBe("on");
    await guide.locator("summary").click();
    await page.locator('[data-room-quick-controls] [data-room-action="fishing"]').first().click();
    await expect
      .poll(() => readRoomAttribute(page, "data-room-fishing-state"), { timeout: 6_000 })
      .toMatch(/^(casting|waiting)$/);
    await expect
      .poll(() => readRoomAttribute(page, "data-room-fishing-state"), { timeout: 6_000 })
      .toBe("waiting");
    const article = await firstShelfBook(page);
    await selectItem(page, article.id);
    await takeSelectedBook(page);
    await expectReadingHud(page, article.id);
    await waitForBookContent(page, 2);
    expect(await readPhase(page)).toBe("reading");
    await expect
      .poll(() => readRoomAttribute(page, "data-room-fishing-state"), { timeout: 13_000 })
      .toBe("bite");
    await page.locator('[data-room-reading-controls] [data-room-action="fishing"]').click();
    await expect
      .poll(async () => (await readNumberAttribute(page, "data-room-fishing-catches")) ?? 0, {
        timeout: 6_000,
      })
      .toBeGreaterThanOrEqual(1);
    expect(await readPhase(page)).toBe("reading");
    expect(await readRoomAttribute(page, "data-room-fishing-catch")).toContain("cm");
    await expect
      .poll(() => readRoomAttribute(page, "data-room-fishing-state"), { timeout: 6_000 })
      .toBe("waiting");
    await page.locator('[data-room-reading-controls] [data-room-action="fishing"]').click();
    await expect
      .poll(() => readRoomAttribute(page, "data-room-fishing-state"), { timeout: 5_000 })
      .toBe("idle");
    expect(await readPhase(page)).toBe("reading");
  });

  test("clicking the 3D laptop opens gaubee OS with writing, search and browser apps", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await waitForRoom(page);
    await expect
      .poll(() => readRoomAttribute(page, "data-room-laptop-hit"), { timeout: 8_000 })
      .not.toBe("");
    const hit = JSON.parse((await readRoomAttribute(page, "data-room-laptop-hit")) || "null") as {
      x: number;
      y: number;
    } | null;
    expect(hit, "default view should expose a clickable laptop").not.toBeNull();
    if (!hit) return;
    await page.mouse.click(hit.x, hit.y);
    const screen = page.locator(".study-computer-screen");
    await expect(screen).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(() => readRoomAttribute(page, "data-room-computer"), { timeout: 10_000 })
      .toBe("active");
    await expect(screen.locator("[data-os-desktop]")).toBeVisible();
    // Writing app: create a draft with keyboard, preview Markdown, and persist on close.
    await screen.locator('[data-os-dock] [data-os-open="writer"]').click();
    const titleInput = screen.locator("[data-writer-title]");
    await expect(titleInput).toBeVisible();
    await titleInput.click();
    await page.keyboard.type("海风手记");
    const body = screen.locator("[data-writer-body]");
    await body.click();
    await page.keyboard.type("# 第一章\n今天在书房里写作。");
    await expect(screen.locator("[data-writer-count]")).toContainText("字");
    await expect(screen.locator("[data-writer-status]")).toContainText("已保存");
    await screen.locator("[data-writer-preview]").click();
    await expect(screen.locator("[data-writer-preview-body]")).toContainText("第一章");
    await screen.locator("[data-writer-preview]").click();
    // Browser app points at x.gaubee.com in a real new tab.
    await screen.locator('[data-os-dock] [data-os-open="browser"]').click();
    const xLink = screen.locator("[data-open-x]");
    await expect(xLink).toBeVisible();
    await expect(xLink).toHaveAttribute("href", "https://x.gaubee.com/");
    await expect(xLink).toHaveAttribute("target", "_blank");
    // Library app from the dock focuses the search input.
    await screen.locator('[data-os-dock] [data-os-open="library"]').click();
    await expect(screen.locator("input[type=search]")).toBeFocused();
    // Leave computer and reopen from the laptop: draft survives.
    await screen.getByRole("button", { name: "离开电脑" }).click();
    await expect(screen).toBeHidden({ timeout: 10_000 });
    await expect
      .poll(() => readRoomAttribute(page, "data-room-computer"), { timeout: 10_000 })
      .toBe("idle");
    await expect
      .poll(() => readRoomAttribute(page, "data-room-laptop-hit"), { timeout: 8_000 })
      .not.toBe("");
    const hitAgain = JSON.parse(
      (await readRoomAttribute(page, "data-room-laptop-hit")) || "null",
    ) as { x: number; y: number } | null;
    if (!hitAgain) return;
    await page.mouse.click(hitAgain.x, hitAgain.y);
    await expect(screen).toBeVisible({ timeout: 10_000 });
    await expect(screen.locator("[data-os-desktop]")).toBeVisible();
    await screen.locator('[data-os-dock] [data-os-open="writer"]').click();
    await expect(screen.locator("[data-writer-title]")).toHaveValue("海风手记");
    await expect(screen.locator("[data-writer-body]")).toHaveValue(/# 第一章/);
    await screen.getByRole("button", { name: "离开电脑" }).click();
    await expect(screen).toBeHidden({ timeout: 10_000 });
  });

  test("legacy /coast/ entry redirects into the fused homepage world", async ({ page }) => {
    const direct = await page.request.get("/coast/");
    expect(direct.ok()).toBe(true);
    const html = await direct.text();
    expect(html).toContain("融合");
    expect(html).not.toContain("iframe");
    await page.goto("/coast/", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator("[data-spatial-room]")).toHaveAttribute(
      "data-room-canvas-ready",
      "true",
      { timeout: 45_000 },
    );
    await expect(page.locator("[data-coast-overlay]")).toHaveCount(0);
  });

  test("2D article button, ?view=3d deep links, sharing and exit restore the 2D page", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const articlePath = "/pages/article/articles/0060.ai-lifeform";
    await page.goto(articlePath, { waitUntil: "networkidle" });
    // 后台预加载等待文章首屏可读：预加载完成后 overlay 仍隐藏、2D 正文可读可滚动（未 inert）。
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document.querySelector("[data-room-overlay]")?.getAttribute("data-room-preloaded") ===
              "true",
          ),
        { timeout: 45_000 },
      )
      .toBe(true);
    expect(
      await page.evaluate(() => document.querySelector<HTMLElement>(".paper-root")?.inert === true),
      "预加载完成后 2D 文章应保持可交互",
    ).toBe(false);
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
    await expect(page.locator("[data-article-page] .read-body")).toBeVisible();
    const enter = page.locator("[data-room-enter-3d]").first();
    await expect(enter).toBeVisible();
    await expect(enter).toHaveAttribute("href", "?view=3d");
    await enter.click();
    await expect(page.locator("[data-room-overlay]")).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document
                .querySelector("[data-room-overlay] [data-spatial-room]")
                ?.getAttribute("data-room-book-phase") ?? "",
          ),
        { timeout: 35_000 },
      )
      .toBe("reading");
    expect(new URL(page.url()).search).toContain("view=3d");
    expect(
      await page.evaluate(
        () =>
          document
            .querySelector("[data-room-overlay] [data-spatial-room]")
            ?.getAttribute("data-room-open-book") ?? "",
      ),
    ).toBe("/articles/year/2025");
    expect(
      await page.evaluate(() =>
        Number(
          document
            .querySelector("[data-room-overlay] [data-spatial-room]")
            ?.getAttribute("data-room-page") ?? 0,
        ),
      ),
    ).toBeGreaterThan(0);
    expect(
      await page.evaluate(() => document.querySelector<HTMLElement>(".paper-root")?.inert === true),
    ).toBe(true);
    await page.locator('[data-room-overlay] [data-room-action="share"]').first().click();
    const shareUrl = await page.evaluate(
      () =>
        document
          .querySelector("[data-room-overlay] [data-spatial-room]")
          ?.getAttribute("data-room-share-url") ?? "",
    );
    expect(shareUrl).toContain(`${articlePath}?view=3d`);
    await page.locator('[data-room-overlay] [data-room-action="static"]').first().click();
    await expect(page.locator("[data-room-overlay]")).toHaveCount(0, { timeout: 8_000 });
    expect(new URL(page.url()).search).toBe("");
    expect(
      await page.evaluate(() => document.querySelector<HTMLElement>(".paper-root")?.inert),
    ).toBe(false);

    await page.goto(`${articlePath}?view=3D`, { waitUntil: "networkidle" });
    await expect(page.locator("[data-room-overlay]")).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document
                .querySelector("[data-room-overlay] [data-spatial-room]")
                ?.getAttribute("data-room-book-phase") ?? "",
          ),
        { timeout: 35_000 },
      )
      .toBe("reading");
    expect(new URL(page.url()).search).toBe("?view=3D");

    await page.goto("/events/month/2026-11?view=3d", { waitUntil: "networkidle" });
    await expect(page.locator("[data-room-overlay]")).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document
                .querySelector("[data-room-overlay] [data-spatial-room]")
                ?.getAttribute("data-room-book-format") ?? "",
          ),
        { timeout: 35_000 },
      )
      .toBe("magazine");
    await page.locator('[data-room-overlay] [data-room-action="share"]').first().click();
    const monthShare = await page.evaluate(
      () =>
        document
          .querySelector("[data-room-overlay] [data-spatial-room]")
          ?.getAttribute("data-room-share-url") ?? "",
    );
    expect(monthShare).toMatch(/\/events\/month\/2026-11\?view=3d$/);

    await page.goto("/articles/year/2026?view=3d", { waitUntil: "networkidle" });
    await expect(page.locator("[data-room-overlay]")).toBeVisible({ timeout: 15_000 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document
                .querySelector("[data-room-overlay] [data-spatial-room]")
                ?.getAttribute("data-room-open-book") ?? "",
          ),
        { timeout: 35_000 },
      )
      .toBe("/articles/year/2026");
  });
});

/**
 * 视觉收据是显式 opt-in：默认 E2E 不写仓库文件。
 * 冻结构建后以 `SPATIAL_ROOM_VISUAL=1 pnpm test:e2e -- spatial-room` 运行。
 */
for (const viewport of VIEWPORTS) {
  for (const theme of ["light", "dark"] as const) {
    test.describe(`visual receipt ${viewport.label} ${theme}`, () => {
      test.use({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 2,
        ...(viewport.touch ? { hasTouch: true } : {}),
      });

      test("saves paired shelf and reading screenshots", async ({ page }) => {
        test.skip(
          process.env.SPATIAL_ROOM_VISUAL !== "1",
          "set SPATIAL_ROOM_VISUAL=1 with a frozen build to write screenshots",
        );
        test.setTimeout(150_000);
        await page.addInitScript((mode) => {
          try {
            localStorage.setItem("mode-watcher-mode", mode);
          } catch {
            // 隐私模式禁用 storage 时仍可依赖 emulateMedia。
          }
        }, theme);
        await page.emulateMedia({ colorScheme: theme });

        await waitForRoom(page);
        await expect
          .poll(() => readRoomAttribute(page, "data-room-environment"), { timeout: 30_000 })
          .toMatch(/^(procedural-coastal-atmo-v203|procedural)$/);
        console.info(
          `[spatial-room] ${viewport.label} ${theme}: ${await readRoomAttribute(page, "data-room-environment")}`,
        );
        await saveReceipt(page, `${viewport.label}-${theme}-shelf.png`);
        const article = await firstShelfBook(page);
        await selectItem(page, article.id);

        await takeSelectedBook(page);
        await expectReadingHud(page, article.id);
        await waitForBookContent(page, 2);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await page.waitForTimeout(150);
        expect(await readPhase(page), "screenshots must be taken in stable reading phase").toBe(
          "reading",
        );
        await saveReceipt(page, `${viewport.label}-${theme}-reading.png`);
      });
    });
  }
}
