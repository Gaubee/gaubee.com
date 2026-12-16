import { screenProjection } from "./screen-projection";
import {
  resolveStudyResult,
  searchStudyCatalog,
  type StudyCatalog,
  type StudyResult,
} from "./study-index";
/** 场景电脑（2026-12-15）：世界平面投影下的真实输入、服务器搜索与目录降级。 */
import type { RoomEngine } from "./types";

export interface ComputerScreen {
  show(): void;
  hide(): void;
  destroy(): void;
}

/** 屏幕只在电脑交互模式显示；位置完全由引擎投影决定。 */
export function mountComputerScreen(
  host: HTMLElement,
  engine: RoomEngine,
  catalog: StudyCatalog,
  onRead: (result: StudyResult) => void,
): ComputerScreen {
  const lifetime = new AbortController();
  const panel = document.createElement("section");
  panel.className = "study-computer-screen";
  panel.dataset.roomComputer = "";
  panel.setAttribute("aria-label", "书房电脑检索");
  panel.hidden = true;
  panel.innerHTML =
    '<header><span>海边书房 / 藏书检索</span><button type="button" data-computer-close>离开电脑</button></header><form><label for="study-query">找一本书，或一则事件</label><div><input id="study-query" type="search" autocomplete="off" placeholder="标题、关键词、日期"><button type="submit">检索</button></div></form><p data-computer-status role="status">全文服务按需查询；离线时可搜索标题与日期。</p><ol data-computer-results></ol>';
  host.append(panel);
  const form = panel.querySelector("form")!;
  const input = panel.querySelector<HTMLInputElement>("input")!;
  const status = panel.querySelector<HTMLElement>("[data-computer-status]")!;
  const list = panel.querySelector<HTMLOListElement>("ol")!;
  let requested = false;
  let request: AbortController | undefined;
  let sequence = 0;

  function updateProjection(): void {
    const quad = engine.computerScreenQuad();
    const transform = quad ? screenProjection(quad.corners, 800, 500) : null;
    const visible = requested && engine.computerFocused && Boolean(transform);
    const wasHidden = panel.hidden;
    panel.hidden = !visible;
    if (transform) panel.style.transform = transform;
    if (visible && wasHidden) input.focus({ preventScroll: true });
  }
  const unsubscribe = engine.subscribeComputerScreen(updateProjection);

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
    show() {
      requested = true;
      engine.focusComputer();
      updateProjection();
    },
    hide,
    destroy() {
      requested = false;
      sequence += 1;
      request?.abort();
      lifetime.abort();
      unsubscribe();
      panel.remove();
    },
  };
}
