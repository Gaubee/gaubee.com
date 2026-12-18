import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { createContext, runInContext } from "node:vm";

import { describe, expect, it } from "vitest";

/**
 * static/sw.js 的路由判定纯逻辑测试（纯 Node + vm）。
 *
 * 不启动 Service Worker，只把脚本放进 vm 后取 shouldSsgCache /
 * isSpaNavigation / normalizeRoute 三个纯函数，锁住 2026-12-14 的新阅读主索引：
 * - `/events`、`/articles` 及其分页 / 来源必须走 SSG 缓存，绝不被当 SPA 注入主题；
 * - 读者 `<link rel=prefetch as=document>` 的 GET 请求按同一路径规则命中；
 * - raw / 所有 query 查询态 / app / api / auth 不进入 SSG 缓存；
 * - `/`（动态 3D 房间头版）不进入 SSG 缓存，直接走网络，避免发布后仍收到旧 HTML；
 * - 预缓存入口有界（3 条：/events、/articles、/pages 兼容旧离线 E2E）。
 */
const source = readFileSync(
  fileURLToPath(new URL("../../../static/sw.js", import.meta.url)),
  "utf8",
);

interface FakeRequest {
  method: string;
  headers: { get(name: string): string | null };
}

interface SwTest {
  CACHE_VERSION: string;
  PRECACHE_URLS: string[];
  normalizeRoute(pathname: string): string;
  shouldSsgCache(request: FakeRequest, url: URL): boolean;
  isSpaNavigation(request: FakeRequest, url: URL): boolean;
}

function request(method = "GET", headers: Record<string, string> = {}): FakeRequest {
  const lower = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    method,
    headers: {
      get(name: string) {
        return lower.get(name.toLowerCase()) ?? null;
      },
    },
  };
}

/** 在 vm 中执行 sw.js，再追加导出纯函数与常量；不触发 install/fetch 回调。 */
function loadSw(): SwTest {
  const sandbox: Record<string, unknown> = {
    URL,
    self: { addEventListener() {} },
  };
  const context = createContext(sandbox);
  runInContext(
    `${source}\n;globalThis.__swTest = { CACHE_VERSION, PRECACHE_URLS, normalizeRoute, shouldSsgCache, isSpaNavigation };`,
    context,
    { filename: "sw.js" },
  );
  return (sandbox as { __swTest: SwTest }).__swTest;
}

const base = "https://gaubee.com";
const path = (value: string) => new URL(value, base);

describe("SW 路由归一", () => {
  it("把 .html / /index / 尾斜线映射到同一规范路径", () => {
    const sw = loadSw();
    expect(sw.normalizeRoute("/")).toBe("/");
    expect(sw.normalizeRoute("/events/")).toBe("/events");
    expect(sw.normalizeRoute("/events.html")).toBe("/events");
    expect(sw.normalizeRoute("/events/index.html")).toBe("/events");
    expect(sw.normalizeRoute("/events/index")).toBe("/events");
    expect(sw.normalizeRoute("/index.html")).toBe("/");
    expect(sw.normalizeRoute("/pages/index.html")).toBe("/pages");
    expect(sw.normalizeRoute("/articles/page/2/")).toBe("/articles/page/2");
    expect(sw.normalizeRoute("/pages/article/articles/x.html")).toBe("/pages/article/articles/x");
  });
});

describe("SW shouldSsgCache", () => {
  it("覆盖 /pages/**、/events、/articles 及分页/来源，但不缓存根路径 /", () => {
    const sw = loadSw();
    const get = request();
    const allowed = [
      "/pages",
      "/pages/",
      "/pages/index.html",
      "/pages/archive",
      "/pages/archive.html",
      "/pages/search",
      "/pages/tags/python",
      "/pages/article/articles/x",
      "/pages/article/articles/x.html",
      "/events",
      "/events/",
      "/events.html",
      "/events/index.html",
      "/events/page/2",
      "/events/page/2/",
      "/events/source/x",
      "/events/source/x/page/2",
      "/articles",
      "/articles.html",
      "/articles/page/2/",
    ];
    for (const item of allowed) {
      expect(sw.shouldSsgCache(get, path(item)), item).toBe(true);
    }
    for (const item of ["/", "/index.html", "/index"]) {
      expect(sw.shouldSsgCache(get, path(item)), item).toBe(false);
    }
  });

  it("拒绝 raw、所有 query 查询态、app/api/auth 与非阅读路径", () => {
    const sw = loadSw();
    const get = request();
    const denied = [
      "/",
      "/pages/raw",
      "/pages/raw/",
      "/pages/raw/articles/x.md",
      "/events?page=2",
      "/events/source/x?tag=y",
      "/articles?tag=x",
      "/pages/search?q=hello",
      "/pages/search/?q=hello",
      "/pages/archive?utm=x",
      "/app",
      "/app/github",
      "/api",
      "/api/geo",
      "/auth",
      "/auth/github",
      "/raw/x",
      "/download/x",
      "/events-foo",
    ];
    for (const item of denied) {
      expect(sw.shouldSsgCache(get, path(item)), item).toBe(false);
    }
    expect(sw.shouldSsgCache(request("POST"), path("/events"))).toBe(false);
    expect(sw.shouldSsgCache(request("HEAD"), path("/articles"))).toBe(false);
  });

  it("读者 prefetch document 请求按路径命中缓存", () => {
    const sw = loadSw();
    const prefetch = request("GET", { accept: "text/html", "sec-purpose": "prefetch" });
    for (const item of [
      "/events",
      "/events/page/2",
      "/events/source/x",
      "/articles",
      "/articles/page/2",
      "/pages/article/articles/x",
    ]) {
      expect(sw.shouldSsgCache(prefetch, path(item)), item).toBe(true);
    }
    expect(sw.shouldSsgCache(prefetch, path("/events?page=2"))).toBe(false);
    expect(sw.shouldSsgCache(prefetch, path("/articles?tag=x"))).toBe(false);
  });
});

describe("SW isSpaNavigation", () => {
  it("新主索引与阅读详情绝不当作 SPA navigation", () => {
    const sw = loadSw();
    const html = request("GET", { accept: "text/html,application/xhtml+xml" });
    for (const item of [
      "/",
      "/index.html",
      "/pages",
      "/pages/",
      "/pages/archive",
      "/pages/archive.html",
      "/pages/article/events/x",
      "/events",
      "/events.html",
      "/events/index.html",
      "/events/page/2",
      "/events/source/x",
      "/events/source/x/page/2",
      "/articles",
      "/articles/page/2",
    ]) {
      expect(sw.isSpaNavigation(html, path(item)), item).toBe(false);
    }
  });

  it("工具站仍是 SPA navigation；API/Auth 不注入主题", () => {
    const sw = loadSw();
    const html = request("GET", { accept: "text/html" });
    expect(sw.isSpaNavigation(html, path("/app"))).toBe(true);
    expect(sw.isSpaNavigation(html, path("/app/github"))).toBe(true);
    expect(sw.isSpaNavigation(html, path("/api/geo"))).toBe(false);
    expect(sw.isSpaNavigation(html, path("/auth/github"))).toBe(false);
    expect(sw.isSpaNavigation(request("GET", { accept: "application/json" }), path("/app"))).toBe(
      false,
    );
    expect(sw.isSpaNavigation(request("POST", { accept: "text/html" }), path("/app"))).toBe(false);
  });
});

describe("SW 版本与预缓存入口", () => {
  it("CACHE_VERSION 已升到 v10，预缓存最多 3 条且不含根路径", () => {
    const sw = loadSw();
    expect(sw.CACHE_VERSION).toBe("gaubee-sw-v10");
    expect(sw.PRECACHE_URLS.length).toBeLessThanOrEqual(3);
    expect(sw.PRECACHE_URLS).toEqual(["/events", "/articles", "/pages"]);
  });
});
