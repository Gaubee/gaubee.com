// gaubee-x-native（Rust nshm）的 TS 封装：统一 JSON 解析、错误转成 Error，
// 以及启动时把 TSX 侧可读的 GAUBEE_X_* 环境变量注入 Rust（nsh test 的
// modules 桩只到 JS 侧，Rust std::env 看不到）。
import process from "process";

import {
  AppsApi,
  AuthApi,
  DepsApi,
  GithubApi,
  GraphApi,
  LlmApi,
  MediaApi,
  PackagesApi,
  PlatformApi,
  StarsApi,
  StorageApi,
  TerminalApi,
  UpdateApi,
  XApi,
} from "gaubee-x-native";

import type {
  AppsPayload,
  DownloadStatus,
  DownloadedFile,
  MediaInfo,
  MemFit,
  MemFitInput,
  PackagesImportResult,
  PackagesInfo,
  PlatformInfo,
  SessionSummary,
} from "./types";

/** 与 Rust 侧 `env_store` 对应的环境变量白名单（只注入 GAUBEE_X_*）。 */
const ENV_KEYS = [
  "GAUBEE_X_TOKEN",
  "GAUBEE_X_SKIP_LOGIN",
  "GAUBEE_X_STARS_URL",
  "GAUBEE_X_TAXONOMY_URL",
  "GAUBEE_X_DEPS_URL",
  "GAUBEE_X_DEPS_CHANGES_URL",
  "GAUBEE_X_X_URL",
  "GAUBEE_X_GRAPH_URL",
  "GAUBEE_X_GITHUB_API",
  "GAUBEE_X_AUTH_BASE",
  "GAUBEE_X_GITHUB_LOGIN",
  "GAUBEE_X_YTDLP",
  "GAUBEE_X_WEB_ORIGIN",
  "HOME",
];

let envConfigured = false;

/** 把 TSX `process.env` 里的 GAUBEE_X_* 覆盖注入 Rust；幂等。 */
let cachedEnv: Record<string, string> = {};

/** 只在 JS 侧读 process.env（同步调用 Rust 的 info() 不得在引擎线程触发）：
 *  纯函数按 key 取，配置注入由 async 的 configureEnvAsync 完成。 */
function jsEnv(): Record<string, string | undefined> {
  return (process.env ?? {}) as Record<string, string | undefined>;
}

export function readEnvFlag(key: string): boolean {
  const value = jsEnv()[key];
  return value === "1" || value === "true";
}

export function readEnvValue(key: string): string | undefined {
  return jsEnv()[key];
}

export function configureEnvSnapshot(): void {
  const overrides: Record<string, string> = {};
  const env = jsEnv();
  for (const key of ENV_KEYS) {
    const value = env[key];
    if (typeof value === "string" && value.length > 0) overrides[key] = value;
  }
  cachedEnv = overrides;
}

export async function configureEnvAsync(): Promise<void> {
  configureEnvSnapshot();
  PlatformApi.configureEnv(JSON.stringify(cachedEnv));
}

function parse<T>(raw: string): T {
  return JSON.parse(raw) as T;
}

export const api = {
  platform: {
    info(): Promise<PlatformInfo> {
      return PlatformApi.info().then((raw) => parse<PlatformInfo>(raw));
    },
    openUrl(url: string): Promise<boolean> {
      return PlatformApi.openUrl(url);
    },
    copyText(text: string): Promise<boolean> {
      return PlatformApi.copyText(text);
    },
  },
  apps: {
    list(): AppsPayload {
      return parse<AppsPayload>(AppsApi.list());
    },
  },
  auth: {
    immediate(): Promise<SessionSummary> {
      return AuthApi.immediate().then((raw) => parse<SessionSummary>(raw));
    },
    confirm(): Promise<SessionSummary> {
      return AuthApi.confirm().then((raw) => parse<SessionSummary>(raw));
    },
    startOauth(): Promise<{
      kind: "loopback" | "scheme" | "portal";
      url: string;
      port?: number;
      nonce?: string;
    }> {
      return AuthApi.startOauth().then((raw) => parse(raw));
    },
    waitLoopback(): Promise<SessionSummary> {
      return AuthApi.waitLoopback().then((raw) => parse<SessionSummary>(raw));
    },
    handleCallback(url: string): Promise<SessionSummary> {
      return AuthApi.handleCallback(url).then((raw) => parse<SessionSummary>(raw));
    },
    logout(): Promise<SessionSummary> {
      return AuthApi.logout().then((raw) => parse<SessionSummary>(raw));
    },
    saveToken(token: string): Promise<SessionSummary> {
      return AuthApi.saveToken(token).then((raw) => parse<SessionSummary>(raw));
    },
    localValid(): Promise<boolean> {
      return AuthApi.localValid();
    },
  },
  media: {
    probe(url: string): Promise<MediaInfo> {
      return MediaApi.probe(url).then((raw) => parse<MediaInfo>(raw));
    },
    download(info: MediaInfo, formatId: string): Promise<DownloadedFile> {
      return MediaApi.download(JSON.stringify(info), formatId).then((raw) =>
        parse<DownloadedFile>(raw),
      );
    },
    downloadStatus(): DownloadStatus {
      return parse<DownloadStatus>(MediaApi.downloadStatus());
    },
  },
  stars: {
    load(): Promise<{ count: number }> {
      return StarsApi.load().then((raw) => parse(raw));
    },
    loaded(): { count: number | null } {
      return parse(StarsApi.loaded());
    },
    overview(): { loaded: boolean; count?: number; languages?: { lang: string; count: number }[] } {
      return parse(StarsApi.overview());
    },
    search(query: string, lang: string): { total: number; items: import("./types").StarRepo[] } {
      return parse(StarsApi.search(query, lang));
    },
    starAt(query: string): import("./types").StarAtResult {
      return parse(StarsApi.starAt(query));
    },
    stale(years: number): import("./types").StaleReport {
      return parse(StarsApi.stale(years));
    },
    timeline(sinceDays: number): import("./types").TimelinePoint[] {
      return parse(StarsApi.timeline(sinceDays));
    },
    drift(days: number): import("./types").DriftReport {
      return parse(StarsApi.drift(days));
    },
    loadTaxonomy(): Promise<{ count: number }> {
      return StarsApi.loadTaxonomy().then((raw) => parse(raw));
    },
    browse(query: string, section: string): import("./types").BrowseResult {
      return parse(StarsApi.browse(query, section));
    },
    flow(days: number): import("./types").FlowReport {
      return parse(StarsApi.flow(days));
    },
  },
  deps: {
    load(): Promise<{ count: number }> {
      return DepsApi.load().then((raw) => parse(raw));
    },
    loadChanges(): Promise<import("./types").DepsChanges> {
      return DepsApi.loadChanges().then((raw) => parse(raw));
    },
    changes(): import("./types").DepsChanges | null {
      return parse(DepsApi.changes());
    },
    find(pkg: string): import("./types").DepRepo[] {
      return parse(DepsApi.find(pkg));
    },
  },
  x: {
    load(): Promise<{ count: number }> {
      return XApi.load().then((raw) => parse(raw));
    },
    search(query: string, author: string): import("./types").XSearchResult {
      return parse(XApi.search(query, author));
    },
    authors(limit: number): import("./types").XAuthor[] {
      return parse(XApi.authors(limit));
    },
    byAuthor(author: string, limit: number): import("./types").XItem[] {
      return parse(XApi.byAuthor(author, limit));
    },
    cross(query: string): import("./types").StarXCross {
      return parse(XApi.cross(query));
    },
  },
  graph: {
    load(): Promise<import("./types").GraphStatsEnvelope> {
      return GraphApi.load().then((raw) => parse(raw));
    },
    stats(): import("./types").GraphStatsEnvelope {
      return parse(GraphApi.stats());
    },
    adoption(query: string): import("./types").TechAdoption {
      return parse(GraphApi.adoption(query));
    },
  },
  github: {
    listRepos(): Promise<import("./types").RepoRow[]> {
      return GithubApi.listRepos()
        .then((raw) => GithubApi.normalizeRepos(raw))
        .then((raw) => parse(raw));
    },
    listCommits(repo: string): Promise<import("./types").CommitSummary[]> {
      return GithubApi.listCommits(repo).then((raw) => parse(raw));
    },
    listContents(repo: string, path: string): Promise<import("./types").ContentEntry[]> {
      return GithubApi.listContents(repo, path).then((raw) => parse(raw));
    },
    readFile(repo: string, path: string): Promise<import("./types").ReadFileResult> {
      return GithubApi.readFile(repo, path).then((raw) => parse(raw));
    },
    commitFile(
      repo: string,
      path: string,
      content: string,
      message: string,
      sha: string,
    ): Promise<import("./types").CommitResult> {
      return GithubApi.commitFile(repo, path, content, message, sha).then((raw) => parse(raw));
    },
    listIssues(repo: string, state: string): Promise<import("./types").IssueItem[]> {
      return GithubApi.listIssues(repo, state).then((raw) => parse(raw));
    },
    readme(repo: string): Promise<import("./types").ReadmeResult> {
      return GithubApi.readme(repo).then((raw) => parse(raw));
    },
  },
  terminal: {
    step(command: string, repo: string): import("./types").TerminalStep {
      return parse(TerminalApi.step(command, repo));
    },
    exec(jobJson: string): Promise<import("./types").TerminalExecResult> {
      return TerminalApi.exec(jobJson).then((raw) => parse(raw));
    },
  },
  llm: {
    estimate(input: MemFitInput): MemFit {
      return parse(LlmApi.estimate(JSON.stringify(input)));
    },
  },
  update: {
    check(manual: boolean): Promise<import("./types").UpdateStatus> {
      return UpdateApi.check(manual).then((raw) => parse(raw));
    },
    status(): import("./types").UpdateStatus {
      return parse(UpdateApi.status());
    },
    download(): Promise<import("./types").UpdateStatus> {
      return UpdateApi.download().then((raw) => parse(raw));
    },
    install(): Promise<import("./types").UpdateStatus> {
      return UpdateApi.install().then((raw) => parse(raw));
    },
  },
  packages: {
    info(): Promise<PackagesInfo> {
      return PackagesApi.info().then((raw) => parse<PackagesInfo>(raw));
    },
    scan(): import("./types").LocalPackage[] {
      return parse(PackagesApi.scan());
    },
    importFromPicker(): Promise<PackagesImportResult> {
      return PackagesApi.importFromPicker().then((raw) => parse(raw));
    },
    open(path: string): string {
      return PackagesApi.open(path);
    },
  },
  storage: {
    get(key: string): Promise<string | null> {
      return StorageApi.get(key);
    },
    set(key: string, value: string): Promise<void> {
      return StorageApi.set(key, value);
    },
    remove(key: string): Promise<void> {
      return StorageApi.remove(key);
    },
  },
};
