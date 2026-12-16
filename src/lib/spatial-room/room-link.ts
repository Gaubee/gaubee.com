/**
 * 2D/3D 深链与分享 URL 约定（2026-12-16）。
 *
 * `?view=3d`（大小写 `3D` 都接受，规范输出小写）进入 3D 书房；
 * 可选 `page` 为 1 起始的页序号（阅读分享时带出）。
 * 分享优先使用当前打开书册的 canonical 路径（文章年卷/事件月刊），否则当前页面。
 */
export const ROOM_VIEW_PARAM = "view";
export const ROOM_VIEW_VALUE = "3d";
export const ROOM_PAGE_PARAM = "page";

export function isRoom3dValue(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().toLowerCase() === ROOM_VIEW_VALUE;
}

export function isRoom3dSearch(search: string): boolean {
  try {
    return isRoom3dValue(new URLSearchParams(search).get(ROOM_VIEW_PARAM));
  } catch {
    return false;
  }
}

export function isRoom3dHref(href: string): boolean {
  try {
    const url = new URL(href, "https://gaubee.com");
    return isRoom3dValue(url.searchParams.get(ROOM_VIEW_PARAM));
  } catch {
    return false;
  }
}

/** Parses `page` (1-based) into a 0-based page index; invalid/missing → null. */
export function parseRoomPage(search: string): number | null {
  try {
    const raw = new URLSearchParams(search).get(ROOM_PAGE_PARAM);
    if (!raw) return null;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return null;
    return parsed - 1;
  } catch {
    return null;
  }
}

/** Toggles `view=3d` while preserving other query params (canonical value lowercase). */
export function withRoomView(href: string, enabled: boolean, base = "https://gaubee.com"): string {
  const url = new URL(href, base);
  if (enabled) {
    url.searchParams.set(ROOM_VIEW_PARAM, ROOM_VIEW_VALUE);
  } else {
    url.searchParams.delete(ROOM_VIEW_PARAM);
    url.searchParams.delete(ROOM_PAGE_PARAM);
  }
  return url.toString();
}

export function withoutRoomView(href: string, base = "https://gaubee.com"): string {
  return withRoomView(href, false, base);
}

export interface RoomShareInput {
  origin: string;
  /** Current page pathname (fallback when no book is open). */
  pathname: string;
  /** Canonical book path when a book is open, e.g. `/events/month/2026-12` or `/articles/year/2026`. */
  openBookPath?: string | null;
  /** 0-based current page; omitted when page 0. */
  pageIndex?: number | null;
  /** Optional canonical path override (e.g. original article route in an article 3D overlay). */
  sharePath?: string | null;
}

function safePath(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (/[\s\\]/.test(trimmed)) return null;
  if (trimmed.includes("..")) return null;
  return trimmed.split(/[?#]/, 1)[0] || null;
}

/** Builds the canonical 3D share route, always containing `view=3d`. */
export function buildRoomShareUrl(input: RoomShareInput): string {
  const path =
    safePath(input.sharePath) ?? safePath(input.openBookPath) ?? safePath(input.pathname) ?? "/";
  let origin = input.origin;
  try {
    origin = new URL(input.origin).origin;
  } catch {
    origin = "https://gaubee.com";
  }
  const url = new URL(path, origin);
  url.search = "";
  url.hash = "";
  url.searchParams.set(ROOM_VIEW_PARAM, ROOM_VIEW_VALUE);
  if (
    input.pageIndex !== null &&
    input.pageIndex !== undefined &&
    Number.isFinite(input.pageIndex) &&
    input.pageIndex > 0
  ) {
    url.searchParams.set(ROOM_PAGE_PARAM, String(Math.floor(input.pageIndex) + 1));
  }
  return url.toString();
}

/** Paths eligible to be a room book identity. */
export function isRoomBookPath(id: string): boolean {
  return (
    id.startsWith("/pages/article/articles/") ||
    id.startsWith("/events/month/") ||
    id.startsWith("/articles/year/")
  );
}
