// 会话登录状态机（TSX 侧编排，验签/换会话/回退在 Rust AuthApi）。
// 启动：immediate() 本地有效会话立即解锁；否则 confirm() 后台确认。
// 无凭据：显示锁屏（“用 GitHub 解锁”/“GitHub 登录”）；GAUBEE_X_SKIP_LOGIN=1
// 时跳过锁屏（测试/走查语义）。
import { UrlScheme, Storage } from "nsh";
import { signal } from "nsh";

import { api } from "../api";
import type { SessionSummary } from "../api/types";
import { skipLogin } from "./app";

export const session = signal<SessionSummary>({
  state: "locked",
  offline: false,
  message: "",
  login: null,
  name: null,
  avatar_url: null,
  expires_at: null,
  has_github_token: false,
  has_session: false,
});
export const authBusy = signal(false);
export const authWaiting = signal(false);
export const authUrl = signal<string | null>(null);
export const authKind = signal<"loopback" | "scheme" | "portal" | null>(null);
export const authError = signal("");
export const showLoginPage = signal(false);

export function isUnlocked(): boolean {
  return skipLogin() || session().state === "unlocked";
}

function applySummary(summary: SessionSummary): void {
  session.set(summary);
  if (summary.state === "unlocked") {
    authWaiting.set(false);
    authBusy.set(false);
    showLoginPage.set(false);
  }
}

function applyError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  authError.set(message);
  authWaiting.set(false);
  authBusy.set(false);
}

let started = false;
let callbackListening = false;

async function listenCallback(): Promise<void> {
  if (callbackListening) return;
  callbackListening = true;
  const web = (await api.platform.info()).web;
  // Web：判断当前地址是否带登录回调 fragment / query。
  if (web) {
    const url = UrlScheme.url();
    if (
      url &&
      (url.includes("auth_token=") || url.includes("auth_session=") || url.includes("auth_error="))
    ) {
      await consumeCallback(url);
    }
    try {
      UrlScheme.on("open", (open) => {
        if (open.url.includes("auth_")) void consumeCallback(open.url);
      });
    } catch {
      // 某些平台没有该事件
    }
    return;
  }
  // Android：scheme+nonce 回调走 UrlScheme.open；启动时的 app_url 也读 UrlScheme.url()。
  try {
    const initial = UrlScheme.url();
    if (initial && initial.toLowerCase().startsWith("gaubee-x://")) void consumeCallback(initial);
  } catch {
    // 忽略
  }
  try {
    UrlScheme.on("open", (open) => {
      if (open.url.toLowerCase().startsWith("gaubee-x://")) void consumeCallback(open.url);
    });
  } catch {
    // 忽略
  }
}

async function consumeCallback(url: string): Promise<void> {
  authBusy.set(true);
  try {
    const summary = await api.auth.handleCallback(url);
    applySummary(summary);
    authError.set("");
  } catch (error) {
    applyError(error);
  } finally {
    authBusy.set(false);
  }
}

/** 应用启动：本地会话立即解锁（不等网络），然后在后台 confirm。 */
export async function startSession(): Promise<void> {
  if (started) return;
  started = true;
  void listenCallback();
  if (skipLogin()) {
    session.set({
      state: "unlocked",
      offline: false,
      message: "",
      login: "Gaubee",
      name: null,
      avatar_url: null,
      expires_at: null,
      has_github_token: true,
      has_session: false,
    });
    return;
  }
  authBusy.set(true);
  try {
    const immediate = await api.auth.immediate();
    applySummary(immediate);
    if (immediate.state === "unlocked") {
      // 本地有效会话：立即解锁，后台确认撤销/刷新。
      authBusy.set(false);
      void api.auth
        .confirm()
        .then((confirmed) => applySummary(confirmed))
        .catch(() => {
          // 网络失败：保持解锁，Rust 侧会返回 offline 提示；这里再加一条非阻塞提示。
          session.update((old) =>
            old.state === "unlocked"
              ? {
                  ...old,
                  offline: true,
                  message: old.message || "无法连接 auth 服务，保持本地解锁",
                }
              : old,
          );
        });
    } else if (immediate.state === "checking") {
      // 仅有 GitHub token：短确认（Rust 侧 8s 超时 + whoami 回退）。
      const confirmed = await api.auth.confirm();
      applySummary(confirmed);
      if (confirmed.state === "locked") authBusy.set(false);
    } else {
      authBusy.set(false);
    }
  } catch (error) {
    // 本地读取凭据异常：退回锁屏并给提示。
    authBusy.set(false);
    session.set({ ...session(), state: "locked", message: "读取登录状态失败" });
    authError.set(String(error));
  }
}

/** 开始 GitHub OAuth：桌面 loopback + direct=1、Android scheme+nonce、Web portal。 */
export async function startLogin(): Promise<void> {
  if (authBusy() || authWaiting()) return;
  authBusy.set(true);
  authError.set("");
  try {
    const start = await api.auth.startOauth();
    authKind.set(start.kind);
    authUrl.set(start.url);
    if (start.kind === "loopback") {
      // 桌面：打开系统浏览器，同时阻塞等待 loopback 回调（Rust 专用线程）。
      await api.platform.openUrl(start.url).catch(() => false);
      authWaiting.set(true);
      authBusy.set(false);
      try {
        const summary = await api.auth.waitLoopback();
        applySummary(summary);
        authError.set("");
      } catch (error) {
        applyError(error);
      } finally {
        authWaiting.set(false);
        authBusy.set(false);
      }
    } else if (start.kind === "scheme") {
      authWaiting.set(true);
      authBusy.set(false);
      await api.platform.openUrl(start.url).catch(() => false);
    } else {
      authWaiting.set(true);
      authBusy.set(false);
      await api.platform.openUrl(start.url).catch(() => false);
    }
  } catch (error) {
    applyError(error);
  }
}

export async function copyAuthLink(): Promise<void> {
  const url = authUrl();
  if (!url) return;
  await api.platform.copyText(url).catch(() => false);
}

export async function retryConfirm(): Promise<void> {
  if (authBusy()) return;
  authBusy.set(true);
  authError.set("");
  try {
    const summary = await api.auth.confirm();
    applySummary(summary);
  } catch (error) {
    applyError(error);
  } finally {
    authBusy.set(false);
  }
}

export async function logout(): Promise<void> {
  authBusy.set(true);
  try {
    const summary = await api.auth.logout();
    applySummary(summary);
    authError.set("");
  } catch (error) {
    applyError(error);
  } finally {
    authBusy.set(false);
  }
}

/** 测试/脚本用：注入 GitHub token（等价 GAUBEE_X_TOKEN 语义），随后确认。 */
export async function saveTokenAndConfirm(token: string): Promise<void> {
  authBusy.set(true);
  try {
    await api.auth.saveToken(token);
    const summary = await api.auth.confirm();
    applySummary(summary);
  } catch (error) {
    applyError(error);
  } finally {
    authBusy.set(false);
  }
}

export { Storage };
