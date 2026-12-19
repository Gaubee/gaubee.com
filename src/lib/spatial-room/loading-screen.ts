/**
 * 3D 书房加载屏：真实阶段进度 + 轻量等待小游戏。
 * 样式内联在独立动态 chunk 中，不占用首屏 HTML / 阅读 CSS 预算。
 */
import type { LoadingGameHandle } from "./loading-game";

export interface LoadingScreenHandle {
  readonly element: HTMLElement;
  update(percent: number, label?: string): void;
  destroy(): void;
}

const STYLE = `
.room-loader{position:fixed;inset:0;z-index:95;display:grid;place-items:center;padding:20px;overflow:auto;background:radial-gradient(circle at 50% 28%,color-mix(in oklab,var(--bg,#f5efe2) 80%,#2b8f99) 0%,var(--bg,#f5efe2) 70%);color:var(--fg,#173038);font-family:"PingFang SC","Hiragino Sans GB","Helvetica Neue",Arial,sans-serif;-webkit-tap-highlight-color:transparent}
.room-loader *{box-sizing:border-box}
.rl-card{width:min(520px,100%);display:grid;gap:10px}
.rl-top{display:flex;justify-content:space-between;align-items:baseline;font-size:11px;letter-spacing:.14em;text-transform:uppercase;opacity:.66}
.rl-pct{font-size:22px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--accent,#0f766e);opacity:1}
.rl-title{font-size:clamp(20px,4.2vw,26px);font-weight:650;letter-spacing:-.02em;line-height:1.2}
.rl-track{height:8px;border-radius:999px;overflow:hidden;border:1px solid color-mix(in oklab,var(--fg,#173038) 12%,transparent);background:color-mix(in oklab,var(--fg,#173038) 10%,transparent)}
.rl-fill{height:100%;width:0%;border-radius:inherit;background:linear-gradient(90deg,#1a8997,#e5b55b);transition:width .32s cubic-bezier(.22,1,.36,1)}
.rl-foot{display:flex;justify-content:space-between;gap:12px;font-size:12px;opacity:.72;min-height:1.4em}
.rl-game{margin-top:8px;padding:12px;border-radius:18px;border:1px solid color-mix(in oklab,var(--fg,#173038) 13%,transparent);background:color-mix(in oklab,var(--bg,#f5efe2) 76%,#0f3c47);box-shadow:0 16px 36px rgba(8,30,38,.16)}
.rl-gamehead{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:8px;font-size:12px;font-weight:650;letter-spacing:.02em}
.rl-score{color:var(--accent,#0f766e);font-variant-numeric:tabular-nums}
.rl-hint{margin:8px 2px 0;font-size:12px;line-height:1.55;opacity:.7}
@media (max-height:640px){.rl-foot{display:none}.rl-game{padding:9px}.rl-hint{display:none}}
@media (max-width:400px){.rl-hint{font-size:11px}}
`;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function mountLoadingScreen(): LoadingScreenHandle {
  const doc = document;
  const host = doc.createElement("div");
  host.className = "room-loader";
  host.dataset.roomLoader = "";
  host.dataset.roomLoadingProgress = "0";
  host.dataset.roomLoadingLabel = "正在唤醒海岸书房";
  host.innerHTML = `
    <style>${STYLE}</style>
    <div class="rl-card" role="dialog" aria-modal="true" aria-label="正在加载海景书房">
      <div class="rl-top"><span>GAUBEE · 海岸书房</span><span class="rl-pct" data-rl-pct>0%</span></div>
      <div class="rl-title" data-rl-title>正在唤醒海岸书房</div>
      <div class="rl-track" role="progressbar" aria-label="加载进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-rl-bar><div class="rl-fill" data-rl-fill></div></div>
      <div class="rl-foot"><span data-rl-stage>海风、书架与潮汐正在赶来</span><span>加载后自动进入 3D 场景</span></div>
      <div class="rl-game">
        <div class="rl-gamehead"><span>等待时玩一局 · 潮汐拾贝</span><span class="rl-score">得分 <b data-rl-score>0</b></span></div>
        <div data-rl-game></div>
        <p class="rl-hint">移动鼠标、手指拖拽或按 ← → 控制篮子，接住贝壳与金贝壳，避开海胆。</p>
      </div>
    </div>`;
  doc.body.appendChild(host);
  const pctEl = host.querySelector<HTMLElement>("[data-rl-pct]")!;
  const titleEl = host.querySelector<HTMLElement>("[data-rl-title]")!;
  const barEl = host.querySelector<HTMLElement>("[data-rl-bar]")!;
  const fillEl = host.querySelector<HTMLElement>("[data-rl-fill]")!;
  const stageEl = host.querySelector<HTMLElement>("[data-rl-stage]")!;
  const scoreEl = host.querySelector<HTMLElement>("[data-rl-score]")!;
  const gameMount = host.querySelector<HTMLElement>("[data-rl-game]")!;
  let game: LoadingGameHandle | null = null;
  let destroyed = false;
  void import("./loading-game")
    .then(({ mountLoadingGame }) => {
      if (destroyed) return;
      try {
        game = mountLoadingGame(gameMount, (score) => {
          if (scoreEl) scoreEl.textContent = String(score);
        });
      } catch {
        game = null;
      }
    })
    .catch(() => {
      game = null;
    });
  let lastPercent = 0;

  function update(percent: number, label?: string): void {
    if (destroyed) return;
    const next = clamp(
      Math.round(Number.isFinite(percent) ? percent : lastPercent),
      lastPercent,
      100,
    );
    lastPercent = next;
    const text = label?.trim() || "正在准备海岸书房";
    host.dataset.roomLoadingProgress = String(next);
    host.dataset.roomLoadingLabel = text;
    titleEl.textContent = text;
    stageEl.textContent =
      next < 30
        ? "正在唤醒 WebGPU 与藏书目录"
        : next < 80
          ? "正在载入材质、模型与海岸"
          : "正在生成海面、山体与第一帧";
    pctEl.textContent = `${next}%`;
    fillEl.style.width = `${next}%`;
    barEl.setAttribute("aria-valuenow", String(next));
    barEl.setAttribute("aria-valuetext", `${next}% ${text}`);
  }

  update(0, "正在唤醒海岸书房");
  return {
    element: host,
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      game?.destroy();
      game = null;
      host.remove();
    },
  };
}
