// gaubee-x TSX 根入口端到端测试（nsh test 无头引擎 + 网络/存储桩）。
// Rust 逻辑单测在 ext/gaubee-x-native 的 cargo test；这里覆盖外壳、页面与登录状态机。
import { expect, open, test, type OpenOptions } from "nsh/test";

const STARS_VECTOR =
  "gxs1.eyJzaWQiOiJ0ZXN0LXNlc3Npb24iLCJzdWIiOiJHYXViZWUiLCJpYXQiOjE3NjQwMDAwMDAsImV4cCI6NDEwMjQ0NDgwMH0.gvkgr62proID9AbyN_UFgQk5Nr6ViX2drdWhI3Fw0dq2K-0yY9-pbqF5HK7Id-tpLTGFo8HP_dyyl4Obz6XrBw";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}
function ymd(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return ymd(d);
}
function yearsAgo(years: number): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  return ymd(d);
}

function starsFixture(): string {
  return JSON.stringify({
    repos: [
      {
        name: "sveltejs/svelte",
        url: "https://github.com/sveltejs/svelte",
        desc: "cybernetically enhanced web apps",
        lang: "TypeScript",
        stars: 100,
        order: 1,
        at: daysAgo(2),
        pushedAt: daysAgo(1),
        topics: ["ai", "web"],
        archived: false,
      },
      {
        name: "tokio-rs/tokio",
        url: "https://github.com/tokio-rs/tokio",
        desc: "async runtime",
        lang: "Rust",
        stars: 200,
        order: 2,
        at: daysAgo(3),
        pushedAt: daysAgo(1),
        topics: ["ai"],
        archived: false,
      },
      {
        name: "old/archived",
        url: "",
        desc: "old project",
        lang: "Go",
        stars: 5,
        order: 3,
        at: daysAgo(30),
        pushedAt: yearsAgo(6),
        topics: ["legacy"],
        archived: true,
      },
      {
        name: "old/stale",
        url: "",
        desc: "six years without a push",
        lang: "Go",
        stars: 9,
        order: 4,
        at: daysAgo(500),
        pushedAt: yearsAgo(6),
        topics: ["legacy"],
        archived: false,
      },
    ],
  });
}

const TAXONOMY = JSON.stringify({
  sections: [
    { section: "AI", repos: ["sveltejs/svelte", "tokio-rs/tokio"] },
    { section: "Web", repos: ["sveltejs/svelte"] },
  ],
});

const DEPS = JSON.stringify({
  count: 2,
  repos: [
    {
      repo: "gaubee/gaubee.com",
      deps: [
        { name: "svelte", v: "5.0.0", sec: "frontend" },
        { name: "zod", v: "4.0.0", sec: "lib" },
      ],
    },
    { repo: "gaubee/gaubee-x", deps: [{ name: "tokio", v: "1.0.0", sec: "rust" }] },
  ],
});

const DEPS_CHANGES = JSON.stringify({
  from: "2026-11-30",
  to: "2026-12-01",
  count: 1,
  repos: [
    {
      repo: "gaubee/gaubee.com",
      changes: [{ name: "svelte", from: "4.0.0", to: "5.0.0", kind: "bumped" }],
    },
  ],
});

const X_POSTS = JSON.stringify({
  count: 3,
  items: [
    {
      id: "1",
      author: "alice",
      kind: "liked",
      at: "2026-12-01",
      text: "svelte 5 runes",
      zh: "svelte 5 符文",
    },
    {
      id: "2",
      author: "bob",
      kind: "posted",
      at: "2026-12-02",
      text: "https://github.com/sveltejs/svelte",
    },
    {
      id: "3",
      author: "bob",
      kind: "bookmarked",
      at: "2026-12-03",
      text: "https://github.com/fresh/repo",
    },
  ],
});

const GRAPH = JSON.stringify({
  stats: { projects: 1, techs: 1, stars: 0, edges: 1 },
  nodes: [
    { id: "project:gaubee.com", kind: "project", label: "gaubee.com" },
    { id: "tech:svelte", kind: "tech", label: "svelte" },
  ],
  edges: [
    {
      from: "project:gaubee.com",
      rel: "uses",
      to: "tech:svelte",
      meta: { version: "5", section: "frontend" },
    },
  ],
});

const REPOS = JSON.stringify([
  {
    full_name: "Gaubee/gaubee.com",
    name: "gaubee.com",
    description: "博客",
    private: false,
    language: "TypeScript",
    stargazers_count: 3,
    pushed_at: "2026-12-01T00:00:00Z",
    default_branch: "main",
  },
  {
    full_name: "Gaubee/gaubee-x",
    name: "gaubee-x",
    description: "Dream for [OpenSpec](https://github.com/Fission-AI/OpenSpec)",
    private: true,
    language: "Rust",
    stargazers_count: 0,
    pushed_at: "2026-12-03T00:00:00Z",
    default_branch: "main",
  },
  {
    full_name: "Gaubee/keei-test-superagent-e2e-fixture",
    name: "keei-test-superagent-e2e-fixture",
    description: "",
    private: false,
    stargazers_count: 0,
    pushed_at: "2026-12-04T00:00:00Z",
    default_branch: "main",
  },
]);

const COMMITS = JSON.stringify([
  {
    sha: "abcdef1234567",
    commit: {
      message: "fix: 初始化\n\nbody",
      author: { name: "Gaubee", date: "2026-12-01T00:00:00Z" },
    },
  },
]);

// 夹具刻意把文件排在目录前：工作区必须显示为「目录在前、再按名称」。
const CONTENTS_ROOT = JSON.stringify([
  { name: "README.md", path: "README.md", type: "file", size: 12 },
  { name: "src", path: "src", type: "dir" },
]);
const CONTENTS_SRC = JSON.stringify([
  { name: "main.ts", path: "src/main.ts", type: "file", size: 7 },
]);
const MAIN_FILE = JSON.stringify({
  name: "main.ts",
  path: "src/main.ts",
  type: "file",
  size: 7,
  sha: "mainsha",
  encoding: "base64",
  content: "Y29uc29sZQ==",
});
const README_FILE = JSON.stringify({
  name: "README.md",
  path: "README.md",
  type: "file",
  size: 12,
  sha: "oldsha",
  encoding: "base64",
  content: "aGVsbG8gcmVhZG1l",
});
const COMMIT_RESULT = JSON.stringify({
  content: { sha: "newsha" },
  commit: {
    sha: "1234567abcdef",
    html_url: "https://github.com/Gaubee/gaubee.com/commit/1234567abcdef",
  },
});
const README_API = JSON.stringify({
  name: "README.md",
  path: "README.md",
  encoding: "base64",
  content: "aGVsbG8gcmVh\nZG1l",
});

const ISSUES_OPEN = JSON.stringify([
  {
    number: 12,
    title: "修复 bug",
    state: "open",
    user: { login: "Gaubee" },
    comments: 2,
    labels: [{ name: "bug" }],
    html_url: "https://github.com/Gaubee/gaubee.com/issues/12",
  },
  {
    number: 13,
    title: "新功能",
    state: "open",
    pull_request: { url: "https://api.github.com/repos/Gaubee/gaubee.com/pulls/13" },
    html_url: "https://github.com/Gaubee/gaubee.com/pull/13",
  },
]);
const ISSUES_CLOSED = JSON.stringify([
  {
    number: 14,
    title: "已关闭的问题",
    state: "closed",
    comments: 0,
    html_url: "https://github.com/Gaubee/gaubee.com/issues/14",
  },
]);

function fixtures(): Record<string, { status?: number; body: unknown; error?: string }> {
  const json = (body: string) => ({ status: 200, body });
  return {
    "GET https://gaubee.com/tools/data/stars.json": json(starsFixture()),
    "GET https://gaubee.com/tools/data/taxonomy.json": json(TAXONOMY),
    "GET https://gaubee.com/tools/data/deps.json": json(DEPS),
    "GET https://gaubee.com/tools/data/deps-changes.json": json(DEPS_CHANGES),
    "GET https://gaubee.com/tools/data/x.json": json(X_POSTS),
    "GET https://gaubee.com/skill-graph/data.json": json(GRAPH),
    "GET https://api.github.com/user/repos*": json(REPOS),
    "GET https://api.github.com/repos/Gaubee/gaubee.com/commits*": json(COMMITS),
    "GET https://api.github.com/repos/Gaubee/gaubee.com/contents": json(CONTENTS_ROOT),
    "GET https://api.github.com/repos/Gaubee/gaubee.com/contents/src": json(CONTENTS_SRC),
    "GET https://api.github.com/repos/Gaubee/gaubee.com/contents/src/main.ts": json(MAIN_FILE),
    "GET https://api.github.com/repos/Gaubee/gaubee.com/contents/README.md": json(README_FILE),
    "GET https://api.github.com/repos/Gaubee/gaubee.com/issues?state=open*": json(ISSUES_OPEN),
    "GET https://api.github.com/repos/Gaubee/gaubee.com/issues?state=closed*": json(ISSUES_CLOSED),
    "GET https://api.github.com/repos/Gaubee/gaubee.com/readme": json(README_API),
    "GET https://api.github.com/repos/sveltejs/svelte/readme": json(README_API),
    "PUT https://api.github.com/repos/Gaubee/gaubee.com/contents/*": json(COMMIT_RESULT),
    // 更新检查：静默失败即可
    "GET https://api.github.com/repos/gaubee/gaubee.com/releases/latest": {
      status: 404,
      body: { message: "Not Found" },
    },
    "GET https://api.fxtwitter.com/status/1234567890": {
      status: 200,
      body: {
        tweet: {
          text: "demo video",
          author: { screen_name: "alice", name: "Alice" },
          duration: 12.5,
          media: {
            all: [
              {
                type: "video",
                formats: [
                  {
                    container: "mp4",
                    url: "https://video.twimg.com/a/1280x720/v.mp4",
                    bitrate: 2000000,
                    codec: "avc1",
                  },
                  {
                    container: "mp4",
                    url: "https://video.twimg.com/a/640x360/v.mp4",
                    bitrate: 800000,
                    codec: "avc1",
                  },
                ],
              },
            ],
          },
        },
      },
    },
  };
}

function desktopOptions(extraEnv: Record<string, string> = {}): OpenOptions {
  return {
    platform: "macos",
    width: 1180,
    height: 760,
    modules: {
      process: {
        default: {
          env: {
            HOME: "/tmp",
            GAUBEE_X_SKIP_LOGIN: "1",
            GAUBEE_X_TOKEN: "test-token",
            ...extraEnv,
          },
        },
      },
    },
    network: fixtures(),
  };
}

function webSkipOptions(extraEnv: Record<string, string> = {}): OpenOptions {
  return {
    platform: "web",
    width: 1180,
    height: 760,
    storage: { gaubee_x_token: "test-token" },
    modules: {
      process: {
        default: {
          env: {
            GAUBEE_X_SKIP_LOGIN: "1",
            GAUBEE_X_TOKEN: "test-token",
            ...extraEnv,
          },
        },
      },
    },
    network: fixtures(),
  };
}

test("未登录启动显示锁屏关键文案", async () => {
  const app = await open("./App.tsx", {
    platform: "macos",
    width: 1180,
    height: 760,
    modules: { process: { default: { env: { HOME: "/tmp" } } } },
    network: fixtures(),
  });
  await app.waitFor("用 GitHub 解锁");
  await app.waitFor("GitHub 登录");
  await app.waitFor("仅 Owner 账号可用；登录后数据只存在本机。");
});

test("GAUBEE_X_SKIP_LOGIN 首页列出应用与 Dock", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");
  await app.waitFor("text:/收藏/");
  expect(app.shows("id:home")).toBe(true);
  expect(app.shows("id:x-video-download")).toBe(true);
  expect(app.shows("id:stars-search")).toBe(true);
  expect(app.shows("id:github")).toBe(true);
  expect(app.shows("id:settings")).toBe(true);
  expect(app.shows("id:dock-settings")).toBe(true);
  expect(app.shows("id:dock-stars-search")).toBe(true);
});

test("首页搜索、Dock 与返回", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");
  await app.type("id:home-search", "GitHub");
  await app.waitFor("text:/GitHub/");
  // Dock 打开设置，再点返回回到首页
  await app.press("id:dock-settings");
  await app.waitFor("本地包");
  await app.press("id:back");
  await app.waitFor("text:/个人多端工具入口/");
});

test("视频下载页空链接校验", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");
  await app.press("id:x-video-download");
  await app.waitFor("粘贴链接开始解析");
  await app.waitFor("支持 X 与 YouTube  ·  自动识别来源  ·  保存到下载文件夹");
  await app.press("id:video-parse");
  await app.waitFor("请输入链接");
  await app.waitFor("请输入 X 或 YouTube 链接");
  expect(app.shows("text:链接无法识别")).toBe(false);
  expect(app.shows("text:重试")).toBe(false);
  // 清除后重新进入解析态
  await app.type("id:video-url", "https://example.com/x");
  await app.press("id:video-parse");
  // 未配置媒体桩：解析失败应给出「链接无法识别」与重试
  await app.waitFor("text:/链接无法识别/", { timeout: 5000 });
});

test("视频下载：解析 X 链接并展示档位/推荐", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");
  await app.press("id:x-video-download");
  await app.type("id:video-url", "https://x.com/alice/status/1234567890");
  await app.press("id:video-parse");
  await app.waitFor("text:/demo video/");
  await app.waitFor("text:/选择清晰度/");
  await app.waitFor("text:/1280x720/");
  await app.waitFor("text:/640x360/");
  expect(app.shows("text:/推荐 1280x720/")).toBe(true);
  expect(app.shows("text:/@alice/")).toBe(true);
  expect(app.shows("text:下载")).toBe(true);
});

test("收藏应用：搜索、语言筛选、8 个子页", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");
  await app.press("id:stars-search");
  await app.waitFor("text:/已加载 4 个收藏/");
  await app.waitFor("命中 4 个（最多显示 200）");
  await app.waitFor("TypeScript（1）");
  await app.waitFor("Rust（1）");
  await app.type("id:stars-search-input", "svelte");
  await app.waitFor("命中 1 个（最多显示 200）");
  expect(app.shows("text:sveltejs/svelte")).toBe(true);
  expect(app.shows("text:tokio-rs/tokio")).toBe(false);
  await app.clear("id:stars-search-input");
  await app.waitFor("命中 4 个（最多显示 200）");
  await app.press("Rust（1）");
  await app.waitFor("命中 1 个（最多显示 200）");
  expect(app.shows("text:tokio-rs/tokio")).toBe(true);
  expect(app.shows("text:sveltejs/svelte")).toBe(false);

  // 序号
  await app.press("id:stars-tab-order");
  await app.type("id:stars-order-input", "1");
  await app.waitFor("#1 sveltejs/svelte");
  await app.type("id:stars-order-input", "2");
  await app.waitFor("没有 #12 这个收藏序号（当前 1–4）");
  await app.clear("id:stars-order-input");
  await app.type("id:stars-order-input", "2");
  await app.waitFor("#2 tokio-rs/tokio");

  // 保鲜
  await app.press("id:stars-tab-stale");
  await app.waitFor("已归档（1）");
  await app.waitFor("5 年未推送（1）");
  await app.press("已归档（1）");
  expect(app.shows("text:old/archived")).toBe(true);
  await app.press("全部问题（2）");
  expect(app.shows("text:old/stale")).toBe(true);

  // 分类浏览（自动加载分类）
  await app.press("id:stars-tab-browse");
  await app.waitFor("AI（2）");
  await app.waitFor("Web（1）");

  // 时间线
  await app.press("id:stars-tab-timeline");
  await app.waitFor("最近 120 天，每天新增与期末累计。");
  expect(app.shows(`text:${daysAgo(2)}`)).toBe(true);

  // 漂移
  await app.press("id:stars-tab-drift");
  await app.waitFor("最近 30 天新增 3 个，前一期 0 个。");
  await app.waitFor("text:ai");

  // 周流向
  await app.press("id:stars-tab-flow");
  await app.waitFor("最近 7 天新增 2 个，按策展分类：");
  await app.waitFor("text:AI");
  await app.waitFor("text:Web");
  await app.press("30 天");
  await app.waitFor("最近 30 天新增 3 个，按策展分类：");
  await app.waitFor("未分类");

  // README 速览
  await app.press("id:stars-tab-readme");
  await app.waitFor("输入关键词搜索收藏仓库。");
  await app.type("id:stars-readme-input", "svelte");
  await app.waitFor("命中 1 个，显示前 15 个");
  expect(app.shows("text:sveltejs/svelte")).toBe(true);
  await app.press("看 README");
  await app.waitFor("sveltejs/svelte 的 README（前 4000 字）");
  await app.waitFor("text:/hello readme/");
});

test("依赖 3 子页、X 3 子页、技术采用与 LLM 估算", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");

  // 依赖溯源
  await app.press("id:deps-why");
  await app.waitFor("text:/已加载 2 个公开项目/");
  await app.type("id:deps-why-input", "svelte");
  await app.waitFor("1 个公开项目用到");
  expect(app.shows("text:gaubee/gaubee.com")).toBe(true);
  expect(app.shows("text:/svelte@5.0.0/")).toBe(true);
  await app.press("id:back");

  // 依赖变更
  await app.press("id:deps-why");
  await app.press("id:deps-tab-digest");
  await app.waitFor("快照 2026-11-30 → 2026-12-01，1 个公开项目有变化。");
  expect(app.shows("text:/svelte 4.0.0→5.0.0/")).toBe(true);
  await app.press("id:back");

  // X 搜索
  await app.press("id:x-search");
  await app.waitFor("text:/已加载 3 条动态/");
  await app.type("id:x-search-input", "符文");
  await app.waitFor("命中 1 条");
  expect(app.shows("text:/svelte 5 符文/")).toBe(true);

  // X 作者榜
  await app.press("id:x-tab-authors");
  await app.waitFor("@bob");
  await app.press("@bob");
  await app.waitFor("@bob 的动态");

  // 收藏 × X 交叉（自动加载共享 stars/x）
  await app.press("id:x-tab-cross");
  await app.waitFor("收藏 4 · X 3 条 · 交叉命中 1 个仓库 / 1 条动态 · 未收藏候选 1");
  expect(app.shows("text:sveltejs/svelte")).toBe(true);
  expect(app.shows("text:fresh/repo")).toBe(true);
  await app.press("id:back");

  // 技术采用
  await app.press("id:deps-why");
  await app.press("id:deps-tab-tech");
  await app.waitFor("图谱里有 1 个技术、1 个公开项目。");
  await app.type("id:tech-input", "svelte");
  await app.waitFor("技术 → 项目");
  expect(app.shows("text:gaubee.com")).toBe(true);
  expect(app.shows("text:/5 · frontend/")).toBe(true);
  await app.press("id:back");

  // LLM：先在首页搜索缩窄网格，避免底部磁贴被 Dock 遮挡
  await app.waitFor("text:/个人多端工具入口/");
  await app.type("id:home-search", "LLM");
  await app.waitFor("text:/LLM 内存估算/");
  await app.press("id:llm-mem-fit");
  await app.waitFor("合计 9.29 GB / 可用 16 GB → 宽松");
});

test("GitHub 统一工作区：仓库/概览/文件/Issues/编辑提交", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");
  await app.press("id:github");
  await app.waitFor("text:/已加载 3 个仓库/");
  expect(app.shows("text:Gaubee/gaubee.com")).toBe(true);
  expect(app.shows("text:/Dream for OpenSpec/")).toBe(true);
  expect(app.shows("text:临时仓库 · 1 个")).toBe(true);
  expect(app.shows("text:Gaubee/keei-test-superagent-e2e-fixture")).toBe(false);

  // 展开临时仓库 → 未标注语言
  const temp = app.texts().find((t) => t.includes("临时仓库 · 1 个"));
  expect(temp).toBeTruthy();
  await app.press("text:/临时仓库 · 1 个/");
  await app.waitFor("text:Gaubee/keei-test-superagent-e2e-fixture");
  expect(app.shows("未标注 · ★0 · 2026-12-04")).toBe(true);

  // 选中正常仓库
  await app.press("Gaubee/gaubee.com");
  await app.waitFor("text:/已加载 1 条提交/");
  await app.waitFor("text:浏览文件");
  await app.waitFor("text:在 GitHub 打开");
  await app.waitFor("text:博客");
  expect(app.shows("text:/fix: 初始化/")).toBe(true);
  expect(app.shows("TypeScript · ★3 · 2026-12-01")).toBe(true);

  // 概览主操作进入文件 tab
  await app.press("id:github-repo-files");
  await app.waitFor("text:/2 项/");
  expect(app.shows("text:src")).toBe(true);
  expect(app.shows("text:README.md")).toBe(true);

  // 文件读取与返回
  await app.press("README.md");
  await app.waitFor("已读取 README.md（12 字）");
  expect(app.shows("text:hello readme")).toBe(true);
  await app.press("id:github-file-back");
  await app.waitFor("text:/2 项/");
  await app.press("src");
  await app.waitFor("text:/1 项/");
  expect(app.shows("text:main.ts")).toBe(true);

  // Issues
  await app.press("id:github-tab-issues");
  await app.waitFor("text:/已加载 2 条/");
  expect(app.shows("text:修复 bug")).toBe(true);
  expect(app.shows("text:PR")).toBe(true);
  await app.press("已关闭");
  await app.waitFor("text:/已加载 1 条/");
  expect(app.shows("text:已关闭的问题")).toBe(true);

  // 编辑：读取并提交（PUT 正文校验）
  await app.press("id:github-tab-edit");
  await app.waitFor("读取单个文件并提交 · repo scope");
  await app.press("id:github-edit-read");
  await app.waitFor("已读取 README.md（12 字）");
  await app.type("id:github-edit-content", " edited");
  await app.press("id:github-edit-submit");
  await app.waitFor("text:/已提交 1234567/");
  await app.waitFor("text:在 GitHub 打开提交");
  const puts = app.requests().filter((r) => r.method === "PUT");
  expect(puts.length).toBe(1);
  const putBody = JSON.parse(puts[0]!.body ?? "{}");
  expect(putBody.message).toBe("更新 README.md");
  expect(putBody.sha).toBe("oldsha");
  expect(Buffer.from(putBody.content, "base64").toString("utf8")).toBe("hello readme edited");

  // 新建模式
  await app.clear("id:github-edit-path");
  await app.type("id:github-edit-path", "docs/new.md");
  await app.press("id:github-edit-new");
  await app.waitFor("新建模式：输入内容后点提交（文件已存在会失败）");
  await app.clear("id:github-edit-path");
  await app.type("id:github-edit-path", "docs/other.md");
  await app.waitFor("仓库或路径已改变，请重新读取或重新新建后再提交。");
  await app.clear("id:github-edit-path");
  await app.type("id:github-edit-path", "docs/new.md");
  await app.type("id:github-edit-content", "new file body");
  await app.press("id:github-edit-submit");
  await app.waitFor("已新建 docs/new.md（提交 1234567）");
  const puts2 = app.requests().filter((r) => r.method === "PUT");
  expect(puts2.length).toBe(2);
  const body2 = JSON.parse(puts2[1]!.body ?? "{}");
  expect(body2.message).toBe("新建 docs/new.md");
  expect(body2.sha).toBeUndefined();
  expect(Buffer.from(body2.content, "base64").toString("utf8")).toBe("new file body");
});

test("GitHub 仓库筛选与编辑选择器文件树", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");
  await app.press("id:github");
  await app.waitFor("text:/已加载 3 个仓库/");

  // 搜索过滤
  await app.type("id:github-repo-search", "gaubee-x");
  await app.waitFor("Gaubee/gaubee-x");
  expect(app.shows("text:Gaubee/gaubee.com")).toBe(false);
  await app.clear("id:github-repo-search");
  await app.press("id:github-filter-private");
  await app.waitFor("Gaubee/gaubee-x");
  expect(app.shows("text:Gaubee/gaubee.com")).toBe(false);

  // 切回全部 → 选择仓库 → 编辑 tab → 浏览文件树
  await app.press("id:github-filter-all");
  await app.waitFor("text:Gaubee/gaubee.com");
  await app.press("Gaubee/gaubee.com");
  await app.waitFor("text:/已加载 1 条提交/");
  await app.press("id:github-tab-edit");
  await app.waitFor("读取单个文件并提交 · repo scope");
  await app.press("id:github-edit-picker-toggle");
  await app.waitFor("text:/2 项/");
  expect(app.shows("text:/📁 src/")).toBe(true);
  expect(app.shows("text:/📄 README.md/")).toBe(true);
  await app.press("📁 src");
  await app.waitFor("text:/1 项/");
  expect(app.shows("text:/📄 main.ts/")).toBe(true);
  await app.press("id:github-edit-picker-parent");
  await app.waitFor("text:/2 项/");
  await app.press("📁 src");
  await app.waitFor("text:/1 项/");
  await app.press("📄 main.ts");
  await app.waitFor("已读取 src/main.ts（7 字）");
  // 选择文件后选择器收起
  expect(app.shows("id:github-edit-picker")).toBe(false);
});

test("终端命令面板", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");
  // 先在 GitHub 选中夹具仓库（终端共享）
  await app.press("id:github");
  await app.waitFor("text:/已加载 3 个仓库/");
  await app.press("Gaubee/gaubee.com");
  await app.waitFor("text:/已加载 1 条提交/");
  await app.press("id:back");
  await app.waitFor("text:/个人多端工具入口/");

  // 首页搜索缩窄网格后进入终端（底部磁贴可能被 Dock 遮挡）
  await app.type("id:home-search", "终端");
  await app.waitFor("text:终端");
  await app.press("id:terminal");
  await app.waitFor("应用命令面板（不是系统 shell，不启动本地进程）。");
  await app.waitFor("共享仓库：Gaubee/gaubee.com（与 GitHub 应用同步）");

  const run = async (cmd: string) => {
    await app.type("id:terminal-input", cmd);
    await app.press("id:terminal-run");
  };

  await run("help");
  await app.waitFor("text:/> help/");
  await app.waitFor("text:/help — 显示这份帮助/");
  await app.waitFor("text:/json format <text> — 本地格式化 JSON/");
  await app.waitFor("text:/不是系统 shell/");

  await run("repo");
  await app.waitFor("text:/当前仓库：Gaubee\\/gaubee.com/");

  await run("ls");
  await app.waitFor("text:/（根目录） · 2 项/");
  await app.waitFor("text:/\\[目录\\] src/");
  await app.waitFor("text:/\\[文件\\] README/");

  await run("cat README.md");
  await app.waitFor("text:/hello readme/");

  await run("readme");
  await app.waitFor("text:/前 4000 字/");

  await run('json format {"a":1}');
  await app.waitFor("text:/JSON 格式化结果/");
  await app.waitFor('text:/"a": 1/');

  await run("nope");
  await app.waitFor("text:/未知命令：nope/");
  await app.waitFor("text:/输入 help 查看可用命令。/");

  await run("use sveltejs/svelte");
  await app.waitFor("text:/已切换仓库：sveltejs\\/svelte/");
  await run("repo");
  await app.waitFor("text:/当前仓库：sveltejs\\/svelte/");

  await run("clear");
  await app.waitFor("text:/输出会显示在这里。/");
});

test("设置页：本地包、外观、更新与关于（桌面）", async () => {
  const app = await open("./App.tsx", desktopOptions());
  await app.waitFor("text:/视频下载/");
  await app.press("id:settings");
  await app.waitFor("本地包");
  await app.waitFor("~/.gaubee-x/packages/");
  await app.waitFor("已发现 0 个 .nshpkg");
  await app.waitFor("gaubee.com 公开投影 + GitHub 只读 API");
  await app.waitFor("gaubee-x");
  await app.waitFor("外观");
  await app.waitFor("主题");
  // 外观切换深色（写入偏好信号并调用 setColorScheme）
  await app.press("深色");
  await app.waitFor("深色");
});

test("设置页 Web：本地包明确不支持文案（无虚构 /packages）", async () => {
  const app = await open("./App.tsx", webSkipOptions());
  await app.waitFor("text:/视频下载/");
  await app.press("id:settings");
  await app.waitFor("本地包");
  await app.waitFor("text:/Web 暂不支持运行本地 nshpkg/");
  await app.waitFor("已发现 0 个 .nshpkg");
  const body = app.texts().join("\n");
  expect(body.includes("/packages")).toBe(false);
});

test("启动快速解锁：本地有效会话不等待网络，离线保持解锁并提示", async () => {
  const creds = JSON.stringify({
    token: "test-token",
    session_token: STARS_VECTOR,
    login: "Gaubee",
    name: "G",
    avatar_url: null,
    expires_at: 4102444800,
  });
  const routes = {
    ...fixtures(),
    "GET https://auth.gaubee.com/auth/session": { error: "offline" },
  };
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: { gaubee_x_auth: creds, gaubee_x_token: "test-token" },
    modules: {
      process: {
        default: {
          env: { GAUBEE_X_TOKEN: "test-token" },
        },
      },
    },
    network: routes,
  });
  await app.waitFor("text:/视频下载/", { timeout: 3000 });
  expect(app.shows("text:用 GitHub 解锁")).toBe(false);
  // 后台确认网络失败 → offline 标记 + 非阻塞提示
  await app.waitFor("text:/离线|无法连接 auth 服务/", { timeout: 3000 });
  expect(app.shows("id:home")).toBe(true);
});

test("会话启动：本地有效会话立即解锁，不等后台确认", async () => {
  const creds = JSON.stringify({
    token: "test-token",
    session_token: STARS_VECTOR,
    login: "Gaubee",
    name: "G",
    avatar_url: null,
    expires_at: 4102444800,
  });
  const routes = {
    ...fixtures(),
    "GET https://auth.gaubee.com/auth/session": {
      status: 200,
      delay: 1500,
      body: {
        ok: true,
        auth: "session",
        session: {
          id: "test-session",
          login: "Gaubee",
          name: "G",
          avatar_url: null,
          owner: true,
          created_at: 1764000000,
          expires_at: 4102444800,
        },
      },
    },
  };
  const started = Date.now();
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: { gaubee_x_auth: creds, gaubee_x_token: "test-token" },
    network: routes,
  });
  await app.waitFor("text:/视频下载/", { timeout: 1000 });
  const elapsed = Date.now() - started;
  expect(elapsed).toBeLessThan(1000);
  expect(app.shows("text:用 GitHub 解锁")).toBe(false);
  expect(app.shows("id:home")).toBe(true);
  // 后台确认会发出 GET /auth/session
  await app.waitUntil(
    () =>
      app
        .requests()
        .some((r) => r.method === "GET" && r.url === "https://auth.gaubee.com/auth/session"),
    { timeout: 3000 },
  );
});

test("会话启动：GET 401 静默用 GitHub token 换新会话", async () => {
  const creds = JSON.stringify({
    token: "test-token",
    session_token: STARS_VECTOR,
    login: "Gaubee",
    name: "G",
    avatar_url: null,
    expires_at: 4102444800,
  });
  const routes = {
    ...fixtures(),
    "GET https://auth.gaubee.com/auth/session": { status: 401, body: { error: "revoked" } },
    "POST https://auth.gaubee.com/auth/session": {
      status: 200,
      body: {
        session_token: STARS_VECTOR,
        expires_at: 4102444800,
        auth: "session",
        user: { login: "Gaubee", name: "G2", avatar_url: null, owner: true },
      },
    },
  };
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: { gaubee_x_auth: creds, gaubee_x_token: "test-token" },
    network: routes,
  });
  await app.waitFor("text:/视频下载/");
  await app.waitUntil(
    () =>
      app
        .requests()
        .some((r) => r.method === "POST" && r.url === "https://auth.gaubee.com/auth/session"),
    { timeout: 3000 },
  );
  expect(app.shows("id:home")).toBe(true);
});

test("会话启动：旧 gaubee_x_token 自动 POST 换会话并迁移保存", async () => {
  const routes = {
    ...fixtures(),
    "POST https://auth.gaubee.com/auth/session": {
      status: 200,
      body: {
        session_token: STARS_VECTOR,
        expires_at: 4102444800,
        auth: "session",
        user: { login: "Gaubee", name: "G", avatar_url: null, owner: true },
      },
    },
  };
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: { gaubee_x_token: "legacy-token" },
    network: routes,
  });
  await app.waitFor("text:/视频下载/");
  expect(app.shows("id:home")).toBe(true);
  const posted = app
    .requests()
    .find((r) => r.method === "POST" && r.url === "https://auth.gaubee.com/auth/session");
  expect(posted).toBeTruthy();
  const authHeader = posted!.headers["authorization"] ?? posted!.headers["Authorization"] ?? "";
  expect(authHeader).toContain("legacy-token");
  const stored = JSON.parse(app.storage()["gaubee_x_auth"] ?? "{}");
  expect(stored.session_token).toBe(STARS_VECTOR);
  expect(stored.token).toBe("legacy-token");
  expect(stored.login).toBe("Gaubee");
});

test("会话启动：旧 token 换会话 404 时回退旧 /auth/whoami", async () => {
  const routes = {
    ...fixtures(),
    "POST https://auth.gaubee.com/auth/session": { status: 404, body: {} },
    "GET https://auth.gaubee.com/auth/whoami": {
      status: 200,
      body: { login: "Gaubee", name: "G", avatar_url: null, owner: true },
    },
  };
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: { gaubee_x_token: "legacy-token" },
    network: routes,
  });
  await app.waitFor("text:/视频下载/");
  expect(app.shows("id:home")).toBe(true);
  await app.waitUntil(
    () =>
      app
        .requests()
        .some((r) => r.method === "GET" && r.url === "https://auth.gaubee.com/auth/whoami"),
    { timeout: 3000 },
  );
  expect(
    app
      .requests()
      .some((r) => r.method === "POST" && r.url === "https://auth.gaubee.com/auth/session"),
  ).toBe(true);
});

test("会话启动：非 Owner 拒绝换会话时锁屏", async () => {
  const routes = {
    ...fixtures(),
    "POST https://auth.gaubee.com/auth/session": { status: 403, body: { error: "not owner" } },
  };
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: { gaubee_x_token: "legacy-token" },
    network: routes,
  });
  await app.waitFor("用 GitHub 解锁");
  await app.waitFor("text:/403|被拒绝/");
  expect(app.shows("id:home")).toBe(false);
});

test("Web 回调：系统回跳 URL（auth_session/auth_login）直接解锁", async () => {
  const routes = { ...fixtures() };
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: {},
    network: routes,
  });
  await app.waitFor("用 GitHub 解锁");
  await app.openWithUrl(
    `gaubee-x://auth?auth_token=gh-token&auth_session=${STARS_VECTOR}&auth_login=Gaubee`,
  );
  await app.waitFor("text:/视频下载/", { timeout: 3000 });
  expect(app.shows("id:home")).toBe(true);
  const stored = JSON.parse(app.storage()["gaubee_x_auth"] ?? "{}");
  expect(stored.login).toBe("Gaubee");
  expect(stored.session_token).toBe(STARS_VECTOR);
  expect(stored.token).toBe("gh-token");
});

test("锁屏 GitHub 登录（Web）：打开发起 portal 授权链接", async () => {
  const routes = { ...fixtures() };
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: {},
    network: routes,
  });
  await app.waitFor("用 GitHub 解锁");
  await app.press("id:lock-login");
  await app.waitUntil(
    () => app.openedUrls().some((url) => url.startsWith("https://auth.gaubee.com/auth/github?")),
    { timeout: 3000 },
  );
  const opened = app
    .openedUrls()
    .find((url) => url.startsWith("https://auth.gaubee.com/auth/github?"));
  expect(opened).toContain("origin=https%3A%2F%2Fx.gaubee.com");
  await app.waitFor("浏览器没打开？复制授权链接");
});

test("设置页：手动检查更新失败给出错误", async () => {
  const app = await open("./App.tsx", {
    ...desktopOptions(),
    network: {
      ...fixtures(),
      "GET https://api.github.com/repos/gaubee/gaubee.com/releases/latest": { error: "offline" },
    },
  });
  await app.waitFor("text:/视频下载/");
  await app.press("id:settings");
  await app.waitFor("text:检查更新");
  await app.press("text:/^检查更新$/");
  await app.waitFor("text:/更新失败|检查更新失败/");
});

test("会话启动：旧 token 换会话网络失败时回退旧 whoami", async () => {
  const routes = {
    ...fixtures(),
    "POST https://auth.gaubee.com/auth/session": { error: "net" },
    "GET https://auth.gaubee.com/auth/whoami": {
      status: 200,
      body: { login: "Gaubee", name: "G", avatar_url: null, owner: true },
    },
  };
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: { gaubee_x_token: "legacy-token" },
    network: routes,
  });
  await app.waitFor("text:/视频下载/");
  expect(app.shows("id:home")).toBe(true);
  await app.waitUntil(
    () =>
      app
        .requests()
        .some((r) => r.method === "GET" && r.url === "https://auth.gaubee.com/auth/whoami"),
    { timeout: 3000 },
  );
});

test("品牌标记：使用 gaubee-x 自己的图标，不出现 Solid Glass 品牌", async () => {
  const app = await open("./App.tsx", {
    platform: "macos",
    width: 1180,
    height: 760,
    modules: { process: { default: { env: { HOME: "/tmp" } } } },
    network: fixtures(),
  });
  await app.waitFor("用 GitHub 解锁");
  expect(app.shows("id:lock-brand")).toBe(true);
  expect(app.texts().join("\n").includes("Solid Glass")).toBe(false);
});

test("Android 主题：设置页面板为不透明实底（无 backdrop blur 依赖）", async () => {
  const app = await open("./App.tsx", {
    platform: "android",
    width: 390,
    height: 844,
    modules: {
      process: {
        default: {
          env: { HOME: "/tmp", GAUBEE_X_SKIP_LOGIN: "1", GAUBEE_X_TOKEN: "test-token" },
        },
      },
    },
    network: fixtures(),
  });
  await app.waitFor("text:/视频下载/");
  await app.press("id:settings");
  await app.waitFor("本地包");
  const androidBg = app.viewStyle("id:settings-packages")?.backgroundColor ?? "";
  expect(androidBg.endsWith("ff")).toBe(true);
  expect(app.texts().join("\n").includes("Solid Glass")).toBe(false);
});

test("Android 抽屉：背景为不透明实底", async () => {
  const app = await open("./App.tsx", {
    platform: "android",
    width: 390,
    height: 844,
    modules: {
      process: {
        default: {
          env: { HOME: "/tmp", GAUBEE_X_SKIP_LOGIN: "1", GAUBEE_X_TOKEN: "test-token" },
        },
      },
    },
    network: fixtures(),
  });
  await app.waitFor("text:/视频下载/");
  await app.press("label:打开菜单");
  expect(app.shows("id:sg-shell-drawer")).toBe(true);
  const bg = app.viewStyle("id:sg-shell-drawer")?.backgroundColor ?? "";
  expect(bg.endsWith("ff")).toBe(true);
});

test("Android 返回键：子应用内返回首页而不是退出应用", async () => {
  const app = await open("./App.tsx", {
    platform: "android",
    width: 390,
    height: 844,
    modules: {
      process: {
        default: {
          env: { HOME: "/tmp", GAUBEE_X_SKIP_LOGIN: "1", GAUBEE_X_TOKEN: "test-token" },
        },
      },
    },
    network: fixtures(),
  });
  await app.waitFor("text:/视频下载/");
  await app.press("id:settings");
  await app.waitFor("本地包");
  await app.back();
  await app.waitFor("text:/个人多端工具入口/");
  // 页面转场（退出克隆 ~200ms）结束后，旧页面卸载
  await app.waitUntil(() => !app.shows("id:page-settings"), { timeout: 2000 });
  expect(app.shows("id:home")).toBe(true);
});

test("Android 返回键：抽屉打开时先关抽屉，再返回首页", async () => {
  const app = await open("./App.tsx", {
    platform: "android",
    width: 390,
    height: 844,
    modules: {
      process: {
        default: {
          env: { HOME: "/tmp", GAUBEE_X_SKIP_LOGIN: "1", GAUBEE_X_TOKEN: "test-token" },
        },
      },
    },
    network: fixtures(),
  });
  await app.waitFor("text:/视频下载/");
  await app.press("id:settings");
  await app.waitFor("本地包");
  await app.press("label:打开菜单");
  expect(app.shows("id:sg-shell-drawer")).toBe(true);
  await app.back();
  await app.waitUntil(() => !app.shows("id:sg-shell-drawer"), { timeout: 2000 });
  // 抽屉先关闭，onBack 不被调用：仍停留在设置页
  expect(app.shows("id:page-settings")).toBe(true);
  await app.back();
  await app.waitFor("text:/个人多端工具入口/");
  await app.waitUntil(() => !app.shows("id:page-settings"), { timeout: 2000 });
  expect(app.shows("id:home")).toBe(true);
});

test("注销：设置页退出登录清除本地凭据并回到锁屏", async () => {
  const routes = {
    ...fixtures(),
    "POST https://auth.gaubee.com/auth/session": {
      status: 200,
      body: {
        session_token: STARS_VECTOR,
        expires_at: 4102444800,
        auth: "session",
        user: { login: "Gaubee", name: "G", avatar_url: null, owner: true },
      },
    },
    "POST https://auth.gaubee.com/auth/logout": { status: 200, body: { ok: true } },
  };
  const app = await open("./App.tsx", {
    platform: "web",
    width: 1180,
    height: 760,
    storage: { gaubee_x_token: "legacy-token" },
    network: routes,
  });
  await app.waitFor("text:/视频下载/");
  await app.press("id:settings");
  await app.waitFor("退出登录");
  await app.press("退出登录");
  await app.waitFor("用 GitHub 解锁");
  expect(app.shows("id:home")).toBe(false);
  expect(app.storage()["gaubee_x_token"]).toBeUndefined();
  expect(app.storage()["gaubee_x_auth"]).toBeUndefined();
});
