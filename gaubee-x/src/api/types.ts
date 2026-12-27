// 与 Rust nshm（gaubee-x-native）跨边界 JSON 对应的 TS 类型。
// 所有接口都是 snake/camel 字段的普通对象；token 永不出现在这些类型里。

export type AuthState = "locked" | "checking" | "unlocked";

export interface SessionSummary {
  state: AuthState;
  offline: boolean;
  message: string;
  login: string | null;
  name: string | null;
  avatar_url: string | null;
  expires_at: number | null;
  has_github_token: boolean;
  has_session: boolean;
}

export interface OauthStart {
  kind: "loopback" | "scheme" | "portal";
  url: string;
  port?: number;
  nonce?: string;
}

export interface PlatformInfo {
  name: "web" | "android" | "desktop";
  web: boolean;
  android: boolean;
  desktop: boolean;
  os: string;
  version: string;
  downloadDir: string;
  packagesDir: string;
  packagesDirLabel: string | null;
  dataDir: string | null;
}

export interface AppRow {
  id: string;
  name: string;
  summary: string;
  group: string;
  needs_auth: boolean;
  icon: string;
  keywords: string;
  visible: boolean;
}

export interface SectionRow {
  id: string;
  label: string;
  testId: string;
}

export interface AppsPayload {
  apps: AppRow[];
  starsSections: SectionRow[];
  xSections: SectionRow[];
  groups: { label: string }[];
  pinned: string[];
}

export interface FormatRow {
  id: string;
  label: string;
  ext: string;
  size: number | null;
  note: string;
  url: string;
  downloadable: boolean;
}

export interface MediaInfo {
  source: "x" | "youtube";
  id: string;
  title: string;
  author: string;
  duration_secs: number | null;
  formats: FormatRow[];
}

export interface DownloadStatus {
  busy: boolean;
  format_id: string;
  received: number;
  total: number | null;
  done: boolean;
  saved: string;
  error: string;
}

export interface DownloadedFile {
  path: string;
  display: string;
}

export interface StarRepo {
  name: string;
  url: string;
  desc: string;
  lang: string;
  stars: number;
  archived: boolean;
  order: number;
  at: string;
  pushedAt: string;
  topics: string[];
}

export interface StarsOverview {
  loaded: boolean;
  count?: number;
  languages?: { lang: string; count: number }[];
}

export interface StarsSearch {
  total: number;
  items: StarRepo[];
}

export interface StarAtResult {
  by_order: boolean;
  order: number | null;
  repo: StarRepo | null;
  hits: StarRepo[];
}

export interface StaleReport {
  archived: StarRepo[];
  stale: StarRepo[];
}

export interface TimelinePoint {
  date: string;
  added: number;
  total: number;
}

export interface DriftReport {
  days: number;
  recent: number;
  prior: number;
  topics: [string, number, number, number][];
  languages: [string, number, number][];
}

export interface SectionHit {
  section: string;
  repos: StarRepo[];
}

export interface BrowseResult {
  hits: SectionHit[];
  sections: { section: string }[];
}

export interface FlowRow {
  section: string;
  count: number;
}

export interface FlowReport {
  total: number;
  rows: FlowRow[];
}

export interface Dep {
  name: string;
  v: string;
  sec: string;
}

export interface DepRepo {
  repo: string;
  deps: Dep[];
}

export interface DepChange {
  name: string;
  from: string | null;
  to: string | null;
  kind: "added" | "removed" | "bumped" | string;
}

export interface DepRepoChanges {
  repo: string;
  changes: DepChange[];
}

export interface DepsChanges {
  from: string;
  to: string;
  count: number;
  repos: DepRepoChanges[];
}

export interface XItem {
  id: string;
  author: string;
  kind: string;
  at: string;
  text: string;
  zh: string;
  quote?: { author: string; text: string; url: string; zh: string } | null;
}

export interface XAuthor {
  author: string;
  count: number;
  latest: string;
}

export interface XSearchResult {
  total: number;
  items: XItem[];
}

export interface CrossHit {
  repo: StarRepo;
  count: number;
  latest: string;
  authors: string[];
  sample: string;
}

export interface CrossCandidate {
  repo: string;
  count: number;
  latest: string;
  authors: string[];
  sample: string;
}

export interface StarXCross {
  stars: number;
  posts: number;
  hit_count: number;
  mention_count: number;
  hits: CrossHit[];
  candidates: CrossCandidate[];
}

export interface GraphStats {
  projects: number;
  techs: number;
  stars: number;
  edges: number;
}

export interface GraphStatsEnvelope {
  stats: GraphStats | null;
}

export interface TechProjects {
  tech: string;
  projects: { project: string; version: string; section: string }[];
}

export interface ProjectTechs {
  project: string;
  techs: { tech: string; version: string; section: string }[];
}

export interface TechAdoption {
  techs: TechProjects[];
  projects: ProjectTechs[];
}

export interface RepoRow {
  fullName: string;
  name: string;
  description: string;
  hasDescription: boolean;
  private: boolean;
  fork: boolean;
  archived: boolean;
  language: string;
  stars: number;
  pushedAt: string;
  defaultBranch: string;
  isTemp: boolean;
}

export interface CommitInfo {
  message: string;
  author?: { name?: string; date?: string } | null;
}

export interface CommitSummary {
  sha: string;
  commit: CommitInfo;
}

export interface ContentEntry {
  name: string;
  path: string;
  type?: string;
  kind?: string;
  size?: number;
}

export interface ReadFileResult {
  text: string;
  sha: string;
}

export interface CommitResult {
  content_sha: string;
  commit_sha: string;
  html_url: string;
}

export interface IssueLabel {
  name: string;
}

export interface IssueItem {
  number: number;
  title: string;
  state: string;
  user?: { login: string } | null;
  comments: number;
  labels: IssueLabel[];
  html_url: string;
  updated_at?: string;
  pull_request?: unknown;
}

export interface ReadmeResult {
  repo: string;
  name: string;
  text: string;
}

export type TerminalJob =
  | { kind: "ls"; repo: string; path: string; label: string }
  | { kind: "cat"; repo: string; path: string; label: string }
  | { kind: "readme"; repo: string; label: string };

export interface TerminalStep {
  kind: "done" | "network";
  log: string;
  status: string;
  clear: boolean;
  job?: TerminalJob;
}

export interface TerminalExecResult {
  log: string;
  status: string;
}

export interface MemFitInput {
  params_b: number;
  weight_bits: number;
  layers: number;
  kv_heads: number;
  head_dim: number;
  ctx: number;
  overhead_gb: number;
  available_gb: number;
}

export interface MemFit {
  weights_gb: number;
  kv_gb: number;
  total_gb: number;
  verdict: string;
}

export type UpdateStateName =
  | "idle"
  | "checking"
  | "upToDate"
  | "available"
  | "downloading"
  | "ready"
  | "failed";

export interface UpdateStatus {
  state: UpdateStateName;
  version: string | null;
  release_url: string | null;
  notes_summary: string | null;
  received: number;
  total: number | null;
  message: string;
  action_label: string;
  status_label: string;
  progress_label: string | null;
  installed: boolean;
}

export interface LocalPackage {
  path: string;
  id: string;
  name: string;
  version: string;
  build: number;
  valid: boolean;
  error: string | null;
}

export interface PackagesInfo {
  web: boolean;
  android: boolean;
  packagesDir: string | null;
  dirLabel: string | null;
  packages: LocalPackage[];
  footnote: string;
  openMessage: string;
  canImport: boolean;
  canRun: boolean;
}

export interface PackagesImportResult {
  message: string;
  packages: LocalPackage[];
}

export type Appearance = "light" | "dark" | "system";
