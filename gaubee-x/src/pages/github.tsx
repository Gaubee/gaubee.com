// GitHub 统一工作区：仓库列表 / 概览（描述、元数据、最近提交）/ 文件 / Issues / 单文件编辑。
// 仓库槽 selectedRepo 与终端共享；数据全部经 GithubApi。
import { signal, Text, token, View } from "nsh";

import { api } from "../api";
import type { CommitSummary, ContentEntry, IssueItem, RepoRow, ReadFileResult } from "../api/types";
import {
  ErrorBar,
  Muted,
  PageColumn,
  PageTitle,
  Panel,
  SectionHead,
  StatusLine,
  fmtStars,
  MONO,
} from "../components/common";
import { selectedRepo } from "../state/app";
import { session } from "../state/session";
import {
  Badge,
  Button,
  Card,
  Chip,
  Input,
  Textarea,
  Tabs,
  corners,
  R,
  panel,
  selected,
  toneInk,
} from "../ui/solid-glass";

type GithubTab = "repos" | "files" | "issues" | "edit";

export const githubTab = signal<GithubTab>("repos");
const reposStatus = signal<"idle" | "loading" | "loaded" | "error">("idle");
const reposError = signal("");
const reposData = signal<RepoRow[]>([]);
const repoQuery = signal("");
const repoFilter = signal<"all" | "private" | "fork" | "archived">("all");
const tempOpen = signal(false);
const showList = signal(true);

const commitsStatus = signal<"idle" | "loading" | "loaded" | "error">("idle");
const commitsError = signal("");
const commitsData = signal<CommitSummary[]>([]);

const pathState = signal("");
const entriesStatus = signal<"idle" | "loading" | "loaded" | "error">("idle");
const entriesError = signal("");
const entriesData = signal<ContentEntry[]>([]);

const fileStatus = signal<"idle" | "loading" | "loaded" | "error">("idle");
const fileError = signal("");
const fileData = signal<ReadFileResult | null>(null);
const filePath = signal("");

const issuesStatus = signal<"idle" | "loading" | "loaded" | "error">("idle");
const issuesError = signal("");
const issuesData = signal<IssueItem[]>([]);
const issueState = signal<"open" | "closed">("open");

// 编辑状态
const editPath = signal("README.md");
const editContent = signal("");
const editMessage = signal("更新 README.md");
const editSha = signal("");
const editLoadedPath = signal("");
const editLoadedRepo = signal("");
const editStatus = signal("输入文件路径后点「读取文件」");
const editBusy = signal(false);
const editSubmitting = signal(false);
const editCommitUrl = signal("");
const editNewMode = signal(false);
const pickerOpen = signal(false);
const pickerDir = signal("");
const pickerRepo = signal("");
const pickerEntries = signal<ContentEntry[]>([]);
const pickerLoaded = signal(false);
const pickerBusy = signal(false);
const pickerError = signal(false);
const pickerStatus = signal("点「浏览文件」从已选仓库根目录选择");

let lastSelected = "";

function normalizePath(raw: string): string {
  return raw.trim().replace(/^\/+|\/+$/g, "");
}

async function ensureRepos(): Promise<void> {
  if (reposStatus() === "loaded" || reposStatus() === "loading") return;
  if (!session().has_github_token) {
    reposStatus.set("error");
    reposError.set("请先登录 GitHub");
    return;
  }
  reposStatus.set("loading");
  reposError.set("");
  try {
    reposData.set(await api.github.listRepos());
    reposStatus.set("loaded");
  } catch (error) {
    reposError.set(error instanceof Error ? error.message : String(error));
    reposStatus.set("error");
  }
}

async function loadCommits(repo: string): Promise<void> {
  commitsStatus.set("loading");
  commitsError.set("");
  commitsData.set([]);
  try {
    commitsData.set(await api.github.listCommits(repo));
    commitsStatus.set("loaded");
  } catch (error) {
    commitsError.set(error instanceof Error ? error.message : String(error));
    commitsStatus.set("error");
  }
}

export function selectRepo(repo: string): void {
  selectedRepo.set(repo);
  githubTab.set("repos");
  showList.set(false);
  resetRepoData();
  lastSelected = repo;
  if (repo) void loadCommits(repo);
}

function resetRepoData(): void {
  pathState.set("");
  entriesStatus.set("idle");
  entriesData.set([]);
  entriesError.set("");
  fileStatus.set("idle");
  fileData.set(null);
  fileError.set("");
  filePath.set("");
  issuesStatus.set("idle");
  issuesData.set([]);
  issuesError.set("");
  commitsStatus.set("idle");
  commitsData.set([]);
  commitsError.set("");
  pickerOpen.set(false);
  pickerEntries.set([]);
  pickerLoaded.set(false);
}

/** 终端 use 可能改 selectedRepo，这里统一在切换时清派生状态。 */
function syncSelected(): void {
  const current = selectedRepo();
  if (current === lastSelected) return;
  lastSelected = current;
  showList.set(true);
  resetRepoData();
  if (current) void loadCommits(current);
}

async function loadEntries(path = pathState()): Promise<void> {
  const repo = selectedRepo();
  if (!repo) return;
  entriesStatus.set("loading");
  entriesError.set("");
  try {
    entriesData.set(await api.github.listContents(repo, path));
    entriesStatus.set("loaded");
  } catch (error) {
    entriesError.set(error instanceof Error ? error.message : String(error));
    entriesStatus.set("error");
  }
}

async function openFile(path: string): Promise<void> {
  const repo = selectedRepo();
  if (!repo) return;
  filePath.set(path);
  fileStatus.set("loading");
  fileError.set("");
  fileData.set(null);
  try {
    fileData.set(await api.github.readFile(repo, path));
    fileStatus.set("loaded");
  } catch (error) {
    fileError.set(error instanceof Error ? error.message : String(error));
    fileStatus.set("error");
  }
}

async function loadIssues(state = issueState()): Promise<void> {
  const repo = selectedRepo();
  if (!repo) return;
  issuesStatus.set("loading");
  issuesError.set("");
  try {
    issuesData.set(await api.github.listIssues(repo, state));
    issuesStatus.set("loaded");
  } catch (error) {
    issuesError.set(error instanceof Error ? error.message : String(error));
    issuesStatus.set("error");
  }
}

async function loadRepoReadme(): Promise<void> {
  const repo = selectedRepo();
  if (!repo) return;
  pathState.set("");
  await loadEntries("");
}

// ---------------- 编辑 ----------------

function startNewMode(): void {
  if (editBusy() || editSubmitting()) return;
  const repo = selectedRepo();
  if (!repo) {
    editStatus.set("先在「仓库」里选一个仓库");
    return;
  }
  const path = normalizePath(editPath());
  if (!path) {
    editStatus.set("请输入文件路径");
    return;
  }
  editContent.set("");
  editSha.set("");
  editCommitUrl.set("");
  editLoadedPath.set(path);
  editLoadedRepo.set(repo);
  editMessage.set(`新建 ${path}`);
  editNewMode.set(true);
  editStatus.set("新建模式：输入内容后点提交（文件已存在会失败）");
}

async function editRead(): Promise<void> {
  if (editBusy() || editSubmitting()) return;
  const repo = selectedRepo();
  if (!repo) {
    editStatus.set("先在「仓库」里选一个仓库");
    return;
  }
  const path = normalizePath(editPath());
  if (!path) {
    editStatus.set("请输入文件路径");
    return;
  }
  editBusy.set(true);
  editStatus.set(`正在读取 ${path}…`);
  try {
    const result = await api.github.readFile(repo, path);
    editContent.set(result.text);
    editSha.set(result.sha);
    editLoadedPath.set(path);
    editLoadedRepo.set(repo);
    editNewMode.set(false);
    if (!editMessage() || editMessage().startsWith("更新 ") || editMessage().startsWith("新建 ")) {
      editMessage.set(`更新 ${path}`);
    }
    editCommitUrl.set("");
    editStatus.set(`已读取 ${path}（${Array.from(result.text).length} 字）`);
  } catch (error) {
    editStatus.set(`读取失败：${error instanceof Error ? error.message : String(error)}`);
  } finally {
    editBusy.set(false);
  }
}

async function editSubmit(): Promise<void> {
  if (editBusy() || editSubmitting()) return;
  const repo = selectedRepo();
  if (!repo) {
    editStatus.set("先在「仓库」里选一个仓库");
    return;
  }
  const path = normalizePath(editPath());
  if (!path) {
    editStatus.set("请输入文件路径");
    return;
  }
  const isNew = editNewMode();
  if (editLoadedRepo() !== repo || editLoadedPath() !== path) {
    editStatus.set(
      isNew
        ? "仓库或路径已改变，请重新读取或重新新建后再提交"
        : "当前仓库已切换，请重新读取后再提交",
    );
    return;
  }
  if (!isNew && (editSha() === "" || editLoadedPath() !== path)) {
    editStatus.set("请先读取该文件（提交需要文件当前的 sha）");
    return;
  }
  const body = editContent();
  if (!body) {
    editStatus.set("文件内容为空，不能提交");
    return;
  }
  const message = editMessage().trim();
  if (!message) {
    editStatus.set("请填写提交说明");
    return;
  }
  editSubmitting.set(true);
  editCommitUrl.set("");
  editStatus.set(`正在提交 ${path}…`);
  try {
    const result = await api.github.commitFile(repo, path, body, message, isNew ? "" : editSha());
    if (result.content_sha) editSha.set(result.content_sha);
    editCommitUrl.set(result.html_url);
    const wasNew = editNewMode();
    editNewMode.set(false);
    const short = result.commit_sha.slice(0, 7);
    editStatus.set(wasNew ? `已新建 ${path}（提交 ${short}）` : `已提交 ${short}`);
  } catch (error) {
    editStatus.set(`提交失败：${error instanceof Error ? error.message : String(error)}`);
  } finally {
    editSubmitting.set(false);
  }
}

async function loadPickerDir(dir: string): Promise<void> {
  if (pickerBusy()) return;
  const repo = selectedRepo();
  if (!repo) {
    pickerLoaded.set(false);
    pickerStatus.set("先在「仓库」里选一个仓库");
    return;
  }
  pickerBusy.set(true);
  pickerError.set(false);
  pickerLoaded.set(false);
  pickerEntries.set([]);
  pickerStatus.set(dir ? `正在加载 ${dir}…` : "正在加载仓库根目录…");
  try {
    const entries = await api.github.listContents(repo, dir);
    pickerEntries.set(entries);
    pickerDir.set(dir);
    pickerRepo.set(repo);
    pickerLoaded.set(true);
    pickerStatus.set(
      entries.length === 0
        ? `${repo}${dir ? `/${dir}` : "（根目录）"} 是空目录`
        : `${entries.length} 项`,
    );
  } catch (error) {
    pickerEntries.set([]);
    pickerLoaded.set(false);
    pickerError.set(true);
    pickerStatus.set(`加载目录失败：${error instanceof Error ? error.message : String(error)}`);
  } finally {
    pickerBusy.set(false);
  }
}

function togglePicker(): void {
  if (pickerOpen()) {
    pickerOpen.set(false);
    return;
  }
  pickerOpen.set(true);
  void loadPickerDir("");
}

function pickFile(path: string): void {
  editPath.set(path);
  pickerOpen.set(false);
  void editRead();
}

function parentPath(path: string): string {
  const parts = path.split("/");
  parts.pop();
  return parts.join("/");
}

// ---------------- 视图 ----------------

function RepoRowView(props: { repo: RepoRow; selected: boolean }) {
  return (
    <View
      testID={`repo-${props.repo.fullName}`}
      role="button"
      accessibilityLabel={props.repo.fullName}
      onPress={() => selectRepo(props.repo.fullName)}
      hoverStyle={{ backgroundColor: token("muted") }}
      style={{
        flexDirection: "column",
        gap: 2,
        paddingVertical: 8,
        paddingHorizontal: 6,
        borderBottomWidth: 1,
        borderBottomColor: token("border"),
        ...(props.selected ? selected() : {}),
      }}
    >
      <Text
        style={{ fontSize: 12, fontWeight: "600", color: token("foreground"), fontFamily: MONO }}
      >
        {props.repo.fullName}
      </Text>
      <If when={props.repo.hasDescription}>
        <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
          {props.repo.description}
        </Text>
      </If>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
        <Text
          style={{ fontSize: 10, color: token("muted-foreground") }}
        >{`${props.repo.language} · ★${fmtStars(props.repo.stars)} · ${props.repo.pushedAt}`}</Text>
        <If when={props.repo.private}>
          <Badge tone="secondary" size="sm" label="私有" />
        </If>
        <If when={props.repo.archived}>
          <Badge tone="secondary" size="sm" label="已归档" />
        </If>
      </View>
    </View>
  );
}

function RepoList(props: { compact?: boolean }) {
  const filtered = () => {
    const q = repoQuery().trim().toLowerCase();
    const f = repoFilter();
    return reposData().filter((repo) => {
      if (f === "private" && !repo.private) return false;
      if (f === "fork" && !repo.fork) return false;
      if (f === "archived" && !repo.archived) return false;
      if (!q) return true;
      return repo.fullName.toLowerCase().includes(q) || repo.description.toLowerCase().includes(q);
    });
  };
  const visible = () => {
    const q = repoQuery().trim();
    const f = repoFilter();
    const list = filtered();
    if (!q && f === "all") return list.filter((r) => !r.isTemp).slice(0, 30);
    return list.slice(0, 30);
  };
  const temp = () => {
    if (repoQuery().trim() || repoFilter() !== "all") return [];
    return reposData().filter((r) => r.isTemp);
  };
  const counts = () => {
    const all = reposData();
    return {
      all: all.length,
      private: all.filter((r) => r.private).length,
      fork: all.filter((r) => r.fork).length,
      archived: all.filter((r) => r.archived).length,
      temp: all.filter((r) => r.isTemp).length,
    };
  };
  const filters: { id: "all" | "private" | "fork" | "archived"; label: string; testID: string }[] =
    [
      { id: "all", label: "全部", testID: "github-filter-all" },
      { id: "private", label: "私有", testID: "github-filter-private" },
      { id: "fork", label: "Fork", testID: "github-filter-fork" },
      { id: "archived", label: "已归档", testID: "github-filter-archived" },
    ];
  return (
    <View style={{ flexDirection: "column", gap: 8 }}>
      <Input
        testID="github-repo-search"
        value={repoQuery()}
        onChange={(value: string) => repoQuery.set(value)}
        placeholder="搜索仓库"
        icon="search"
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <Each of={filters} key={(f) => f.id}>
          {(f) => (
            <View
              testID={f().testID}
              role="button"
              accessibilityLabel={f().label}
              onPress={() => repoFilter.set(f().id)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 4,
                ...corners(R.pill),
                backgroundColor: repoFilter() === f().id ? token("primary") : token("muted"),
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "500",
                  color:
                    repoFilter() === f().id
                      ? token("primary-foreground")
                      : token("muted-foreground"),
                }}
              >
                {`${f().label} ${counts()[f().id]}`}
              </Text>
            </View>
          )}
        </Each>
      </View>
      <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
        {reposData().length > visible().length
          ? `显示最近 ${visible().length} 个 · 共 ${reposData().length} · 按最近更新`
          : `共 ${reposData().length} 个仓库 · 按最近更新`}
      </Text>
      <If when={reposStatus() === "loaded"}>
        <Text
          style={{ fontSize: 10.5, color: token("muted-foreground") }}
        >{`已加载 ${reposData().length} 个仓库`}</Text>
      </If>
      <If when={reposStatus() === "loaded"}>
        <Each of={visible()} key={(repo) => repo.fullName}>
          {(repo) => (
            <View
              role="button"
              accessibilityLabel={repo().fullName}
              onPress={() => selectRepo(repo().fullName)}
              style={{
                flexDirection: "column",
                gap: 2,
                paddingVertical: 8,
                paddingHorizontal: 6,
                borderBottomWidth: 1,
                borderBottomColor: token("border"),
                ...(selectedRepo() === repo().fullName ? selected() : {}),
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "600",
                  color: token("foreground"),
                  fontFamily: MONO,
                }}
              >
                {repo().fullName}
              </Text>
              <If when={repo().hasDescription}>
                <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
                  {repo().description}
                </Text>
              </If>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}
              >
                <Text
                  style={{ fontSize: 10, color: token("muted-foreground") }}
                >{`${repo().language} · ★${fmtStars(repo().stars)} · ${repo().pushedAt}`}</Text>
                <If when={repo().private}>
                  <Badge tone="secondary" size="sm" label="私有" />
                </If>
                <If when={repo().archived}>
                  <Badge tone="secondary" size="sm" label="已归档" />
                </If>
              </View>
            </View>
          )}
        </Each>
        <If when={temp().length > 0}>
          <View style={{ flexDirection: "column", gap: 2 }}>
            <View
              role="button"
              accessibilityLabel={`临时仓库 · ${temp().length} 个`}
              onPress={() => tempOpen.update((v) => !v)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingVertical: 8,
                borderTopWidth: 1,
                borderTopColor: token("border"),
              }}
            >
              <Text
                style={{ fontSize: 11.5, fontWeight: "500", color: token("muted-foreground") }}
              >{`临时仓库 · ${temp().length} 个`}</Text>
            </View>
            <If when={tempOpen()}>
              <Each of={temp()} key={(repo) => repo.fullName}>
                {(repo) => (
                  <View
                    role="button"
                    accessibilityLabel={repo().fullName}
                    onPress={() => selectRepo(repo().fullName)}
                    style={{
                      flexDirection: "column",
                      gap: 2,
                      paddingVertical: 8,
                      paddingHorizontal: 6,
                      borderBottomWidth: 1,
                      borderBottomColor: token("border"),
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        color: token("foreground"),
                        fontFamily: MONO,
                      }}
                    >
                      {repo().fullName}
                    </Text>
                    <Text
                      style={{ fontSize: 10, color: token("muted-foreground") }}
                    >{`${repo().language} · ★${fmtStars(repo().stars)} · ${repo().pushedAt}`}</Text>
                  </View>
                )}
              </Each>
            </If>
          </View>
        </If>
        <If when={reposData().length === 0}>
          <Muted>还没有仓库 · 这个 GitHub 账号下没有可读取的仓库。</Muted>
        </If>
        <If when={reposData().length > 0 && visible().length === 0 && temp().length === 0}>
          <Muted>没有匹配的仓库 · 换一个关键词，或切换到「全部」。</Muted>
        </If>
      </If>
      <If when={reposStatus() === "idle"}>
        <View
          style={{ flexDirection: "column", alignItems: "center", gap: 8, paddingVertical: 16 }}
        >
          <Muted>点「加载仓库」拉取你的 GitHub 仓库</Muted>
          <Button label="加载仓库" variant="primary" onPress={() => void ensureRepos()} />
        </View>
      </If>
      <If when={reposStatus() === "loading"}>
        <Muted>加载仓库中…</Muted>
      </If>
      <If when={reposStatus() === "error"}>
        <ErrorBar
          message={reposError()}
          onRetry={() => {
            reposStatus.set("idle");
            void ensureRepos();
          }}
        />
      </If>
    </View>
  );
}

function WelcomeCard() {
  return (
    <View style={{ flexDirection: "column", gap: 8 }}>
      <Text
        style={{
          fontSize: 10,
          fontWeight: "700",
          letterSpacing: 0.5,
          color: token("muted-foreground"),
        }}
      >
        工作区
      </Text>
      <Text style={{ fontSize: 20, fontWeight: "700", color: token("foreground") }}>
        从左侧选择一个仓库
      </Text>
      <Muted>选中后，这个仓库会保持在四个标签之间。</Muted>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 4 }}>
        <Card style={{ padding: 12, minWidth: 200, flex: 1 }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}>概览</Text>
          <Muted>描述 · 语言 · 最近提交</Muted>
        </Card>
        <Card style={{ padding: 12, minWidth: 200, flex: 1 }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}>文件</Text>
          <Muted>目录 · 源码 · 编辑入口</Muted>
        </Card>
        <Card style={{ padding: 12, minWidth: 200, flex: 1 }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}>
            Issues
          </Text>
          <Muted>打开 / 已关闭 · PR</Muted>
        </Card>
        <Card style={{ padding: 12, minWidth: 200, flex: 1 }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: token("foreground") }}>编辑</Text>
          <Muted>读取 sha · 提交单文件</Muted>
        </Card>
      </View>
    </View>
  );
}

function RepoOverview() {
  const repo = () => reposData().find((r) => r.fullName === selectedRepo()) ?? null;
  return (
    <If when={repo() !== null} else={<WelcomeCard />}>
      <RepoDetail />
    </If>
  );
}

function RepoDetail() {
  const repo = () => reposData().find((r) => r.fullName === selectedRepo()) ?? null;
  const r = () =>
    repo() ??
    ({
      fullName: selectedRepo(),
      language: "",
      stars: 0,
      pushedAt: "",
      private: false,
      archived: false,
      description: "",
      hasDescription: false,
      name: "",
      fork: false,
      defaultBranch: "main",
      isTemp: false,
    } as RepoRow);
  return (
    <View style={{ flexDirection: "column", gap: 12 }}>
      <Card style={{ padding: 16, gap: 8 }}>
        <Text
          style={{ fontSize: 20, fontWeight: "700", color: token("foreground"), fontFamily: MONO }}
        >
          {r().fullName}
        </Text>
        <If when={r().hasDescription} else={<Muted>暂无仓库描述</Muted>}>
          <Muted>{r().description}</Muted>
        </If>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
            {`${r().language} · ★${fmtStars(r().stars)} · 更新于 ${r().pushedAt} · ${r().private ? "私有" : "公开"}`}
          </Text>
          <If when={r().archived}>
            <Badge tone="secondary" size="sm" label="已归档" />
          </If>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button
            testID="github-repo-files"
            label="浏览文件"
            variant="primary"
            size="sm"
            onPress={() => {
              githubTab.set("files");
              if (entriesStatus() !== "loaded" && entriesStatus() !== "loading")
                void loadEntries("");
            }}
          />
          <Button
            testID="github-repo-issues"
            label="Issues"
            size="sm"
            onPress={() => {
              githubTab.set("issues");
              if (issuesStatus() === "idle") void loadIssues(issueState());
            }}
          />
          <Button
            testID="github-repo-edit"
            label="编辑"
            size="sm"
            onPress={() => githubTab.set("edit")}
          />
          <Button
            testID="github-repo-open"
            label="在 GitHub 打开"
            icon="external-link"
            size="sm"
            onPress={() => void api.platform.openUrl(`https://github.com/${r().fullName}`)}
          />
        </View>
      </Card>
      <View style={{ flexDirection: "column", gap: 6 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: "700", color: token("foreground") }}>
            最近提交
          </Text>
          <If when={commitsStatus() === "loaded"}>
            <Text
              style={{ fontSize: 10.5, color: token("muted-foreground") }}
            >{`已加载 ${commitsData().length} 条提交`}</Text>
          </If>
        </View>
        <If when={commitsStatus() === "loading"}>
          <Muted>加载提交…</Muted>
        </If>
        <If when={commitsStatus() === "error"}>
          <ErrorBar message={commitsError()} onRetry={() => void loadCommits(r().fullName)} />
        </If>
        <If when={commitsStatus() === "idle"}>
          <View style={{ flexDirection: "row" }}>
            <Button
              testID="github-commits-load"
              label="加载提交"
              size="sm"
              onPress={() => void loadCommits(r().fullName)}
            />
          </View>
        </If>
        <Each of={commitsData().slice(0, 8)} key={(c) => c.sha}>
          {(c) => (
            <View
              style={{
                flexDirection: "column",
                gap: 1,
                paddingVertical: 6,
                borderBottomWidth: 1,
                borderBottomColor: token("border"),
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "500", color: token("foreground") }}>
                {c().commit.message.split("\n")[0] ?? ""}
              </Text>
              <Text style={{ fontSize: 10, color: token("muted-foreground"), fontFamily: MONO }}>
                {`${c().sha.slice(0, 7)} · ${c().commit.author?.name ?? ""} · ${(c().commit.author?.date ?? "").slice(0, 10)}`}
              </Text>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

function FilesSection() {
  if (selectedRepo() && entriesStatus() === "idle" && fileData() === null) {
    void loadEntries(pathState());
  }
  const entryIsDir = (entry: ContentEntry) =>
    entry.kind === "dir" || entry.type === "dir" || entry.type === "tree";
  return (
    <View style={{ flexDirection: "column", gap: 10 }}>
      <If when={fileData() !== null}>
        <View style={{ flexDirection: "column", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Text
              style={{
                fontSize: 11,
                fontWeight: "600",
                color: token("foreground"),
                fontFamily: MONO,
              }}
            >{`${selectedRepo()}/${filePath()}`}</Text>
            <Button
              testID="github-file-back"
              label="返回目录"
              size="sm"
              onPress={() => {
                fileData.set(null);
                if (entriesStatus() !== "loaded") void loadEntries(pathState());
              }}
            />
            <Button
              testID="github-file-edit"
              label="编辑"
              size="sm"
              onPress={() => {
                editPath.set(filePath());
                githubTab.set("edit");
              }}
            />
            <Button
              testID="github-file-open"
              label="在 GitHub 打开"
              size="sm"
              onPress={() =>
                void api.platform.openUrl(
                  `https://github.com/${selectedRepo()}/blob/main/${filePath()}`,
                )
              }
            />
          </View>
          <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
            {`已读取 ${filePath()}（${Array.from(fileData()?.text ?? "").length} 字）`}
          </Text>
          <Card style={{ padding: 10 }}>
            <Text
              style={{ fontSize: 11, lineHeight: 16, color: token("foreground"), fontFamily: MONO }}
            >
              {Array.from(fileData()!.text).slice(0, 4000).join("")}
            </Text>
          </Card>
        </View>
      </If>
      <If when={fileData() === null}>
        <View style={{ flexDirection: "column", gap: 8 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color: token("foreground"),
                  fontFamily: MONO,
                }}
              >{`${selectedRepo()}/`}</Text>
              <Text style={{ fontSize: 11, color: token("muted-foreground") }}>
                {pathState() || "根目录"}
              </Text>
            </View>
            <Button
              testID="github-files-refresh"
              label="刷新"
              size="sm"
              icon="refresh-cw"
              onPress={() => void loadEntries(pathState())}
            />
          </View>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: token("foreground") }}>
              仓库文件
            </Text>
            <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
              {entriesStatus() === "loaded"
                ? `${entriesData().length} 项`
                : entriesStatus() === "loading"
                  ? "加载目录…"
                  : ""}
            </Text>
          </View>
          <If when={entriesStatus() === "error"}>
            <ErrorBar message={entriesError()} onRetry={() => void loadEntries(pathState())} />
          </If>
          <If when={entriesStatus() === "idle"}>
            <View style={{ flexDirection: "row" }}>
              <Button
                testID="github-files-load"
                label="加载目录"
                size="sm"
                onPress={() => void loadEntries(pathState())}
              />
            </View>
          </If>
          <Each of={entriesData()} key={(entry) => entry.path}>
            {(entry) => (
              <View
                role="button"
                testID={`github-entry-${entry().name}`}
                accessibilityLabel={entry().name}
                onPress={() => {
                  if (entryIsDir(entry())) {
                    pathState.set(entry().path);
                    void loadEntries(entry().path);
                  } else {
                    void openFile(entry().path);
                  }
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingVertical: 8,
                  borderBottomWidth: 1,
                  borderBottomColor: token("border"),
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    color: token("foreground"),
                    fontFamily: MONO,
                    flex: 1,
                  }}
                >
                  {entry().name}
                </Text>
                <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
                  {entryIsDir(entry()) ? "目录" : `${entry().size ?? 0} 字节`}
                </Text>
              </View>
            )}
          </Each>
          <If when={entriesStatus() === "loaded" && entriesData().length === 0}>
            <Muted>空目录 · 这个目录里没有文件。</Muted>
          </If>
          <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
            读取自所选仓库 · 只读；编辑请切到「编辑」。
          </Text>
        </View>
      </If>
    </View>
  );
}

function IssuesSection() {
  if (selectedRepo() && issuesStatus() === "idle") {
    void loadIssues(issueState());
  }
  return (
    <View style={{ flexDirection: "column", gap: 10 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: token("foreground") }}>
            Issues 与 PR
          </Text>
          <Text
            style={{ fontSize: 10.5, color: token("muted-foreground") }}
          >{`${issuesData().length} 条`}</Text>
        </View>
        <Button
          label={issueState() === "open" ? "已关闭" : "打开"}
          size="sm"
          onPress={() => {
            const next = issueState() === "open" ? "closed" : "open";
            issueState.set(next);
            void loadIssues(next);
          }}
        />
      </View>
      <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
        {issuesStatus() === "loaded"
          ? `已加载 ${issuesData().length} 条`
          : issuesStatus() === "loading"
            ? "加载 Issues…"
            : issuesStatus() === "error"
              ? issuesError()
              : "点「加载 Issues / PR」拉取列表"}
      </Text>
      <If when={issuesStatus() === "idle"}>
        <View style={{ flexDirection: "row" }}>
          <Button
            testID="github-issues-load"
            label="加载 Issues / PR"
            size="sm"
            onPress={() => void loadIssues(issueState())}
          />
        </View>
      </If>
      <If when={issuesStatus() === "error"}>
        <ErrorBar message={issuesError()} onRetry={() => void loadIssues(issueState())} />
      </If>
      <Each of={issuesData()} key={(item) => String(item.number)}>
        {(item) => (
          <View
            role="button"
            accessibilityLabel={item().title}
            onPress={() => void api.platform.openUrl(item().html_url)}
            style={{
              flexDirection: "column",
              gap: 2,
              paddingVertical: 8,
              borderBottomWidth: 1,
              borderBottomColor: token("border"),
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: "500", color: token("foreground") }}>
              {item().title}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Text
                style={{ fontSize: 10, color: token("muted-foreground"), fontFamily: MONO }}
              >{`#${item().number}`}</Text>
              <Badge
                tone={item().pull_request ? "info" : "secondary"}
                size="sm"
                label={item().pull_request ? "PR" : "Issue"}
              />
              <Text
                style={{ fontSize: 10, color: token("muted-foreground") }}
              >{`${item().comments} 评论 · 更新于 ${(item().updated_at ?? "").slice(0, 10)}`}</Text>
            </View>
            <If when={item().labels.length > 0}>
              <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
                {item()
                  .labels.map((l) => l.name)
                  .join(" · ")}
              </Text>
            </If>
          </View>
        )}
      </Each>
      <If when={issuesStatus() === "loaded" && issuesData().length === 0}>
        <Muted>没有 Issues 或 PR · 切换打开/已关闭，或换一个仓库看看。</Muted>
      </If>
      <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
        当前只拉取最近 50 条 · 点击条目在 GitHub 中打开
      </Text>
    </View>
  );
}

function EditSection() {
  return (
    <View style={{ flexDirection: "column", gap: 10 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "column", gap: 2 }}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: token("foreground") }}>
            编辑文件
          </Text>
          <Text style={{ fontSize: 10.5, color: token("muted-foreground") }}>
            读取单个文件并提交 · repo scope
          </Text>
        </View>
        <Text style={{ fontSize: 10.5, color: token("muted-foreground"), fontFamily: MONO }}>
          {selectedRepo() || "未选择仓库"}
        </Text>
      </View>
      <If when={!session().has_github_token}>
        <Muted>未登录：回到首页点「GitHub 登录」后再进这个应用。</Muted>
      </If>
      <View style={{ flexDirection: "column", gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 11, color: token("muted-foreground"), width: 40 }}>文件</Text>
          <View style={{ flex: 1, minWidth: 140 }}>
            <Input
              testID="github-edit-path"
              value={editPath()}
              onChange={(value: string) => editPath.set(value)}
              placeholder="如 README.md"
            />
          </View>
          <Button
            testID="github-edit-read"
            label="读取"
            size="sm"
            loading={editBusy()}
            disabled={editBusy() || editSubmitting()}
            onPress={() => void editRead()}
          />
          <Button
            testID="github-edit-new"
            label="新建"
            size="sm"
            disabled={editBusy() || editSubmitting()}
            onPress={startNewMode}
          />
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Button
            testID="github-edit-picker-toggle"
            label={pickerOpen() ? "收起浏览" : "浏览文件"}
            size="sm"
            onPress={togglePicker}
          />
          <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
            只读文件树：点目录进入，点文件填入路径并读取
          </Text>
        </View>
        <If when={pickerOpen()}>
          <View
            testID="github-edit-picker"
            style={{
              flexDirection: "column",
              gap: 6,
              padding: 10,
              ...corners(R.control),
              backgroundColor: token("muted"),
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color: token("foreground"),
                  fontFamily: MONO,
                  flex: 1,
                }}
              >
                {selectedRepo()
                  ? pickerDir()
                    ? `${selectedRepo()}/${pickerDir()}`
                    : `${selectedRepo()}（根目录）`
                  : "未选择仓库"}
              </Text>
              <If when={pickerDir().length > 0 && pickerRepo() === selectedRepo()}>
                <Button
                  testID="github-edit-picker-parent"
                  label="↑ 上一级"
                  size="sm"
                  onPress={() => void loadPickerDir(parentPath(pickerDir()))}
                />
              </If>
              <Button
                testID="github-edit-picker-refresh"
                label="刷新"
                size="sm"
                onPress={() =>
                  void loadPickerDir(pickerRepo() === selectedRepo() ? pickerDir() : "")
                }
              />
            </View>
            <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
              {pickerBusy() || pickerError() || !pickerLoaded()
                ? pickerStatus()
                : pickerRepo() !== selectedRepo()
                  ? "仓库已切换，点「刷新」从新仓库根目录浏览。"
                  : pickerEntries().length === 0
                    ? `${selectedRepo()}（根目录） 是空目录`
                    : `${pickerEntries().length} 项`}
            </Text>
            <If when={pickerRepo() === selectedRepo()}>
              <Each of={pickerEntries()} key={(entry) => entry.path}>
                {(entry) => {
                  const isDir =
                    entry().kind === "dir" || entry().type === "dir" || entry().type === "tree";
                  return (
                    <View
                      role="button"
                      accessibilityLabel={`${isDir ? "📁" : "📄"} ${entry().name}`}
                      onPress={() => {
                        if (isDir) void loadPickerDir(entry().path);
                        else pickFile(entry().path);
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        paddingVertical: 6,
                        borderBottomWidth: 1,
                        borderBottomColor: token("border"),
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "600",
                          color: token("foreground"),
                          fontFamily: MONO,
                          flex: 1,
                        }}
                      >{`${isDir ? "📁" : "📄"} ${entry().name}`}</Text>
                      <Text style={{ fontSize: 10, color: token("muted-foreground") }}>
                        {isDir ? "目录" : (entry().size ?? 0) > 0 ? `${entry().size} 字节` : "文件"}
                      </Text>
                    </View>
                  );
                }}
              </Each>
            </If>
          </View>
        </If>
      </View>
      <StatusLine
        message={editStatus()}
        tone={
          editStatus().startsWith("提交失败") || editStatus().startsWith("读取失败")
            ? "error"
            : "muted"
        }
        testID="github-edit-status"
      />
      <If when={editLoadedPath().length > 0}>
        <View style={{ flexDirection: "column", gap: 6 }}>
          <Text style={{ fontSize: 10, color: token("muted-foreground") }}>内容</Text>
          <Textarea
            testID="github-edit-content"
            value={editContent()}
            onChange={(value: string) => editContent.set(value)}
            rows={8}
            height={200}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 11, color: token("muted-foreground"), width: 44 }}>说明</Text>
            <View style={{ flex: 1, minWidth: 140 }}>
              <Input
                testID="github-edit-message"
                value={editMessage()}
                onChange={(value: string) => editMessage.set(value)}
                placeholder="提交说明"
              />
            </View>
            <Button
              testID="github-edit-submit"
              label="提交"
              variant="primary"
              size="sm"
              loading={editSubmitting()}
              disabled={editBusy() || editSubmitting()}
              onPress={() => void editSubmit()}
            />
          </View>
          <If
            when={
              editLoadedRepo() !== selectedRepo() || editLoadedPath() !== normalizePath(editPath())
            }
          >
            <Text style={{ fontSize: 10, color: token("destructive") }}>
              仓库或路径已改变，请重新读取或重新新建后再提交。
            </Text>
          </If>
        </View>
      </If>
      <If when={editCommitUrl().length > 0}>
        <View style={{ flexDirection: "row" }}>
          <Button
            testID="github-edit-open-commit"
            label="在 GitHub 打开提交"
            size="sm"
            onPress={() => void api.platform.openUrl(editCommitUrl())}
          />
        </View>
      </If>
    </View>
  );
}

export function GithubPage() {
  // 进入工作区：登录态可用时自动加载仓库；终端改仓库槽后同步。
  if (reposStatus() === "idle" && session().has_github_token) void ensureRepos();
  syncSelected();
  const tabs = [
    { id: "repos", label: "概览", testID: "github-tab-repos" },
    { id: "files", label: "文件", testID: "github-tab-files" },
    { id: "issues", label: "Issues", testID: "github-tab-issues" },
    { id: "edit", label: "编辑", testID: "github-tab-edit" },
  ];
  return (
    <PageColumn testID="page-github">
      <PageTitle
        eyebrow="系统"
        title="GitHub 工作区"
        desc="仓库概览、文件、Issues 与单文件提交。"
      />
      <If when={!session().has_github_token && session().state !== "unlocked"}>
        <Panel>
          <Text style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}>
            未登录 GitHub
          </Text>
          <Muted>登录后才能读取仓库、文件与 Issues。</Muted>
          <View style={{ flexDirection: "row" }}>
            <Button label="登录 GitHub" variant="primary" onPress={() => githubTab.set("repos")} />
          </View>
        </Panel>
      </If>
      <Tabs
        items={tabs}
        value={githubTab()}
        onChange={(id) => githubTab.set(id as GithubTab)}
        scrollable
      />
      <View style={{ flexDirection: "row", gap: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
        <View style={{ width: 290, minWidth: 240, flexDirection: "column", gap: 10 }}>
          <Card style={{ padding: 12 }}>
            <Text style={{ fontSize: 13, fontWeight: "600", color: token("foreground") }}>
              {session().login ? `@${session().login}` : "未登录"}
            </Text>
            <Muted>
              {reposData().length > 0
                ? `${reposData().length} 个仓库 · repo 只读`
                : "正在读取仓库…"}
            </Muted>
          </Card>
          <RepoList />
        </View>
        <View style={{ flex: 1, minWidth: 300 }}>
          <If when={githubTab() === "repos"}>
            <RepoOverview />
          </If>
          <If when={githubTab() === "files"}>
            <If when={!selectedRepo()}>
              <View
                style={{
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                  paddingVertical: 24,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}>
                  还没有选择仓库
                </Text>
                <Muted>先在「仓库」里选一个仓库，再查看文件。</Muted>
              </View>
            </If>
            <If when={selectedRepo().length > 0}>
              <FilesSection />
            </If>
          </If>
          <If when={githubTab() === "issues"}>
            <If when={!selectedRepo()}>
              <View
                style={{
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                  paddingVertical: 24,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}>
                  还没有选择仓库
                </Text>
                <Muted>先在「仓库」里选一个仓库，再查看Issues。</Muted>
              </View>
            </If>
            <If when={selectedRepo().length > 0}>
              <IssuesSection />
            </If>
          </If>
          <If when={githubTab() === "edit"}>
            <If when={!selectedRepo()}>
              <View
                style={{
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                  paddingVertical: 24,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "600", color: token("foreground") }}>
                  还没有选择仓库
                </Text>
                <Muted>先在「仓库」里选一个仓库，再查看编辑。</Muted>
              </View>
            </If>
            <If when={selectedRepo().length > 0}>
              <EditSection />
            </If>
          </If>
        </View>
      </View>
    </PageColumn>
  );
}
