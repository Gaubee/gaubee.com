/** 首页空间档案室（2026-12）：能力门控与 DOM 几何投影，不依赖 Pixi。 */
import type { RoomItem } from "./types";

export interface RoomCapabilities {
  reducedMotion: boolean;
  forcedColors: boolean;
  reducedTransparency: boolean;
  saveData: boolean;
  memory?: number;
  printing: boolean;
}

/** 只按运行能力与用户偏好降级；视口尺寸和指针类型不限制空间体验。 */
export function canEnhanceRoom(value: RoomCapabilities): boolean {
  return (
    !value.reducedMotion &&
    !value.forcedColors &&
    !value.reducedTransparency &&
    !value.saveData &&
    !value.printing &&
    (value.memory === undefined || value.memory >= 4)
  );
}

/** 保留 href 作为物件身份，空矩形不进入场景。 */
export function projectRoomItem(
  id: string,
  kind: string,
  rect: Pick<DOMRectReadOnly, "x" | "y" | "width" | "height">,
): RoomItem | null {
  if (
    !id ||
    rect.width <= 0 ||
    rect.height <= 0 ||
    ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
  )
    return null;
  return { id, kind, x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}
