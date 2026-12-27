/**
 * app.ts —— auth-server 主应用（worker/src/index.ts 的自托管移植，kzf 2026-10-18 裁决：
 * 登录/上传脱离 Cloudflare，迁国内服务器；头像反代留守 CF，见 auth-server/README.md）。
 *
 * 路由对齐 CF Worker 版（语义逐条照搬，改动力求最小）：
 * 1. GET  /                     —— 健康自检 JSON
 * 2. GET  /auth/github          —— 重定向 GitHub authorize（state cookie 防 CSRF）
 * 3. GET  /auth/github/callback —— code 换 token，URL fragment 回前端
 * 4. POST /upload/image         —— Bearer token 调 GitHub Contents API 上传插图
 * 5. /api/geo、/api/geo/rules   —— geo 规则（文件存储，见 geo-routes.ts；CF 版存 DO）
 * 6. GET  /twimg/*              —— 不再反代（源站不可达 pbs.twimg.com，实测连接层即断），
 *      302 到 twimg.tweb.xin（同 Worker 的 CF 自定义域），让存量页面里残旧的
 *      auth.gaubee.com/twimg 链接继续可用；白名单外保持 404 语义一致。
 *
 * 安全要点与 CF 版一致：token 走 URL fragment 不落服务器日志；state 随机 + Cookie 校验；
 * CORS 仅 APP_ORIGIN（dev 额外放行 localhost 系）；Cookie httpOnly + 10 分钟。
 */
import { Hono } from "hono";
import { setCookie, getCookie, deleteCookie } from "hono/cookie";
import { cors } from "hono/cors";

import type { Env } from "./env";
import { createGeoRoutes } from "./geo-routes";
import type { GeoRulesStore } from "./geo-store";
import {
  GitHubIdentityCache,
  SessionStore,
  type CachedGitHubUser,
  type SessionRecord,
} from "./session-store";
import {
  SessionTokenCodec,
  resolveSessionDbPath,
  resolveSigningSeed,
  sha256Hex,
} from "./session-token";

const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
const GITHUB_USER_URL = "https://api.github.com/user";

/** 旧 whoami GitHub 校验超时（保持原有 15s 语义）。 */
const WHOAMI_GITHUB_TIMEOUT_MS = 15_000;
/** GitHub `/user` 身份缓存：TTL 60s、上限 256 条（按 sha256(token) 索引）。 */
const IDENTITY_CACHE_TTL_MS = 60_000;
const IDENTITY_CACHE_MAX = 256;
/** 会话默认 TTL（天）与回调默认超时（ms）。 */
const DEFAULT_SESSION_TTL_DAYS = 30;
const DEFAULT_CALLBACK_USER_TIMEOUT_MS = 8000;

/** OAuth state cookie（CSRF 防护，10 分钟有效）。 */
const STATE_COOKIE = "gh_oauth_state";

/** twimg 头像反代的 CF 自定义域（kzf 2026-10-18 裁决：头像域名迁 tweb.xin）。 */
export const TWIMG_PROXY_ORIGIN = "https://twimg.tweb.xin";

/** 与 CF Worker /twimg 路由同一份前缀白名单（302 前本地先判，白名单外直接 404 不跳转）。 */
const TWIMG_PREFIXES = ["profile_images/", "media/", "ext_tw_video_thumb/", "card_img/", "emoji/"];

/** 是否为生产环境（state cookie 的 Secure 标记用）。 */
function isProd(env: Env): boolean {
  return env.ENVIRONMENT === "production";
}

/**
 * 桌面客户端 loopback 端口是否在允许区间内。
 *
 * 只接受 `127.0.0.1` + 端口，且端口落在 `DESKTOP_REDIRECT_PORTS` 描述的区间
 * （`36100-36199` 或逗号分隔的多个端口）。主机名/路径/协议都不参与，
 * 伪造 `port` 最多打到本机某个端口，不会变成开放重定向。
 */
export function desktopPortAllowed(env: Env, port: string | undefined): number | null {
  // 未配置时用默认区间（与 env.ts 的默认值一致）；显式 `none` 才关闭。
  const spec = (env.DESKTOP_REDIRECT_PORTS ?? "36100-36199").trim();
  if (!spec || spec === "none" || !port || !/^\d{1,5}$/.test(port)) return null;
  const value = Number(port);
  if (value < 1024 || value > 65535) return null;
  for (const part of spec.split(",")) {
    const range = part.trim();
    const dash = range.indexOf("-");
    if (dash === -1) {
      if (Number(range) === value) return value;
      continue;
    }
    const lo = Number(range.slice(0, dash));
    const hi = Number(range.slice(dash + 1));
    if (Number.isInteger(lo) && Number.isInteger(hi) && value >= lo && value <= hi) return value;
  }
  return null;
}

/** 从 `<uuid>:desktop:<port>[:direct]` 形式的 state 里取桌面回调信息。 */
export function parseDesktopState(state: string): { port: number; direct?: boolean } | null {
  const parts = state.split(":");
  if (parts[1] !== "desktop") return null;
  if (parts.length !== 3 && parts.length !== 4) return null;
  if (parts.length === 4 && parts[3] !== "direct") return null;
  const port = Number(parts[2]);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
  return parts.length === 4 ? { port, direct: true } : { port };
}

/** 移动端自定义 URL scheme 是否在白名单内（默认只允许 gaubee-x）。 */
export function desktopSchemeAllowed(env: Env, scheme: string | undefined): string | null {
  const spec = (env.DESKTOP_URL_SCHEMES ?? "gaubee-x").trim();
  if (!spec || spec === "none" || !scheme) return null;
  const normalized = scheme.toLowerCase();
  if (!/^[a-z][a-z0-9+.-]{1,31}$/.test(normalized)) return null;
  const allowed = spec
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(normalized) ? normalized : null;
}

/**
 * 从 `<uuid>:scheme:<scheme>:<nonce>` 形式的 state 里取移动端回调信息。
 *
 * Android 上不能依赖 HTTPS → HTTP loopback（Chrome 会拦截），所以授权完成后
 * 由服务端渲染 `intent://` 落地页，把 token 通过自定义 scheme 交还给 App。
 */
export function parseSchemeState(state: string): { scheme: string; nonce: string } | null {
  const parts = state.split(":");
  if (parts.length !== 4 || parts[1] !== "scheme") return null;
  const [, , scheme, nonce] = parts;
  if (!/^[a-z][a-z0-9+.-]{1,31}$/.test(scheme)) return null;
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(nonce)) return null;
  return { scheme, nonce };
}

/** Web OAuth 允许回跳的 origin 列表（精确匹配）。 */
export function portalOrigins(env: Env): string[] {
  const spec = (env.PORTAL_ORIGINS ?? "https://x.gaubee.com").trim();
  if (!spec || spec === "none") return [];
  return spec
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^https?:\/\/[^/]+$/.test(part));
}

export function portalOriginAllowed(env: Env, origin: string | undefined): string | null {
  if (!origin) return null;
  return portalOrigins(env).includes(origin) ? origin : null;
}

/** state：`<uuid>:portal:<origin 在 PORTAL_ORIGINS 里的下标>`。 */
export function parsePortalState(state: string): { index: number } | null {
  const parts = state.split(":");
  if (parts.length !== 3 || parts[1] !== "portal") return null;
  const index = Number(parts[2]);
  if (!Number.isInteger(index) || index < 0 || index > 32) return null;
  return { index };
}

/** 从请求头/Body 提取 token 文本（不写日志、不回显）。 */
function bearerFromHeader(value: string | undefined): string {
  return (value ?? "").replace(/^Bearer\s+/i, "").trim();
}

/** 会话 TTL 天数（默认 30；非法值回退默认）。 */
function sessionTtlDays(env: Env): number {
  const parsed = Number(env.SESSION_TTL_DAYS ?? DEFAULT_SESSION_TTL_DAYS);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_SESSION_TTL_DAYS;
  return parsed;
}

/** OAuth 回调获取 GitHub `/user` 的超时（默认 8000ms；非法值回退默认）。 */
function callbackUserTimeoutMs(env: Env): number {
  const parsed = Number(env.CALLBACK_USER_TIMEOUT_MS ?? DEFAULT_CALLBACK_USER_TIMEOUT_MS);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_CALLBACK_USER_TIMEOUT_MS;
  return parsed;
}

type GitHubLookupResult =
  | { ok: true; user: CachedGitHubUser }
  | { ok: false; kind: "http"; status: number }
  | { ok: false; kind: "bad_response" }
  | { ok: false; kind: "unreachable" };

/** 调 `api.github.com/user` 取身份（统一超时 + 异常归类；不输出 token）。 */
async function fetchGitHubUser(token: string, timeoutMs: number): Promise<GitHubLookupResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(GITHUB_USER_URL, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "gaubee-auth-server",
      },
      signal: ctrl.signal,
    });
    if (!resp.ok) return { ok: false, kind: "http", status: resp.status };
    let data: unknown;
    try {
      data = await resp.json();
    } catch {
      return { ok: false, kind: "unreachable" };
    }
    const obj = (data ?? {}) as { login?: unknown; name?: unknown; avatar_url?: unknown };
    if (typeof obj.login !== "string") return { ok: false, kind: "bad_response" };
    return {
      ok: true,
      user: {
        login: obj.login,
        name: typeof obj.name === "string" ? obj.name : null,
        avatarUrl: typeof obj.avatar_url === "string" ? obj.avatar_url : null,
      },
    };
  } catch {
    return { ok: false, kind: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/** 先查短 TTL 身份缓存，未命中再打 GitHub（命中则零网络）。 */
async function resolveGitHubUser(
  token: string,
  timeoutMs: number,
  cache: GitHubIdentityCache,
): Promise<GitHubLookupResult> {
  const cached = cache.get(token);
  if (cached) return { ok: true, user: cached };
  const result = await fetchGitHubUser(token, timeoutMs);
  if (result.ok) cache.set(token, result.user);
  return result;
}

function ownerMatches(env: Env, login: string): boolean {
  return login.toLowerCase() === env.OWNER_LOGIN.toLowerCase();
}

/** HTML 属性/文本转义（token 已 URL 编码，这里再兜一层）。 */
function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char] ?? char,
  );
}

interface AuthDelivery {
  token: string;
  sessionToken?: string | null;
  login?: string | null;
}

/** 构造成功回传的 query/fragment 参数串（保留旧字段，按契约附加会话字段）。 */
function authParams(delivery: AuthDelivery): string {
  const params = [`auth_token=${encodeURIComponent(delivery.token)}`];
  if (delivery.sessionToken) {
    params.push(`auth_session=${encodeURIComponent(delivery.sessionToken)}`);
    if (delivery.login) {
      params.push(`auth_login=${encodeURIComponent(delivery.login)}`);
    }
  }
  return params.join("&");
}

/**
 * Android 登录落点页：用 `intent://` 把 token 交给已注册 `gaubee-x`
 * scheme 的 App。自动跳转可能被 Chrome 的“需要用户手势”策略拦下，
 * 所以页面上始终保留一个可点的按钮。
 */
function schemeLanding(
  env: Env,
  error: string | null,
  target: { scheme: string; nonce: string } & (
    | { ok: true; delivery: AuthDelivery }
    | { ok: false }
  ),
): Response {
  const ok = target.ok;
  const query = ok
    ? `${authParams(target.delivery)}&nonce=${encodeURIComponent(target.nonce)}`
    : `auth_error=${encodeURIComponent(error ?? "unknown")}&nonce=${encodeURIComponent(target.nonce)}`;
  const direct = `${target.scheme}://auth?${query}`;
  const intent = `intent://auth?${query}#Intent;scheme=${target.scheme};package=com.gaubee.x;end`;
  const title = ok ? "登录成功" : "登录失败";
  const hint = ok
    ? "点下面的按钮回到 gaubee-x；没有自动跳转是正常现象。"
    : `授权没有完成（${error ?? "unknown"}），请回到 gaubee-x 重试。`;
  const appOrigin = env.APP_ORIGIN;
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${title} · gaubee-x</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#0b0b0c;color:#eee;display:grid;place-items:center;min-height:100vh;margin:0}main{text-align:center;padding:2rem;max-width:22rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{opacity:.72;font-size:.875rem;margin:0 0 1.25rem;line-height:1.5}.open{display:inline-block;background:#2f5be7;color:#fff;text-decoration:none;font-weight:600;padding:.8rem 1.4rem;border-radius:.9rem}a.secondary{display:block;margin-top:1rem;color:#8ab4ff;font-size:.78rem;text-decoration:none}</style>
</head><body><main><h1>${title}</h1><p>${hint}</p>
<a class="open" id="open" href="${escapeHtml(intent)}">打开 gaubee-x</a>
<a class="secondary" href="${escapeHtml(direct)}">按钮没反应？点这里再试一次</a>
<a class="secondary" href="${escapeHtml(appOrigin)}">回到 gaubee.com</a></main>
<script>setTimeout(function(){try{location.href=${JSON.stringify(intent)};}catch(e){location.href=${JSON.stringify(direct)};}},250);</script>
</body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/** 桌面端成功交接目标（`direct=1` 直接 302 到同一 URL）。 */
function desktopTarget(ok: { port: number; delivery: AuthDelivery }): string {
  return `http://127.0.0.1:${ok.port}/#${authParams(ok.delivery)}`;
}

/**
 * 桌面登录的落点页：把 token 交给 `127.0.0.1:<port>` 的客户端，
 * 页面本身只负责跳转与提示，不写日志也不留在地址栏。
 */
function desktopLanding(
  env: Env,
  error: string | null,
  ok: { port: number; delivery: AuthDelivery; direct?: boolean } | null,
  failedPort = 36100,
  direct = false,
): Response {
  // 失败时也要回到本次请求的端口，不能写死 36100（客户端可能绑在别的口）。
  if (ok) {
    const target = desktopTarget(ok);
    if (ok.direct) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: target,
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        },
      });
    }
    const title = "登录成功";
    const hint = "已把登录信息交给 gaubee-x，可以关闭此页回到应用。";
    const appOrigin = env.APP_ORIGIN;
    const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${title} · gaubee-x</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#0b0b0c;color:#eee;display:grid;place-items:center;height:100vh;margin:0}main{text-align:center;padding:2rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{opacity:.7;font-size:.875rem;margin:0 0 1rem}a{color:#8ab4ff;font-size:.8125rem}</style>
</head><body><main><h1>${title}</h1><p>${hint}</p>
<a href="${appOrigin}">回到 gaubee.com</a></main>
<script>location.replace(${JSON.stringify(target)});</script>
</body></html>`;
    return new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
  const target = `http://127.0.0.1:${failedPort}/#auth_error=${encodeURIComponent(error ?? "unknown")}`;
  if (direct) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: target,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
  const title = "登录失败";
  const hint = `授权没有完成（${error ?? "unknown"}），请回到 gaubee-x 重试。`;
  const appOrigin = env.APP_ORIGIN;
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${title} · gaubee-x</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#0b0b0c;color:#eee;display:grid;place-items:center;height:100vh;margin:0}main{text-align:center;padding:2rem}h1{font-size:1.25rem;margin:0 0 .5rem}p{opacity:.7;font-size:.875rem;margin:0 0 1rem}a{color:#8ab4ff;font-size:.8125rem}</style>
</head><body><main><h1>${title}</h1><p>${hint}</p>
<a href="${appOrigin}">回到 gaubee.com</a></main>
<script>location.replace(${JSON.stringify(target)});</script>
</body></html>`;
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

interface SessionSubsystem {
  store: SessionStore;
  codec: SessionTokenCodec;
}

export function createApp(env: Env, store: GeoRulesStore): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  // 会话子系统：首次访问会话相关接口时惰性初始化（DB/密钥文件按 env 解析）。
  // 初始化失败不阻止旧接口工作；回调与签发接口会安全降级/报错。
  const identityCache = new GitHubIdentityCache(IDENTITY_CACHE_TTL_MS, IDENTITY_CACHE_MAX);
  let sessions: SessionSubsystem | null = null;
  let sessionsInitFailed = false;

  function getSessions(): SessionSubsystem | null {
    if (sessions) return sessions;
    if (sessionsInitFailed) return null;
    try {
      const dbPath = resolveSessionDbPath(env);
      const seed = resolveSigningSeed(env);
      const codec = new SessionTokenCodec(seed.seedBase64);
      const sessionStore = new SessionStore(dbPath);
      sessions = { store: sessionStore, codec };
      return sessions;
    } catch (err) {
      sessionsInitFailed = true;
      console.log(
        JSON.stringify({
          audit: "auth.session_init_failed",
          at: new Date().toISOString(),
          reason: err instanceof Error ? err.message : "unknown",
        }),
      );
      return null;
    }
  }

  /** 本地校验会话令牌：签名 + 有效期 + DB 未撤销，绝不触网。 */
  function verifySessionToken(
    token: string,
    nowSec = Math.floor(Date.now() / 1000),
  ): { ok: true; session: SessionRecord } | { ok: false } {
    const sub = getSessions();
    if (!sub) return { ok: false };
    const verified = sub.codec.verify(token, nowSec);
    if (!verified.ok) return { ok: false };
    const tokenHash = sha256Hex(token);
    const record = sub.store.findByTokenHash(tokenHash);
    if (!record) return { ok: false };
    if (record.revokedAt !== null) return { ok: false };
    if (record.expiresAt <= nowSec) return { ok: false };
    if (record.id !== verified.payload.sid) return { ok: false };
    if (record.login.toLowerCase() !== verified.payload.sub.toLowerCase()) return { ok: false };
    sub.store.touch(record.id, nowSec);
    return { ok: true, session: record };
  }

  /** 为已验证的 GitHub 身份签发会话记录与令牌。 */
  function issueSession(
    sub: SessionSubsystem,
    user: CachedGitHubUser,
    nowSec = Math.floor(Date.now() / 1000),
  ): { token: string; expiresAt: number; session: SessionRecord } {
    const ttlSeconds = Math.round(sessionTtlDays(env) * 86400);
    const expiresAt = nowSec + ttlSeconds;
    const sid = crypto.randomUUID();
    const token = sub.codec.sign({ sid, sub: user.login, iat: nowSec, exp: expiresAt });
    sub.store.cleanup(nowSec);
    const record = sub.store.create({
      id: sid,
      tokenHash: sha256Hex(token),
      login: user.login,
      name: user.name,
      avatarUrl: user.avatarUrl,
      createdAt: nowSec,
      expiresAt,
    });
    return { token, expiresAt, session: record };
  }

  /** 回调阶段尝试签发会话：失败/超时/非 Owner 一律返回 null（不破坏旧流程）。 */
  async function tryIssueCallbackSession(
    token: string,
  ): Promise<{ sessionToken: string; login: string } | null> {
    try {
      const sub = getSessions();
      if (!sub) return null;
      const userResult = await resolveGitHubUser(token, callbackUserTimeoutMs(env), identityCache);
      if (!userResult.ok) return null;
      if (!ownerMatches(env, userResult.user.login)) return null;
      const issued = issueSession(sub, userResult.user);
      return { sessionToken: issued.token, login: issued.session.login };
    } catch {
      return null;
    }
  }

  // CORS：dev 允许 localhost 系，prod 严格 APP_ORIGIN（与 CF 版同一逻辑）
  app.use(
    "*",
    cors({
      origin: (origin, c) => {
        const isDev = c.env.ENVIRONMENT !== "production";
        if (isDev && /^https?:\/\/([a-z0-9-]+\.)*localhost(:\d+)?$/.test(origin)) {
          return origin;
        }
        const allowed = c.env.APP_ORIGIN;
        if (allowed === origin) return allowed;
        return portalOriginAllowed(c.env, origin);
      },
      allowHeaders: ["Content-Type", "Authorization", "X-GitHub-Api-Version"],
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      credentials: true,
    }),
  );

  app.get("/", (c) => c.json({ name: "gaubee-auth-server", ok: true }));

  // ---- cdn-media 地区路由：/api/geo 公读 + /api/geo/rules owner 读写 ----
  app.route("/api/geo", createGeoRoutes(store));

  // ---- 图片上传（GithubApp Issues 评论插图 + GithubEditor 资产上传）----
  app.post("/upload/image", async (c) => {
    // token 通过 Authorization header 传（前端内存持有，非 cookie）
    const authHeader = c.req.header("Authorization");
    const effectiveToken = authHeader?.replace(/^Bearer\s+/i, "");
    if (!effectiveToken) {
      return c.json({ error: "unauthorized: upload requires login" }, 401);
    }
    const formData = await c.req.formData();
    const owner = formData.get("owner");
    const repo = formData.get("repo");
    const file = formData.get("file");
    const dirPath = formData.get("path"); // 目录前缀（不带首尾斜杠）
    const branch = formData.get("branch"); // 目标分支
    if (typeof owner !== "string" || typeof repo !== "string" || !(file instanceof File)) {
      return c.json({ error: "invalid: owner/repo/file required" }, 400);
    }

    const ext = file.name.split(".").pop() || "png";
    const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const dir =
      typeof dirPath === "string" && dirPath.trim()
        ? dirPath.replace(/^\/+|\/+$/g, "")
        : ".github-issue-assets";
    const path = `${dir}/${filename}`;

    // File → base64（Bun/Node 均内置 btoa）
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const base64 = btoa(binary);

    // GitHub Contents API PUT（带可选 branch ref）
    const url = branch
      ? `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`
      : `https://api.github.com/repos/${owner}/${repo}/contents/${path}`;
    const resp = await fetch(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${effectiveToken}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "gaubee-auth-server",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: `upload image: ${filename}`,
        content: base64,
      }),
    });
    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      return c.json({ error: `upload failed: ${resp.status} ${text}` }, resp.status);
    }
    const data = (await resp.json()) as { content: { download_url: string } };
    return c.json({ url: data.content.download_url, path });
  });

  // ---- 1. 发起 OAuth：重定向到 GitHub ----
  app.get("/auth/github", (c) => {
    const state = crypto.randomUUID();
    // redirect_uri 显式指定：openresty 反代下 c.req.url 的 Host 需 vhost 配合，
    // 用 WORKER_ORIGIN 构造（与 CF 版同一约束）
    const workerOrigin = c.env.WORKER_ORIGIN ?? new URL(c.req.url).origin;
    // 桌面端（gaubee-x）：`?port=<loopback 端口>` 表示授权后把 token 交给本机客户端，
    // 而不是回跳网页。端口必须落在 DESKTOP_REDIRECT_PORTS 区间内。
    const desktopPort = desktopPortAllowed(c.env, c.req.query("port"));
    // Android 端：`?scheme=gaubee-x&nonce=...` 表示授权后通过自定义 scheme
    // 回到 App（HTTPS → HTTP loopback 会被 Chrome 拦截）。
    const requestedScheme = c.req.query("scheme");
    const mobileScheme = desktopSchemeAllowed(c.env, requestedScheme);
    if (requestedScheme && !mobileScheme) {
      return c.text("unsupported scheme", 400);
    }
    // Web 端：`?origin=https://x.gaubee.com`，授权后回该 origin 的 fragment。
    const requestedOrigin = c.req.query("origin");
    const portalOrigin = portalOriginAllowed(c.env, requestedOrigin);
    if (requestedOrigin && !portalOrigin) {
      return c.text("unsupported origin", 400);
    }
    let stateValue = state;
    if (portalOrigin) {
      const index = portalOrigins(c.env).indexOf(portalOrigin);
      stateValue = `${state}:portal:${index}`;
    } else if (mobileScheme) {
      const nonce = c.req.query("nonce") ?? "";
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(nonce)) {
        return c.text("invalid nonce", 400);
      }
      stateValue = `${state}:scheme:${mobileScheme}:${nonce}`;
    } else if (desktopPort) {
      const direct = c.req.query("direct") === "1";
      stateValue = direct
        ? `${state}:desktop:${desktopPort}:direct`
        : `${state}:desktop:${desktopPort}`;
    }
    const params = new URLSearchParams({
      client_id: c.env.GITHUB_CLIENT_ID,
      redirect_uri: `${workerOrigin}/auth/github/callback`,
      // 2026-12-03 Owner 裁决：这是自己的应用，桌面端按最大权限申请，
      // 与 Web 登录一致（repo + user + read:org）。
      scope: "repo user read:org",
      state: stateValue,
    });
    setCookie(c, STATE_COOKIE, stateValue, {
      httpOnly: true,
      secure: isProd(c.env),
      sameSite: "Lax",
      path: "/",
      maxAge: 600, // 10 分钟内必须完成回调
    });
    return c.redirect(`${GITHUB_AUTHORIZE_URL}?${params}`);
  });

  // ---- 2. OAuth 回调：code 换 token，URL fragment 回前端 ----
  app.get("/auth/github/callback", async (c) => {
    const code = c.req.query("code");
    const state = c.req.query("state");
    const storedState = getCookie(c, STATE_COOKIE);

    deleteCookie(c, STATE_COOKIE, { path: "/" });

    if (!code || !state || state !== storedState) {
      return c.redirect(`${c.env.APP_ORIGIN}/?auth_error=invalid_state`);
    }

    // state 形如 `<uuid>:desktop:<port>`：桌面登录，token 交给本机 loopback；
    // 或 `<uuid>:scheme:<scheme>:<nonce>`：移动端，token 交给自定义 scheme。
    const desktop = parseDesktopState(state);
    if (desktop) {
      const allowed = desktopPortAllowed(c.env, String(desktop.port));
      if (allowed === null) {
        return desktopLanding(
          c.env,
          "desktop_port_not_allowed",
          null,
          desktop.port,
          desktop.direct === true,
        );
      }
    }
    const mobile = parseSchemeState(state);
    if (mobile && desktopSchemeAllowed(c.env, mobile.scheme) === null) {
      return c.text("unsupported scheme", 400);
    }
    const portal = parsePortalState(state);
    const portalOrigin = portal ? (portalOrigins(c.env)[portal.index] ?? null) : null;
    if (portal && !portalOrigin) {
      return c.text("unsupported portal", 400);
    }

    const tokenResp = await fetch(GITHUB_TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: c.env.GITHUB_CLIENT_ID,
        client_secret: c.env.GITHUB_CLIENT_SECRET,
        code,
      }),
    });
    const tokenBody = await tokenResp.text();
    if (!tokenResp.ok) {
      const reason = `token_exchange_${tokenResp.status}`;
      if (desktop)
        return desktopLanding(c.env, reason, null, desktop.port, desktop.direct === true);
      if (mobile) return schemeLanding(c.env, reason, { ...mobile, ok: false });
      if (portalOrigin) return c.redirect(`${portalOrigin}/?auth_error=token_exchange`);
      return c.redirect(`${c.env.APP_ORIGIN}/?auth_error=token_exchange`);
    }
    let tokenData: {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    try {
      tokenData = JSON.parse(tokenBody) as typeof tokenData;
    } catch {
      if (desktop)
        return desktopLanding(
          c.env,
          "token_response_not_json",
          null,
          desktop.port,
          desktop.direct === true,
        );
      if (mobile) return schemeLanding(c.env, "token_response_not_json", { ...mobile, ok: false });
      if (portalOrigin) return c.redirect(`${portalOrigin}/?auth_error=token_exchange`);
      return c.redirect(`${c.env.APP_ORIGIN}/?auth_error=token_exchange`);
    }
    if (!tokenData.access_token) {
      const reason = tokenData.error ?? "no_token";
      if (desktop)
        return desktopLanding(c.env, reason, null, desktop.port, desktop.direct === true);
      if (mobile) return schemeLanding(c.env, reason, { ...mobile, ok: false });
      if (portalOrigin) {
        return c.redirect(`${portalOrigin}/?auth_error=${encodeURIComponent(reason)}`);
      }
      return c.redirect(`${c.env.APP_ORIGIN}/?auth_error=no_token`);
    }

    // token 走 URL fragment：不发服务器/日志，前端读后立即清除地址栏（语义同 CF 版）
    const token = tokenData.access_token;
    // 服务端尝试拿一次 GitHub 用户资料并签发会话；失败/超时/非 Owner → 回退旧流程（只带 auth_token）
    const issued = await tryIssueCallbackSession(token);
    const delivery: AuthDelivery = {
      token,
      sessionToken: issued?.sessionToken ?? null,
      login: issued?.login ?? null,
    };
    if (desktop) {
      // 桌面端：token 放在 loopback 的 fragment 里，由客户端本地页面读取，
      // 不会经过任何服务器日志；`direct=1` 直接 302 交接，否则渲染落地页。
      return desktopLanding(c.env, null, { port: desktop.port, delivery, direct: desktop.direct });
    }
    if (mobile) {
      // Android：落地页用 intent:// 打开 App，token 放在 query 里交给
      // gaubee-x scheme 监听器；nonce 防止其它页面伪造回调。
      return schemeLanding(c.env, null, { ...mobile, ok: true, delivery });
    }
    if (portalOrigin) {
      return c.redirect(`${portalOrigin}/#${authParams(delivery)}`);
    }
    return c.redirect(`${c.env.APP_ORIGIN}/#${authParams(delivery)}`);
  });

  // ---- 3a. 会话签发：GitHub token 校验 Owner → 签发 gxs1 会话令牌 ----
  app.post("/auth/session", async (c) => {
    let githubToken = bearerFromHeader(c.req.header("Authorization"));
    if (!githubToken) {
      try {
        const body = (await c.req.json()) as { token?: unknown };
        if (typeof body?.token === "string") githubToken = body.token.trim();
      } catch {
        /* 无 JSON body：按缺 token 处理 */
      }
    }
    if (!githubToken) {
      return c.json({ error: "unauthorized: github token required" }, 401);
    }

    const result = await resolveGitHubUser(githubToken, WHOAMI_GITHUB_TIMEOUT_MS, identityCache);
    if (!result.ok) {
      if (result.kind === "http") {
        // 仅 GitHub 401 视为「token 无效」；其余上游错误（含 403 限流）归 502，
        // 避免与「非 Owner → 403 {"error":"not owner"}」混淆。
        if (result.status === 401) return c.json({ error: "github 401" }, 401);
        return c.json({ error: `github ${result.status}` }, 502);
      }
      if (result.kind === "bad_response") {
        return c.json({ error: "github response without login" }, 502);
      }
      return c.json({ error: "github unreachable" }, 502);
    }
    if (!ownerMatches(c.env, result.user.login)) {
      return c.json({ error: "not owner" }, 403);
    }

    const sub = getSessions();
    if (!sub) return c.json({ error: "session storage unavailable" }, 500);
    const issued = issueSession(sub, result.user);
    return c.json({
      session_token: issued.token,
      expires_at: issued.expiresAt,
      auth: "session",
      user: {
        login: result.user.login,
        name: result.user.name,
        avatar_url: result.user.avatarUrl,
        owner: true,
      },
    });
  });

  // ---- 3b. 会话快速校验：仅本地签名 + DB，不发起任何 GitHub 请求 ----
  app.get("/auth/session", (c) => {
    const token = bearerFromHeader(c.req.header("Authorization"));
    if (!token) {
      return c.json({ error: "unauthorized: bearer session token required" }, 401);
    }
    const verified = verifySessionToken(token);
    if (!verified.ok) {
      return c.json({ error: "invalid session" }, 401);
    }
    const s = verified.session;
    return c.json({
      ok: true,
      auth: "session",
      session: {
        id: s.id,
        login: s.login,
        name: s.name,
        avatar_url: s.avatarUrl,
        owner: ownerMatches(c.env, s.login),
        created_at: s.createdAt,
        expires_at: s.expiresAt,
      },
    });
  });

  // ---- 3c. 会话刷新/轮换：有效会话换发新令牌并立即撤销旧令牌 ----
  app.post("/auth/session/refresh", (c) => {
    const token = bearerFromHeader(c.req.header("Authorization"));
    if (!token) {
      return c.json({ error: "unauthorized: bearer session token required" }, 401);
    }
    const verified = verifySessionToken(token);
    if (!verified.ok) {
      return c.json({ error: "invalid session" }, 401);
    }
    const sub = getSessions();
    if (!sub) return c.json({ error: "session storage unavailable" }, 500);
    const nowSec = Math.floor(Date.now() / 1000);
    const ttlSeconds = Math.round(sessionTtlDays(c.env) * 86400);
    const expiresAt = nowSec + ttlSeconds;
    const sid = crypto.randomUUID();
    const nextToken = sub.codec.sign({
      sid,
      sub: verified.session.login,
      iat: nowSec,
      exp: expiresAt,
    });
    const rotated = sub.store.rotate(verified.session.id, {
      id: sid,
      tokenHash: sha256Hex(nextToken),
      createdAt: nowSec,
      expiresAt,
    });
    if (!rotated) {
      return c.json({ error: "invalid session" }, 401);
    }
    return c.json({
      session_token: nextToken,
      expires_at: rotated.expiresAt,
      auth: "session",
      user: {
        login: rotated.login,
        name: rotated.name,
        avatar_url: rotated.avatarUrl,
        owner: ownerMatches(c.env, rotated.login),
      },
    });
  });

  // ---- 3d. 登出：撤销当前会话（未知/无效令牌同样幂等 200）----
  app.post("/auth/logout", (c) => {
    const token = bearerFromHeader(c.req.header("Authorization"));
    if (token) {
      const sub = getSessions();
      if (sub) {
        const nowSec = Math.floor(Date.now() / 1000);
        const record = sub.store.findByTokenHash(sha256Hex(token));
        if (record) sub.store.revoke(record.id, nowSec);
      }
    }
    return c.json({ ok: true });
  });

  // ---- 3. 校验 token 身份（桌面客户端用：避免本机 IP 直连 api.github.com 被匿名限流）----
  app.get("/auth/whoami", async (c) => {
    const token = bearerFromHeader(c.req.header("Authorization"));
    if (!token) {
      return c.json({ error: "unauthorized: bearer github token required" }, 401);
    }
    // 会话令牌：本地快速路径（签名 + DB，不触网）
    if (token.startsWith("gxs1.")) {
      const verified = verifySessionToken(token);
      if (!verified.ok) {
        return c.json({ error: "invalid session" }, 401);
      }
      const s = verified.session;
      return c.json({
        login: s.login,
        name: s.name,
        avatar_url: s.avatarUrl,
        owner: ownerMatches(c.env, s.login),
        auth: "session",
      });
    }
    // 旧路径：GitHub token 实时 /user 校验（带 60s 身份缓存）
    const result = await resolveGitHubUser(token, WHOAMI_GITHUB_TIMEOUT_MS, identityCache);
    if (!result.ok) {
      if (result.kind === "http") {
        return c.json({ error: `github ${result.status}` }, result.status === 403 ? 403 : 401);
      }
      if (result.kind === "bad_response") {
        return c.json({ error: "github response without login" }, 502);
      }
      return c.json({ error: "github unreachable" }, 502);
    }
    return c.json({
      login: result.user.login,
      name: result.user.name,
      avatar_url: result.user.avatarUrl,
      owner: ownerMatches(c.env, result.user.login),
    });
  });

  // ---- twimg 头像：源站不做反代（不可达 pbs.twimg.com），302 到 CF 域 ----
  app.get("/twimg/*", (c) => {
    const path = c.req.path.slice("/twimg/".length);
    if (!TWIMG_PREFIXES.some((p) => path.startsWith(p))) {
      return c.json({ error: "path not allowed" }, 404);
    }
    const query = c.req.url.includes("?") ? `?${c.req.url.split("?")[1]}` : "";
    return c.redirect(`${TWIMG_PROXY_ORIGIN}/twimg/${path}${query}`, 302);
  });

  return app;
}
