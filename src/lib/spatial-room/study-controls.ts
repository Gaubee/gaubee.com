import { mountComputerScreen, type ComputerApp } from "./computer-screen";
import {
  visibleStudyEntries,
  type StudyCatalog,
  type StudyEntry,
  type StudyResult,
} from "./study-index";
/** 藏书索引与电脑协调（2026-12-15）：HUD只定位，全文查询只在场景电脑发生。 */
import type { RoomEngine } from "./types";

export function mountStudyControls(
  home: HTMLElement,
  host: HTMLElement,
  engine: RoomEngine,
  catalog: StudyCatalog,
  options: {
    onRange(entries: StudyEntry[]): boolean;
    onRead(result: StudyResult): void;
  },
): { showComputer(app?: ComputerApp): void; refresh(): void; destroy(): void } {
  const lifetime = new AbortController();
  const details = home.querySelector<HTMLDetailsElement>("[data-room-index]");
  const year = home.querySelector<HTMLSelectElement>("[data-index-year]");
  const month = home.querySelector<HTMLSelectElement>("[data-index-month]");
  const kind = home.querySelector<HTMLSelectElement>("[data-index-kind]");
  const status = home.querySelector<HTMLElement>("[data-index-status]");
  const list = home.querySelector<HTMLOListElement>("[data-index-list]");
  const computer = mountComputerScreen(host, engine, catalog, options.onRead);
  if (year) {
    year.replaceChildren(new Option("最近", ""));
    const years = [
      ...new Set([...catalog.annuals, ...catalog.issues].map((entry) => entry.date.slice(0, 4))),
    ]
      .sort()
      .reverse();
    for (const value of years) year.add(new Option(`${value} 年`, value));
  }
  if (month) {
    month.replaceChildren(new Option("全部月份", ""));
    const months = [
      ...new Set(
        [...catalog.annuals, ...catalog.issues].map(
          (entry) => entry.month ?? entry.date.slice(0, 7),
        ),
      ),
    ]
      .sort()
      .reverse();
    for (const value of months)
      month.add(new Option(`${value.slice(0, 4)} 年 ${Number(value.slice(5))} 月`, value));
  }
  function update(): void {
    if (!list) return;
    const entries = visibleStudyEntries(catalog, year?.value, kind?.value, month?.value);
    if (!options.onRange(entries)) {
      if (status) status.textContent = "请先放回正在阅读的书，再切换书架范围。";
      return;
    }
    list.replaceChildren();
    for (const entry of entries) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.indexBook = entry.id;
      button.textContent = entry.title;
      const date = document.createElement("small");
      date.textContent =
        entry.kind === "event-volume"
          ? `${entry.month ?? entry.date.slice(0, 7)} · ${entry.count ?? 0} 则`
          : entry.kind === "annual-volume"
            ? `${entry.year ?? entry.date.slice(0, 4)} 年 · ${entry.count ?? 0} 篇`
            : entry.date;
      button.append(date);
      button.addEventListener(
        "click",
        () => {
          if (engine.bookPhase !== "shelf") {
            if (status) status.textContent = "请先放回当前书册。";
            return;
          }
          engine.setSelected(entry.id);
          engine.focusSelected();
          if (details) details.open = false;
          host.focus({ preventScroll: true });
        },
        { signal: lifetime.signal },
      );
      li.append(button);
      list.append(li);
    }
    if (status)
      status.textContent = `目录 ${catalog.annuals.length || catalog.articles.length} 卷年度文章 / ${catalog.issues.length} 期月刊 · 本架 ${entries.length} 本。选择目录项定位，然后回车取阅。`;
  }
  year?.addEventListener(
    "change",
    () => {
      if (year.value && month?.value && !month.value.startsWith(year.value)) month.value = "";
      update();
    },
    { signal: lifetime.signal },
  );
  month?.addEventListener("change", update, { signal: lifetime.signal });
  kind?.addEventListener("change", update, { signal: lifetime.signal });
  update();
  return {
    showComputer(app?: ComputerApp) {
      if (details) details.open = false;
      computer.show(app);
    },
    refresh: update,
    destroy() {
      lifetime.abort();
      computer.destroy();
    },
  };
}
