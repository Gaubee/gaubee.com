/**
 * bench-session.ts —— 会话校验性能基准（可重复本地运行）。
 *
 * 用法：cd auth-server && bun scripts/bench-session.ts
 *
 * 做的事：
 * 1. 起真实本地 HTTP 服务（Bun.serve + createApp，随机端口，临时 DB/密钥目录）；
 * 2. 仅拦截 `api.github.com/user`（用于证明零请求 + 模拟旧路径 500ms GitHub 延迟），
 *    其余 fetch（含本地 HTTP 客户端请求）透传原生 fetch；
 * 3. 测量 GET /auth/session（会话令牌）与 GET /auth/whoami（会话令牌）的单次耗时/p50，
 *    并断言期间 GitHub 请求次数为 0；
 * 4. 对比旧 whoami 路径（GitHub token、每次未命中缓存、桩延迟 500ms）的耗时；
 * 5. finally 关闭服务，不残留进程。
 */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createApp } from "../src/app";
import type { Env } from "../src/env";
import { GeoRulesStore } from "../src/geo-store";

const dir = mkdtempSync(join(tmpdir(), "auth-bench-"));
const env: Env = {
  APP_ORIGIN: "https://gaubee.com",
  WORKER_ORIGIN: "https://auth.gaubee.com",
  ENVIRONMENT: "production",
  OWNER_LOGIN: "gaubee",
  GITHUB_CLIENT_ID: "bench-client",
  GITHUB_CLIENT_SECRET: "bench-secret",
  DESKTOP_REDIRECT_PORTS: "36100-36199",
  DESKTOP_URL_SCHEMES: "gaubee-x",
  PORTAL_ORIGINS: "https://x.gaubee.com",
  GEO_RULES_PATH: join(dir, "geo-rules.json"),
  SESSION_DB_PATH: join(dir, "sessions.sqlite"),
  SESSION_SIGNING_KEY: randomBytes(32).toString("base64"),
  SESSION_TTL_DAYS: "30",
  CALLBACK_USER_TIMEOUT_MS: "8000",
};

const realFetch = globalThis.fetch;
let githubCalls = 0;
let githubDelayMs = 0;
let legacyFailures = 0;

async function githubStub(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url =
    typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (url === "https://api.github.com/user") {
    githubCalls += 1;
    if (githubDelayMs > 0) await Bun.sleep(githubDelayMs);
    const auth = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    ).get("authorization");
    if (!auth || !auth.startsWith("Bearer gh-")) {
      legacyFailures += 1;
      return new Response("bad credentials", { status: 401 });
    }
    return Response.json({
      login: "gaubee",
      name: "Gaubee",
      avatar_url: "https://avatars/g.png",
    });
  }
  return realFetch(input, init);
}
globalThis.fetch = githubStub as typeof fetch;

function percentile(samples: number[], p: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

function stats(samples: number[]) {
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  return {
    n: samples.length,
    mean_ms: Number(mean.toFixed(3)),
    p50_ms: Number(percentile(samples, 0.5).toFixed(3)),
    p95_ms: Number(percentile(samples, 0.95).toFixed(3)),
    min_ms: Number(Math.min(...samples).toFixed(3)),
    max_ms: Number(Math.max(...samples).toFixed(3)),
  };
}

async function measure(url: string, headers: HeadersInit, n: number, warmup = 10) {
  for (let i = 0; i < warmup; i++) {
    const res = await realFetch(url, { headers });
    if (!res.ok) throw new Error(`warmup ${url} -> ${res.status}`);
  }
  const samples: number[] = [];
  for (let i = 0; i < n; i++) {
    const started = performance.now();
    const res = await realFetch(url, { headers });
    const elapsed = performance.now() - started;
    if (!res.ok) throw new Error(`measure ${url} -> ${res.status}`);
    await res.arrayBuffer();
    samples.push(elapsed);
  }
  return stats(samples);
}

const app = createApp(env, new GeoRulesStore(env.GEO_RULES_PATH!));
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: (request) => app.fetch(request, env),
});
const base = `http://127.0.0.1:${server.port}`;

try {
  // 1) 签发一个会话（GitHub 桩瞬时返回，仅此一次请求）
  githubDelayMs = 0;
  const beforeIssue = githubCalls;
  const issuedRes = await realFetch(`${base}/auth/session`, {
    method: "POST",
    headers: { Authorization: "Bearer gh-bench-session-token" },
  });
  if (!issuedRes.ok) throw new Error(`POST /auth/session -> ${issuedRes.status}`);
  const issued = (await issuedRes.json()) as { session_token: string };
  if (githubCalls - beforeIssue !== 1) {
    throw new Error(`expected 1 GitHub call on issuance, got ${githubCalls - beforeIssue}`);
  }

  // 2) GET /auth/session：本地签名 + DB，零 GitHub 请求
  const sessionCallsBefore = githubCalls;
  const sessionStats = await measure(
    `${base}/auth/session`,
    { Authorization: `Bearer ${issued.session_token}` },
    200,
  );
  const sessionGithubCalls = githubCalls - sessionCallsBefore;

  // 3) GET /auth/whoami（会话令牌）：本地快速路径，零 GitHub 请求
  const whoamiCallsBefore = githubCalls;
  const whoamiSessionStats = await measure(
    `${base}/auth/whoami`,
    { Authorization: `Bearer ${issued.session_token}` },
    200,
  );
  const whoamiSessionGithubCalls = githubCalls - whoamiCallsBefore;

  // 4) 旧 whoami 路径对比：每次用新的 GitHub token（强制未命中 60s 身份缓存），桩延迟 500ms
  githubDelayMs = 500;
  const legacyCallsBefore = githubCalls;
  const legacyStats = await measure(
    `${base}/auth/whoami`,
    { Authorization: "Bearer gh-bench-legacy-token" },
    7,
    0,
  );
  const legacyGithubCalls = githubCalls - legacyCallsBefore;

  // 为模拟「每次依赖 GitHub」：用不同 token 逐个采样（缓存 key 不同），测量单次延迟
  const legacyUniqueSamples: number[] = [];
  for (let i = 0; i < 7; i++) {
    const started = performance.now();
    const res = await realFetch(`${base}/auth/whoami`, {
      headers: { Authorization: `Bearer gh-bench-legacy-unique-${i}` },
    });
    const elapsed = performance.now() - started;
    if (!res.ok) throw new Error(`legacy whoami -> ${res.status}`);
    await res.arrayBuffer();
    legacyUniqueSamples.push(elapsed);
  }
  const legacyUniqueStats = stats(legacyUniqueSamples);
  const legacyUniqueCalls = githubCalls - legacyCallsBefore - legacyGithubCalls;

  const report = {
    benchmark: "session-fastpath-vs-legacy-github-whoami",
    at: new Date().toISOString(),
    server: `Bun ${Bun.version} / ${base}`,
    github_stub_delay_ms: 500,
    get_auth_session: {
      ...sessionStats,
      github_calls_during_measure: sessionGithubCalls,
    },
    get_auth_whoami_session: {
      ...whoamiSessionStats,
      github_calls_during_measure: whoamiSessionGithubCalls,
    },
    legacy_whoami_github_token_cached_after_first: {
      ...legacyStats,
      github_calls_total: legacyGithubCalls,
      note: "同一 token 第二次起命中 60s 身份缓存；下方 legacy_unique_token 才是每次依赖 GitHub 的真实延迟",
    },
    legacy_whoami_github_token_unique_tokens: {
      ...legacyUniqueStats,
      github_calls_total: legacyUniqueCalls,
    },
    assertions: {
      session_validation_zero_github_calls:
        sessionGithubCalls === 0 && whoamiSessionGithubCalls === 0,
      legacy_unique_hits_github_each_time: legacyUniqueCalls === 7,
      failures: legacyFailures,
    },
  };
  console.log(JSON.stringify(report, null, 2));

  if (
    sessionGithubCalls !== 0 ||
    whoamiSessionGithubCalls !== 0 ||
    legacyUniqueCalls !== 7 ||
    legacyFailures !== 0
  ) {
    throw new Error("benchmark assertions failed");
  }
} finally {
  server.stop(true);
  rmSync(dir, { recursive: true, force: true });
}
