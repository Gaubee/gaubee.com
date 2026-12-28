/**
 * github-warm.ts —— GitHub 连接预热（HK 源站 → GitHub 的 TLS 握手约 5.1s）。
 *
 * 实测（香港生产机）：新连接 `api.github.com` / `github.com` 的 TLS 握手约 5.1s，
 * 而同一 TCP/TLS 连接上的后续请求只有 0.03–0.4s。OAuth 回调依次请求
 * `github.com/login/oauth/access_token` 与 `api.github.com/user`，冷连接会让
 * 登录多等 ~10s。Bun 的 fetch 连接池会复用同主机的空闲连接（>20s 仍命中），
 * 因此在服务启动时预热两个主机，并周期性地发不消耗配额的 GET 保持连接：
 *   - `api.github.com/rate_limit`：匿名 GET，不计入 60/h 额度（实测 remaining 不变）
 *   - `github.com/robots.txt`：公开静态文件，无需鉴权
 *
 * 只在 `main.ts` 启动（测试 import `createApp` 不会触发任何额外请求）。
 */

const WARM_TARGETS = [
  "https://api.github.com/rate_limit",
  "https://github.com/robots.txt",
];

/** 保持长连接存活的间隔：远小于 GitHub/中间链路的空闲回收阈值（实测 >25s 仍可复用）。 */
export const WARM_INTERVAL_MS = 20_000;

/** 发一次不耗配额的预热请求（读取并丢弃 body，确保连接回到连接池）。 */
export async function warmGitHub(fetchImpl: typeof fetch = fetch): Promise<void> {
  await Promise.all(
    WARM_TARGETS.map(async (url) => {
      try {
        const res = await fetchImpl(url, {
          headers: { "User-Agent": "gaubee-auth-server" },
        });
        await res.arrayBuffer();
      } catch {
        // 预热失败不影响服务；下一次循环或真实请求再建立连接
      }
    }),
  );
}

let timer: ReturnType<typeof setInterval> | undefined;

/** 启动预热：立即预热一次，然后每 `intervalMs` 保活；返回停止函数。 */
export function startGitHubWarmLoop(
  intervalMs: number = WARM_INTERVAL_MS,
  fetchImpl: typeof fetch = fetch,
): () => void {
  if (timer) return stopGitHubWarmLoop;
  void warmGitHub(fetchImpl);
  timer = setInterval(() => {
    void warmGitHub(fetchImpl);
  }, intervalMs);
  // 不阻止进程/测试退出
  timer.unref?.();
  return stopGitHubWarmLoop;
}

export function stopGitHubWarmLoop(): void {
  if (timer) {
    clearInterval(timer);
    timer = undefined;
  }
}
