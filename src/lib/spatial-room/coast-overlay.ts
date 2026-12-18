/** 海岸漫步全屏覆盖层：书房外的海岸世界入口（Gelatin Ultra Water 原生 WebGPU 世界）。 */
export interface CoastOverlayOptions {
  primary: boolean;
  onEnterRoom: () => void;
  onClose: () => void;
}

export function createCoastOverlay(
  doc: Document,
  options: CoastOverlayOptions,
): { element: HTMLElement; focusPrimary: () => void } {
  const overlay = doc.createElement("div");
  overlay.className = "spatial-coast-overlay";
  overlay.dataset.coastOverlay = "";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "海岸漫步：Gelatin 原生 WebGPU 海岸世界");
  const action = options.primary
    ? `<button type="button" class="spatial-coast-enter" data-room-action="coast-enter-room" aria-label="进入海景书房">进入海景书房</button>`
    : `<button type="button" data-room-action="coast-close" aria-label="返回书房">返回书房</button>`;
  overlay.innerHTML = `
    <div class="spatial-coast-bar">
      <strong>海岸漫步</strong>
      <span>阳光沙滩 · 海水 · 礁石与山 · 鱼群珊瑚 · 棕榈与瀑布</span>
      <a href="/coast/" target="_blank" rel="noopener">新窗口</a>
      ${action}
    </div>
    <iframe class="spatial-coast-frame" src="/reader3d/ultra-water/index.html" title="Gelatin Ultra Water 海岸漫步" allow="fullscreen; gamepad; accelerometer; gyroscope; magnetometer"></iframe>`;
  overlay.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>("[data-room-action]");
    if (!button) return;
    if (button.dataset.roomAction === "coast-enter-room") options.onEnterRoom();
    else if (button.dataset.roomAction === "coast-close") options.onClose();
  });
  const iframe = overlay.querySelector("iframe");
  iframe?.addEventListener("load", () => {
    try {
      iframe.contentDocument?.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        if (options.primary) options.onEnterRoom();
        else options.onClose();
      });
    } catch {
      // cross-document access is not required for the top-bar actions
    }
  });
  return {
    element: overlay,
    focusPrimary: () => {
      if (options.primary) {
        overlay
          .querySelector<HTMLButtonElement>(".spatial-coast-enter")
          ?.focus({ preventScroll: true });
      }
    },
  };
}
