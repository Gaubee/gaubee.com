/**
 * tools-data.ts — 工具集应用的数据加载与纯前端查询
 *
 * 数据全部来自站点静态目录 `static/tools/` 下的公开投影（构建后路径为 `/tools/`）（由 scripts/build-tools-data.ts 生成）：
 *   index.json  工具清单（只含公开字段）
 *   stars.json  1814 个收藏（仓库名/描述/语言/星数/收藏日）
 *   deps.json   公开仓的依赖（已剔私有仓）
 *   x.json      X 动态（id/作者/时间/正文/译文）
 *
 * 隐私契约：这里不读也不该读 `~/.gaubee-skills`；所有查询都在浏览器里完成。
 */

export interface ToolMeta {
  id: string;
  name: string;
  summary: string;
  form: "webapp" | "self-hosted";
  version: string;
  updatedAt: string;
  dataNeeds: string[];
  repo?: string;
  dataFile?: string;
}

export interface ToolIndex {
  generatedAt: string;
  count: number;
  tools: ToolMeta[];
}

export interface StarRepo {
  name: string;
  url: string;
  desc: string;
  lang: string;
  stars: number;
  at: string;
  /** 收藏顺序（1 = 最早）。 */
  order: number;
  /** 最近推送日期（YYYY-MM-DD）。 */
  pushedAt: string;
  topics: string[];
  archived: boolean;
}

export interface DepRepo {
  repo: string;
  deps: Array<{ name: string; v: string; sec: string }>;
}

export interface DepChange {
  name: string;
  from: string | null;
  to: string | null;
  kind: "added" | "removed" | "bumped";
}

export interface DepsChanges {
  from: string;
  to: string;
  count: number;
  repos: Array<{ repo: string; changes: DepChange[] }>;
}

export interface TaxonomySection {
  section: string;
  repos: string[];
}

export interface SkillGraphNode {
  id: string;
  kind: "user" | "project" | "tech";
  label: string;
  meta?: Record<string, unknown>;
}

export interface SkillGraphEdge {
  from: string;
  rel: string;
  to: string;
  meta?: Record<string, unknown>;
}

export interface SkillGraph {
  stats: { projects: number; techs: number; stars: number; edges: number };
  nodes: SkillGraphNode[];
  edges: SkillGraphEdge[];
}

export interface XItem {
  id: string;
  author: string;
  kind: string;
  at: string;
  text: string;
  zh?: string;
  /** 引用帖的原帖（2026-11-25）：搜索与交叉工具也要能命中引用内容 */
  quote?: { author: string; text: string; url?: string; zh?: string };
}

import { base } from "$app/paths";

const cache = new Map<string, unknown>();

async function loadJson<T>(url: string): Promise<T | null> {
  if (cache.has(url)) return cache.get(url) as T;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const j = (await res.json()) as T;
    cache.set(url, j);
    return j;
  } catch {
    return null;
  }
}

export const loadIndex = (): Promise<ToolIndex | null> => loadJson<ToolIndex>(`${base}/tools/index.json`);
export const loadStars = (): Promise<{ count: number; repos: StarRepo[] } | null> =>
  loadJson(`${base}/tools/data/stars.json`);
export const loadDeps = (): Promise<{ count: number; repos: DepRepo[] } | null> =>
  loadJson(`${base}/tools/data/deps.json`);
export const loadX = (): Promise<{ count: number; items: XItem[] } | null> =>
  loadJson(`${base}/tools/data/x.json`);
export const loadTaxonomy = (): Promise<{ count: number; sections: TaxonomySection[] } | null> =>
  loadJson(`${base}/tools/data/taxonomy.json`);
export const loadDepsChanges = (): Promise<DepsChanges | null> =>
  loadJson(`${base}/tools/data/deps-changes.json`);
export const loadGraph = (): Promise<SkillGraph | null> => loadJson(`${base}/skill-graph/data.json`);

/** 收藏检索：多关键词 AND，仓库名权重最高 */
export function searchStars(repos: StarRepo[], query: string, opts: { lang?: string; archived?: boolean | null } = {}): StarRepo[] {
  const kws = query
    .toLowerCase()
    .split(/[\s,，、]+/)
    .filter(Boolean);
  let out = repos;
  if (kws.length) {
    out = repos.filter((r) => {
      const hay = `${r.name} ${r.desc} ${r.topics.join(" ")}`.toLowerCase();
      return kws.every((k) => hay.includes(k));
    });
  }
  if (opts.lang) out = out.filter((r) => r.lang.toLowerCase() === opts.lang!.toLowerCase());
  if (opts.archived === true) out = out.filter((r) => r.archived);
  if (opts.archived === false) out = out.filter((r) => !r.archived);
  return [...out].sort((a, b) => b.stars - a.stars);
}

/** 依赖溯源：某个包被哪些公开仓使用 */
export function findDep(repos: DepRepo[], pkg: string): DepRepo[] {
  const q = pkg.trim().toLowerCase();
  if (!q) return [];
  return repos
    .map((r) => ({ repo: r.repo, deps: r.deps.filter((d) => d.name.toLowerCase().includes(q)) }))
    .filter((r) => r.deps.length > 0);
}

/** 收藏时间线：按日聚合新增与累计 */
export function starTimeline(repos: StarRepo[], sinceDays = 90): Array<{ date: string; added: number; total: number }> {
  const byDay = new Map<string, number>();
  for (const r of repos) if (r.at) byDay.set(r.at, (byDay.get(r.at) ?? 0) + 1);
  const dates = [...byDay.keys()].sort();
  let cum = 0;
  const all = dates.map((d) => {
    cum += byDay.get(d)!;
    return { date: d, added: byDay.get(d)!, total: cum };
  });
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - sinceDays);
  const since = cutoff.toLocaleDateString("sv-SE");
  return all.filter((x) => x.date >= since);
}

/** X 动态检索（含引用帖原帖，2026-11-25） */
export function searchX(items: XItem[], query: string): XItem[] {
  const kws = query
    .toLowerCase()
    .split(/[\s,，、]+/)
    .filter(Boolean);
  const out = kws.length
    ? items.filter((it) => {
        const hay =
          `${it.text} ${it.zh ?? ""} ${it.author} ${it.quote?.author ?? ""} ${it.quote?.text ?? ""} ${it.quote?.zh ?? ""}`.toLowerCase();
        return kws.every((k) => hay.includes(k));
      })
    : items;
  return out;
}

// ---------- 主题漂移（stars-drift 升级） ----------

export interface TopicDrift {
  days: number;
  window: number;
  prev: number;
  topics: Array<{ topic: string; recent: number; prior: number; delta: number }>;
  languages: Array<{ lang: string; recent: number; prior: number }>;
}

/** 主题与语言的双窗口漂移：最近 days 天 vs 前一个 days 天 */
export function topicDrift(repos: StarRepo[], days = 30): TopicDrift {
  const cut = new Date();
  cut.setDate(cut.getDate() - days);
  const cut2 = new Date();
  cut2.setDate(cut2.getDate() - days * 2);
  const recent: StarRepo[] = [];
  const prior: StarRepo[] = [];
  for (const r of repos) {
    if (!r.at) continue;
    const t = Date.parse(r.at);
    if (t >= cut.getTime()) recent.push(r);
    else if (t >= cut2.getTime()) prior.push(r);
  }
  const count = (list: StarRepo[], key: (r: StarRepo) => string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const r of list) for (const k of key(r)) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  };
  const tc = count(recent, (r) => (r.topics ?? []).map((t) => t.toLowerCase()));
  const tp = count(prior, (r) => (r.topics ?? []).map((t) => t.toLowerCase()));
  const topics = [...new Set([...tc.keys(), ...tp.keys()])]
    .map((topic) => ({ topic, recent: tc.get(topic) ?? 0, prior: tp.get(topic) ?? 0 }))
    .map((x) => ({ ...x, delta: x.recent - x.prior }))
    .filter((x) => x.recent >= 2)
    .sort((a, b) => b.delta - a.delta || b.recent - a.recent)
    .slice(0, 20);
  const lc = count(recent, (r) => (r.lang ? [r.lang] : []));
  const lp = count(prior, (r) => (r.lang ? [r.lang] : []));
  const languages = [...new Set([...lc.keys(), ...lp.keys()])]
    .map((lang) => ({ lang, recent: lc.get(lang) ?? 0, prior: lp.get(lang) ?? 0 }))
    .filter((x) => x.recent > 0)
    .sort((a, b) => b.recent - a.recent)
    .slice(0, 8);
  return { days, window: recent.length, prev: prior.length, topics, languages };
}

// ---------- 收藏 × 动态交叉（star-x-cross） ----------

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
  hitCount: number;
  mentionCount: number;
  hits: CrossHit[];
  candidates: CrossCandidate[];
}

const RESERVED_OWNERS = new Set([
  "about", "apps", "assets", "collections", "contact", "dashboard", "enterprise", "explore",
  "features", "github", "join", "login", "marketplace", "new", "notifications", "orgs", "pricing",
  "readme", "search", "security", "settings", "site", "sponsors", "team", "teams", "topics",
  "trending", "users",
]);

function normalizeRepoName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\.git$/i, "")
    .replace(/[).,，。；;:：!?！？'"’”]+$/g, "");
}

/**
 * 收藏 × 动态交叉：X 正文提到过的收藏仓，以及提到但尚未收藏的 GitHub 仓库。
 * 裸写的 owner/repo 只在命中收藏时才计入（避免误报）；候选只认显式 github.com 链接。
 */
export function starXCross(repos: StarRepo[], items: XItem[], query = ""): StarXCross {
  const starMap = new Map(repos.map((r) => [r.name.toLowerCase(), r]));
  const known = new Set(starMap.keys());
  const mentions: Array<{ name: string; item: XItem }> = [];
  const candidates = new Map<string, { count: number; latest: string; authors: Set<string>; sample: string }>();

  for (const it of items) {
    // 引用帖的原帖也算正文（2026-11-25）：「有人试过吗」+ 原帖链接才是完整信号
    const text = `${it.text ?? ""}\n${it.quote?.text ?? ""}`;
    if (!text.trim()) continue;
    const seen = new Set<string>();
    for (const m of text.matchAll(/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/g)) {
      if (RESERVED_OWNERS.has(m[1]!.toLowerCase())) continue;
      const name = normalizeRepoName(`${m[1]}/${m[2]}`);
      if (seen.has(name)) continue;
      seen.add(name);
      if (known.has(name)) {
        mentions.push({ name, item: it });
      } else {
        const c = candidates.get(name) ?? { count: 0, latest: "", authors: new Set<string>(), sample: text };
        c.count += 1;
        if ((it.at ?? "") > c.latest) c.latest = it.at ?? "";
        if (it.author) c.authors.add(it.author);
        candidates.set(name, c);
      }
    }
    for (const m of text.matchAll(/(?:^|[^A-Za-z0-9_./-])([A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*)/g)) {
      const name = normalizeRepoName(m[1]!);
      if (!known.has(name) || seen.has(name)) continue;
      seen.add(name);
      mentions.push({ name, item: it });
    }
  }

  const byRepo = new Map<string, Array<{ name: string; item: XItem }>>();
  for (const m of mentions) {
    const list = byRepo.get(m.name) ?? [];
    list.push(m);
    byRepo.set(m.name, list);
  }
  const q = query.trim().toLowerCase();
  let hits: CrossHit[] = [...byRepo.entries()].map(([name, list]) => {
    const repo = starMap.get(name)!;
    return {
      repo,
      count: list.length,
      latest: list.map((x) => x.item.at ?? "").sort().at(-1) ?? "",
      authors: [...new Set(list.map((x) => x.item.author))],
      sample: `${list[0]!.item.zh ?? list[0]!.item.text}${
        list[0]!.item.quote ? ` ｜ 引用 @${list[0]!.item.quote.author}：${list[0]!.item.quote.zh ?? list[0]!.item.quote.text}` : ""
      }`,
    };
  });
  if (q) {
    hits = hits.filter((h) => {
      const hay = `${h.repo.name} ${h.repo.desc} ${h.repo.topics.join(" ")} ${h.authors.join(" ")} ${h.sample}`.toLowerCase();
      return hay.includes(q);
    });
  }
  hits.sort((a, b) => b.count - a.count || b.latest.localeCompare(a.latest));

  let candidateList: CrossCandidate[] = [...candidates.entries()].map(([name, c]) => ({
    repo: name,
    count: c.count,
    latest: c.latest,
    authors: [...c.authors],
    sample: c.sample,
  }));
  if (q) candidateList = candidateList.filter((c) => `${c.repo} ${c.sample} ${c.authors.join(" ")}`.toLowerCase().includes(q));
  candidateList.sort((a, b) => b.count - a.count || b.latest.localeCompare(a.latest));

  return {
    stars: repos.length,
    posts: items.length,
    hitCount: hits.length,
    mentionCount: hits.reduce((n, h) => n + h.count, 0),
    hits: hits.slice(0, 30),
    candidates: candidateList.slice(0, 20),
  };
}

// ---------- 迷你应用查询（2026-12-01） ----------

/** 收藏序号 / 仓库名反查（star-at）。 */
export function starAtLookup(
  repos: StarRepo[],
  query: string,
): { byOrder: boolean; order?: number; repo?: StarRepo; hits: StarRepo[] } {
  const q = query.trim();
  if (!q) return { byOrder: false, hits: [] };
  if (/^#?\d+$/.test(q)) {
    const order = Number(q.replace("#", ""));
    const repo = repos.find((r) => r.order === order);
    return { byOrder: true, order, repo, hits: repo ? [repo] : [] };
  }
  const hits = repos
    .filter((r) => r.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.stars - a.stars)
    .slice(0, 20);
  return { byOrder: false, hits };
}

/** 收藏保鲜：archived 与超过 N 年未推送的仓库（stale-check）。 */
export function staleRepos(repos: StarRepo[], years = 5): { archived: StarRepo[]; stale: StarRepo[] } {
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - years);
  const cutoffStr = cutoff.toISOString().slice(0, 10);
  const archived = repos.filter((r) => r.archived).sort((a, b) => a.name.localeCompare(b.name));
  const stale = repos
    .filter((r) => !r.archived && r.pushedAt && r.pushedAt < cutoffStr)
    .sort((a, b) => a.pushedAt.localeCompare(b.pushedAt));
  return { archived, stale };
}

/** 按策展分类浏览收藏（star-browse）。 */
export function browseTaxonomy(
  sections: TaxonomySection[],
  stars: StarRepo[],
  query: string,
  section?: string,
): Array<{ section: string; repos: StarRepo[] }> {
  const byName = new Map(stars.map((r) => [r.name, r]));
  const q = query.trim().toLowerCase();
  return sections
    .filter((s) => !section || s.section === section)
    .map((s) => ({
      section: s.section,
      repos: s.repos
        .map((name) => byName.get(name))
        .filter((r): r is StarRepo => Boolean(r))
        .filter((r) =>
          q ? `${r.name} ${r.desc} ${r.topics.join(" ")}`.toLowerCase().includes(q) : true,
        ),
    }))
    .filter((s) => s.repos.length > 0);
}

/** X 作者榜（x-top-authors）。 */
export function topXAuthors(items: XItem[], limit = 30): Array<{ author: string; count: number; latest: string }> {
  const by = new Map<string, { count: number; latest: string }>();
  for (const it of items) {
    if (!it.author) continue;
    const cur = by.get(it.author) ?? { count: 0, latest: "" };
    cur.count++;
    if (it.at > cur.latest) cur.latest = it.at;
    by.set(it.author, cur);
  }
  return [...by.entries()]
    .map(([author, v]) => ({ author, ...v }))
    .sort((a, b) => b.count - a.count || b.latest.localeCompare(a.latest))
    .slice(0, limit);
}

/** 技术采用反查（tech-adoption）：技术 → 项目 / 项目 → 技术。 */
export function techAdoption(
  graph: SkillGraph,
  query: string,
): {
  techs: Array<{ tech: string; projects: Array<{ project: string; version: string; section: string }> }>;
  projects: Array<{ project: string; techs: Array<{ tech: string; version: string; section: string }> }>;
} {
  const q = query.trim().toLowerCase();
  if (!q) return { techs: [], projects: [] };
  const techNodes = graph.nodes.filter((n) => n.kind === "tech");
  const projectNodes = graph.nodes.filter((n) => n.kind === "project");
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const uses = graph.edges.filter((e) => e.rel === "uses" && e.from.startsWith("project:") && e.to.startsWith("tech:"));

  const matchedTechs = techNodes
    .filter((n) => n.label.toLowerCase().includes(q) || n.id.toLowerCase().includes(q))
    .slice(0, 12);
  const techs = matchedTechs.map((tech) => ({
    tech: tech.label,
    projects: uses
      .filter((e) => e.to === tech.id)
      .map((e) => ({
        project: byId.get(e.from)?.label ?? e.from.replace(/^project:/, ""),
        version: String(e.meta?.version ?? ""),
        section: String(e.meta?.section ?? ""),
      }))
      .slice(0, 30),
  }));

  const matchedProjects = projectNodes.filter((n) => n.label.toLowerCase().includes(q)).slice(0, 12);
  const projects = matchedProjects.map((project) => ({
    project: project.label,
    techs: uses
      .filter((e) => e.from === project.id)
      .map((e) => ({
        tech: byId.get(e.to)?.label ?? e.to.replace(/^tech:/, ""),
        version: String(e.meta?.version ?? ""),
        section: String(e.meta?.section ?? ""),
      }))
      .slice(0, 60),
  }));

  return { techs, projects };
}

/** 星标周流向（star-flow-weekly）：最近 N 天按策展分类聚合。 */
export function weeklyStarFlow(
  repos: StarRepo[],
  sections: TaxonomySection[],
  days = 7,
): { total: number; rows: Array<{ section: string; count: number }> } {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffStr = cutoff.toISOString().slice(0, 10);
  const repoSection = new Map<string, string>();
  for (const s of sections) for (const name of s.repos) repoSection.set(name, s.section);
  const counts = new Map<string, number>();
  let total = 0;
  for (const r of repos) {
    if (!r.at || r.at < cutoffStr) continue;
    total++;
    const section = repoSection.get(r.name) ?? "未分类";
    counts.set(section, (counts.get(section) ?? 0) + 1);
  }
  return {
    total,
    rows: [...counts.entries()]
      .map(([section, count]) => ({ section, count }))
      .sort((a, b) => b.count - a.count),
  };
}
