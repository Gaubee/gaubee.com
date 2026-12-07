//! 工具类应用的端到端无头测试：本地 HTTP 夹具 + 真实 UI 路径。
//!
//! 单独一个测试文件（独立进程）：数据地址是进程级环境变量，
//! 不与其它测试互相影响。

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Mutex, Once};

use nsh_app_gaubee_x::engine::stars::{days_ago, today_ymd, years_ago};
use nsh_core::Command;
use nsh_engine::{EngineConfig, Root};
use nsh_testing::Headless;

static SETUP: Once = Once::new();

/// 最近一次 PUT 的请求体（编辑应用提交后供断言）。
static LAST_PUT: Mutex<String> = Mutex::new(String::new());

const TAXONOMY: &str = r#"{"sections":[
  {"section":"AI","repos":["sveltejs/svelte","tokio-rs/tokio"]},
  {"section":"Web","repos":["sveltejs/svelte"]}
]}"#;

const DEPS: &str = r#"{"count":2,"repos":[
  {"repo":"gaubee/gaubee.com","deps":[{"name":"svelte","v":"5.0.0","sec":"frontend"},{"name":"zod","v":"4.0.0","sec":"lib"}]},
  {"repo":"gaubee/gaubee-x","deps":[{"name":"tokio","v":"1.0.0","sec":"rust"}]}
]}"#;

const DEPS_CHANGES: &str = r#"{"from":"2026-11-30","to":"2026-12-01","count":1,"repos":[
  {"repo":"gaubee/gaubee.com","changes":[{"name":"svelte","from":"4.0.0","to":"5.0.0","kind":"bumped"}]}
]}"#;

const X_POSTS: &str = r#"{"count":3,"items":[
  {"id":"1","author":"alice","kind":"liked","at":"2026-12-01","text":"svelte 5 runes","zh":"svelte 5 符文"},
  {"id":"2","author":"bob","kind":"posted","at":"2026-12-02","text":"https://github.com/sveltejs/svelte"},
  {"id":"3","author":"bob","kind":"bookmarked","at":"2026-12-03","text":"https://github.com/fresh/repo"}
]}"#;

const GRAPH: &str = r#"{"stats":{"projects":1,"techs":1,"stars":0,"edges":1},"nodes":[
  {"id":"project:gaubee.com","kind":"project","label":"gaubee.com"},
  {"id":"tech:svelte","kind":"tech","label":"svelte"}
],"edges":[
  {"from":"project:gaubee.com","rel":"uses","to":"tech:svelte","meta":{"version":"5","section":"frontend"}}
]}"#;

const REPOS: &str = r#"[
  {"full_name":"Gaubee/gaubee.com","name":"gaubee.com","description":"博客","private":false,"language":"TypeScript","stargazers_count":3,"pushed_at":"2026-12-01T00:00:00Z","default_branch":"main"},
  {"full_name":"Gaubee/gaubee-x","name":"gaubee-x","description":"Dream for [OpenSpec](https://github.com/Fission-AI/OpenSpec)","private":true,"language":"Rust","stargazers_count":0,"pushed_at":"2026-12-03T00:00:00Z","default_branch":"main"},
  {"full_name":"Gaubee/keei-test-superagent-e2e-fixture","name":"keei-test-superagent-e2e-fixture","description":"","private":false,"stargazers_count":0,"pushed_at":"2026-12-04T00:00:00Z","default_branch":"main"}
]"#;

const COMMITS: &str = r#"[{"sha":"abcdef1234567","commit":{"message":"fix: 初始化\n\nbody","author":{"name":"Gaubee","date":"2026-12-01T00:00:00Z"}}}]"#;

// API 原始顺序刻意把文件排在目录前：工作区必须显示为「目录在前、再按名称」。
// （`.vscode` 夹在文件中间的完整排序由 engine 单测覆盖。）
const CONTENTS_ROOT: &str = r#"[
  {"name":"README.md","path":"README.md","type":"file","size":12},
  {"name":"src","path":"src","type":"dir"}
]"#;

const CONTENTS_SRC: &str = r#"[{"name":"main.ts","path":"src/main.ts","type":"file","size":7}]"#;

/// 子目录文件：base64 的 "console"（7 字节），用于选择器进入 src 后读取。
const MAIN_FILE: &str = r#"{"name":"main.ts","path":"src/main.ts","type":"file","size":7,"sha":"mainsha","encoding":"base64","content":"Y29uc29sZQ=="}"#;

const README_FILE: &str = r#"{"name":"README.md","path":"README.md","type":"file","size":12,"sha":"oldsha","encoding":"base64","content":"aGVsbG8gcmVhZG1l"}"#;

/// Contents PUT 的提交响应：新 blob sha + commit sha / html_url。
const COMMIT_RESULT: &str = r#"{"content":{"sha":"newsha"},"commit":{"sha":"1234567abcdef","html_url":"https://github.com/Gaubee/gaubee.com/commit/1234567abcdef"}}"#;

/// GitHub `/repos/{repo}/readme`：content 带换行，验证解码前忽略空白。
const README_API: &str =
    r#"{"name":"README.md","path":"README.md","encoding":"base64","content":"aGVsbG8gcmVh\nZG1l"}"#;

const ISSUES_OPEN: &str = r#"[
  {"number":12,"title":"修复 bug","state":"open","user":{"login":"Gaubee"},"comments":2,"labels":[{"name":"bug"}],"html_url":"https://github.com/Gaubee/gaubee.com/issues/12"},
  {"number":13,"title":"新功能","state":"open","pull_request":{"url":"https://api.github.com/repos/Gaubee/gaubee.com/pulls/13"},"html_url":"https://github.com/Gaubee/gaubee.com/pull/13"}
]"#;

const ISSUES_CLOSED: &str = r#"[
  {"number":14,"title":"已关闭的问题","state":"closed","comments":0,"html_url":"https://github.com/Gaubee/gaubee.com/issues/14"}
]"#;

/// 日期相对今天生成，保证时间线 / 保鲜 / 漂移的窗口稳定。
fn stars_fixture() -> String {
    let today = today_ymd();
    format!(
        r#"{{"repos":[
  {{"name":"sveltejs/svelte","url":"https://github.com/sveltejs/svelte","desc":"cybernetically enhanced web apps","lang":"TypeScript","stars":100,"order":1,"at":"{}","pushedAt":"{}","topics":["ai","web"],"archived":false}},
  {{"name":"tokio-rs/tokio","url":"https://github.com/tokio-rs/tokio","desc":"async runtime","lang":"Rust","stars":200,"order":2,"at":"{}","pushedAt":"{}","topics":["ai"],"archived":false}},
  {{"name":"old/archived","url":"","desc":"old project","lang":"Go","stars":5,"order":3,"at":"{}","pushedAt":"{}","topics":["legacy"],"archived":true}},
  {{"name":"old/stale","url":"","desc":"six years without a push","lang":"Go","stars":9,"order":4,"at":"{}","pushedAt":"{}","topics":["legacy"],"archived":false}}
]}}"#,
        days_ago(&today, 2),
        days_ago(&today, 1),
        days_ago(&today, 3),
        days_ago(&today, 1),
        days_ago(&today, 30),
        years_ago(&today, 6),
        days_ago(&today, 500),
        years_ago(&today, 6),
    )
}

/// 读取一条完整 HTTP 请求（头部 + Content-Length 指定的正文）。
fn read_request(stream: &mut std::net::TcpStream) -> (String, String) {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 4096];
    let head_end = loop {
        let read = stream.read(&mut chunk).unwrap_or(0);
        if read == 0 {
            return (String::new(), String::new());
        }
        buffer.extend_from_slice(&chunk[..read]);
        if let Some(position) = buffer.windows(4).position(|window| window == b"\r\n\r\n") {
            break position;
        }
    };
    let head = String::from_utf8_lossy(&buffer[..head_end]).to_string();
    let content_length = head
        .lines()
        .find_map(|line| {
            let (key, value) = line.split_once(':')?;
            key.eq_ignore_ascii_case("content-length")
                .then(|| value.trim().parse::<usize>().ok())
                .flatten()
        })
        .unwrap_or(0);
    let mut body = buffer[head_end + 4..].to_vec();
    while body.len() < content_length {
        let read = stream.read(&mut chunk).unwrap_or(0);
        if read == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..read]);
    }
    (head, String::from_utf8_lossy(&body).to_string())
}

/// 起一个持续应答的本地 HTTP 服务，并把数据地址写进环境变量（只做一次）。
fn fixtures() {
    SETUP.call_once(|| {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind fixture server");
        let addr = listener.local_addr().expect("fixture address");
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else {
                    continue;
                };
                let (head, request_body) = read_request(&mut stream);
                let method = head.split_whitespace().next().unwrap_or("");
                let target = head.split_whitespace().nth(1).unwrap_or("/");
                let path = target.split('?').next().unwrap_or("/");
                let (body, status) = if method == "PUT"
                    && (path == "/repos/Gaubee/gaubee.com/contents/README.md"
                        || path == "/repos/Gaubee/gaubee.com/contents/docs/new.md")
                {
                    if let Ok(mut last) = LAST_PUT.lock() {
                        *last = request_body;
                    }
                    (COMMIT_RESULT.to_string(), "200 OK")
                } else if target
                    .starts_with("/repos/Gaubee/gaubee.com/issues?state=closed")
                {
                    (ISSUES_CLOSED.to_string(), "200 OK")
                } else {
                    match path {
                    "/stars.json" => (stars_fixture(), "200 OK"),
                    "/taxonomy.json" => (TAXONOMY.to_string(), "200 OK"),
                    "/deps.json" => (DEPS.to_string(), "200 OK"),
                    "/deps-changes.json" => (DEPS_CHANGES.to_string(), "200 OK"),
                    "/x.json" => (X_POSTS.to_string(), "200 OK"),
                    "/graph.json" => (GRAPH.to_string(), "200 OK"),
                    "/user/repos" => (REPOS.to_string(), "200 OK"),
                    "/repos/Gaubee/gaubee.com/commits" => (COMMITS.to_string(), "200 OK"),
                    "/repos/Gaubee/gaubee.com/contents" => (CONTENTS_ROOT.to_string(), "200 OK"),
                    "/repos/Gaubee/gaubee.com/issues" => (ISSUES_OPEN.to_string(), "200 OK"),
                    "/repos/Gaubee/gaubee.com/contents/src" => {
                        (CONTENTS_SRC.to_string(), "200 OK")
                    }
                    "/repos/Gaubee/gaubee.com/contents/src/main.ts" => {
                        (MAIN_FILE.to_string(), "200 OK")
                    }
                    "/repos/Gaubee/gaubee.com/contents/README.md" => {
                        (README_FILE.to_string(), "200 OK")
                    }
                    "/repos/Gaubee/gaubee.com/readme" => (README_API.to_string(), "200 OK"),
                    "/repos/sveltejs/svelte/readme" => (README_API.to_string(), "200 OK"),
                        _ => ("not found".to_string(), "404 Not Found"),
                    }
                };
                let response = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        // 进程级环境变量：本文件的所有测试共用同一份夹具，且在任何引擎线程启动前设置。
        unsafe {
            std::env::set_var("GAUBEE_X_STARS_URL", format!("http://{addr}/stars.json"));
            std::env::set_var(
                "GAUBEE_X_TAXONOMY_URL",
                format!("http://{addr}/taxonomy.json"),
            );
            std::env::set_var("GAUBEE_X_DEPS_URL", format!("http://{addr}/deps.json"));
            std::env::set_var(
                "GAUBEE_X_DEPS_CHANGES_URL",
                format!("http://{addr}/deps-changes.json"),
            );
            std::env::set_var("GAUBEE_X_X_URL", format!("http://{addr}/x.json"));
            std::env::set_var("GAUBEE_X_GRAPH_URL", format!("http://{addr}/graph.json"));
            std::env::set_var("GAUBEE_X_GITHUB_API", format!("http://{addr}"));
            std::env::set_var("GAUBEE_X_TOKEN", "test-token");
        }
    });
}

fn start() -> Headless {
    static SKIP_LOGIN: std::sync::Once = std::sync::Once::new();
    SKIP_LOGIN.call_once(|| {
        // SAFETY: tests in one binary set the same value once, before any app starts.
        unsafe { std::env::set_var("GAUBEE_X_SKIP_LOGIN", "1") };
    });
    Headless::start(EngineConfig::new(Root::of::<nsh_app_gaubee_x::App>()))
        .expect("headless engine starts")
}

#[test]
fn load_search_and_language_filter_work_through_the_ui() -> Result<(), String> {
    fixtures();
    let mut app = start();

    app.wait_for("收藏")?;
    app.press("id:stars-search")?;

    // 线程 + 槽 + 200ms 轮询：状态必须离开「加载中…」。
    app.wait_for_within("已加载 4 个收藏", std::time::Duration::from_secs(10))?;
    app.wait_for("命中 4 个（最多显示 200）")?;
    app.wait_for("TypeScript（1）")?;
    app.wait_for("Rust（1）")?;

    // 关键词过滤。
    app.type_text("关键词，空格分隔多个词", "svelte")?;
    app.wait_for("命中 1 个（最多显示 200）")?;
    assert!(app.shows("sveltejs/svelte"));
    assert!(!app.shows("tokio-rs/tokio"));

    // 清空关键词，按语言过滤。
    app.clear("text:svelte")?;
    app.wait_for("命中 4 个（最多显示 200）")?;
    app.press("Rust（1）")?;
    app.wait_for("命中 1 个（最多显示 200）")?;
    assert!(app.shows("tokio-rs/tokio"));
    assert!(!app.shows("sveltejs/svelte"));

    Ok(())
}

#[test]
fn star_apps_render_their_reports() -> Result<(), String> {
    fixtures();
    let mut app = start();

    // 先在收藏速查里载入共享数据。
    app.wait_for("收藏")?;
    app.press("id:stars-search")?;
    app.wait_for_within("已加载 4 个收藏", std::time::Duration::from_secs(10))?;

    // 收藏序号：纯数字按 order 反查；追加数字时卡片必须跟着更新（回砖 #1 的回归）。
    app.press("id:stars-tab-order")?;
    app.type_text("输入收藏序号（如 1836）或仓库名", "1")?;
    app.wait_for("#1 sveltejs/svelte")?;
    app.type_text("text:1", "2")?;
    app.wait_for("没有 #12 这个收藏序号（当前 1–4）")?;
    app.clear("text:12")?;
    app.type_text("输入收藏序号（如 1836）或仓库名", "2")?;
    app.wait_for("#2 tokio-rs/tokio")?;

    // 收藏保鲜：已归档与 5 年未推送分开统计。
    app.press("id:stars-tab-stale")?;
    app.wait_for("已归档（1）")?;
    app.wait_for("5 年未推送（1）")?;
    assert!(app.shows("old/archived"));
    assert!(app.shows("old/stale"));

    // 分类浏览：分类数据按需加载。
    app.press("id:stars-tab-browse")?;
    app.wait_for("AI（2）")?;
    app.wait_for("Web（1）")?;

    // 收藏时间线：2 天前的那一天在 120 天窗口内。
    app.press("id:stars-tab-timeline")?;
    app.wait_for("最近 120 天，每天新增与期末累计。")?;
    assert!(app.shows(&days_ago(&today_ymd(), 2)));

    // 兴趣漂移：ai 在最近窗口出现 2 次。
    app.press("id:stars-tab-drift")?;
    app.wait_for("主题")?;
    assert!(app.shows("ai"));

    // 星标周流向：默认 7 天窗口，svelte 归 Web、tokio 归 AI。
    app.press("id:stars-tab-flow")?;
    app.wait_for("最近 7 天新增 2 个，按策展分类：")?;
    app.wait_for("AI")?;
    app.wait_for("Web")?;
    // 切到 30 天：归档仓库（30 天前）进入窗口，归未分类。
    app.press("30 天")?;
    app.wait_for("最近 30 天新增 3 个，按策展分类：")?;
    app.wait_for("未分类")?;

    // README 速览：空查询提示 → 搜索候选 → 拉取本地夹具 README。
    app.press("id:stars-tab-readme")?;
    app.wait_for("输入关键词搜索收藏仓库。")?;
    app.type_text("搜索收藏仓库，然后点「看 README」", "svelte")?;
    app.wait_for("命中 1 个，显示前 15 个")?;
    assert!(app.shows("sveltejs/svelte"));
    app.press("看 README")?;
    app.wait_for_within(
        "sveltejs/svelte 的 README（前 4000 字）",
        std::time::Duration::from_secs(10),
    )?;
    assert!(app.shows("hello readme"));

    Ok(())
}

#[test]
fn deps_x_tech_and_llm_apps_render_their_reports() -> Result<(), String> {
    fixtures();
    let mut app = start();

    // 依赖溯源。
    app.wait_for("依赖溯源")?;
    app.press("id:deps-why")?;
    app.wait_for_within("已加载 2 个公开项目", std::time::Duration::from_secs(10))?;
    app.type_text("输入包名，如 svelte、zod、@codemirror/view", "svelte")?;
    app.wait_for("1 个公开项目用到")?;
    assert!(app.shows("gaubee/gaubee.com"));
    assert!(app.shows("svelte@5.0.0"));

    app.press("id:back")?;

    // 依赖变更。
    app.press("id:deps-digest")?;
    app.wait_for("快照 2026-11-30 → 2026-12-01，1 个公开项目有变化。")?;
    assert!(app.shows("svelte 4.0.0→5.0.0"));

    app.press("id:back")?;

    // X 动态：搜索、作者、收藏交叉合并在一个应用里。
    app.press("id:x-search")?;
    app.wait_for_within("已加载 3 条动态", std::time::Duration::from_secs(10))?;
    app.type_text("搜索 X 动态正文与译文，空格分隔多关键词", "符文")?;
    app.wait_for("命中 1 条")?;
    assert!(app.shows("svelte 5 符文"));

    // X 作者榜：点作者展开动态。
    app.press("id:x-tab-authors")?;
    app.wait_for("@bob")?;
    app.press("@bob")?;
    app.wait_for("@bob 的动态")?;

    // 收藏 × X：共享的 stars / x 数据已经加载。
    app.press("id:x-tab-cross")?;
    app.wait_for_within("已加载 4 个收藏", std::time::Duration::from_secs(10))?;
    app.wait_for("已加载 3 条动态")?;
    app.wait_for("收藏 4 · X 3 条 · 交叉命中 1 个仓库 / 1 条动态 · 未收藏候选 1")?;
    assert!(app.shows("sveltejs/svelte"));
    assert!(app.shows("fresh/repo"));

    app.press("id:back")?;

    // 技术采用。
    app.press("id:tech-adoption")?;
    app.wait_for_within(
        "已加载 1 个技术、1 个项目",
        std::time::Duration::from_secs(10),
    )?;
    // 加载完成后、输入前：概览显示真实计数，不能再出现 0 的矛盾文案。
    app.wait_for("图谱里有 1 个技术、1 个公开项目。")?;
    assert!(!app.shows("图谱里有 0 个技术、0 个公开项目。"));
    app.type_text("技术名或项目名，如 svelte", "svelte")?;
    app.wait_for("技术 → 项目")?;
    assert!(app.shows("gaubee.com"));
    assert!(app.shows("5 · frontend"));

    app.press("id:back")?;

    // LLM 内存估算：默认参数。
    app.press("id:llm-mem-fit")?;
    app.wait_for("合计 9.29 GB / 可用 16 GB → 宽松")?;

    Ok(())
}

#[test]
fn github_edit_reads_and_commits_a_file() -> Result<(), String> {
    fixtures();
    let mut app = start();

    // 统一 GitHub 工作区：选中仓库后切到编辑 tab。
    app.wait_for("GitHub")?;
    app.press("id:github")?;
    app.wait_for_within("已加载 3 个仓库", std::time::Duration::from_secs(10))?;
    app.press("Gaubee/gaubee.com")?;
    app.wait_for_within("已加载 1 条提交", std::time::Duration::from_secs(10))?;
    app.press("id:github-tab-edit")?;
    app.wait_for("读取单个文件并提交 · repo scope")?;
    app.wait_for("Gaubee/gaubee.com")?;
    app.press("id:github-edit-read")?;
    app.wait_for_within(
        "已读取 README.md（12 字）",
        std::time::Duration::from_secs(10),
    )?;
    // 编辑框是原生 input，`shows` 看不到它的值；后面的 PUT 正文断言会验证。
    app.type_text("id:github-edit-content", " edited")?;
    app.press("id:github-edit-submit")?;
    app.wait_for_within("已提交 1234567", std::time::Duration::from_secs(10))?;
    app.wait_for("在 GitHub 打开提交")?;

    // 夹具记录了 PUT 请求体：旧 sha、默认提交说明与 base64 正文都要正确。
    let last = LAST_PUT.lock().map(|body| body.clone()).unwrap_or_default();
    let value: serde_json::Value =
        serde_json::from_str(&last).map_err(|error| format!("PUT 请求体不是 JSON：{error}"))?;
    assert_eq!(value["message"], "更新 README.md");
    assert_eq!(value["sha"], "oldsha");
    let encoded = value["content"]
        .as_str()
        .ok_or_else(|| "PUT 请求体缺少 content".to_string())?;
    use base64::Engine as _;
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|error| format!("content 不是 base64：{error}"))?;
    let text =
        String::from_utf8(decoded).map_err(|error| format!("content 不是 UTF-8：{error}"))?;
    assert_eq!(text, "hello readme edited");

    // 新建模式：先填新路径 → 点「新建」清空正文/sha 并生成默认说明 → 输入内容 → 提交。
    app.clear("id:github-edit-path")?;
    app.type_text("id:github-edit-path", "docs/new.md")?;
    app.press("id:github-edit-new")?;
    app.wait_for("新建模式：输入内容后点提交（文件已存在会失败）")?;

    // 新建模式下改路径但未重新点「新建」：沿用改变提醒，不能误提交。
    app.clear("id:github-edit-path")?;
    app.type_text("id:github-edit-path", "docs/other.md")?;
    app.wait_for("仓库或路径已改变，请重新读取或重新新建后再提交。")?;
    app.clear("id:github-edit-path")?;
    app.type_text("id:github-edit-path", "docs/new.md")?;
    assert!(!app.shows("仓库或路径已改变，请重新读取或重新新建后再提交。"));

    app.type_text("id:github-edit-content", "new file body")?;
    app.press("id:github-edit-submit")?;
    app.wait_for_within(
        "已新建 docs/new.md（提交 1234567）",
        std::time::Duration::from_secs(10),
    )?;

    // 第二次 PUT：新建文件不带 sha，说明按路径生成，正文是新输入的内容。
    let last = LAST_PUT.lock().map(|body| body.clone()).unwrap_or_default();
    let value: serde_json::Value =
        serde_json::from_str(&last).map_err(|error| format!("PUT 请求体不是 JSON：{error}"))?;
    assert_eq!(value["message"], "新建 docs/new.md");
    assert!(
        value.get("sha").is_none(),
        "新建文件请求体不能带 sha：{value}"
    );
    let encoded = value["content"]
        .as_str()
        .ok_or_else(|| "PUT 请求体缺少 content".to_string())?;
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|error| format!("content 不是 base64：{error}"))?;
    let text =
        String::from_utf8(decoded).map_err(|error| format!("content 不是 UTF-8：{error}"))?;
    assert_eq!(text, "new file body");

    Ok(())
}

#[test]
fn github_edit_picker_without_repo_shows_a_hint() -> Result<(), String> {
    fixtures();
    let mut app = start();

    // 未选仓库：编辑 tab 给统一的「先选仓库」空态，不渲染选择器。
    app.wait_for("GitHub")?;
    app.press("id:github")?;
    app.wait_for_within("已加载 3 个仓库", std::time::Duration::from_secs(10))?;
    app.press("id:github-tab-edit")?;
    app.wait_for("还没有选择仓库")?;
    assert!(!app.shows("编辑文件"));
    assert!(!app.shows("2 项"));

    Ok(())
}

#[test]
fn github_edit_picker_browses_dirs_and_reads_a_file() -> Result<(), String> {
    fixtures();
    let mut app = start();

    // 统一 GitHub 工作区：选中仓库后切到编辑 tab。
    app.wait_for("GitHub")?;
    app.press("id:github")?;
    app.wait_for_within("已加载 3 个仓库", std::time::Duration::from_secs(10))?;
    app.press("Gaubee/gaubee.com")?;
    app.wait_for_within("已加载 1 条提交", std::time::Duration::from_secs(10))?;
    app.press("id:github-tab-edit")?;
    app.wait_for("读取单个文件并提交 · repo scope")?;

    // 编辑：展开文件选择器 → 从仓库根目录加载。
    app.press("id:github-edit-picker-toggle")?;
    app.wait_for_within("2 项", std::time::Duration::from_secs(10))?;
    assert!(app.shows("📁 src"));
    assert!(app.shows("📄 README.md"));

    // 进入 src → 父级返回 → 再进入 → 点 main.ts 回填并读取。
    app.press("📁 src")?;
    app.wait_for_within("1 项", std::time::Duration::from_secs(10))?;
    assert!(app.shows("📄 main.ts"));

    app.press("id:github-edit-picker-parent")?;
    app.wait_for_within("2 项", std::time::Duration::from_secs(10))?;
    app.press("📁 src")?;
    app.wait_for_within("1 项", std::time::Duration::from_secs(10))?;
    app.press("📄 main.ts")?;
    app.wait_for_within(
        "已读取 src/main.ts（7 字）",
        std::time::Duration::from_secs(10),
    )?;
    // 选中文件后选择器收起，回到编辑器。
    app.wait_for_gone("id:github-edit-picker", std::time::Duration::from_secs(5))?;

    Ok(())
}

#[test]
fn github_repos_commits_and_files_work_through_the_ui() -> Result<(), String> {
    fixtures();
    let mut app = start();

    // 统一 GitHub 工作区：仓库列表 → 概览/最近提交。
    app.wait_for("GitHub")?;
    app.press("id:github")?;
    app.wait_for_within("已加载 3 个仓库", std::time::Duration::from_secs(10))?;
    assert!(app.shows("Gaubee/gaubee.com"));
    app.press("Gaubee/gaubee.com")?;
    app.wait_for_within("已加载 1 条提交", std::time::Duration::from_secs(10))?;
    assert!(app.shows("fix: 初始化"));

    // 文件：同一个工作区切 tab，自动加载已选仓库根目录。
    // 夹具刻意把文件排在目录前：工作区显示必须目录优先。
    app.press("id:github-tab-files")?;
    app.wait_for_within("2 项", std::time::Duration::from_secs(10))?;
    assert!(app.shows("src"));
    assert!(app.shows("README.md"));
    let listed = app.screen().texts();
    let dir_at = listed.iter().position(|text| *text == "src");
    let file_at = listed.iter().position(|text| *text == "README.md");
    assert!(
        matches!((dir_at, file_at), (Some(dir), Some(file)) if dir < file),
        "目录应排在文件前：{listed:?}"
    );
    app.press("README.md")?;
    app.wait_for_within(
        "已读取 README.md（12 字）",
        std::time::Duration::from_secs(10),
    )?;
    assert!(app.shows("hello readme"));
    app.press("id:github-file-back")?;
    app.press("src")?;
    app.wait_for_within("1 项", std::time::Duration::from_secs(10))?;
    assert!(app.shows("main.ts"));

    // Issues / PR：打开 → 已关闭切换。
    app.press("id:github-tab-issues")?;
    app.wait_for_within("已加载 2 条", std::time::Duration::from_secs(10))?;
    assert!(app.shows("修复 bug"));
    assert!(app.shows("PR"));
    app.press("已关闭")?;
    app.wait_for_within("已加载 1 条", std::time::Duration::from_secs(10))?;
    assert!(app.shows("已关闭的问题"));

    Ok(())
}

/// 在终端输入框里输入一条命令并点「运行」。
fn run_terminal_command(app: &mut Headless, command: &str) -> Result<(), String> {
    app.type_text("id:terminal-input", command)?;
    app.press("id:terminal-run")
}

#[test]
fn terminal_runs_app_commands_through_the_ui() -> Result<(), String> {
    fixtures();
    let mut app = start();

    // 先在统一 GitHub 工作区里选中夹具仓库（终端共用这个槽）。
    app.wait_for("GitHub")?;
    app.press("id:github")?;
    app.wait_for_within("已加载 3 个仓库", std::time::Duration::from_secs(10))?;
    app.press("Gaubee/gaubee.com")?;
    app.wait_for_within("已加载 1 条提交", std::time::Duration::from_secs(10))?;
    app.press("id:back")?;

    // 终端：面板明确说明不是系统 shell，并显示共享仓库。
    app.press("id:terminal")?;
    app.wait_for("text:/应用命令面板/")?;
    app.wait_for("text:/共享仓库：/")?;

    // help：每条命令单独一行，命令与说明用 — 分隔（窄屏不再依赖空格列对齐），
    // 并说明不是 shell。
    run_terminal_command(&mut app, "help")?;
    app.wait_for("text:/> help/")?;
    app.wait_for("text:/help — 显示这份帮助/")?;
    app.wait_for("text:/json format <text> — 本地格式化 JSON/")?;
    app.wait_for("text:/不是系统 shell/")?;

    // repo：读取共享仓库槽。
    run_terminal_command(&mut app, "repo")?;
    app.wait_for("text:/> repo/")?;
    app.wait_for("text:/当前仓库：Gaubee/")?;

    // ls：Contents API 的本地夹具，目录在前并显示类型与大小。
    run_terminal_command(&mut app, "ls")?;
    app.wait_for_within(
        "text:/（根目录） · 2 项/",
        std::time::Duration::from_secs(10),
    )?;
    app.wait_for("text:/\\[目录\\] src/")?;
    app.wait_for("text:/\\[文件\\] README/")?;

    // cat：读取正文并在日志里展示。
    run_terminal_command(&mut app, "cat README.md")?;
    app.wait_for_within("text:/hello readme/", std::time::Duration::from_secs(10))?;
    app.wait_for("text:/hello readme/")?;

    // readme：README API，标注前 4000 字。
    run_terminal_command(&mut app, "readme")?;
    app.wait_for_within("text:/前 4000 字/", std::time::Duration::from_secs(10))?;

    // json format：本地 serde_json，不发网络。
    run_terminal_command(&mut app, r#"json format {"a":1}"#)?;
    app.wait_for("text:/JSON 格式化结果/")?;
    app.wait_for("text:/\"a\": 1/")?;

    // 未知命令：中文提示 + 指向 help。
    run_terminal_command(&mut app, "nope")?;
    app.wait_for("text:/未知命令：nope/")?;
    app.wait_for("text:/输入 help 查看可用命令。/")?;

    // use：设置共享仓库，随后 repo 读到新值。
    run_terminal_command(&mut app, "use sveltejs/svelte")?;
    app.wait_for("text:/已切换仓库：sveltejs/")?;
    run_terminal_command(&mut app, "repo")?;
    app.wait_for("text:/当前仓库：sveltejs/")?;

    // 长日志后自动滚到底：scroll_to_end 由 core 按内容高度解析为 y > 0 的 ScrollTo。
    let scrolled_to_latest = app
        .screen()
        .commands()
        .iter()
        .any(|(_, command)| matches!(command, Command::ScrollTo { y, .. } if y.0 > 0.0));
    assert!(scrolled_to_latest, "追加长日志后应自动滚到底部");

    // clear：清空日志，重新显示占位文案。
    run_terminal_command(&mut app, "clear")?;
    app.wait_for("text:/输出会显示在这里。/")?;

    Ok(())
}

#[test]
fn terminal_without_repo_gives_hints_without_requests() -> Result<(), String> {
    fixtures();
    let mut app = start();

    app.wait_for("终端")?;
    app.press("id:terminal")?;
    app.wait_for("text:/应用命令面板/")?;

    // 未选仓库：网络命令只给提示，不发起请求。
    run_terminal_command(&mut app, "ls")?;
    app.wait_for("text:/> ls/")?;
    app.wait_for("text:/未选择仓库：先运行 use/")?;
    run_terminal_command(&mut app, "cat README.md")?;
    app.wait_for("text:/> cat README.md/")?;
    app.wait_for("text:/未选择仓库：先运行 use/")?;
    run_terminal_command(&mut app, "readme")?;
    app.wait_for("text:/> readme/")?;
    app.wait_for("text:/未选择仓库：先运行 use/")?;

    // use 格式错误：给用法，不写共享槽。
    run_terminal_command(&mut app, "use bad")?;
    app.wait_for("text:/> use bad/")?;
    app.wait_for("text:/用法：use/")?;

    Ok(())
}

#[test]
fn github_workspace_filters_and_temp_group() -> Result<(), String> {
    fixtures();
    let mut app = start();

    app.wait_for("GitHub")?;
    app.press("id:github")?;
    app.wait_for_within("已加载 3 个仓库", std::time::Duration::from_secs(10))?;
    assert!(app.shows("临时仓库 · 1 个"));
    assert!(!app.shows("keei-test-superagent-e2e-fixture"));

    // 临时仓库默认折叠；展开后出现。
    app.press("临时仓库 · 1 个")?;
    app.wait_for_within(
        "Gaubee/keei-test-superagent-e2e-fixture",
        std::time::Duration::from_secs(5),
    )?;
    app.press("临时仓库 · 1 个")?;
    app.wait_for_gone(
        "Gaubee/keei-test-superagent-e2e-fixture",
        std::time::Duration::from_secs(5),
    )?;

    // 搜索只留匹配项。
    app.type_text("id:github-repo-search", "gaubee-x")?;
    app.wait_for_within("Gaubee/gaubee-x", std::time::Duration::from_secs(5))?;
    assert!(!app.shows("Gaubee/gaubee.com"));

    // 私有筛选只留 private。
    app.clear("id:github-repo-search")?;
    app.press("id:github-filter-private")?;
    app.wait_for_within("Gaubee/gaubee-x", std::time::Duration::from_secs(5))?;
    assert!(!app.shows("Gaubee/gaubee.com"));

    Ok(())
}

#[test]
fn video_app_opens_and_validates_empty_link() -> Result<(), String> {
    let mut app = start();
    app.wait_for("视频下载")?;
    app.press("id:x-video-download")?;
    app.wait_for("粘贴链接开始解析")?;
    app.wait_for("支持 X 与 YouTube  ·  自动识别来源  ·  保存到下载文件夹")?;
    // 空输入是提示而不是失败：标题「请输入链接」，且不给无效的「重试」。
    app.press("id:video-parse")?;
    app.wait_for("请输入链接")?;
    app.wait_for("请输入 X 或 YouTube 链接")?;
    assert!(!app.shows("链接无法识别"));
    assert!(!app.shows("重试"));
    Ok(())
}

#[test]
fn github_overview_shows_a_primary_action_and_language_metadata() -> Result<(), String> {
    fixtures();
    let mut app = start();

    app.wait_for("GitHub")?;
    app.press("id:github")?;
    app.wait_for_within("已加载 3 个仓库", std::time::Duration::from_secs(10))?;
    // 仓库行：语言有值时照常显示，语义未变。
    app.wait_for("TypeScript · ★3 · 2026-12-01")?;
    app.press("Gaubee/gaubee.com")?;
    app.wait_for_within("已加载 1 条提交", std::time::Duration::from_secs(10))?;

    // 概览：主操作「浏览文件」与次级操作、仓库描述都在。
    app.wait_for("浏览文件")?;
    app.wait_for("在 GitHub 打开")?;
    app.wait_for("博客")?;

    // 主操作可用：直接切到文件 tab。
    app.press("id:github-repo-files")?;
    app.wait_for_within("2 项", std::time::Duration::from_secs(10))?;

    Ok(())
}

#[test]
fn github_repo_without_language_or_description_uses_readable_placeholders() -> Result<(), String> {
    fixtures();
    let mut app = start();

    app.wait_for("GitHub")?;
    app.press("id:github")?;
    app.wait_for_within("已加载 3 个仓库", std::time::Duration::from_secs(10))?;
    // 临时仓库 fixture 没有 language：行内元数据显示「未标注」，不出现「? ·」。
    app.press("临时仓库 · 1 个")?;
    app.wait_for_within(
        "Gaubee/keei-test-superagent-e2e-fixture",
        std::time::Duration::from_secs(5),
    )?;
    assert!(app.shows("未标注 · ★0 · 2026-12-04"));
    assert!(
        !app.screen().texts().iter().any(|text| text.starts_with("? · ")),
        "不应出现字面 ? 语言占位：{:?}",
        app.screen().texts()
    );

    // 无描述仓库的概览卡：给明确空态，而不是标题与元数据之间的空洞。
    app.press("Gaubee/keei-test-superagent-e2e-fixture")?;
    app.wait_for("暂无仓库描述")?;

    Ok(())
}

#[test]
fn github_descriptions_render_without_markdown_link_targets() -> Result<(), String> {
    fixtures();
    let mut app = start();

    app.wait_for("GitHub")?;
    app.press("id:github")?;
    app.wait_for_within("已加载 3 个仓库", std::time::Duration::from_secs(10))?;
    // 列表行：描述里的 `[OpenSpec](https://…)` 剥成纯文字。
    app.wait_for("Dream for OpenSpec")?;
    assert!(
        !app.screen().texts().iter().any(|text| text.contains("](https")),
        "列表不应直出 Markdown 链接目标：{:?}",
        app.screen().texts()
    );

    // 概览卡共用同一份剥离逻辑（该仓库没有提交夹具，等概览操作出现即可）。
    app.press("Gaubee/gaubee-x")?;
    app.wait_for_within("浏览文件", std::time::Duration::from_secs(10))?;
    assert!(app.shows("Dream for OpenSpec"));
    assert!(
        !app.screen().texts().iter().any(|text| text.contains("](https")),
        "概览不应直出 Markdown 链接目标：{:?}",
        app.screen().texts()
    );

    Ok(())
}
