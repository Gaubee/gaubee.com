import { screenProjection } from "./screen-projection";
import {
  resolveStudyResult,
  searchStudyCatalog,
  type StudyCatalog,
  type StudyResult,
} from "./study-index";
/** 场景电脑（2026-12-17）：投影到笔记本屏幕的 gaubee OS 桌面，含写作/藏书检索/浏览器应用。 */
import type { RoomEngine } from "./types";

export type ComputerApp = "desktop" | "writer" | "library" | "browser";

export interface ComputerScreen {
  show(app?: ComputerApp): void;
  hide(): void;
  destroy(): void;
}

interface Draft {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
}

const DRAFT_STORAGE_KEY = "gaubee.os.drafts.v1";
const ACTIVE_DRAFT_KEY = "gaubee.os.activeDraft.v1";

const OS_CSS = `
.study-computer-screen.gx-os { padding: 0; overflow: hidden; border-width: 8px; border-radius: 14px; }
.study-computer-screen.gx-os button { min-width: 0; min-height: 0; }
.study-computer-screen.gx-os li + li { border-top: 0; }
.study-computer-screen .gx-shell { position: relative; width: 100%; height: 100%; overflow: hidden; font-family: "PingFang SC", "MiSans", system-ui, sans-serif; color: #f4f1e8; background: radial-gradient(120% 90% at 18% 8%, #1a5560 0%, #0b2f39 42%, #06171e 100%); }
.study-computer-screen .gx-shell * { box-sizing: border-box; }
.study-computer-screen .gx-menubar { position: absolute; inset: 0 0 auto 0; height: 32px; z-index: 5; display: flex; align-items: center; gap: 12px; padding: 0 12px; font-size: 14px; font-weight: 600; letter-spacing: .02em; color: #f6f2e7; background: rgba(6, 22, 28, .55); backdrop-filter: blur(12px) contrast(2) brightness(0.8); border-bottom: 1px solid rgba(255,255,255,.08); }
.study-computer-screen .gx-logo { color: #ffd18a; letter-spacing: .04em; }
.study-computer-screen .gx-menu-title { opacity: .78; font-weight: 500; }
.study-computer-screen .gx-spacer { flex: 1 1 auto; }
.study-computer-screen .gx-clock { font-variant-numeric: tabular-nums; opacity: .86; }
.study-computer-screen .gx-desktop { position: absolute; inset: 32px 0 66px 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; padding: 16px; }
.study-computer-screen .gx-desktop[hidden], .study-computer-screen .gx-window[hidden] { display: none !important; }
.study-computer-screen .gx-hero { text-align: center; }
.study-computer-screen .gx-hello { margin: 0; font-family: "Songti SC", Georgia, serif; font-size: 27px; font-weight: 600; color: #fff5e2; text-shadow: 0 1px 10px rgba(0,0,0,.35); }
.study-computer-screen .gx-sub { margin: 7px 0 0; font-size: 14px; color: rgba(244,241,232,.72); }
.study-computer-screen .gx-grid { display: flex; gap: 18px; }
.study-computer-screen .gx-icon { width: 110px; height: 100px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px; border: 1px solid rgba(255,255,255,.14); border-radius: 16px; background: rgba(255,255,255,.08); color: #f8f4e9; font: 600 15px "PingFang SC", system-ui, sans-serif; cursor: pointer; backdrop-filter: blur(12px) contrast(2) brightness(0.8); transition: transform .16s ease, background .16s ease; }
.study-computer-screen .gx-icon:hover, .study-computer-screen .gx-icon:focus-visible { background: rgba(255,255,255,.16); transform: translateY(-2px); outline: none; }
.study-computer-screen .gx-icon-glyph { width: 48px; height: 48px; display: grid; place-items: center; border-radius: 12px; background: linear-gradient(145deg, rgba(255,209,138,.95), rgba(214,141,80,.9)); color: #0c2a32; font-size: 26px; line-height: 1; }
.study-computer-screen .gx-window { position: absolute; inset: 40px 12px 74px 12px; z-index: 4; display: flex; flex-direction: column; overflow: hidden; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--ink) 14%, transparent); background: var(--bg); color: var(--ink); box-shadow: 0 16px 40px rgba(0,0,0,.38); }
.study-computer-screen .gx-win-head { flex: none; height: 40px; display: flex; align-items: center; justify-content: flex-start; gap: 8px; margin: 0; padding: 0 12px; font-size: 14px; font-weight: 600; color: var(--ink-2); border-bottom: 1px solid color-mix(in srgb, var(--ink) 10%, transparent); background: color-mix(in srgb, var(--bg) 88%, var(--ink) 4%); }
.study-computer-screen .gx-win-head button { min-height: 28px; padding: 0 10px; font-size: 13px; border: 1px solid color-mix(in srgb, var(--ink) 14%, transparent); border-radius: 7px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.study-computer-screen .gx-win-head button:hover, .study-computer-screen .gx-win-head button:focus-visible { color: var(--accent); border-color: color-mix(in srgb, var(--accent) 40%, transparent); outline: none; }
.study-computer-screen .gx-win-spacer { flex: 1 1 auto; }
.study-computer-screen .gx-writer { flex: 1 1 auto; min-height: 0; display: flex; }
.study-computer-screen .gx-drafts { flex: none; width: 176px; display: flex; flex-direction: column; border-right: 1px solid color-mix(in srgb, var(--ink) 10%, transparent); background: color-mix(in srgb, var(--bg) 92%, var(--ink) 3%); }
.study-computer-screen .gx-drafts-head { flex: none; display: flex; align-items: center; justify-content: space-between; padding: 8px 10px 6px; font-size: 14px; font-weight: 600; color: var(--ink-muted); }
.study-computer-screen .gx-drafts-head button { min-height: 28px; padding: 0 10px; border: 0; border-radius: 7px; background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent); font: 600 13px inherit; cursor: pointer; }
.study-computer-screen .gx-drafts ul { flex: 1 1 auto; min-height: 0; margin: 0; padding: 0 5px 6px; list-style: none; overflow: auto; }
.study-computer-screen .gx-drafts li { display: flex; align-items: stretch; gap: 2px; margin-bottom: 2px; border-radius: 8px; }
.study-computer-screen .gx-drafts li.is-active { background: color-mix(in srgb, var(--accent) 13%, transparent); }
.study-computer-screen .gx-draft-open { flex: 1 1 auto; width: auto; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 6px 7px; border: 0; border-radius: 8px; background: transparent; color: var(--ink); text-align: left; font: inherit; cursor: pointer; }
.study-computer-screen .gx-draft-open strong { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 600; }
.study-computer-screen .gx-draft-open small { font-size: 12px; color: var(--ink-muted); }
.study-computer-screen .gx-draft-delete { flex: none; width: 28px; display: grid; place-items: center; border: 0; border-radius: 7px; background: transparent; color: var(--ink-muted); font-size: 16px; cursor: pointer; opacity: .55; }
.study-computer-screen .gx-draft-delete:hover { opacity: 1; color: #b8402e; }
.study-computer-screen .gx-editor { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: 8px 12px 10px; }
.study-computer-screen .gx-editor input[data-writer-title] { flex: none; width: 100%; border: 0; outline: none; padding: 2px 0 4px; background: transparent; color: var(--ink); font-family: "Songti SC", Georgia, serif; font-size: 24px; font-weight: 600; }
.study-computer-screen .gx-meta { flex: none; display: flex; justify-content: space-between; gap: 10px; padding-bottom: 6px; font-size: 13px; color: var(--ink-muted); border-bottom: 1px solid color-mix(in srgb, var(--ink) 8%, transparent); }
.study-computer-screen .gx-editor textarea { flex: 1 1 auto; min-height: 0; width: 100%; resize: none; border: 0; outline: none; padding: 8px 0 0; background: transparent; color: var(--ink); font: 400 17px/1.65 "PingFang SC", "MiSans", system-ui, sans-serif; }
.study-computer-screen .gx-preview { flex: 1 1 auto; min-height: 0; overflow: auto; padding: 8px 0 0; font: 400 17px/1.68 "PingFang SC", "MiSans", system-ui, sans-serif; }
.study-computer-screen .gx-preview h1, .study-computer-screen .gx-preview h2, .study-computer-screen .gx-preview h3 { margin: 8px 0 4px; font-family: "Songti SC", Georgia, serif; }
.study-computer-screen .gx-preview p { margin: 0 0 8px; }
.study-computer-screen .gx-preview ul { margin: 0 0 8px; padding-left: 18px; }
.study-computer-screen .gx-preview code { padding: 1px 4px; border-radius: 4px; background: var(--chip); font-family: "JetBrains Mono", Menlo, monospace; font-size: 14px; }
.study-computer-screen .gx-preview pre { margin: 0 0 8px; padding: 8px; border-radius: 8px; background: var(--chip); overflow: auto; }
.study-computer-screen .gx-preview pre code { padding: 0; background: transparent; }
.study-computer-screen .gx-library { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; padding: 10px 14px 12px; overflow: hidden; }
.study-computer-screen .gx-library form { width: 100%; max-width: none; margin: 0 0 8px; }
.study-computer-screen .gx-library form > div { display: flex; gap: 8px; }
.study-computer-screen .gx-library input { flex: 1 1 auto; min-height: 40px; padding: 0 10px; border: 1px solid color-mix(in srgb, var(--ink) 16%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--bg) 86%, var(--ink) 3%); color: var(--ink); font: inherit; font-size: 16px; }
.study-computer-screen .gx-library form button { min-height: 40px; padding: 0 12px; border: 0; border-radius: 8px; background: var(--accent); color: #fffaf0; font: 600 14px inherit; cursor: pointer; }
.study-computer-screen .gx-library [data-computer-status] { margin: 0 0 6px; font-size: 13px; color: var(--ink-muted); }
.study-computer-screen .gx-library ol { flex: 1 1 auto; min-height: 0; overflow: auto; margin: 0; padding: 0; list-style: none; }
.study-computer-screen .gx-library li button { width: 100%; min-height: 42px; padding: 6px 8px; font-size: 15px; }
.study-computer-screen .gx-library li button small { font-size: 12px; }

.study-computer-screen .gx-preview h1 { font-size: 25px; }
.study-computer-screen .gx-browser { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 12px; padding: 14px 18px; overflow: auto; }
.study-computer-screen .gx-urlbar { display: flex; align-items: center; gap: 4px; padding: 7px 10px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--ink) 14%, transparent); background: color-mix(in srgb, var(--bg) 88%, var(--ink) 4%); font: 500 16px "PingFang SC", system-ui, sans-serif; color: var(--ink-muted); }
.study-computer-screen .gx-urlbar strong { color: var(--ink); }
.study-computer-screen .gx-site-card { display: grid; gap: 9px; padding: 13px 15px; border-radius: 11px; border: 1px solid color-mix(in srgb, var(--ink) 12%, transparent); background: color-mix(in srgb, var(--accent) 7%, var(--bg)); }
.study-computer-screen .gx-site-card h2 { margin: 0; font: 600 20px "Songti SC", Georgia, serif; }
.study-computer-screen .gx-site-card p { margin: 0; font-size: 14px; line-height: 1.6; color: var(--ink-muted); }
.study-computer-screen .gx-primary { display: inline-flex; align-items: center; justify-content: center; width: fit-content; min-height: 36px; padding: 0 14px; border-radius: 8px; background: var(--accent); color: #fffaf0; font: 600 14px "PingFang SC", system-ui, sans-serif; text-decoration: none; }
.study-computer-screen .gx-primary:hover { filter: brightness(1.06); }
.study-computer-screen .gx-x-brand { display: inline-grid; place-items: center; width: 34px; height: 34px; border-radius: 8px; background: linear-gradient(145deg, #ffd18a, #d68d50); color: #0c2a32; font: 700 16px Georgia, serif; }
.study-computer-screen .gx-dock { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); z-index: 6; display: flex; align-items: center; gap: 4px; padding: 4px 7px; border-radius: 16px; border: 1px solid rgba(255,255,255,.16); background: rgba(8, 28, 35, .58); backdrop-filter: blur(12px) contrast(2) brightness(0.8); box-shadow: 0 8px 24px rgba(0,0,0,.32); }
.study-computer-screen .gx-dock button { min-width: 56px; height: 46px; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; border: 0; border-radius: 10px; background: transparent; color: #f7f2e6; font: 500 12px "PingFang SC", system-ui, sans-serif; cursor: pointer; }
.study-computer-screen .gx-dock button:hover, .study-computer-screen .gx-dock button:focus-visible, .study-computer-screen .gx-dock button.is-active { background: rgba(255,255,255,.14); outline: none; }
.study-computer-screen .gx-dock svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.study-computer-screen .gx-dock-sep { width: 1px; height: 22px; margin: 0 2px; background: rgba(255,255,255,.18); }
`;

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function freshDraft(): Draft {
  return { id: uid(), title: "", body: "", updatedAt: Date.now() };
}

function wordCount(text: string): number {
  const cjk = (text.match(/[\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length;
  const latin = (text.replace(/[\u3400-\u9fff\uf900-\ufaff]/g, " ").match(/[A-Za-z0-9_]+/g) ?? [])
    .length;
  return cjk + latin;
}

function formatClock(ms: number): string {
  const date = new Date(ms);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderMarkdownLite(source: string): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const html: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let listOpen = false;
  const inline = (text: string): string =>
    escapeHtml(text)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  const closeList = () => {
    if (listOpen) {
      html.push("</ul>");
      listOpen = false;
    }
  };
  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      closeList();
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1]!.length;
      html.push(`<h${level}>${inline(heading[2] ?? "")}</h${level}>`);
      continue;
    }
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (item) {
      if (!listOpen) {
        html.push("<ul>");
        listOpen = true;
      }
      html.push(`<li>${inline(item[1] ?? "")}</li>`);
      continue;
    }
    closeList();
    if (line.trim()) html.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  if (inCode) html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  return html.join("");
}

const ICON_WRITER =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l4.2-1 10.4-10.4a2.1 2.1 0 0 0-3-3L5.2 16 4 20z"/><path d="M13.5 7.5l3 3"/></svg>';
const ICON_LIBRARY =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/></svg>';
const ICON_BROWSER =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.4 2.2 3.6 4.8 3.6 8s-1.2 5.8-3.6 8c-2.4-2.2-3.6-4.8-3.6-8S9.6 6.2 12 4z"/></svg>';
const ICON_POWER =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v7"/><path d="M7.5 7.5a7 7 0 1 0 9 0"/></svg>';

/** 屏幕只在电脑交互模式显示；位置完全由引擎投影决定。 */
export function mountComputerScreen(
  host: HTMLElement,
  engine: RoomEngine,
  catalog: StudyCatalog,
  onRead: (result: StudyResult) => void,
): ComputerScreen {
  const lifetime = new AbortController();
  const panel = document.createElement("section");
  panel.className = "study-computer-screen gx-os";
  panel.dataset.roomComputer = "";
  panel.setAttribute("aria-label", "书房电脑 · gaubee OS");
  panel.hidden = true;
  panel.innerHTML = `
    <style>${OS_CSS}</style>
    <div class="gx-shell" data-os-shell>
      <div class="gx-menubar">
        <span class="gx-logo">◉ gaubee OS</span>
        <span class="gx-menu-title" data-os-title>桌面</span>
        <span class="gx-spacer"></span>
        <span class="gx-clock" data-os-clock>--:--</span>
      </div>
      <div class="gx-desktop" data-os-desktop>
        <div class="gx-hero">
          <p class="gx-hello">海景书房里的电脑</p>
          <p class="gx-sub">写作、检索藏书，或打开 x.gaubee.com 的个人桌面</p>
        </div>
        <div class="gx-grid">
          <button class="gx-icon" type="button" data-os-open="writer"><span class="gx-icon-glyph">✎</span><span>写作</span></button>
          <button class="gx-icon" type="button" data-os-open="library"><span class="gx-icon-glyph">⌕</span><span>藏书检索</span></button>
          <button class="gx-icon" type="button" data-os-open="browser"><span class="gx-icon-glyph">⌘</span><span>x.gaubee.com</span></button>
        </div>
      </div>
      <section class="gx-window" data-os-panel="writer" hidden aria-label="写作">
        <header class="gx-win-head">
          <button type="button" data-os-home>桌面</button><span>写作</span><span class="gx-win-spacer"></span>
          <button type="button" data-writer-preview>预览</button>
          <button type="button" data-writer-copy>复制</button>
          <button type="button" data-writer-download>导出 .md</button>
        </header>
        <div class="gx-writer">
          <aside class="gx-drafts" aria-label="草稿">
            <div class="gx-drafts-head"><span>草稿</span><button type="button" data-writer-new>新建</button></div>
            <ul data-writer-list></ul>
          </aside>
          <div class="gx-editor">
            <input data-writer-title type="text" placeholder="文章标题" aria-label="草稿标题" />
            <div class="gx-meta"><span data-writer-status role="status">已保存</span><span data-writer-count>0 字</span></div>
            <textarea data-writer-body placeholder="从这里开始写作… 支持 Markdown，内容自动保存在本机浏览器。" aria-label="草稿正文" spellcheck="false"></textarea>
            <article class="gx-preview" data-writer-preview-body hidden aria-label="预览"></article>
          </div>
        </div>
      </section>
      <section class="gx-window" data-os-panel="library" hidden aria-label="藏书检索">
        <header class="gx-win-head">
          <button type="button" data-os-home>桌面</button><span>藏书检索</span><span class="gx-win-spacer"></span>
          <span>文章 / 事件月刊</span>
        </header>
        <div class="gx-library">
          <form><label for="study-query">找一本书，或一则事件</label><div><input id="study-query" type="search" autocomplete="off" placeholder="标题、关键词、日期"><button type="submit">检索</button></div></form>
          <p data-computer-status role="status">全文服务按需查询；离线时可搜索标题与日期。</p>
          <ol data-computer-results></ol>
        </div>
      </section>
      <section class="gx-window" data-os-panel="browser" hidden aria-label="浏览器">
        <header class="gx-win-head">
          <button type="button" data-os-home>桌面</button><span>浏览器</span><span class="gx-win-spacer"></span>
          <span>新标签页</span>
        </header>
        <div class="gx-browser">
          <div class="gx-urlbar"><span>https://</span><strong>x.gaubee.com</strong></div>
          <div class="gx-site-card">
            <span class="gx-x-brand" aria-hidden="true">x</span>
            <h2>x.gaubee.com · gaubee-x</h2>
            <p>一个模仿操作系统界面的个人工具桌面：收藏、GitHub 仓库与文件、视频下载、终端和设置。GitHub 登录复用 auth.gaubee.com（scope: repo / user / read:org），会在新标签页完成授权；登录态只保存在 x.gaubee.com 的本机存储里。</p>
            <a class="gx-primary" href="https://x.gaubee.com/" target="_blank" rel="noopener noreferrer" data-open-x>打开 x.gaubee.com</a>
          </div>
          <p class="gx-sub" style="margin:0;color:var(--ink-muted);font-size:10px">3D 电脑里的写作草稿与检索界面保存在当前书房浏览器本机。</p>
        </div>
      </section>
      <nav class="gx-dock" data-os-dock aria-label="Dock">
        <button type="button" data-os-open="writer" aria-label="打开写作">${ICON_WRITER}<span>写作</span></button>
        <button type="button" data-os-open="library" aria-label="打开藏书检索">${ICON_LIBRARY}<span>检索</span></button>
        <button type="button" data-os-open="browser" aria-label="打开浏览器">${ICON_BROWSER}<span>浏览器</span></button>
        <span class="gx-dock-sep" aria-hidden="true"></span>
        <button type="button" data-computer-close aria-label="离开电脑">${ICON_POWER}<span>离开</span></button>
      </nav>
    </div>`;
  host.append(panel);

  const shell = panel.querySelector<HTMLElement>("[data-os-shell]")!;
  const desktop = panel.querySelector<HTMLElement>("[data-os-desktop]")!;
  const titleLabel = panel.querySelector<HTMLElement>("[data-os-title]")!;
  const clockEl = panel.querySelector<HTMLElement>("[data-os-clock]")!;
  const win = window;
  const clockTimer = win.setInterval(() => {
    clockEl.textContent = formatClock(Date.now());
  }, 30_000);
  clockEl.textContent = formatClock(Date.now());

  // ---- Desktop / app switcher ------------------------------------------------
  let activeApp: ComputerApp = "desktop";
  const appLabels: Record<ComputerApp, string> = {
    desktop: "桌面",
    writer: "写作",
    library: "藏书检索",
    browser: "浏览器",
  };
  let requested = false;
  let request: AbortController | undefined;
  let sequence = 0;

  function focusActiveApp(): void {
    if (panel.hidden) return;
    if (activeApp === "library") {
      input.focus({ preventScroll: true });
    } else if (activeApp === "writer") {
      if (previewVisible) {
        previewBody.scrollTop = 0;
      } else if (!draftTitle.value.trim()) {
        draftTitle.focus({ preventScroll: true });
      } else {
        draftBody.focus({ preventScroll: true });
      }
    }
  }

  function setApp(app: ComputerApp): void {
    activeApp = app;
    desktop.hidden = app !== "desktop";
    for (const windowEl of panel.querySelectorAll<HTMLElement>("[data-os-panel]")) {
      windowEl.hidden = windowEl.dataset.osPanel !== app;
    }
    for (const button of panel.querySelectorAll<HTMLElement>("[data-os-open]")) {
      button.classList.toggle("is-active", button.dataset.osOpen === app);
    }
    titleLabel.textContent = appLabels[app];
    if (app === "writer") renderDrafts();
    focusActiveApp();
  }

  panel.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const opener = event.target.closest<HTMLElement>("[data-os-open]");
      if (opener) {
        const app = opener.dataset.osOpen as ComputerApp | undefined;
        if (app && app in appLabels) setApp(app);
        return;
      }
      if (event.target.closest("[data-os-home]")) {
        setApp("desktop");
      }
    },
    { signal: lifetime.signal },
  );

  // ---- Writer app ------------------------------------------------------------
  const draftList = panel.querySelector<HTMLUListElement>("[data-writer-list]")!;
  const draftTitle = panel.querySelector<HTMLInputElement>("[data-writer-title]")!;
  const draftBody = panel.querySelector<HTMLTextAreaElement>("[data-writer-body]")!;
  const writerStatus = panel.querySelector<HTMLElement>("[data-writer-status]")!;
  const writerCount = panel.querySelector<HTMLElement>("[data-writer-count]")!;
  const previewBody = panel.querySelector<HTMLElement>("[data-writer-preview-body]")!;
  const previewButton = panel.querySelector<HTMLButtonElement>("[data-writer-preview]")!;
  let previewVisible = false;
  let drafts: Draft[] = [];
  let activeDraftId = "";

  function readStorage(key: string): string | null {
    try {
      return win.localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function writeStorage(key: string, value: string): void {
    try {
      win.localStorage.setItem(key, value);
    } catch {
      // 隐私模式/存储受限时仅保留内存草稿。
    }
  }
  function loadDrafts(): void {
    let parsed: Draft[] = [];
    try {
      const raw = readStorage(DRAFT_STORAGE_KEY);
      const value: unknown = raw ? JSON.parse(raw) : null;
      if (Array.isArray(value)) {
        parsed = value.flatMap((item): Draft[] => {
          if (!item || typeof item !== "object") return [];
          const record = item as Record<string, unknown>;
          if (
            typeof record.id !== "string" ||
            typeof record.title !== "string" ||
            typeof record.body !== "string"
          )
            return [];
          return [
            {
              id: record.id,
              title: record.title.slice(0, 200),
              body: record.body,
              updatedAt: typeof record.updatedAt === "number" ? record.updatedAt : Date.now(),
            },
          ];
        });
      }
    } catch {
      parsed = [];
    }
    if (parsed.length === 0) parsed = [freshDraft()];
    drafts = parsed;
    const storedActive = readStorage(ACTIVE_DRAFT_KEY);
    activeDraftId = drafts.some((draft) => draft.id === storedActive)
      ? storedActive!
      : drafts[0]!.id;
  }
  function persistDrafts(): void {
    writeStorage(DRAFT_STORAGE_KEY, JSON.stringify(drafts));
    writeStorage(ACTIVE_DRAFT_KEY, activeDraftId);
  }
  function activeDraft(): Draft {
    let draft = drafts.find((item) => item.id === activeDraftId);
    if (!draft) {
      draft = freshDraft();
      drafts.unshift(draft);
      activeDraftId = draft.id;
    }
    return draft;
  }
  function renderDrafts(): void {
    draftList.replaceChildren();
    for (const draft of [...drafts].sort((a, b) => b.updatedAt - a.updatedAt)) {
      const li = document.createElement("li");
      if (draft.id === activeDraftId) li.className = "is-active";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "gx-draft-open";
      open.dataset.writerOpen = draft.id;
      const title = document.createElement("strong");
      title.textContent = draft.title.trim() || "未命名草稿";
      const meta = document.createElement("small");
      meta.textContent = `${formatClock(draft.updatedAt)} · ${wordCount(draft.body)} 字`;
      open.append(title, meta);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "gx-draft-delete";
      remove.dataset.writerDelete = draft.id;
      remove.setAttribute("aria-label", `删除草稿：${draft.title.trim() || "未命名草稿"}`);
      remove.textContent = "×";
      li.append(open, remove);
      draftList.append(li);
    }
  }
  function syncEditor(): void {
    const draft = activeDraft();
    if (draftTitle.value !== draft.title) draftTitle.value = draft.title;
    if (draftBody.value !== draft.body) draftBody.value = draft.body;
    writerCount.textContent = `${wordCount(draft.body)} 字`;
    if (previewVisible) previewBody.innerHTML = renderMarkdownLite(draft.body);
  }
  function touchDraft(): void {
    const draft = activeDraft();
    draft.title = draftTitle.value.slice(0, 200);
    draft.body = draftBody.value;
    draft.updatedAt = Date.now();
    writerStatus.textContent = `已保存 ${formatClock(draft.updatedAt)}`;
    persistDrafts();
    writerCount.textContent = `${wordCount(draft.body)} 字`;
    if (previewVisible) previewBody.innerHTML = renderMarkdownLite(draft.body);
    renderDrafts();
  }
  draftTitle.addEventListener(
    "input",
    () => {
      touchDraft();
    },
    { signal: lifetime.signal },
  );
  draftBody.addEventListener(
    "input",
    () => {
      touchDraft();
    },
    { signal: lifetime.signal },
  );
  draftBody.addEventListener(
    "keydown",
    (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        touchDraft();
        writerStatus.textContent = `已保存 ${formatClock(Date.now())}`;
      }
    },
    { signal: lifetime.signal },
  );
  draftList.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const remove = event.target.closest<HTMLElement>("[data-writer-delete]");
      if (remove) {
        const id = remove.dataset.writerDelete;
        if (!id) return;
        drafts = drafts.filter((draft) => draft.id !== id);
        if (drafts.length === 0) drafts = [freshDraft()];
        if (!drafts.some((draft) => draft.id === activeDraftId)) activeDraftId = drafts[0]!.id;
        writerStatus.textContent = "已保存";
        persistDrafts();
        renderDrafts();
        syncEditor();
        focusActiveApp();
        return;
      }
      const open = event.target.closest<HTMLElement>("[data-writer-open]");
      if (!open) return;
      activeDraftId = open.dataset.writerOpen ?? activeDraftId;
      persistDrafts();
      renderDrafts();
      syncEditor();
      focusActiveApp();
    },
    { signal: lifetime.signal },
  );
  panel.querySelector<HTMLButtonElement>("[data-writer-new]")!.addEventListener(
    "click",
    () => {
      const draft = freshDraft();
      drafts.unshift(draft);
      activeDraftId = draft.id;
      previewVisible = false;
      draftBody.hidden = false;
      previewBody.hidden = true;
      previewButton.textContent = "预览";
      writerStatus.textContent = "新草稿已保存";
      persistDrafts();
      renderDrafts();
      syncEditor();
      draftTitle.focus({ preventScroll: true });
    },
    { signal: lifetime.signal },
  );
  previewButton.addEventListener(
    "click",
    () => {
      previewVisible = !previewVisible;
      draftBody.hidden = previewVisible;
      previewBody.hidden = !previewVisible;
      previewButton.textContent = previewVisible ? "编辑" : "预览";
      if (previewVisible) previewBody.innerHTML = renderMarkdownLite(activeDraft().body);
      focusActiveApp();
    },
    { signal: lifetime.signal },
  );
  panel.querySelector<HTMLButtonElement>("[data-writer-copy]")!.addEventListener(
    "click",
    () => {
      const draft = activeDraft();
      const text = `${draft.title.trim() ? `${draft.title.trim()}\n\n` : ""}${draft.body}`;
      const fallback = () => {
        const helper = document.createElement("textarea");
        helper.value = text;
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        panel.append(helper);
        helper.select();
        try {
          document.execCommand("copy");
        } catch {
          // ignore
        }
        helper.remove();
      };
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(text).then(() => {
          writerStatus.textContent = "已复制全文";
        }, fallback);
      } else {
        fallback();
        writerStatus.textContent = "已复制全文";
      }
    },
    { signal: lifetime.signal },
  );
  panel.querySelector<HTMLButtonElement>("[data-writer-download]")!.addEventListener(
    "click",
    () => {
      const draft = activeDraft();
      const fileName = `${(draft.title.trim() || "未命名草稿").replace(/[\\/:*?"<>|]/g, "-")}.md`;
      const blob = new Blob(
        [`${draft.title.trim() ? `# ${draft.title.trim()}\n\n` : ""}${draft.body}`],
        {
          type: "text/markdown;charset=utf-8",
        },
      );
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      panel.append(anchor);
      anchor.click();
      anchor.remove();
      win.setTimeout(() => URL.revokeObjectURL(url), 1000);
      writerStatus.textContent = `已导出 ${fileName}`;
    },
    { signal: lifetime.signal },
  );
  loadDrafts();
  syncEditor();
  writerStatus.textContent = `已保存 ${formatClock(activeDraft().updatedAt)}`;

  // ---- Library app -----------------------------------------------------------
  const form = panel.querySelector("form")!;
  const input = panel.querySelector<HTMLInputElement>("input[type=search]")!;
  const status = panel.querySelector<HTMLElement>("[data-computer-status]")!;
  const list = panel.querySelector<HTMLOListElement>("[data-computer-results]")!;

  function render(results: StudyResult[], message: string): void {
    status.textContent = message;
    list.replaceChildren();
    for (const result of results) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = result.title;
      const detail = document.createElement("small");
      detail.textContent = result.chapter
        ? `${result.chapter.date} · ${result.book.title} · 直达本篇`
        : `${result.book.date} · ${result.book.kind === "article" ? "文章书" : "整月杂志"}`;
      button.append(detail);
      button.addEventListener(
        "click",
        () => {
          requested = false;
          panel.hidden = true;
          request?.abort();
          onRead(result);
        },
        { signal: lifetime.signal },
      );
      li.append(button);
      list.append(li);
    }
  }

  function updateProjection(): void {
    const quad = engine.computerScreenQuad();
    const transform = quad ? screenProjection(quad.corners, 800, 500) : null;
    const visible = requested && engine.computerFocused && Boolean(transform);
    const wasHidden = panel.hidden;
    panel.hidden = !visible;
    if (transform) panel.style.transform = transform;
    if (visible && wasHidden) focusActiveApp();
  }
  const unsubscribe = engine.subscribeComputerScreen(updateProjection);

  form.addEventListener(
    "submit",
    async (event) => {
      event.preventDefault();
      const query = input.value.trim().slice(0, 256);
      if (!query) {
        render([], "请输入关键词、标题或日期。");
        return;
      }
      request?.abort();
      const currentSequence = ++sequence;
      const current = new AbortController();
      request = current;
      const timeout = setTimeout(() => current.abort(), 5000);
      status.textContent = "正在检索…";
      try {
        const response = await fetch("/api/search", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ q: query, apps: ["articles", "event"], limit: 20 }),
          signal: current.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload: unknown = await response.json();
        if (currentSequence !== sequence || lifetime.signal.aborted) return;
        const raw =
          payload && typeof payload === "object" && "results" in payload ? payload.results : null;
        if (!Array.isArray(raw)) throw new Error("检索响应无效");
        const results = raw.flatMap((item): StudyResult[] => {
          if (
            !item ||
            typeof item !== "object" ||
            !("href" in item) ||
            typeof item.href !== "string"
          )
            return [];
          const result = resolveStudyResult(catalog, item.href);
          return result ? [result] : [];
        });
        render(
          results,
          results.length
            ? `找到 ${results.length} 条，点击送到手中阅读。`
            : "没有匹配内容，试试其他关键词。",
        );
      } catch {
        if (currentSequence !== sequence || lifetime.signal.aborted || !requested) return;
        const results = searchStudyCatalog(catalog, query);
        render(
          results,
          `全文服务不可用，改用标题/日期/标签目录（非全文），找到 ${results.length} 条。`,
        );
      } finally {
        clearTimeout(timeout);
      }
    },
    { signal: lifetime.signal },
  );

  panel
    .querySelector("[data-computer-close]")!
    .addEventListener("click", () => hide(), { signal: lifetime.signal });
  panel.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        hide();
      }
    },
    { signal: lifetime.signal },
  );

  function hide(): void {
    requested = false;
    sequence += 1;
    request?.abort();
    panel.hidden = true;
    engine.leaveComputer();
    host.focus({ preventScroll: true });
  }
  return {
    show(app?: ComputerApp) {
      requested = true;
      if (app) setApp(app);
      engine.focusComputer();
      updateProjection();
      if (!panel.hidden) focusActiveApp();
    },
    hide,
    destroy() {
      requested = false;
      sequence += 1;
      request?.abort();
      win.clearInterval(clockTimer);
      lifetime.abort();
      unsubscribe();
      panel.remove();
    },
  };
}
