/**
 * 3D 书房后台加载进度卡：真实阶段进度 + 可展开的轻量等待小游戏。
 *
 * 2026-12-27 改为非阻塞浮层（右下角小卡），加载期间 2D 站点内容保持可看可读可点；
 * 样式内联在独立动态 chunk 中，不占用首屏 HTML / 阅读 CSS 预算；颜色全部取自
 * 阅读层主题变量（`--bg`/`--surface-1`/`--ink`/`--accent`/`--rule`），亮暗两套均适配。
 */
import type { LoadingGameHandle } from "./loading-game";

export interface LoadingScreenHandle {
  readonly element: HTMLElement;
  update(percent: number, label?: string): void;
  destroy(): void;
}

const STYLE = `
.room-loader{--rl-bg:var(--bg,#faf7f1);--rl-surface:var(--surface-1,#f3eee5);--rl-ink:var(--ink,#1b1917);--rl-muted:var(--ink-2,#575047);--rl-rule:var(--rule,#e7e0d4);--rl-accent:var(--accent,#b3261e);position:fixed;right:max(.85rem,env(safe-area-inset-right));bottom:max(.85rem,env(safe-area-inset-bottom));z-index:70;width:min(320px,calc(100vw - 1.7rem));pointer-events:auto;color:var(--rl-ink);font-family:"PingFang SC","Hiragino Sans GB","Helvetica Neue",Arial,sans-serif;-webkit-tap-highlight-color:transparent}
.dark .room-loader{--rl-bg:var(--bg,#161412);--rl-surface:var(--surface-1,#1e1b18);--rl-ink:var(--ink,#ece6db);--rl-muted:var(--ink-2,#b9b0a3);--rl-rule:var(--rule,#2e2a25);--rl-accent:var(--accent,#ef8b78)}
.room-loader *{box-sizing:border-box}
.rl-card{display:grid;gap:8px;padding:12px 13px;border-radius:16px;border:1px solid var(--rl-rule);background:var(--rl-surface);box-shadow:0 14px 32px rgba(8,20,24,.22)}
.dark .rl-card{box-shadow:0 16px 36px rgba(0,0,0,.5)}
.rl-card.rl-minimized{gap:6px;padding:9px 11px}
.rl-card.rl-minimized .rl-title,.rl-card.rl-minimized .rl-foot,.rl-card.rl-minimized .rl-more{display:none}
.rl-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.rl-kicker{font-size:10px;letter-spacing:.14em;text-transform:uppercase;opacity:.66;color:var(--rl-muted)}
.rl-min{flex:none;min-width:44px;min-height:28px;padding:0 8px;border:1px solid var(--rl-rule);border-radius:999px;background:transparent;color:var(--rl-muted);font:inherit;font-size:11px;cursor:pointer}
.rl-min:hover,.rl-min:focus-visible{color:var(--rl-ink);border-color:var(--rl-accent);outline:none}
.rl-top{display:flex;justify-content:space-between;align-items:baseline;gap:10px}
.rl-title{font-size:14px;font-weight:650;letter-spacing:-.01em;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rl-pct{flex:none;font-size:16px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--rl-accent)}
.rl-track{height:7px;border-radius:999px;overflow:hidden;border:1px solid color-mix(in oklab,var(--rl-ink) 14%,transparent);background:color-mix(in oklab,var(--rl-ink) 10%,transparent)}
.dark .rl-track{border-color:color-mix(in oklab,var(--rl-ink) 18%,transparent);background:color-mix(in oklab,var(--rl-ink) 14%,transparent)}
.rl-fill{height:100%;width:0%;border-radius:inherit;background:linear-gradient(90deg,#1a8997,#e5b55b);transition:width .32s cubic-bezier(.22,1,.36,1)}
.dark .rl-fill{background:linear-gradient(90deg,#4cc3d1,#f2c879)}
.rl-foot{display:flex;justify-content:space-between;gap:10px;font-size:11.5px;line-height:1.4;color:var(--rl-muted);min-height:1.4em}
.rl-foot-note{flex:none;opacity:.8}
.rl-more{margin-top:2px}
.rl-more>summary{display:flex;justify-content:space-between;align-items:center;gap:8px;min-height:30px;font-size:11.5px;font-weight:600;color:var(--rl-muted);cursor:pointer;list-style:none}
.rl-more>summary::-webkit-details-marker{display:none}
.rl-more>summary::after{content:"▾";transition:transform .18s ease}
.rl-more[open]>summary::after{transform:rotate(180deg)}
.rl-more>summary:hover,.rl-more>summary:focus-visible{color:var(--rl-ink);outline:none}
.rl-score{font-weight:500;color:var(--rl-accent);font-variant-numeric:tabular-nums}
.rl-game{margin-top:6px;padding:8px;border-radius:12px;border:1px solid color-mix(in oklab,var(--rl-ink) 13%,transparent);background:color-mix(in oklab,var(--rl-bg) 82%,#2b8f99 18%)}
.dark .rl-game{border-color:color-mix(in oklab,var(--rl-ink) 16%,transparent);background:color-mix(in oklab,var(--rl-bg) 84%,#0f3c47 16%)}
.rl-hint{margin:6px 2px 0;font-size:11px;line-height:1.5;color:var(--rl-muted);opacity:.85}
@media (max-width:400px){.rl-foot-note{display:none}.rl-card{padding:10px 11px}}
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
    <section class="rl-card" role="region" aria-label="3D 海景书房后台加载进度">
      <div class="rl-head"><span class="rl-kicker">GAUBEE · 海岸书房</span><button type="button" class="rl-min" data-rl-min aria-expanded="true" aria-label="收起 3D 加载进度">收起</button></div>
      <div class="rl-top"><span class="rl-title" data-rl-title>正在唤醒海岸书房</span><span class="rl-pct" data-rl-pct>0%</span></div>
      <div class="rl-track" role="progressbar" aria-label="加载进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" data-rl-bar><div class="rl-fill" data-rl-fill></div></div>
      <div class="rl-foot"><span data-rl-stage aria-live="polite">海风、书架与潮汐正在赶来</span><span class="rl-foot-note">可继续浏览页面</span></div>
      <details class="rl-more" data-rl-more>
        <summary><span>等待时玩一局 · 潮汐拾贝</span><span class="rl-score">得分 <b data-rl-score>0</b></span></summary>
        <div class="rl-game">
          <div data-rl-game></div>
          <p class="rl-hint">移动鼠标、手指拖拽或按 ← → 控制篮子，接住贝壳与金贝壳，避开海胆。</p>
        </div>
      </details>
    </section>`;
  doc.body.appendChild(host);
  const card = host.querySelector<HTMLElement>(".rl-card")!;
  const minButton = host.querySelector<HTMLButtonElement>("[data-rl-min]")!;
  const pctEl = host.querySelector<HTMLElement>("[data-rl-pct]")!;
  const titleEl = host.querySelector<HTMLElement>("[data-rl-title]")!;
  const barEl = host.querySelector<HTMLElement>("[data-rl-bar]")!;
  const fillEl = host.querySelector<HTMLElement>("[data-rl-fill]")!;
  const stageEl = host.querySelector<HTMLElement>("[data-rl-stage]")!;
  const scoreEl = host.querySelector<HTMLElement>("[data-rl-score]")!;
  const gameMount = host.querySelector<HTMLElement>("[data-rl-game]")!;
  const more = host.querySelector<HTMLDetailsElement>("[data-rl-more]")!;
  let game: LoadingGameHandle | null = null;
  let gameLoading = false;
  let destroyed = false;

  minButton.addEventListener("click", () => {
    const minimized = card.classList.toggle("rl-minimized");
    minButton.textContent = minimized ? "展开" : "收起";
    minButton.setAttribute("aria-expanded", String(!minimized));
    minButton.setAttribute("aria-label", minimized ? "展开 3D 加载进度" : "收起 3D 加载进度");
  });

  more.addEventListener("toggle", () => {
    if (destroyed) return;
    if (more.open) {
      if (game || gameLoading) return;
      gameLoading = true;
      void import("./loading-game")
        .then(({ mountLoadingGame }) => {
          gameLoading = false;
          if (destroyed || !more.open || game) return;
          try {
            game = mountLoadingGame(gameMount, (score) => {
              if (scoreEl) scoreEl.textContent = String(score);
            });
          } catch {
            game = null;
          }
        })
        .catch(() => {
          gameLoading = false;
          game = null;
        });
      return;
    }
    game?.destroy();
    game = null;
    gameMount.replaceChildren();
    if (scoreEl) scoreEl.textContent = "0";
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
