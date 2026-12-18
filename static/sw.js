/**
 * Gaubee Service Worker —— SSG 阅读站加速 + SPA 首屏主题态注入。
 *
 * 范围：
 * 1. 阅读路由 GET：`/`（头版）、`/events`、`/articles` 主索引与 `/pages/**`
 *    （HTML/JS/CSS/字体/图片）→ stale-while-revalidate（先返回缓存，后台更新）。
 *    跳过 `/pages/raw/*` 与所有带 query 的阅读 URL（搜索等查询态）。
 * 2. SPA navigation 请求（Accept: text/html，非阅读路由）：网络优先 + 主题态注入。
 *    在返回的 HTML <head> 末尾注入 <style>--primary-h</style>，杜绝刷新主题闪烁（增强）。
 *
 * 2026-12-08 Milestone A：根路径 `/` 从 SPA 桌面改为静态报纸头版，
 * 因此 `/` 归入阅读路由（走 SSG 缓存），不再被当成 SPA navigation 注入主题样式。
 *
 * 2026-12-14：主索引改为 `/events`、`/articles`（含分页 / 来源），它们与阅读详情
 * 一样必须走 SSG 缓存，绝不能被 isSpaNavigation 当成 SPA 注入主题。读者脚本的
 * `<link rel=prefetch as=document>` 也是同源 GET，按路径自然命中本缓存。
 *
 * 2026-12-19：`/` 头版承载动态 3D 书房，不再是纯静态报纸；若仍走
 * stale-while-revalidate，旧浏览器会一直先收到旧 HTML（缺新入口/新 HUD），
 * 即使源站已发布。因此把 `/` 从 SSG 缓存与预缓存中移除（直接走网络），
 * 并升级缓存版本清掉旧的根页面缓存；`/pages/**` 等静态阅读页仍保留离线加速。
 *
 * 主题持久化：client postMessage({type:"THEME_HUE",hue}) 通知 SW，
 * SW 存入 Cache Storage 特殊 key，fetch 时读取注入。
 * SW 不存在时（dev）走 JS 注入路径，完全向后兼容。
 *
 * 注册：见 src/lib/sw/register.ts，仅在 production + browser 注册（dev 下避免破坏 HMR）。
 */

const CACHE_VERSION = "gaubee-sw-v10";
const CACHE_KEY = `gaubee-cache-${CACHE_VERSION}`;
/**
 * 主题色相持久化的特殊 cache key。
 * 必须是合法 URL 路径（Cache.put 会解析为 Request），用 / 开头避免协议解析错误。
 * 用特殊前缀 __sw__/ 避免与真实路由冲突。
 */
const THEME_CACHE_KEY = "/__sw__/theme-hue";

/**
 * 预缓存的核心 SSG 入口（install 时主动拉取，保证首次离线可用）。
 *
 * 2026-12-14：主入口收敛为 `/`、`/events`、`/articles`；额外保留 `/pages`
 * （旧「全部内容」入口与离线 E2E 兼容）。最多 4 条，不预缓存归档 / 分页 /
 * 详情，避免 install 抢首屏带宽；也不预缓存 `.html` 直链形态（同一产物缓存
 * 两份没有收益，且放大版本升级的失效面）。
 */
const PRECACHE_URLS = ["/events", "/articles", "/pages"];

/**
 * 路由归一：`.html` 直链、`/index`、尾斜线都映射到同一规范路径。
 * shouldSsgCache 与 isSpaNavigation 共享，避免两条判断随新路由漂移。
 */
function normalizeRoute(pathname) {
  let p = pathname.replace(/\/index(?:\.html)?$/, "/").replace(/\.html$/, "");
  if (p.length > 1 && p.charAt(p.length - 1) === "/") p = p.slice(0, -1);
  return p || "/";
}

/** 阅读站路径（非 SPA）：`/`、`/pages/**`、`/events/**`、`/articles/**`。 */
function isReaderRoute(p) {
  return (
    p === "/" ||
    p === "/pages" ||
    p.startsWith("/pages/") ||
    p === "/events" ||
    p.startsWith("/events/") ||
    p === "/articles" ||
    p.startsWith("/articles/")
  );
}

/**
 * 是否应该 SSG 缓存该请求（阅读路由，含主索引与详情）。
 *
 * 2026-12-14：新增 `/events`、`/articles` 主索引（分页 / 来源都是真实静态路径）。
 * 读者 `<link rel=prefetch>` 的文档请求也是 GET，按路径命中；raw 与所有 query
 * 查询态（搜索 ?q= 等）一律不缓存，避免同 URL 不同结果污染离线视图。
 */
function shouldSsgCache(request, url) {
  if (request.method !== "GET") return false;
  const p = normalizeRoute(url.pathname);
  // `/` 头版承载 3D 房间并随发布更新，必须直连网络，不能返回旧 HTML 缓存。
  if (p === "/") return false;
  if (!isReaderRoute(p)) return false;
  if (p === "/pages/raw" || p.startsWith("/pages/raw/")) return false;
  if (url.search) return false;
  return true;
}

/** 是否是 SPA navigation 请求（HTML 文档，排除阅读站与 API / Auth）。 */
function isSpaNavigation(request, url) {
  if (request.method !== "GET") return false;
  const p = normalizeRoute(url.pathname);
  if (isReaderRoute(p)) return false;
  if (p === "/api" || p.startsWith("/api/") || p === "/auth" || p.startsWith("/auth/")) {
    return false;
  }
  // navigation 请求的 Accept 头含 text/html
  const accept = request.headers.get("accept") || "";
  return accept.includes("text/html");
}

// install：预缓存核心入口 + 立即激活
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_KEY);
      await Promise.allSettled(
        PRECACHE_URLS.map(async (url) => {
          try {
            const res = await fetch(url);
            if (res.ok) await cache.put(url, res);
          } catch {
            // 忽略
          }
        }),
      );
      self.skipWaiting();
    })(),
  );
});

// activate：清理旧版本缓存，立即接管
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_KEY).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

// fetch：按请求类型分发
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // 只处理同源请求
  if (url.origin !== self.location.origin) return;

  if (shouldSsgCache(request, url)) {
    event.respondWith(staleWhileRevalidate(request));
  } else if (isSpaNavigation(request, url)) {
    event.respondWith(spaNavigationWithTheme(request));
  }
});

/**
 * SPA navigation：网络优先，拿到 HTML 后注入当前主题色相（双旋钮）。
 * 注入 <style>:root{--primary-h:X;--base-h:Y}</style> 到 </head> 前，首屏即带主题态。
 */
async function spaNavigationWithTheme(request) {
  try {
    const response = await fetch(request);
    if (!response.ok) return response;

    const theme = await readThemeHue();
    if (theme === null) return response; // 无主题态，原样返回

    // 注入主题色 inline style 到 HTML（primary-h + base-h 双旋钮）
    const html = await response.text();
    const rules = [];
    if (typeof theme.hue === "number") rules.push(`--primary-h:${theme.hue}`);
    if (typeof theme.baseHue === "number") rules.push(`--base-h:${theme.baseHue}`);
    if (rules.length === 0) return response;
    const injected = html.replace(
      "</head>",
      `<style id="sw-theme">:root{${rules.join(";")}}</style></head>`,
    );

    return new Response(injected, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } catch {
    // 网络失败：无兜底（SPA 入口无法离线，交给浏览器默认错误页）
    return new Response("网络不可用", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

/**
 * Stale-While-Revalidate（/pages SSG）：
 * 1. 缓存命中 → 立即返回缓存 + 后台拉新更新缓存
 * 2. 缓存未命中 → 拉取网络，成功则缓存
 * 3. 网络失败 → 回退到 `/pages`（任意 /pages 缓存，作离线兜底）
 *
 * 2026-12-08（Milestone B）范围说明：本策略只覆盖阅读路由（`/`、`/pages`、
 * `/pages/**`，排除 raw）。`/_app/immutable`、`/assets`、`/fonts` 等静态资源
 * **刻意不进 SW 缓存**：它们在服务器侧是 immutable 或长 TTL + SWR
 * （见 static-server/src/http_cache.rs），由 HTTP 缓存负责，SW 再存一份只会
 * 重复占空间、且让版本升级时的失效面变大。
 * `/sw.js` 自身与 `/pages/raw/*` 也不在此列（必须每次穿透）。
 */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_KEY);
  const cached = await cache.match(request);

  const fetchAndUpdate = async () => {
    try {
      const response = await fetch(request);
      if (response.ok || response.type === "basic") {
        cache.put(request, response.clone());
      }
      return response;
    } catch {
      return undefined;
    }
  };

  if (cached) {
    fetchAndUpdate();
    return cached;
  }

  const networkResponse = await fetchAndUpdate();
  if (networkResponse) return networkResponse;

  // 离线兜底顺序：同路径缓存（含 range/编码变体）→ /pages → 503
  const fallback = await cache.match("/pages");
  if (fallback) return fallback;

  return new Response("离线且无缓存", {
    status: 503,
    statusText: "Service Unavailable",
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

// ---- 主题色相持久化（Cache Storage）----

/** 读取持久化的主题色相 {hue, baseHue}。SW 重启后从 Cache 恢复。 */
async function readThemeHue() {
  const cache = await caches.open(CACHE_KEY);
  const res = await cache.match(THEME_CACHE_KEY);
  if (!res) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** 持久化主题色相到 Cache Storage。存 {hue, baseHue} 对象。 */
async function writeThemeHue(theme) {
  const cache = await caches.open(CACHE_KEY);
  const res = new Response(JSON.stringify(theme), {
    headers: { "Content-Type": "application/json" },
  });
  await cache.put(THEME_CACHE_KEY, res);
}

// message：接收 client 的主题更新通知 + SKIP_WAITING
self.addEventListener("message", async (event) => {
  const data = event.data;
  if (data === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data?.type === "THEME_HUE") {
    // 持久化主题色 {hue, baseHue} 到 Cache Storage，下次 navigation 时注入。
    const theme = {
      hue: typeof data.hue === "number" ? data.hue : undefined,
      baseHue: typeof data.baseHue === "number" ? data.baseHue : undefined,
    };
    try {
      await writeThemeHue(theme);
      if (event.source) {
        event.source.postMessage({ type: "THEME_HUE_ACK", ...theme });
      }
    } catch (err) {
      console.error("[SW] themeHue 持久化失败:", err);
    }
  }
});
