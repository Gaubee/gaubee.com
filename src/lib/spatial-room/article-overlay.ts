import type { RoomController, RoomMountOptions } from "./index";
/** 文章/月刊/年卷 2D 页上的 3D overlay（由 spatial-room 入口异步加载，避免首屏入口预算膨胀）。 */
import { parseRoomPage } from "./room-link";
import type { RoomEngine } from "./types";

type MountRoom = (
  host: HTMLElement,
  home: HTMLElement,
  mountOptions?: RoomMountOptions,
) => RoomController;

/** 文章/月刊/年卷 2D 页上的 3D overlay（由 reader-island 动态加载后调用）。 */
export function mountArticleOverlay(
  mountRoom: MountRoom,
  underlay: HTMLElement | null,
  options: {
    onExit: () => void;
    onEntered?: () => void;
    onError?: () => void;
  },
): { destroy(): void; enter(): void; engine(): RoomEngine | undefined } {
  const root = document.createElement("div");
  root.className = "stream-home spatial-room-overlay";
  root.dataset.roomOverlay = "";
  root.style.cssText =
    "position:fixed;inset:0;z-index:60;margin:0;padding:0;overflow:hidden;background:var(--bg);";
  root.innerHTML = `
    <div class="spatial-room" data-spatial-room tabindex="0" role="application" aria-label="3D 海景书房：拖动或双击锁定环视，WASD 移动，点击地板寻路，点击书页翻页，滚动阅读杂志。">
      <span class="spatial-crosshair" aria-hidden="true"></span>
    </div>
    <div class="spatial-hud" data-room-hud>
      <p class="spatial-hud-current" data-room-current aria-live="polite">海景书房 · 3D 阅读</p>
      <div class="spatial-reading-controls" data-room-reading-controls hidden aria-label="书册阅读">
        <button type="button" data-room-action="zoom-out" aria-label="缩小书页">A−</button>
        <button type="button" data-room-action="zoom-in" aria-label="放大书页">A+</button>
        <button type="button" data-room-action="previous" aria-label="上一页">上一页</button>
        <span data-room-pagination aria-live="polite"></span>
        <button type="button" data-room-action="next" aria-label="下一页">下一页</button>
        <button type="button" data-room-action="sea" aria-label="抬眼看海">看海</button>
        <button type="button" data-room-action="share" aria-label="分享 3D 阅读链接">分享</button>
        <button type="button" data-room-action="fishing" data-room-fishing-action aria-label="钓鱼">钓鱼</button>
        <button type="button" data-room-action="chime-audio" data-room-chime-audio aria-pressed="true" aria-label="风铃声音">风铃</button>
          <button type="button" data-room-action="close" aria-label="合书放回">放回</button>
        <button type="button" data-room-action="static" aria-label="返回 2D 阅读">2D 阅读</button>
      </div>
      <div class="spatial-reading-controls spatial-quick-controls" data-room-quick-controls aria-label="空间工具">
        <button type="button" data-room-action="share">分享</button>
        <button type="button" data-room-action="fishing" data-room-fishing-action>钓鱼</button>
        <button type="button" data-room-action="chime-audio" data-room-chime-audio aria-pressed="true">风铃</button>
          <button type="button" data-room-action="static">2D 阅读</button>
      </div>
      <details class="spatial-room-guide" name="room-tools" data-room-guide>
        <summary><span class="spatial-hud-orb" aria-hidden="true"></span>指引</summary>
        <div class="spatial-hud-panel">
          <p class="spatial-hud-help">FPS 视角：拖动环视，双击或点“FPS 视角”锁定鼠标；点击地板自动寻路；WASD 移动，Shift 加速；点击书页左右翻页；事件月刊用滚轮或纵向拖动阅读 3 列 4 开杂志，列底继续滚动自动移到下一列顶部。</p>
          <p class="spatial-hud-help" data-room-fps-status hidden></p>
          <div class="spatial-hud-actions" aria-label="镜头与工具">
            <button type="button" data-room-action="fps" aria-pressed="false">FPS 视角</button>
            <button type="button" data-room-action="chime-nudge">轻摇风铃</button>
            <button type="button" data-room-action="look-sea">看海</button>
            <button type="button" data-room-action="look-waterfall">看瀑布</button>
            <button type="button" data-room-action="ambient-audio" data-room-ambient-audio aria-pressed="true">环境音景</button>
            <button type="button" data-room-action="focus-reading">专注</button>
            <button type="button" data-room-action="sensor">启用姿态</button>
            <button type="button" data-room-action="sensor-calibrate">校准</button>
            <button type="button" data-room-action="sensor-off">关闭姿态</button>
          </div>
          <p data-room-sensor-status role="status">姿态控制需主动授权；拒绝或不可用时不影响点击与键盘。</p>
          <div class="spatial-hud-actions" aria-label="选择书册">
            <button type="button" data-room-action="previous-book">上一本</button>
            <button type="button" data-room-action="take">取书</button>
            <button type="button" data-room-action="next-book">下一本</button>
          </div>
        </div>
      </details>
      <p class="spatial-reading-controls spatial-hud-status" data-room-share-status role="status" hidden></p>
    </div>`;
  // 2026-12-27 后台预加载：overlay 先以 visibility:hidden 挂载（保留整屏布局尺寸，
  // 引擎量测尺寸正确），3D 引擎在后台初始化；加载期间 2D 文章继续可读可点，
  // 就绪后切入 3D 时才转为可见前台（避免加载阻塞阅读）。
  root.style.visibility = "hidden";
  root.style.pointerEvents = "none";
  root.setAttribute("aria-hidden", "true");
  document.body.appendChild(root);
  const host = root.querySelector<HTMLElement>("[data-spatial-room]");
  if (!host) {
    root.remove();
    options.onError?.();
    return {
      destroy() {},
      enter() {},
      engine: () => undefined,
    };
  }
  const controller = mountRoom(host, root, {
    mode: "article",
    underlay,
    autoEnter: false,
    onEntered: () => {
      options.onEntered?.();
      root.style.visibility = "";
      root.style.pointerEvents = "";
      root.removeAttribute("aria-hidden");
      if (underlay) underlay.inert = true;
      document.body.style.overflow = "hidden";
      window.dispatchEvent(new Event("resize"));
    },
    onRequestExit: options.onExit,
    onFatalError: options.onError,
    initialBookPath: location.pathname,
    initialPageIndex: parseRoomPage(location.search),
    sharePath: location.pathname,
  });
  return {
    destroy() {
      controller.destroy();
      root.remove();
    },
    enter: () => controller.enter(),
    engine: () => controller.engine(),
  };
}
