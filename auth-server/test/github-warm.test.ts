/**
 * github-warm.test.ts —— GitHub 连接预热：启动即预热两个主机、读取 body 回池、
 * 周期保活、可停止；预热失败不影响调用方。全部用 fetch 桩，不触网。
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  WARM_INTERVAL_MS,
  startGitHubWarmLoop,
  stopGitHubWarmLoop,
  warmGitHub,
} from "../src/github-warm";

afterEach(() => {
  stopGitHubWarmLoop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function stubWarmFetch() {
  const called: string[] = [];
  const impl = vi.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    called.push(url);
    return new Response("ok", { status: 200 });
  });
  vi.stubGlobal("fetch", impl);
  return { called, impl };
}

describe("GitHub 连接预热", () => {
  it("warmGitHub 同时请求 api.github.com 与 github.com 的不耗配额端点并读取 body", async () => {
    const { called } = stubWarmFetch();
    await warmGitHub(globalThis.fetch);
    expect(called.sort()).toEqual([
      "https://api.github.com/rate_limit",
      "https://github.com/robots.txt",
    ]);
  });

  it("预热请求失败（网络/HTTP 错误）不会抛出", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    await expect(warmGitHub(globalThis.fetch)).resolves.toBeUndefined();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("bad", { status: 500 })),
    );
    await expect(warmGitHub(globalThis.fetch)).resolves.toBeUndefined();
  });

  it("startGitHubWarmLoop 立刻预热一次，并按默认间隔保活，stop 后不再请求", async () => {
    vi.useFakeTimers();
    const { called } = stubWarmFetch();
    const stop = startGitHubWarmLoop(undefined, globalThis.fetch);
    await vi.advanceTimersByTimeAsync(0);
    expect(called.length).toBe(2);
    await vi.advanceTimersByTimeAsync(WARM_INTERVAL_MS);
    expect(called.length).toBe(4);
    stop();
    await vi.advanceTimersByTimeAsync(WARM_INTERVAL_MS * 3);
    expect(called.length).toBe(4);
  });

  it("重复 start 不会叠加定时器", async () => {
    vi.useFakeTimers();
    const { called } = stubWarmFetch();
    startGitHubWarmLoop(1000, globalThis.fetch);
    startGitHubWarmLoop(1000, globalThis.fetch);
    await vi.advanceTimersByTimeAsync(0);
    expect(called.length).toBe(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(called.length).toBe(4);
  });
});
