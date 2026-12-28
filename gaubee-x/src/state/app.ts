import process from "process";

// 应用级状态（组件树外共享的只读/可写信号）：平台信息、应用注册表、
// 外观偏好、首页最近使用、当前仓库槽、自动更新状态。
// 所有 API 调用都经由 src/api（Rust nshm）完成；这里只做 TSX 侧编排。
import { effect, setColorScheme, signal } from "nsh";
import { Storage } from "nsh";

import { api, configureEnvAsync, readEnvFlag } from "../api";
import type {
  Appearance,
  AppRow,
  AppsPayload,
  PlatformInfo,
  SectionRow,
  UpdateStatus,
} from "../api/types";
import { applyPlatformTheme } from "./theme";

export const APPEARANCE_KEY = "gaubee_x_appearance";
export const RECENT_KEY = "gaubee_x_recent";

export const platformInfo = signal<PlatformInfo | null>(null);
export const appsPayload = signal<AppsPayload | null>(null);
export const appearance = signal<Appearance>("system");
export const recentApps = signal<string[]>([]);
export const selectedRepo = signal("");
export const updateStatus = signal<UpdateStatus | null>(null);
export const dismissedUpdateVersion = signal<string | null>(null);
export const ready = signal(false);

export const skipLogin = () => readEnvFlag("GAUBEE_X_SKIP_LOGIN");

/** 把外观偏好落到 nsh 的 setColorScheme（light/dark/system）。 */
export function applyAppearance(next: Appearance): void {
  appearance.set(next);
  setColorScheme(next);
}

/** 在组件树外启动时加载一次：注入 Rust env、平台信息、应用表、偏好。 */
export async function bootstrap(): Promise<void> {
  await configureEnvAsync();
  // Android 上覆盖为不透明表面主题（无 backdrop blur 时半透明会透底）。
  applyPlatformTheme();
  // 所有同步 Rust 调用都在 async 模块任务之外的 JS 宏任务里执行，
  // 避免在引擎线程触发 reactive runtime（同步模块方法直接读信号会 panic）。
  try {
    platformInfo.set(await api.platform.info());
  } catch {
    platformInfo.set(null);
  }
  try {
    appsPayload.set(api.apps.list());
  } catch {
    appsPayload.set(null);
  }
  try {
    const raw = await Storage.getItem(APPEARANCE_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") applyAppearance(raw);
    else applyAppearance("system");
  } catch {
    applyAppearance("system");
  }
  try {
    const raw = await Storage.getItem(RECENT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed))
        recentApps.set(parsed.filter((x) => typeof x === "string").slice(0, 4));
    }
  } catch {
    // 忽略损坏的偏好
  }
  if (recentApps().length === 0)
    recentApps.set(["stars-search", "github", "x-video-download", "settings"]);
  ready.set(true);
  // 启动静默检查更新（失败不打扰）。
  void refreshUpdate(false);
}

export function persistAppearance(next: Appearance): void {
  applyAppearance(next);
  void Storage.setItem(APPEARANCE_KEY, next).catch(() => {});
}

export function pushRecent(id: string): void {
  const list = recentApps().filter((item) => item !== id);
  list.unshift(id);
  const trimmed = list.slice(0, 4);
  recentApps.set(trimmed);
  void Storage.setItem(RECENT_KEY, JSON.stringify(trimmed)).catch(() => {});
}

export function appById(id: string): AppRow | null {
  return appsPayload()?.apps.find((app) => app.id === id) ?? null;
}

export function visibleApps(): AppRow[] {
  return (appsPayload()?.apps ?? []).filter((app) => app.visible);
}

export function starsSections(): SectionRow[] {
  return appsPayload()?.starsSections ?? [];
}

export function xSections(): SectionRow[] {
  return appsPayload()?.xSections ?? [];
}

export function pinnedIds(): string[] {
  return appsPayload()?.pinned ?? ["stars-search", "github", "x-video-download", "settings"];
}

/** 更新状态刷新：check(manual) 后读取 Rust 侧状态。 */
export async function refreshUpdate(manual: boolean): Promise<UpdateStatus | null> {
  try {
    const status = await api.update.check(manual);
    updateStatus.set(status);
    return status;
  } catch (error) {
    if (manual) {
      updateStatus.set({
        state: "failed",
        version: null,
        release_url: null,
        notes_summary: null,
        received: 0,
        total: null,
        message: String(error),
        action_label: "检查更新",
        status_label: "检查更新失败",
        progress_label: null,
        installed: false,
      });
    }
    return null;
  }
}

export function pollUpdateStatus(): void {
  try {
    const status = api.update.status();
    updateStatus.set(status);
  } catch {
    // 保留旧状态
  }
}

/** 统一动作：按状态执行检查/下载/安装/打开发布页。 */
export async function runUpdateAction(): Promise<void> {
  const current = updateStatus() ?? api.update.status();
  updateStatus.set(current);
  if (current.state === "available") {
    if (current.release_url) {
      const plat = platformInfo();
      if (plat && plat.android) {
        try {
          updateStatus.set(await api.update.download());
        } catch (error) {
          pollUpdateStatus();
          updateStatus.update((old) =>
            old ? { ...old, message: String(error), state: "failed" } : old,
          );
        }
      } else {
        await api.platform.openUrl(current.release_url).catch(() => false);
      }
      return;
    }
    await refreshUpdate(true);
    return;
  }
  if (current.state === "ready") {
    try {
      updateStatus.set(await api.update.install());
    } catch (error) {
      updateStatus.update((old) => (old ? { ...old, message: String(error) } : old));
    }
    return;
  }
  if (current.state === "failed" && current.version) {
    try {
      updateStatus.set(await api.update.download());
    } catch (error) {
      pollUpdateStatus();
      updateStatus.update((old) =>
        old ? { ...old, message: String(error), state: "failed" } : old,
      );
    }
    return;
  }
  await refreshUpdate(true);
}

// 轮询更新下载进度（Android 应用内下载是静态状态）。
let updateTimer: ReturnType<typeof setInterval> | undefined;
export function startUpdatePolling(): void {
  if (updateTimer) return;
  updateTimer = setInterval(() => {
    const state = updateStatus();
    if (state && (state.state === "downloading" || state.state === "checking")) pollUpdateStatus();
  }, 300);
}

export function stopUpdatePolling(): void {
  if (updateTimer) {
    clearInterval(updateTimer);
    updateTimer = undefined;
  }
}

// 让 effect 依赖不被优化掉的占位（保留导入的 effect 供后续页面使用）。
export { effect };
