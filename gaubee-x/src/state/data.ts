// 公开投影与 GitHub 数据集在 Rust 侧缓存；TSX 侧只保存加载状态与 UI 查询条件。
// 每次进入对应应用且数据未加载时自动请求一次，失败保留错误并允许重试。
import { signal } from "nsh";

import { api } from "../api";
import type {
  DepsChanges,
  DriftReport,
  GraphStats,
  ReadmeResult,
  StarXCross,
  XAuthor,
  XItem,
} from "../api/types";

export type RemoteStatus = "idle" | "loading" | "loaded" | "error";

function makeRemote<T>() {
  const status = signal<RemoteStatus>("idle");
  const error = signal("");
  const data = signal<T | null>(null);
  return { status, error, data };
}

export const starsRemote = makeRemote<{ count: number }>();
export const taxonomyRemote = makeRemote<{ count: number }>();
export const readmeRemote = makeRemote<ReadmeResult>();
export const depsRemote = makeRemote<{ count: number }>();
export const depsChangesRemote = makeRemote<DepsChanges>();
export const xRemote = makeRemote<{ count: number }>();
export const graphRemote = makeRemote<{ stats: GraphStats | null }>();

// 查询条件（跨 tab / 页面保活）。
export const starsQuery = signal("");
export const starsLang = signal("");
export const starAtQuery = signal("");
export const staleMode = signal<"all" | "archived" | "stale">("all");
export const browseQuery = signal("");
export const browseSection = signal("");
export const flowDays = signal(7);
export const readmeQuery = signal("");
export const readmeSelected = signal("");

export const depQuery = signal("");
export const xQuery = signal("");
export const xAuthorFilter = signal("");
export const xSelectedAuthor = signal("");
export const crossQuery = signal("");
export const techQuery = signal("");

export async function ensureStars(): Promise<void> {
  if (starsRemote.status() === "loaded" || starsRemote.status() === "loading") return;
  starsRemote.status.set("loading");
  starsRemote.error.set("");
  try {
    const result = await api.stars.load();
    starsRemote.data.set(result);
    starsRemote.status.set("loaded");
  } catch (error) {
    starsRemote.error.set(error instanceof Error ? error.message : String(error));
    starsRemote.status.set("error");
  }
}

export async function reloadStars(): Promise<void> {
  starsRemote.status.set("idle");
  await ensureStars();
}

export async function ensureTaxonomy(): Promise<void> {
  if (taxonomyRemote.status() === "loaded" || taxonomyRemote.status() === "loading") return;
  taxonomyRemote.status.set("loading");
  taxonomyRemote.error.set("");
  try {
    const result = await api.stars.loadTaxonomy();
    taxonomyRemote.data.set(result);
    taxonomyRemote.status.set("loaded");
  } catch (error) {
    taxonomyRemote.error.set(error instanceof Error ? error.message : String(error));
    taxonomyRemote.status.set("error");
  }
}

export async function ensureDeps(): Promise<void> {
  if (depsRemote.status() === "loaded" || depsRemote.status() === "loading") return;
  depsRemote.status.set("loading");
  depsRemote.error.set("");
  try {
    const result = await api.deps.load();
    depsRemote.data.set(result);
    depsRemote.status.set("loaded");
  } catch (error) {
    depsRemote.error.set(error instanceof Error ? error.message : String(error));
    depsRemote.status.set("error");
  }
}

export async function ensureDepsChanges(): Promise<void> {
  if (depsChangesRemote.status() === "loaded" || depsChangesRemote.status() === "loading") return;
  depsChangesRemote.status.set("loading");
  depsChangesRemote.error.set("");
  try {
    const result = await api.deps.loadChanges();
    depsChangesRemote.data.set(result);
    depsChangesRemote.status.set("loaded");
  } catch (error) {
    depsChangesRemote.error.set(error instanceof Error ? error.message : String(error));
    depsChangesRemote.status.set("error");
  }
}

export async function ensureX(): Promise<void> {
  if (xRemote.status() === "loaded" || xRemote.status() === "loading") return;
  xRemote.status.set("loading");
  xRemote.error.set("");
  try {
    const result = await api.x.load();
    xRemote.data.set(result);
    xRemote.status.set("loaded");
  } catch (error) {
    xRemote.error.set(error instanceof Error ? error.message : String(error));
    xRemote.status.set("error");
  }
}

export async function ensureGraph(): Promise<void> {
  if (graphRemote.status() === "loaded" || graphRemote.status() === "loading") return;
  graphRemote.status.set("loading");
  graphRemote.error.set("");
  try {
    const result = await api.graph.load();
    graphRemote.data.set(result);
    graphRemote.status.set("loaded");
  } catch (error) {
    graphRemote.error.set(error instanceof Error ? error.message : String(error));
    graphRemote.status.set("error");
  }
}

export async function loadReadme(repo: string): Promise<void> {
  readmeSelected.set(repo);
  readmeRemote.status.set("loading");
  readmeRemote.error.set("");
  readmeRemote.data.set(null);
  try {
    const result = await api.github.readme(repo);
    readmeRemote.data.set(result);
    readmeRemote.status.set("loaded");
  } catch (error) {
    readmeRemote.error.set(error instanceof Error ? error.message : String(error));
    readmeRemote.status.set("error");
  }
}

export type { DriftReport, ReadmeResult, StarXCross, XAuthor, XItem };
