/**
 * session.test.ts —— 会话化登录 R1–R5 契约测试：
 * 令牌签发/校验/过期/篡改、SQLite 持久化与 0600 权限、刷新轮换/撤销/登出、
 * GitHub 身份缓存、/auth/session 与 /auth/whoami 快速路径（零 GitHub 请求）、
 * OAuth 回调（desktop direct=1 / desktop HTML / scheme / portal）新字段与回退路径、
 * 旧接口回归与日志脱敏。
 */
import { randomBytes, createPublicKey, verify as cryptoVerify } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app";
import { loadEnv, type Env } from "../src/env";
import { GeoRulesStore } from "../src/geo-store";
import { GitHubIdentityCache, SessionStore } from "../src/session-store";
import {
  SessionTokenCodec,
  resolveSessionDbPath,
  resolveSigningSeed,
  sha256Hex,
} from "../src/session-token";

/* -------------------------------------------------------------------------- */
/* 测试辅助                                                                    */
/* -------------------------------------------------------------------------- */

const REQUIRED_ENV = {
  APP_ORIGIN: "https://gaubee.com",
  WORKER_ORIGIN: "https://auth.gaubee.com",
  ENVIRONMENT: "production",
  OWNER_LOGIN: "gaubee",
  GITHUB_CLIENT_ID: "client-id-test",
  GITHUB_CLIENT_SECRET: "client-secret-test",
} as const;

/** 每个测试独立临时目录 + 随机测试密钥（绝不使用/写入开发种子）。 */
function freshEnv(overrides: Partial<Env> = {}): Env {
  const dir = mkdtempSync(join(tmpdir(), "auth-session-test-"));
  const base: Env = {
    ...REQUIRED_ENV,
    DESKTOP_REDIRECT_PORTS: "36100-36199",
    DESKTOP_URL_SCHEMES: "gaubee-x",
    PORTAL_ORIGINS: "https://x.gaubee.com",
    GEO_RULES_PATH: join(dir, "geo-rules.json"),
    SESSION_DB_PATH: join(dir, "sessions.sqlite"),
    SESSION_SIGNING_KEY: randomBytes(32).toString("base64"),
    SESSION_TTL_DAYS: "30",
    CALLBACK_USER_TIMEOUT_MS: "8000",
  };
  const merged: Env = { ...base, ...overrides };
  return merged;
}

function makeApp(env: Env) {
  const app = createApp(env, new GeoRulesStore(env.GEO_RULES_PATH!));
  return (path: string, init?: RequestInit) => app.request(path, init, env);
}

interface FetchCall {
  url: string;
  method: string;
  authorization: string | null;
  signal: AbortSignal | null;
}

type FetchHandler = (call: FetchCall) => Response | Promise<Response>;

function defaultGitHubResponse(url: string): Response {
  if (url === "https://api.github.com/user") {
    return Response.json({ login: "gaubee", name: "Gaubee", avatar_url: "https://avatars/g.png" });
  }
  if (url === "https://github.com/login/oauth/access_token") {
    return Response.json({ access_token: "gh-token-1" });
  }
  return new Response(`unexpected fetch: ${url}`, { status: 599 });
}

/** fetch 桩：记录每次 URL/method/Authorization，并断言 URL 与调用次数。 */
function stubFetch(handler?: FetchHandler) {
  const calls: FetchCall[] = [];
  const impl = vi.fn(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const req = input instanceof Request ? input : null;
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers ?? req?.headers);
    const call: FetchCall = {
      url,
      method,
      authorization: headers.get("authorization"),
      signal: init?.signal ?? req?.signal ?? null,
    };
    calls.push(call);
    if (handler) return handler(call);
    return defaultGitHubResponse(url);
  });
  vi.stubGlobal("fetch", impl);
  return { calls, impl };
}

function bearer(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

function fragmentParams(location: string): URLSearchParams {
  const idx = location.indexOf("#");
  return new URLSearchParams(idx === -1 ? "" : location.slice(idx + 1));
}

async function startOAuthFlow(rq: ReturnType<typeof makeApp>, startPath: string) {
  const start = await rq(startPath);
  expect(start.status).toBe(302);
  const raw = (start.headers.get("set-cookie") ?? "").match(/gh_oauth_state=([^;]+)/)?.[1] ?? "";
  const state = decodeURIComponent(raw);
  return { state, cookie: `gh_oauth_state=${encodeURIComponent(state)}` };
}

async function finishCallback(rq: ReturnType<typeof makeApp>, state: string, cookie: string) {
  return rq(`/auth/github/callback?code=abc&state=${encodeURIComponent(state)}`, {
    headers: { Cookie: cookie },
  });
}

async function issueSession(
  rq: ReturnType<typeof makeApp>,
  githubToken = "gh-token-1",
  via: "bearer" | "body" = "bearer",
): Promise<{ sessionToken: string; body: Record<string, unknown> }> {
  const res =
    via === "bearer"
      ? await rq("/auth/session", { method: "POST", headers: bearer(githubToken) })
      : await rq("/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: githubToken }),
        });
  expect(res.status).toBe(200);
  const body = (await res.json()) as Record<string, unknown>;
  return { sessionToken: String(body.session_token), body };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/* -------------------------------------------------------------------------- */
/* 令牌格式与密钥（SessionTokenCodec / resolveSigningSeed）                     */
/* -------------------------------------------------------------------------- */

describe("SessionTokenCodec：gxs1 令牌格式、签名与校验", () => {
  it("签发格式 gxs1.<b64url_nopad payload>.<b64url_nopad sig>，可用 raw 公钥独立验签", () => {
    const seed = randomBytes(32).toString("base64");
    const codec = new SessionTokenCodec(seed);
    const payload = {
      sid: "11111111-2222-3333-4444-555555555555",
      sub: "gaubee",
      iat: 1_700_000_000,
      exp: 1_700_002_592,
    };
    const token = codec.sign(payload);
    const parts = token.split(".");
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe("gxs1");
    expect(parts[1]).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(parts[2]).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token.includes("=")).toBe(false);
    expect(Buffer.from(parts[2], "base64url")).toHaveLength(64);

    const decoded = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    expect(decoded).toEqual(payload);
    // 规范 base64url（无填充、无多余尾比特）
    expect(Buffer.from(parts[1], "base64url").toString("base64url")).toBe(parts[1]);
    expect(Buffer.from(parts[2], "base64url").toString("base64url")).toBe(parts[2]);

    // 用导出的 raw 32 字节公钥（与客户端内嵌公钥同格式）独立验签 ASCII `gxs1.<payload>`
    const pubB64Url = codec.publicKeyBase64Url();
    expect(pubB64Url).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rawPub = Buffer.from(pubB64Url, "base64url");
    expect(rawPub).toHaveLength(32);
    const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
    const pubKey = createPublicKey({
      key: Buffer.concat([spkiPrefix, rawPub]),
      format: "der",
      type: "spki",
    });
    const ok = cryptoVerify(
      null,
      Buffer.from(`gxs1.${parts[1]}`, "ascii"),
      pubKey,
      Buffer.from(parts[2], "base64url"),
    );
    expect(ok).toBe(true);

    const verified = codec.verify(token, 1_700_000_100);
    expect(verified).toEqual({ ok: true, payload });
  });

  it("过期、篡改签名、篡改 payload、换密钥、畸形格式全部拒绝", () => {
    const codec = new SessionTokenCodec(randomBytes(32).toString("base64"));
    const other = new SessionTokenCodec(randomBytes(32).toString("base64"));
    const now = 1_800_000_000;
    const token = codec.sign({ sid: "sid-1", sub: "gaubee", iat: now - 10, exp: now + 3600 });
    expect(codec.verify(token, now).ok).toBe(true);
    expect(codec.verify(token, now + 3600)).toEqual({ ok: false, reason: "expired" });

    const [p, payloadSeg, sigSeg] = token.split(".");
    // 篡改签名：翻转签名字节后按规范 base64url 重编码（保持格式合法、签名不匹配）
    const sigBytes = Buffer.from(sigSeg, "base64url");
    const flippedSig = Buffer.from(sigBytes);
    flippedSig[0] ^= 0xff;
    const tamperedSig = `${p}.${payloadSeg}.${flippedSig.toString("base64url")}`;
    expect(codec.verify(tamperedSig, now)).toEqual({ ok: false, reason: "bad_signature" });

    // 篡改 payload：伪造更长有效期（签名不再匹配）
    const forgedPayload = Buffer.from(
      JSON.stringify({ sid: "sid-1", sub: "gaubee", iat: now - 10, exp: now + 999999 }),
    ).toString("base64url");
    expect(codec.verify(`${p}.${forgedPayload}.${sigSeg}`, now)).toEqual({
      ok: false,
      reason: "bad_signature",
    });

    // 换密钥签发（同一 payload 另一套签名）→ 验签失败
    const forgedToken = other.sign({ sid: "sid-1", sub: "gaubee", iat: now - 10, exp: now + 3600 });
    expect(codec.verify(forgedToken, now)).toEqual({ ok: false, reason: "bad_signature" });

    // 畸形格式（空、缺段、多段、带填充、前缀错误）
    for (const bad of [
      "",
      "gxs1",
      "gxs1.onlytwo",
      "gxs1.a.b.c",
      "gxs2.a.b",
      `${p}.${payloadSeg}=.${sigSeg}`,
      `${p}.${payloadSeg}.${sigSeg}=`,
      `${p}.!!!.${sigSeg}`,
    ]) {
      expect(codec.verify(bad, now).ok).toBe(false);
    }
  });

  it("本地开发种子导出的公钥与客户端内嵌公钥一致（只读文件，不输出种子）", () => {
    const devSeedPath = join(
      process.env.HOME ?? "",
      ".config",
      "gaubee",
      "auth-session-signing-key.seed",
    );
    if (!existsSync(devSeedPath)) return; // CI / 干净环境无该文件时跳过
    const seed = readFileSync(devSeedPath, "utf8").trim();
    const codec = new SessionTokenCodec(seed);
    expect(codec.publicKeyBase64Url()).toBe("mOJ1J9VHLGNfjIsUMgADMBzGYiHWMEIsxkd1tuRhhc8");
  });

  it("无效 seed（非 base64/长度不足）报错且错误信息不含密钥原文", () => {
    const bad = "not-a-valid-seed-value";
    expect(() => new SessionTokenCodec(bad)).toThrowError(/32-byte Ed25519 seed/);
    try {
      new SessionTokenCodec(bad);
    } catch (err) {
      expect(String(err)).not.toContain(bad);
    }
    expect(() => new SessionTokenCodec(Buffer.alloc(31).toString("base64"))).toThrowError(
      /32-byte Ed25519 seed/,
    );
  });
});

describe("resolveSigningSeed：环境变量优先，缺省同目录密钥文件（0600）", () => {
  it("SESSION_SIGNING_KEY 优先于文件，不触碰文件", () => {
    const env = freshEnv();
    const keyDir = dirname(env.SESSION_DB_PATH!);
    const keyPath = join(keyDir, "session-signing-key");
    const fileSeed = randomBytes(32).toString("base64");
    writeFileSync(keyPath, fileSeed, { mode: 0o600 });

    const envSeed = randomBytes(32).toString("base64");
    const resolved = resolveSigningSeed({ ...env, SESSION_SIGNING_KEY: envSeed });
    expect(resolved.source).toBe("env");
    expect(resolved.seedBase64).toBe(envSeed);
    expect(resolved.keyPath).toBeNull();
    expect(readFileSync(keyPath, "utf8")).toBe(fileSeed);
  });

  it("缺省生成 session-signing-key（0600），再次解析复用同一 seed，已有文件收紧到 0600", () => {
    const env = freshEnv({ SESSION_SIGNING_KEY: undefined });
    const keyPath = join(dirname(env.SESSION_DB_PATH!), "session-signing-key");
    expect(existsSync(keyPath)).toBe(false);

    const first = resolveSigningSeed(env);
    expect(first.source).toBe("file");
    expect(first.keyPath).toBe(keyPath);
    expect(Buffer.from(first.seedBase64, "base64")).toHaveLength(32);
    expect(statSync(keyPath).mode & 0o777).toBe(0o600);

    const second = resolveSigningSeed(env);
    expect(second.source).toBe("file");
    expect(second.seedBase64).toBe(first.seedBase64);

    // 既有文件权限被放宽时会被收紧回 0600（内容不变）
    writeFileSync(keyPath, first.seedBase64, { mode: 0o644 });
    const relaxed = resolveSigningSeed(env);
    expect(relaxed.seedBase64).toBe(first.seedBase64);
    expect(statSync(keyPath).mode & 0o777).toBe(0o600);

    const codec1 = new SessionTokenCodec(first.seedBase64);
    const codec2 = new SessionTokenCodec(relaxed.seedBase64);
    expect(codec1.publicKeyBase64Url()).toBe(codec2.publicKeyBase64Url());
  });

  it("resolveSessionDbPath 默认 data/sessions.sqlite，可被配置覆盖", () => {
    expect(resolveSessionDbPath({})).toBe("data/sessions.sqlite");
    expect(resolveSessionDbPath({ SESSION_DB_PATH: "   " })).toBe("data/sessions.sqlite");
    expect(resolveSessionDbPath({ SESSION_DB_PATH: "/tmp/x.sqlite" })).toBe("/tmp/x.sqlite");
  });
});

/* -------------------------------------------------------------------------- */
/* 存储（SessionStore / GitHubIdentityCache）                                   */
/* -------------------------------------------------------------------------- */

describe("SessionStore：SQLite 表、CRUD、轮换、清理、持久化与权限", () => {
  it("create/find/touch/revoke 与持久化重开", () => {
    const dir = mkdtempSync(join(tmpdir(), "auth-store-test-"));
    const dbPath = join(dir, "nested", "deeper", "sessions.sqlite");
    const store = new SessionStore(dbPath);
    expect(existsSync(dbPath)).toBe(true);
    expect(statSync(dbPath).mode & 0o777).toBe(0o600);

    const token = "gxs1.test-token-abc";
    const tokenHash = sha256Hex(token);
    const created = store.create({
      id: "sid-1",
      tokenHash,
      login: "gaubee",
      name: "Gaubee",
      avatarUrl: "https://avatars/g.png",
      createdAt: 100,
      expiresAt: 1000,
    });
    expect(created.revokedAt).toBeNull();
    expect(store.findByTokenHash(tokenHash)).toEqual(created);
    expect(store.findById("sid-1")).toEqual(created);
    expect(store.findByTokenHash(sha256Hex("other"))).toBeNull();

    store.touch("sid-1", 550);
    expect(store.findById("sid-1")?.lastSeenAt).toBe(550);

    // DB 字节中不保存令牌原文（只有 sha256 hash）
    const raw = readFileSync(dbPath);
    expect(raw.includes(Buffer.from(token))).toBe(false);
    expect(raw.includes(Buffer.from(tokenHash))).toBe(true);

    store.close();

    const reopened = new SessionStore(dbPath);
    expect(reopened.findById("sid-1")?.tokenHash).toBe(tokenHash);
    expect(reopened.findById("sid-1")?.login).toBe("gaubee");
    expect(reopened.findById("sid-1")?.lastSeenAt).toBe(550);

    // 撤销：首次 true，再次 false；revokeByTokenHash 同理
    expect(reopened.revoke("sid-1", 700)).toBe(true);
    expect(reopened.revoke("sid-1", 701)).toBe(false);
    expect(reopened.findById("sid-1")?.revokedAt).toBe(700);
    expect(reopened.revokeByTokenHash(tokenHash, 702)).toBe(false);
    reopened.close();
  });

  it("rotate：事务内撤销旧会话并继承身份，旧会话/已撤销/不存在返回 null", () => {
    const dir = mkdtempSync(join(tmpdir(), "auth-store-test-"));
    const store = new SessionStore(join(dir, "sessions.sqlite"));
    const oldHash = sha256Hex("old-token");
    const newHash = sha256Hex("new-token");
    store.create({
      id: "sid-old",
      tokenHash: oldHash,
      login: "gaubee",
      name: "Gaubee",
      avatarUrl: "https://avatars/g.png",
      createdAt: 100,
      expiresAt: 1000,
    });
    const rotated = store.rotate("sid-old", {
      id: "sid-new",
      tokenHash: newHash,
      createdAt: 500,
      expiresAt: 2000,
    });
    expect(rotated).toMatchObject({
      id: "sid-new",
      tokenHash: newHash,
      login: "gaubee",
      name: "Gaubee",
      avatarUrl: "https://avatars/g.png",
      createdAt: 500,
      expiresAt: 2000,
      revokedAt: null,
    });
    expect(store.findByTokenHash(oldHash)?.revokedAt).toBe(500);
    expect(store.findByTokenHash(newHash)?.revokedAt).toBeNull();

    // 再次轮换旧会话（已撤销）→ null
    expect(
      store.rotate("sid-old", {
        id: "sid-x",
        tokenHash: sha256Hex("x"),
        createdAt: 600,
        expiresAt: 3000,
      }),
    ).toBeNull();
    expect(
      store.rotate("missing", {
        id: "sid-y",
        tokenHash: sha256Hex("y"),
        createdAt: 600,
        expiresAt: 3000,
      }),
    ).toBeNull();
    store.close();
  });

  it("cleanup：删除过期与已撤销，保留有效会话；支持保留期", () => {
    const dir = mkdtempSync(join(tmpdir(), "auth-store-test-"));
    const store = new SessionStore(join(dir, "sessions.sqlite"));
    const mk = (id: string, expiresAt: number) =>
      store.create({
        id,
        tokenHash: sha256Hex(`tok-${id}`),
        login: "gaubee",
        name: null,
        avatarUrl: null,
        createdAt: 10,
        expiresAt,
      });
    mk("expired", 100);
    mk("active", 5000);
    mk("revoked", 5000);
    store.revoke("revoked", 400);

    expect(store.cleanup(1000)).toBe(2);
    expect(store.findById("expired")).toBeNull();
    expect(store.findById("revoked")).toBeNull();
    expect(store.findById("active")).not.toBeNull();

    // 保留期：revoked_at 在保留期内保留
    mk("revoked-recent", 5000);
    store.revoke("revoked-recent", 1000);
    expect(store.cleanup(1500, 1000)).toBe(0); // cutoff = 500：revoked_at 1000 保留
    expect(store.findById("revoked-recent")).not.toBeNull();
    store.close();
  });
});

describe("GitHubIdentityCache：60s TTL 与上限容量", () => {
  it("按 token 哈希缓存，TTL 过期失效，超出上限淘汰最旧", () => {
    const cache = new GitHubIdentityCache(60_000, 3);
    const user = { login: "gaubee", name: "Gaubee", avatarUrl: null };
    cache.set("t1", user, 1000);
    expect(cache.get("t1", 1000 + 59_999)).toEqual(user);
    expect(cache.get("t1", 1000 + 60_000)).toBeNull(); // 到期即失效
    expect(cache.size).toBe(0);

    cache.set("a", { login: "a", name: null, avatarUrl: null }, 0);
    cache.set("b", { login: "b", name: null, avatarUrl: null }, 0);
    cache.set("c", { login: "c", name: null, avatarUrl: null }, 0);
    expect(cache.size).toBe(3);
    cache.set("d", { login: "d", name: null, avatarUrl: null }, 0);
    expect(cache.size).toBe(3);
    expect(cache.get("a", 0)).toBeNull(); // 最旧被淘汰
    expect(cache.get("d", 0)?.login).toBe("d");
    cache.clear();
    expect(cache.size).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
/* env 配置                                                                    */
/* -------------------------------------------------------------------------- */

describe("env：会话相关可选配置保持旧默认值不变", () => {
  it("loadEnv 默认值（旧必填/旧默认值不变）", () => {
    const loaded = loadEnv({ ...REQUIRED_ENV });
    expect(loaded.DESKTOP_REDIRECT_PORTS).toBe("36100-36199");
    expect(loaded.DESKTOP_URL_SCHEMES).toBe("gaubee-x");
    expect(loaded.PORTAL_ORIGINS).toBe("https://x.gaubee.com");
    expect(loaded.SESSION_DB_PATH).toBe("data/sessions.sqlite");
    expect(loaded.SESSION_SIGNING_KEY).toBeUndefined();
    expect(loaded.SESSION_TTL_DAYS).toBe("30");
    expect(loaded.CALLBACK_USER_TIMEOUT_MS).toBe("8000");
  });

  it("loadEnv 可选配置覆盖读取；缺必填仍抛错", () => {
    const loaded = loadEnv({
      ...REQUIRED_ENV,
      SESSION_DB_PATH: "/data/custom.sqlite",
      SESSION_SIGNING_KEY: "enV-seed",
      SESSION_TTL_DAYS: "7",
      CALLBACK_USER_TIMEOUT_MS: "1234",
    });
    expect(loaded.SESSION_DB_PATH).toBe("/data/custom.sqlite");
    expect(loaded.SESSION_SIGNING_KEY).toBe("enV-seed");
    expect(loaded.SESSION_TTL_DAYS).toBe("7");
    expect(loaded.CALLBACK_USER_TIMEOUT_MS).toBe("1234");

    expect(() =>
      loadEnv({ ...REQUIRED_ENV, OWNER_LOGIN: undefined as unknown as string }),
    ).toThrowError(/missing required env: OWNER_LOGIN/);
  });
});

/* -------------------------------------------------------------------------- */
/* R1 会话签发与校验                                                           */
/* -------------------------------------------------------------------------- */

describe("R1：POST /auth/session 签发与 GET /auth/session 快速校验", () => {
  it("POST Bearer：签发 gxs1 令牌、持久化会话、响应字段与签名符合契约", async () => {
    const env = freshEnv();
    const { calls } = stubFetch();
    const rq = makeApp(env);
    const before = Math.floor(Date.now() / 1000);

    const { sessionToken, body } = await issueSession(rq, "gh-token-owner");
    const after = Math.floor(Date.now() / 1000);

    expect(Object.keys(body).sort()).toEqual(["auth", "expires_at", "session_token", "user"]);
    expect(body.auth).toBe("session");
    expect(body.session_token).toBe(sessionToken);
    expect(body.expires_at).toBeGreaterThanOrEqual(before + 30 * 86400 - 1);
    expect(body.expires_at).toBeLessThanOrEqual(after + 30 * 86400 + 1);
    expect(body.user).toEqual({
      login: "gaubee",
      name: "Gaubee",
      avatar_url: "https://avatars/g.png",
      owner: true,
    });

    // fetch 桩断言：仅 1 次 GitHub /user，带正确 Bearer
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.github.com/user");
    expect(calls[0].method).toBe("GET");
    expect(calls[0].authorization).toBe("Bearer gh-token-owner");

    // 令牌格式 & 签名验证（独立使用 raw 公钥验签）
    const parts = sessionToken.split(".");
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe("gxs1");
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      sid: string;
      sub: string;
      iat: number;
      exp: number;
    };
    expect(Object.keys(payload).sort()).toEqual(["exp", "iat", "sid", "sub"]);
    expect(payload.sub).toBe("gaubee");
    expect(payload.exp).toBe(body.expires_at);
    expect(payload.iat).toBeGreaterThanOrEqual(before);
    expect(payload.iat).toBeLessThanOrEqual(after);

    const codec = new SessionTokenCodec(env.SESSION_SIGNING_KEY!);
    expect(codec.verify(sessionToken, before).ok).toBe(true);
    const rawPub = Buffer.from(codec.publicKeyBase64Url(), "base64url");
    const pubKey = createPublicKey({
      key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), rawPub]),
      format: "der",
      type: "spki",
    });
    expect(
      cryptoVerify(
        null,
        Buffer.from(`gxs1.${parts[1]}`, "ascii"),
        pubKey,
        Buffer.from(parts[2], "base64url"),
      ),
    ).toBe(true);

    // DB 记录：只存 hash，不存令牌原文
    const dbPath = env.SESSION_DB_PATH!;
    expect(statSync(dbPath).mode & 0o777).toBe(0o600);
    const store = new SessionStore(dbPath);
    const record = store.findById(payload.sid);
    expect(record).toMatchObject({
      id: payload.sid,
      tokenHash: sha256Hex(sessionToken),
      login: "gaubee",
      name: "Gaubee",
      avatarUrl: "https://avatars/g.png",
      createdAt: payload.iat,
      expiresAt: payload.exp,
      revokedAt: null,
    });
    expect(record?.lastSeenAt).not.toBeNull();
    expect(readFileSync(dbPath).includes(Buffer.from(sessionToken))).toBe(false);
    store.close();
  });

  it("POST JSON body `{token}` 同样可签发；TTL 可由 SESSION_TTL_DAYS 配置", async () => {
    const env = freshEnv({ SESSION_TTL_DAYS: "2" });
    const { calls } = stubFetch();
    const rq = makeApp(env);
    const now = Math.floor(Date.now() / 1000);
    const { body } = await issueSession(rq, "gh-token-body", "body");
    expect(calls).toHaveLength(1);
    expect(calls[0].authorization).toBe("Bearer gh-token-body");
    expect(body.expires_at).toBeGreaterThanOrEqual(now + 2 * 86400 - 1);
    expect(body.expires_at).toBeLessThanOrEqual(now + 2 * 86400 + 2);
  });

  it("POST 缺 token/无 Authorization → 401 且 0 次 GitHub 请求", async () => {
    const env = freshEnv();
    const { calls } = stubFetch();
    const rq = makeApp(env);
    const res = await rq("/auth/session", { method: "POST" });
    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);

    const res2 = await rq("/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res2.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("POST 非 Owner → 403 {error:'not owner'} 且不签发；GitHub 401 → 401", async () => {
    const env = freshEnv();
    stubFetch((call) => {
      expect(call.url).toBe("https://api.github.com/user");
      return Response.json({ login: "someone-else", name: "Someone" });
    });
    const rq = makeApp(env);
    const forbidden = await rq("/auth/session", { method: "POST", headers: bearer("gh-token-x") });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: "not owner" });
    const store = new SessionStore(env.SESSION_DB_PATH!);
    expect(store.findById("anything")).toBeNull();
    store.close();

    stubFetch(() => new Response("bad credentials", { status: 401 }));
    const rq2 = makeApp(freshEnv());
    const invalid = await rq2("/auth/session", { method: "POST", headers: bearer("gh-bad") });
    expect(invalid.status).toBe(401);
  });

  it("POST GitHub 不可达/5xx → 502；403 限流归 502（与 not owner 区分）", async () => {
    stubFetch(() => {
      throw new Error("network down");
    });
    const unreachable = await makeApp(freshEnv())("/auth/session", {
      method: "POST",
      headers: bearer("gh-token"),
    });
    expect(unreachable.status).toBe(502);

    stubFetch(() => new Response("oops", { status: 500 }));
    const serverError = await makeApp(freshEnv())("/auth/session", {
      method: "POST",
      headers: bearer("gh-token"),
    });
    expect(serverError.status).toBe(502);

    stubFetch(() => new Response("rate limited", { status: 403 }));
    const rateLimited = await makeApp(freshEnv())("/auth/session", {
      method: "POST",
      headers: bearer("gh-token"),
    });
    expect(rateLimited.status).toBe(502);
  });

  it("GET /auth/session：仅本地签名+DB 校验，GitHub 0 次请求，返回约定结构", async () => {
    const env = freshEnv();
    const { calls } = stubFetch();
    const rq = makeApp(env);
    const { sessionToken, body: issued } = await issueSession(rq, "gh-token-owner");
    expect(calls).toHaveLength(1);

    // 之后的 GET 不得触网：把 fetch 换成直接抛错的桩
    const callsAfter = stubFetch(() => {
      throw new Error("must not call GitHub for GET /auth/session");
    }).calls;
    const before = Math.floor(Date.now() / 1000);
    const res = await rq("/auth/session", { headers: bearer(sessionToken) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      auth: string;
      session: Record<string, unknown>;
    };
    expect(body.ok).toBe(true);
    expect(body.auth).toBe("session");
    const s = body.session;
    expect(Object.keys(s).sort()).toEqual([
      "avatar_url",
      "created_at",
      "expires_at",
      "id",
      "login",
      "name",
      "owner",
    ]);
    expect(s).toMatchObject({
      login: "gaubee",
      name: "Gaubee",
      avatar_url: "https://avatars/g.png",
      owner: true,
      expires_at: issued.expires_at,
    });
    expect(typeof s.id).toBe("string");
    expect(s.created_at).toBeGreaterThanOrEqual(before - 5);
    expect(callsAfter).toHaveLength(0);
  });

  it("GET /auth/session：无效/畸形/篡改/伪造/过期 → 401，且零 GitHub 请求", async () => {
    const env = freshEnv();
    stubFetch();
    const rq = makeApp(env);
    const { sessionToken } = await issueSession(rq, "gh-token-owner");
    const { calls } = stubFetch(() => {
      throw new Error("must not call GitHub");
    });

    const [p, payloadSeg, sigSeg] = sessionToken.split(".");
    const tampered = `${p}.${payloadSeg}.${sigSeg.slice(0, -1)}${sigSeg.endsWith("A") ? "B" : "A"}`;

    for (const token of [
      "not-a-token",
      "gxs1.bad",
      "gxs1.a.b.c",
      tampered,
      // 自签但 DB 中不存在的合法令牌
      new SessionTokenCodec(env.SESSION_SIGNING_KEY!).sign({
        sid: "ghost",
        sub: "gaubee",
        iat: 100,
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
      // 其它密钥签发的令牌
      new SessionTokenCodec(randomBytes(32).toString("base64")).sign({
        sid: "ghost",
        sub: "gaubee",
        iat: 100,
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ]) {
      const res = await rq("/auth/session", { headers: bearer(token) });
      expect(res.status).toBe(401);
      const payload = (await res.json()) as { error?: string };
      expect(typeof payload.error).toBe("string");
    }
    const noAuth = await rq("/auth/session");
    expect(noAuth.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("GET /auth/session：令牌过期（含 DB 中记录）→ 401", async () => {
    const env = freshEnv();
    const seed = env.SESSION_SIGNING_KEY!;
    const codec = new SessionTokenCodec(seed);
    const now = Math.floor(Date.now() / 1000);
    const expiredToken = codec.sign({
      sid: "sid-expired",
      sub: "gaubee",
      iat: now - 100,
      exp: now - 10,
    });
    const store = new SessionStore(env.SESSION_DB_PATH!);
    store.create({
      id: "sid-expired",
      tokenHash: sha256Hex(expiredToken),
      login: "gaubee",
      name: null,
      avatarUrl: null,
      createdAt: now - 100,
      expiresAt: now - 10,
    });
    store.close();

    const { calls } = stubFetch(() => {
      throw new Error("must not call GitHub");
    });
    const res = await makeApp(env)("/auth/session", { headers: bearer(expiredToken) });
    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("未配置 SESSION_SIGNING_KEY：自动生成 0600 密钥文件与 0600 DB；重启复用同密钥会话仍有效", async () => {
    const dir = mkdtempSync(join(tmpdir(), "auth-session-keyfile-"));
    const env = freshEnv({
      SESSION_SIGNING_KEY: undefined,
      SESSION_DB_PATH: join(dir, "nested", "sessions.sqlite"),
    });
    const { calls } = stubFetch();
    const rq = makeApp(env);
    const { sessionToken } = await issueSession(rq, "gh-token-owner");
    expect(calls).toHaveLength(1);

    const keyPath = join(dirname(env.SESSION_DB_PATH!), "session-signing-key");
    expect(existsSync(keyPath)).toBe(true);
    expect(statSync(keyPath).mode & 0o777).toBe(0o600);
    expect(statSync(env.SESSION_DB_PATH!).mode & 0o777).toBe(0o600);
    const keyContent = readFileSync(keyPath, "utf8").trim();
    expect(Buffer.from(keyContent, "base64")).toHaveLength(32);

    // 模拟重启：全新 app 实例 + 无 GitHub 请求
    const { calls: restartCalls } = stubFetch(() => {
      throw new Error("must not call GitHub after restart");
    });
    const rq2 = makeApp(env);
    const res = await rq2("/auth/session", { headers: bearer(sessionToken) });
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { ok: boolean; session: { login: string } };
    expect(payload.ok).toBe(true);
    expect(payload.session.login).toBe("gaubee");
    expect(restartCalls).toHaveLength(0);
    expect(readFileSync(keyPath, "utf8").trim()).toBe(keyContent);
    expect(basename(keyPath)).toBe("session-signing-key");
  });
});

/* -------------------------------------------------------------------------- */
/* R2 生命周期                                                                 */
/* -------------------------------------------------------------------------- */

describe("R2：logout / refresh 轮换与日志脱敏", () => {
  it("POST /auth/logout：立即撤销，幂等 200（未知/无效/缺失令牌同样 200）", async () => {
    const env = freshEnv();
    stubFetch();
    const rq = makeApp(env);
    const { sessionToken } = await issueSession(rq, "gh-token-owner");

    const out = await rq("/auth/logout", { method: "POST", headers: bearer(sessionToken) });
    expect(out.status).toBe(200);
    expect(await out.json()).toEqual({ ok: true });

    // 撤销后 /auth/session 与 /auth/whoami 都 401，且不触网
    const { calls } = stubFetch(() => {
      throw new Error("must not call GitHub");
    });
    expect((await rq("/auth/session", { headers: bearer(sessionToken) })).status).toBe(401);
    expect((await rq("/auth/whoami", { headers: bearer(sessionToken) })).status).toBe(401);
    expect(calls).toHaveLength(0);

    // 幂等：重复 logout / 未知令牌 / 无令牌
    for (const init of [
      { method: "POST", headers: bearer(sessionToken) },
      { method: "POST", headers: bearer("unknown-token") },
      { method: "POST", headers: bearer("gxs1.malformed") },
      { method: "POST" },
    ] as RequestInit[]) {
      const res = await rq("/auth/logout", init);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
  });

  it("POST /auth/session/refresh：换发新令牌并撤销旧令牌；旧令牌立即失效；零 GitHub 请求", async () => {
    const env = freshEnv();
    stubFetch();
    const rq = makeApp(env);
    const { sessionToken: oldToken } = await issueSession(rq, "gh-token-owner");
    const { calls } = stubFetch(() => {
      throw new Error("must not call GitHub for refresh");
    });

    const refreshed = await rq("/auth/session/refresh", {
      method: "POST",
      headers: bearer(oldToken),
    });
    expect(refreshed.status).toBe(200);
    const body = (await refreshed.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["auth", "expires_at", "session_token", "user"]);
    expect(body.auth).toBe("session");
    const newToken = String(body.session_token);
    expect(newToken).not.toBe(oldToken);
    expect(newToken.startsWith("gxs1.")).toBe(true);
    expect(body.user).toEqual({
      login: "gaubee",
      name: "Gaubee",
      avatar_url: "https://avatars/g.png",
      owner: true,
    });
    expect(calls).toHaveLength(0);

    // 旧令牌：/auth/session 401、/auth/whoami 401、再次 refresh 401
    expect((await rq("/auth/session", { headers: bearer(oldToken) })).status).toBe(401);
    expect((await rq("/auth/whoami", { headers: bearer(oldToken) })).status).toBe(401);
    expect(
      (await rq("/auth/session/refresh", { method: "POST", headers: bearer(oldToken) })).status,
    ).toBe(401);

    // 新令牌：/auth/session 200 且 id 是新会话
    const check = await rq("/auth/session", { headers: bearer(newToken) });
    expect(check.status).toBe(200);
    const checked = (await check.json()) as { session: { id: string; expires_at: number } };
    expect(checked.session.expires_at).toBe(body.expires_at);

    // 刷新无效/缺失令牌 → 401
    expect(
      (await rq("/auth/session/refresh", { method: "POST", headers: bearer("bad") })).status,
    ).toBe(401);
    expect((await rq("/auth/session/refresh", { method: "POST" })).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("日志与错误响应均不包含 GitHub token 或会话令牌", async () => {
    const secretGhToken = "ghp_SUPERSECRET_GITHUB_TOKEN_123456";
    const env = freshEnv();
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    });
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    });
    stubFetch();
    const rq = makeApp(env);

    const issued = await issueSession(rq, secretGhToken);
    await rq("/auth/session", { headers: bearer(issued.sessionToken) });
    await rq("/auth/whoami", { headers: bearer(issued.sessionToken) });
    const refreshRes = await rq("/auth/session/refresh", {
      method: "POST",
      headers: bearer(issued.sessionToken),
    });
    const refreshedToken = String(
      ((await refreshRes.json()) as { session_token: string }).session_token,
    );
    await rq("/auth/session", { headers: bearer(issued.sessionToken) }); // 旧令牌失效响应
    await rq("/auth/whoami", { headers: bearer("gxs1.tampered.token") });
    await rq("/auth/logout", { method: "POST", headers: bearer(refreshedToken) });

    const joinedLogs = logs.join("\n");
    expect(joinedLogs).not.toContain(secretGhToken);
    expect(joinedLogs).not.toContain(issued.sessionToken);
    expect(joinedLogs).not.toContain(refreshedToken);
    // 审计日志仍应存在（初始化/其他审计不因脱敏消失）
    for (const line of logs) {
      expect(line).not.toContain(secretGhToken);
      expect(line).not.toContain(issued.sessionToken);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* 身份缓存与 whoami 兼容                                                       */
/* -------------------------------------------------------------------------- */

describe("GitHub 身份缓存与 GET /auth/whoami 兼容路径", () => {
  it("同一 GitHub token 60s 内重复 POST /auth/session 与 whoami 不重复请求 GitHub", async () => {
    const env = freshEnv();
    const { calls } = stubFetch();
    const rq = makeApp(env);

    const first = await issueSession(rq, "gh-token-cached");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.github.com/user");
    expect(calls[0].authorization).toBe("Bearer gh-token-cached");

    // 同一 app 实例内：再次 POST /auth/session、legacy whoami 均命中缓存 → 0 次新增请求
    await issueSession(rq, "gh-token-cached");
    const who = await rq("/auth/whoami", { headers: bearer("gh-token-cached") });
    expect(who.status).toBe(200);
    const whoBody = (await who.json()) as Record<string, unknown>;
    expect(whoBody).toMatchObject({
      login: "gaubee",
      name: "Gaubee",
      avatar_url: "https://avatars/g.png",
      owner: true,
    });
    expect("auth" in whoBody).toBe(false);
    expect(calls).toHaveLength(1);

    // 不同 token → 另一次请求
    await issueSession(rq, "gh-token-other");
    expect(calls).toHaveLength(2);

    // 会话令牌访问 whoami：0 次请求，带 auth:"session"
    const { calls: sessionCalls } = stubFetch(() => {
      throw new Error("session whoami must not call GitHub");
    });
    const sessionWho = await rq("/auth/whoami", { headers: bearer(first.sessionToken) });
    expect(sessionWho.status).toBe(200);
    expect(await sessionWho.json()).toMatchObject({
      login: "gaubee",
      name: "Gaubee",
      avatar_url: "https://avatars/g.png",
      owner: true,
      auth: "session",
    });
    expect(sessionCalls).toHaveLength(0);
  });

  it("legacy whoami 保持 401/403/502 映射；gxs1 无效令牌 401 且零 GitHub 请求", async () => {
    // 无 token
    stubFetch();
    const rq0 = makeApp(freshEnv());
    expect((await rq0("/auth/whoami")).status).toBe(401);

    // 401
    stubFetch(() => new Response("bad", { status: 401 }));
    expect((await makeApp(freshEnv())("/auth/whoami", { headers: bearer("gh-bad") })).status).toBe(
      401,
    );

    // 403
    stubFetch(() => new Response("rate limit", { status: 403 }));
    expect((await makeApp(freshEnv())("/auth/whoami", { headers: bearer("gh-bad") })).status).toBe(
      403,
    );

    // 不可达 → 502
    stubFetch(() => {
      throw new Error("unreachable");
    });
    expect((await makeApp(freshEnv())("/auth/whoami", { headers: bearer("gh-bad") })).status).toBe(
      502,
    );

    // GitHub 响应缺 login → 502
    stubFetch(() => Response.json({ message: "weird" }));
    expect((await makeApp(freshEnv())("/auth/whoami", { headers: bearer("gh-bad") })).status).toBe(
      502,
    );

    // 会话前缀但无效：本地 401，绝不请求 GitHub
    const { calls } = stubFetch(() => {
      throw new Error("gxs1 prefix must never touch GitHub");
    });
    const rq = makeApp(freshEnv());
    for (const tok of ["gxs1.", "gxs1.a.b", "gxs1.bad.sig"]) {
      const res = await rq("/auth/whoami", { headers: bearer(tok) });
      expect(res.status).toBe(401);
    }
    expect(calls).toHaveLength(0);
  });

  it("legacy whoami 非 owner → owner=false", async () => {
    stubFetch(() => Response.json({ login: "someone", name: null }));
    const res = await makeApp(freshEnv())("/auth/whoami", { headers: bearer("gh-token") });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ login: "someone", owner: false });
  });
});

/* -------------------------------------------------------------------------- */
/* R3 OAuth 回调                                                               */
/* -------------------------------------------------------------------------- */

describe("R3：OAuth 回调携带 auth_session/auth_login，direct=1 快速交接，失败回退", () => {
  it("desktop direct=1：state 带 direct，回调成功 302 到 loopback fragment 三字段，会话可用", async () => {
    const env = freshEnv();
    const { calls } = stubFetch();
    const rq = makeApp(env);

    const flow = await startOAuthFlow(rq, "/auth/github?port=36123&direct=1");
    expect(flow.state).toContain(":desktop:36123:direct");
    expect(flow.cookie).toContain("gh_oauth_state=");

    const res = await finishCallback(rq, flow.state, flow.cookie);
    expect(res.status).toBe(302);
    const location = res.headers.get("location") ?? "";
    expect(location.startsWith("http://127.0.0.1:36123/#")).toBe(true);
    const fragment = fragmentParams(location);
    expect(fragment.get("auth_token")).toBe("gh-token-1");
    expect(fragment.get("auth_session")).toMatch(/^gxs1\./);
    expect(fragment.get("auth_login")).toBe("gaubee");

    // fetch 桩断言：token 交换 POST + 一次 GitHub /user
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "POST https://github.com/login/oauth/access_token",
      "GET https://api.github.com/user",
    ]);
    expect(calls[1].authorization).toBe("Bearer gh-token-1");

    // 回调签发的会话可用 GET /auth/session 校验（零新增 GitHub 请求）
    const sessionToken = fragment.get("auth_session")!;
    const check = await rq("/auth/session", { headers: bearer(sessionToken) });
    expect(check.status).toBe(200);
    const body = (await check.json()) as {
      ok: boolean;
      auth: string;
      session: { login: string; owner: boolean };
    };
    expect(body).toMatchObject({
      ok: true,
      auth: "session",
      session: { login: "gaubee", owner: true },
    });
    expect(calls).toHaveLength(2);
  });

  it("desktop direct=1 失败（token 交换 500）→ 302 到 loopback /#auth_error=<reason>", async () => {
    const env = freshEnv();
    stubFetch((call) => {
      if (call.url === "https://github.com/login/oauth/access_token") {
        return new Response("upstream down", { status: 500 });
      }
      return defaultGitHubResponse(call.url);
    });
    const rq = makeApp(env);
    const flow = await startOAuthFlow(rq, "/auth/github?port=36123&direct=1");
    const res = await finishCallback(rq, flow.state, flow.cookie);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      "http://127.0.0.1:36123/#auth_error=token_exchange_500",
    );
  });

  it("desktop 非 direct：保持 200 HTML 落地页，location.replace 目标带三字段", async () => {
    const env = freshEnv();
    stubFetch();
    const rq = makeApp(env);
    const flow = await startOAuthFlow(rq, "/auth/github?port=36123");
    expect(flow.state).toBe(`${flow.state.split(":")[0]}:desktop:36123`);
    const res = await finishCallback(rq, flow.state, flow.cookie);
    expect(res.status).toBe(200);
    const html = await res.text();
    const match = html.match(/location\.replace\(("(?:[^"\\]|\\.)*")\)/);
    expect(match).not.toBeNull();
    const target = JSON.parse(match![1]) as string;
    expect(target.startsWith("http://127.0.0.1:36123/#")).toBe(true);
    const fragment = fragmentParams(target);
    expect(fragment.get("auth_token")).toBe("gh-token-1");
    expect(fragment.get("auth_session")).toMatch(/^gxs1\./);
    expect(fragment.get("auth_login")).toBe("gaubee");
  });

  it("scheme：intent:// 与直连 scheme URL 的 query 带三字段并保留 nonce，会话可校验", async () => {
    const env = freshEnv();
    stubFetch();
    const rq = makeApp(env);
    const flow = await startOAuthFlow(rq, "/auth/github?scheme=gaubee-x&nonce=nonce_12345");
    expect(flow.state).toContain(":scheme:gaubee-x:nonce_12345");
    const res = await finishCallback(rq, flow.state, flow.cookie);
    expect(res.status).toBe(200);
    const html = await res.text();

    const intentMatch = html.match(/intent:\/\/auth\?([^#"]+)#Intent/);
    expect(intentMatch).not.toBeNull();
    // HTML 属性里 & 被转义为 &amp;（href），script 里是原始 &；统一反转义后解析
    const intentParams = new URLSearchParams(intentMatch![1].replace(/&amp;/g, "&"));
    expect(intentParams.get("auth_token")).toBe("gh-token-1");
    expect(intentParams.get("auth_session")).toMatch(/^gxs1\./);
    expect(intentParams.get("auth_login")).toBe("gaubee");
    expect(intentParams.get("nonce")).toBe("nonce_12345");
    expect(html).toContain("scheme=gaubee-x");
    expect(html).toContain("package=com.gaubee.x");

    const directMatch = html.match(/gaubee-x:\/\/auth\?([^"\\]+)/);
    expect(directMatch).not.toBeNull();
    const directParams = new URLSearchParams(directMatch![1].replace(/&amp;/g, "&"));
    expect(directParams.get("auth_token")).toBe("gh-token-1");
    expect(directParams.get("auth_session")).toBe(intentParams.get("auth_session"));
    expect(directParams.get("auth_login")).toBe("gaubee");
    expect(directParams.get("nonce")).toBe("nonce_12345");

    const check = await rq("/auth/session", {
      headers: bearer(intentParams.get("auth_session")!),
    });
    expect(check.status).toBe(200);
  });

  it("portal：redirect fragment 带三字段，会话可校验", async () => {
    const env = freshEnv();
    stubFetch();
    const rq = makeApp(env);
    const flow = await startOAuthFlow(rq, "/auth/github?origin=https%3A%2F%2Fx.gaubee.com");
    expect(flow.state).toContain(":portal:0");
    const res = await finishCallback(rq, flow.state, flow.cookie);
    expect(res.status).toBe(302);
    const location = res.headers.get("location") ?? "";
    expect(location.startsWith("https://x.gaubee.com/#")).toBe(true);
    const fragment = fragmentParams(location);
    expect(fragment.get("auth_token")).toBe("gh-token-1");
    expect(fragment.get("auth_session")).toMatch(/^gxs1\./);
    expect(fragment.get("auth_login")).toBe("gaubee");

    const check = await rq("/auth/session", { headers: bearer(fragment.get("auth_session")!) });
    expect(check.status).toBe(200);
  });

  it("回调 GitHub 用户资料失败：desktop/scheme/portal/direct 均只回退 auth_token 旧字段", async () => {
    let tokenCalls = 0;
    // desktop HTML
    {
      const env = freshEnv();
      stubFetch((call) => {
        if (call.url === "https://api.github.com/user") return new Response("err", { status: 503 });
        return defaultGitHubResponse(call.url);
      });
      const rq = makeApp(env);
      const flow = await startOAuthFlow(rq, "/auth/github?port=36123");
      const res = await finishCallback(rq, flow.state, flow.cookie);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain("#auth_token=gh-token-1");
      expect(html).not.toContain("auth_session");
      expect(html).not.toContain("auth_login");
      // 失效回退不应写入会话
      const store = new SessionStore(env.SESSION_DB_PATH!);
      expect(store.findById("x")).toBeNull();
      store.close();
    }
    // scheme
    {
      stubFetch((call) => {
        if (call.url === "https://api.github.com/user") return new Response("err", { status: 503 });
        return defaultGitHubResponse(call.url);
      });
      const rq = makeApp(freshEnv());
      const flow = await startOAuthFlow(rq, "/auth/github?scheme=gaubee-x&nonce=nonce_12345");
      const res = await finishCallback(rq, flow.state, flow.cookie);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain("intent://auth?auth_token=gh-token-1&nonce=nonce_12345");
      expect(html).not.toContain("auth_session");
    }
    // portal：旧流程完全一致
    {
      stubFetch((call) => {
        if (call.url === "https://api.github.com/user") return new Response("err", { status: 503 });
        return defaultGitHubResponse(call.url);
      });
      const rq = makeApp(freshEnv());
      const flow = await startOAuthFlow(rq, "/auth/github?origin=https%3A%2F%2Fx.gaubee.com");
      const res = await finishCallback(rq, flow.state, flow.cookie);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("https://x.gaubee.com/#auth_token=gh-token-1");
    }
    // direct=1：回退仍 302，只带 auth_token
    {
      stubFetch((call) => {
        if (call.url === "https://api.github.com/user") return new Response("err", { status: 401 });
        tokenCalls += 1;
        return defaultGitHubResponse(call.url);
      });
      const rq = makeApp(freshEnv());
      const flow = await startOAuthFlow(rq, "/auth/github?port=36123&direct=1");
      const res = await finishCallback(rq, flow.state, flow.cookie);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("http://127.0.0.1:36123/#auth_token=gh-token-1");
    }
    expect(tokenCalls).toBeGreaterThanOrEqual(1);
  });

  it("回调非 Owner：不签发会话，只回退旧字段（portal）", async () => {
    stubFetch((call) => {
      if (call.url === "https://api.github.com/user") return Response.json({ login: "someone" });
      return defaultGitHubResponse(call.url);
    });
    const rq = makeApp(freshEnv());
    const flow = await startOAuthFlow(rq, "/auth/github?origin=https%3A%2F%2Fx.gaubee.com");
    const res = await finishCallback(rq, flow.state, flow.cookie);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://x.gaubee.com/#auth_token=gh-token-1");
  });

  it("CALLBACK_USER_TIMEOUT_MS：GitHub /user 超时自动回退旧流程（不阻塞回调）", async () => {
    const env = freshEnv({ CALLBACK_USER_TIMEOUT_MS: "40" });
    stubFetch((call) => {
      if (call.url === "https://github.com/login/oauth/access_token") {
        return Response.json({ access_token: "gh-token-1" });
      }
      if (call.url === "https://api.github.com/user") {
        return new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => resolve(Response.json({ login: "gaubee" })), 400);
          call.signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new Error("aborted"));
          });
        });
      }
      return defaultGitHubResponse(call.url);
    });
    const rq = makeApp(env);
    const flow = await startOAuthFlow(rq, "/auth/github?port=36123&direct=1");
    const started = Date.now();
    const res = await finishCallback(rq, flow.state, flow.cookie);
    const elapsed = Date.now() - started;
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("http://127.0.0.1:36123/#auth_token=gh-token-1");
    expect(elapsed).toBeLessThan(1000);
  });

  it("回调会话签发失败（DB/密钥初始化失败）仍回退旧流程；POST /auth/session 返回 500", async () => {
    const env = freshEnv({ SESSION_SIGNING_KEY: undefined });
    const blockerPath = join(dirname(env.SESSION_DB_PATH!), "blocker-file");
    writeFileSync(blockerPath, "x");
    env.SESSION_DB_PATH = join(blockerPath, "sessions.sqlite");

    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    });
    stubFetch();
    const rq = makeApp(env);
    const flow = await startOAuthFlow(rq, "/auth/github?origin=https%3A%2F%2Fx.gaubee.com");
    const res = await finishCallback(rq, flow.state, flow.cookie);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://x.gaubee.com/#auth_token=gh-token-1");

    const post = await rq("/auth/session", { method: "POST", headers: bearer("gh-token-1") });
    expect(post.status).toBe(500);
    const body = (await post.json()) as { error?: string };
    expect(body.error).toBe("session storage unavailable");
    // 初始化失败有审计日志，但不含 seed/token
    expect(logs.some((line) => line.includes("auth.session_init_failed"))).toBe(true);
    expect(logs.join("\n")).not.toContain("gh-token-1");
  });

  it("parseDesktopState 兼容 direct 标记，其余 state 形状不变", async () => {
    const { parseDesktopState } = await import("../src/app");
    expect(parseDesktopState("a:desktop:36123")).toEqual({ port: 36123 });
    expect(parseDesktopState("a:desktop:36123:direct")).toEqual({ port: 36123, direct: true });
    expect(parseDesktopState("a:desktop:36123:other")).toBeNull();
    expect(parseDesktopState("a:desktop:36123:direct:extra")).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* CORS                                                                        */
/* -------------------------------------------------------------------------- */

describe("CORS：allowHeaders 保持含 Authorization，会话接口可跨域预检", () => {
  it("OPTIONS /auth/session 预检返回 Authorization 允许头", async () => {
    const env = freshEnv();
    const rq = makeApp(env);
    const res = await rq("/auth/session", {
      method: "OPTIONS",
      headers: {
        Origin: "https://gaubee.com",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    });
    expect(res.status).toBe(204);
    const allowHeaders = (res.headers.get("access-control-allow-headers") ?? "").toLowerCase();
    expect(allowHeaders).toContain("authorization");
    expect(allowHeaders).toContain("content-type");
    expect((res.headers.get("access-control-allow-methods") ?? "").toUpperCase()).toContain("POST");
    expect(res.headers.get("access-control-allow-origin")).toBe("https://gaubee.com");
  });
});
