/**
 * app.test.ts —— 路由语义测试（对齐 worker/src/index.test.ts 的关键用例，自托管差异另测）：
 * OAuth state 防 CSRF、回调 fragment 回传、上传鉴权门、twimg 302 白名单、geo 读写全链路（fetch 桩）。
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp, TWIMG_PROXY_ORIGIN } from "../src/app";
import type { Env } from "../src/env";
import { GeoRulesStore } from "../src/geo-store";

const testTmpDir = mkdtempSync(join(tmpdir(), "auth-app-"));
const env: Env = {
  APP_ORIGIN: "https://gaubee.com",
  WORKER_ORIGIN: "https://auth.gaubee.com",
  ENVIRONMENT: "production",
  OWNER_LOGIN: "gaubee",
  GITHUB_CLIENT_ID: "client-id-test",
  GITHUB_CLIENT_SECRET: "client-secret-test",
  GEO_RULES_PATH: join(testTmpDir, "geo-rules.json"),
  // 会话文件落到临时目录，避免测试污染仓库 data/；密钥文件按默认在同目录自动生成
  SESSION_DB_PATH: join(testTmpDir, "sessions.sqlite"),
};

/** 建应用并返回绑定 Bindings 的请求函数（app.request 第三参才是 env）。 */
function makeApp() {
  const app = createApp(env, new GeoRulesStore(env.GEO_RULES_PATH!));
  return (path: string, init?: RequestInit) => app.request(path, init, env);
}

function githubUserFetch(login: string | null) {
  return async (input: string | URL | Request): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://api.github.com/user") {
      if (!login) return new Response("bad credentials", { status: 401 });
      return Response.json({ login });
    }
    if (url === "https://github.com/login/oauth/access_token") {
      return Response.json({ access_token: "tok-123" });
    }
    return new Response(`unexpected fetch: ${url}`, { status: 599 });
  };
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(githubUserFetch("gaubee")));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("基础路由", () => {
  it("GET / 健康自检", async () => {
    const res = await makeApp()("/");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "gaubee-auth-server", ok: true });
  });
});

describe("OAuth", () => {
  it("/auth/github 重定向 authorize 并种 state cookie", async () => {
    const res = await makeApp()("/auth/github");
    expect(res.status).toBe(302);
    const loc = res.headers.get("Location")!;
    expect(loc.startsWith("https://github.com/login/oauth/authorize?")).toBe(true);
    const params = new URLSearchParams(loc.split("?")[1]);
    expect(params.get("client_id")).toBe("client-id-test");
    expect(params.get("redirect_uri")).toBe("https://auth.gaubee.com/auth/github/callback");
    const setCookie = res.headers.get("Set-Cookie")!;
    expect(setCookie).toContain("gh_oauth_state=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
  });

  it("回调 state 不匹配 → invalid_state 回前端", async () => {
    const res = await makeApp()("/auth/github/callback?code=c&state=wrong", {
      headers: { cookie: "gh_oauth_state=right" },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("https://gaubee.com/?auth_error=invalid_state");
  });

  it("回调成功 → fragment 携带 token 回 APP_ORIGIN", async () => {
    const res = await makeApp()("/auth/github/callback?code=c&state=s", {
      headers: { cookie: "gh_oauth_state=s" },
    });
    expect(res.status).toBe(302);
    const location = res.headers.get("Location") ?? "";
    const fragment = new URLSearchParams(location.slice(location.indexOf("#") + 1));
    expect(location.startsWith("https://gaubee.com/#auth_token=tok-123")).toBe(true);
    expect(fragment.get("auth_token")).toBe("tok-123");
    expect(fragment.get("auth_login")).toBe("gaubee");
    expect(fragment.get("auth_session")).toMatch(/^gxs1\./);
  });
});

describe("上传", () => {
  it("无 Authorization → 401", async () => {
    const form = new FormData();
    form.set("owner", "gaubee");
    form.set("repo", "gaubee.com");
    form.set("file", new File(["x"], "a.png"));
    const res = await makeApp()("/upload/image", { method: "POST", body: form });
    expect(res.status).toBe(401);
  });

  it("缺 owner/repo/file → 400", async () => {
    const res = await makeApp()("/upload/image", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: new FormData(),
    });
    expect(res.status).toBe(400);
  });
});

describe("twimg 302", () => {
  it("白名单内 → 302 到 CF 域并保留 query", async () => {
    const res = await makeApp()("/twimg/profile_images/1/x_bigger.jpg?name=hi");
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(
      `${TWIMG_PROXY_ORIGIN}/twimg/profile_images/1/x_bigger.jpg?name=hi`,
    );
  });

  it("白名单外 → 404 不跳转", async () => {
    const res = await makeApp()("/twimg/evil/path.jpg");
    expect(res.status).toBe(404);
  });
});

describe("geo 路由", () => {
  it("GET /api/geo：默认规则 + private no-store", async () => {
    const res = await makeApp()("/api/geo");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    const body = (await res.json()) as { mediaBase: string; ruleVersion: number };
    expect(body).toEqual({ mediaBase: "", ruleVersion: 0 });
  });

  it("PUT /api/geo/rules：无 token 401；非 owner 403", async () => {
    const rq = makeApp();
    const doc = JSON.stringify({ version: 1, rules: [] });
    const unauth = await rq("/api/geo/rules", { method: "PUT", body: doc });
    expect(unauth.status).toBe(401);

    vi.stubGlobal("fetch", vi.fn(githubUserFetch("someone-else")));
    const forbidden = await rq("/api/geo/rules", {
      method: "PUT",
      headers: { Authorization: "Bearer tok" },
      body: doc,
    });
    expect(forbidden.status).toBe(403);
  });

  it("PUT /api/geo/rules：owner 写 200；CAS 冲突 409；读回显", async () => {
    const rq = makeApp();
    const doc = JSON.stringify({
      version: 1,
      rules: [{ match: { default: true }, mediaBase: "" }],
    });
    const ok = await rq("/api/geo/rules", {
      method: "PUT",
      headers: { Authorization: "Bearer tok" },
      body: doc,
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, ruleVersion: 1 });

    const conflict = await rq("/api/geo/rules", {
      method: "PUT",
      headers: { Authorization: "Bearer tok" },
      body: doc,
    });
    expect(conflict.status).toBe(409);
    expect(((await conflict.json()) as { currentVersion: number }).currentVersion).toBe(1);

    const read = await rq("/api/geo/rules", { headers: { Authorization: "Bearer tok" } });
    expect(read.status).toBe(200);
    const payload = (await read.json()) as {
      fromDefault: boolean;
      rules: { version: number; rules: unknown[] };
    };
    expect(payload.fromDefault).toBe(false);
    expect(payload.rules.version).toBe(1);
    expect(payload.rules.rules).toHaveLength(1);

    const geo = await rq("/api/geo");
    expect(((await geo.json()) as { ruleVersion: number }).ruleVersion).toBe(1);
  });

  it("PUT 非法 schema → 400", async () => {
    const res = await makeApp()("/api/geo/rules", {
      method: "PUT",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ version: 1, rules: [], extra: 1 }),
    });
    expect(res.status).toBe(400);
  });
});

describe("桌面客户端登录（loopback 回调）", () => {
  it("port 在允许区间：授权 scope 与 Web 一致（最大权限），state 带 desktop 标记", async () => {
    const rq = makeApp();
    const res = await rq("/auth/github?port=36123");
    expect(res.status).toBe(302);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("github.com/login/oauth/authorize");
    expect(decodeURIComponent(location)).toContain(
      "redirect_uri=https://auth.gaubee.com/auth/github/callback",
    );
    expect(decodeURIComponent(location)).toContain("scope=repo+user+read:org");
    expect(decodeURIComponent(location)).toContain(":desktop:36123");
  });

  it("port 不在允许区间：退回网页登录（scope 相同，不带 desktop 标记）", async () => {
    const rq = makeApp();
    const res = await rq("/auth/github?port=40000");
    const location = decodeURIComponent(res.headers.get("location") ?? "");
    expect(location).toContain("scope=repo+user+read:org");
    expect(location).not.toContain("desktop");
  });

  it("回调带 desktop state：token 交给 loopback，不回跳网页", async () => {
    const rq = makeApp();
    const start = await rq("/auth/github?port=36123");
    const raw = (start.headers.get("set-cookie") ?? "").match(/gh_oauth_state=([^;]+)/)?.[1] ?? "";
    const state = decodeURIComponent(raw);
    expect(state).toContain(":desktop:36123");
    const res = await rq(`/auth/github/callback?code=abc&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: `gh_oauth_state=${encodeURIComponent(state)}` },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("http://127.0.0.1:36123/#auth_token=tok-123");
    expect(html).not.toContain("https://gaubee.com/#auth_token");
  });

  it("desktopPortAllowed：区间/单端口/关闭", async () => {
    const { desktopPortAllowed, parseDesktopState } = await import("../src/app");
    expect(desktopPortAllowed({ ...env, DESKTOP_REDIRECT_PORTS: "36100-36199" }, "36123")).toBe(
      36123,
    );
    expect(
      desktopPortAllowed({ ...env, DESKTOP_REDIRECT_PORTS: "36100-36199" }, "36200"),
    ).toBeNull();
    expect(desktopPortAllowed({ ...env, DESKTOP_REDIRECT_PORTS: "36100,36123" }, "36123")).toBe(
      36123,
    );
    expect(desktopPortAllowed({ ...env, DESKTOP_REDIRECT_PORTS: "none" }, "36123")).toBeNull();
    expect(desktopPortAllowed({ ...env, DESKTOP_REDIRECT_PORTS: "36100-36199" }, "80")).toBeNull();
    expect(parseDesktopState("a:desktop:36123")).toEqual({ port: 36123 });
    expect(parseDesktopState("plain-uuid")).toBeNull();
  });
});

describe("Web 客户端登录（portal 回调）", () => {
  it("origin 在白名单：state 带 portal 标记，仍申请相同 scope", async () => {
    const rq = makeApp();
    const res = await rq("/auth/github?origin=https%3A%2F%2Fx.gaubee.com");
    expect(res.status).toBe(302);
    const location = decodeURIComponent(res.headers.get("location") ?? "");
    expect(location).toContain("scope=repo+user+read:org");
    expect(location).toContain(":portal:0");
    expect(location).not.toContain(":desktop:");
  });

  it("origin 不在白名单 → 400，不发起 OAuth", async () => {
    const rq = makeApp();
    expect((await rq("/auth/github?origin=https%3A%2F%2Fevil.example")).status).toBe(400);
  });

  it("回调带 portal state：token 回 x.gaubee.com 的 fragment", async () => {
    const rq = makeApp();
    const start = await rq("/auth/github?origin=https%3A%2F%2Fx.gaubee.com");
    const raw = (start.headers.get("set-cookie") ?? "").match(/gh_oauth_state=([^;]+)/)?.[1] ?? "";
    const state = decodeURIComponent(raw);
    const res = await rq(`/auth/github/callback?code=abc&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: `gh_oauth_state=${encodeURIComponent(state)}` },
    });
    expect(res.status).toBe(302);
    const location = res.headers.get("location") ?? "";
    const fragment = new URLSearchParams(location.slice(location.indexOf("#") + 1));
    expect(location.startsWith("https://x.gaubee.com/#auth_token=tok-123")).toBe(true);
    expect(fragment.get("auth_token")).toBe("tok-123");
    expect(fragment.get("auth_login")).toBe("gaubee");
    expect(fragment.get("auth_session")).toMatch(/^gxs1\./);
  });

  it("parsePortalState / portalOrigins：白名单与形状校验", async () => {
    const { parsePortalState, portalOrigins } = await import("../src/app");
    expect(parsePortalState("a:portal:0")).toEqual({ index: 0 });
    expect(parsePortalState("a:portal:99")).toBeNull();
    expect(parsePortalState("a:desktop:36123")).toBeNull();
    expect(portalOrigins(env)).toEqual(["https://x.gaubee.com"]);
  });
});

describe("Android 客户端登录（自定义 scheme 回调）", () => {
  it("scheme + nonce：state 带 scheme 标记，仍申请相同 scope", async () => {
    const rq = makeApp();
    const res = await rq("/auth/github?scheme=gaubee-x&nonce=abcdefgh");
    expect(res.status).toBe(302);
    const location = decodeURIComponent(res.headers.get("location") ?? "");
    expect(location).toContain("scope=repo+user+read:org");
    expect(location).toContain(":scheme:gaubee-x:abcdefgh");
    expect(location).not.toContain(":desktop:");
  });

  it("scheme 不在白名单或 nonce 非法 → 400，不发起 OAuth", async () => {
    const rq = makeApp();
    expect((await rq("/auth/github?scheme=evil&nonce=abcdefgh")).status).toBe(400);
    expect((await rq("/auth/github?scheme=gaubee-x&nonce=short")).status).toBe(400);
  });

  it("回调带 scheme state：token 用 intent:// 交给 App，不回跳 loopback 或网页", async () => {
    const rq = makeApp();
    const start = await rq("/auth/github?scheme=gaubee-x&nonce=abcdefgh");
    const raw = (start.headers.get("set-cookie") ?? "").match(/gh_oauth_state=([^;]+)/)?.[1] ?? "";
    const state = decodeURIComponent(raw);
    expect(state).toContain(":scheme:gaubee-x:abcdefgh");
    const res = await rq(`/auth/github/callback?code=abc&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: `gh_oauth_state=${encodeURIComponent(state)}` },
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("intent://auth?auth_token=tok-123&auth_session=gxs1.");
    expect(html).toContain("&auth_login=gaubee&nonce=abcdefgh");
    expect(html).toContain("scheme=gaubee-x");
    expect(html).toContain("package=com.gaubee.x");
    expect(html).not.toContain("http://127.0.0.1:36100");
    expect(html).not.toContain("https://gaubee.com/#auth_token");
  });

  it("parseSchemeState / desktopSchemeAllowed：白名单与形状校验", async () => {
    const { parseSchemeState, desktopSchemeAllowed } = await import("../src/app");
    expect(parseSchemeState("a:scheme:gaubee-x:abcdefgh")).toEqual({
      scheme: "gaubee-x",
      nonce: "abcdefgh",
    });
    expect(parseSchemeState("a:desktop:36123")).toBeNull();
    expect(parseSchemeState("a:scheme:gaubee-x:short")).toBeNull();
    expect(desktopSchemeAllowed(env, "gaubee-x")).toBe("gaubee-x");
    expect(desktopSchemeAllowed({ ...env, DESKTOP_URL_SCHEMES: "a,b" }, "gaubee-x")).toBeNull();
    expect(desktopSchemeAllowed({ ...env, DESKTOP_URL_SCHEMES: "none" }, "gaubee-x")).toBeNull();
  });
});

describe("桌面登录身份校验（/auth/whoami）", () => {
  it("无 token → 401", async () => {
    const rq = makeApp();
    const res = await rq("/auth/whoami");
    expect(res.status).toBe(401);
  });

  it("有效 token → login 与 owner 标记", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input instanceof Request ? input.url : input);
        if (url === "https://api.github.com/user")
          return Response.json({ login: "gaubee", name: "Gaubee" });
        return new Response("unexpected", { status: 599 });
      }),
    );
    const rq = makeApp();
    const res = await rq("/auth/whoami", { headers: { Authorization: "Bearer tok" } });
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { login: string; owner: boolean };
    expect(payload.login).toBe("gaubee");
    expect(payload.owner).toBe(true);
  });

  it("非 owner → owner=false", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ login: "someone" })),
    );
    const rq = makeApp();
    const res = await rq("/auth/whoami", { headers: { Authorization: "Bearer tok" } });
    const payload = (await res.json()) as { owner: boolean };
    expect(payload.owner).toBe(false);
  });

  it("GitHub 403 → 透传 403（便于客户端提示限流）", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("rate limited", { status: 403 })),
    );
    const rq = makeApp();
    const res = await rq("/auth/whoami", { headers: { Authorization: "Bearer tok" } });
    expect(res.status).toBe(403);
  });
});
