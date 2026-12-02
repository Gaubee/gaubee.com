//! 收藏类应用的端到端无头测试：本地 HTTP 夹具 + 真实 UI 路径。
//!
//! 单独一个测试文件（独立进程）：数据地址是进程级环境变量，
//! 不与其它测试互相影响。

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Once;

use nsh_app_gaubee_x::engine::stars::{days_ago, today_ymd, years_ago};
use nsh_engine::{EngineConfig, Root};
use nsh_testing::Headless;

static SETUP: Once = Once::new();

const TAXONOMY: &str = r#"{"sections":[
  {"section":"AI","repos":["sveltejs/svelte","tokio-rs/tokio"]},
  {"section":"Web","repos":["sveltejs/svelte"]}
]}"#;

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
                let mut request = [0u8; 4096];
                let read = stream.read(&mut request).unwrap_or(0);
                let request = String::from_utf8_lossy(&request[..read]);
                let path = request.split_whitespace().nth(1).unwrap_or("/");
                let (body, status) = match path {
                    "/stars.json" => (stars_fixture(), "200 OK"),
                    "/taxonomy.json" => (TAXONOMY.to_string(), "200 OK"),
                    _ => ("not found".to_string(), "404 Not Found"),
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
        }
    });
}

fn start() -> Headless {
    Headless::start(EngineConfig::new(Root::of::<nsh_app_gaubee_x::App>()))
        .expect("headless engine starts")
}

#[test]
fn load_search_and_language_filter_work_through_the_ui() -> Result<(), String> {
    fixtures();
    let mut app = start();

    app.wait_for("收藏速查")?;
    app.press("收藏速查")?;
    app.wait_for("加载收藏")?;
    app.press("加载收藏")?;

    // 线程 + 槽 + 200ms 轮询：状态必须离开「加载中…」。
    app.wait_for_within("已加载 4 个收藏", std::time::Duration::from_secs(10))?;
    app.wait_for("命中 4 个（最多显示 200）")?;
    app.wait_for("TypeScript 1")?;
    app.wait_for("Rust 1")?;

    // 关键词过滤。
    app.type_text("关键词，空格分隔多个词", "svelte")?;
    app.wait_for("命中 1 个（最多显示 200）")?;
    assert!(app.shows("sveltejs/svelte"));
    assert!(!app.shows("tokio-rs/tokio"));

    // 清空关键词，按语言过滤。
    app.clear("text:svelte")?;
    app.wait_for("命中 4 个（最多显示 200）")?;
    app.press("Rust 1")?;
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
    app.wait_for("收藏速查")?;
    app.press("收藏速查")?;
    app.press("加载收藏")?;
    app.wait_for_within("已加载 4 个收藏", std::time::Duration::from_secs(10))?;

    // 收藏序号：纯数字按 order 反查。
    app.press("收藏序号")?;
    app.type_text("输入收藏序号（如 1836）或仓库名", "2")?;
    app.wait_for("#2 tokio-rs/tokio")?;

    // 收藏保鲜：已归档与 5 年未推送分开统计。
    app.press("收藏保鲜")?;
    app.wait_for("已归档（1）")?;
    app.wait_for("5 年未推送（1）")?;
    assert!(app.shows("old/archived"));
    assert!(app.shows("old/stale"));

    // 分类浏览：分类数据按需加载。
    app.press("分类浏览")?;
    app.wait_for("加载分类")?;
    app.press("加载分类")?;
    app.wait_for("AI（2）")?;
    app.wait_for("Web（1）")?;

    // 收藏时间线：2 天前的那一天在 120 天窗口内。
    app.press("收藏时间线")?;
    app.wait_for("最近 120 天，每天新增与期末累计。")?;
    assert!(app.shows(&days_ago(&today_ymd(), 2)));

    // 兴趣漂移：ai 在最近窗口出现 2 次。
    app.press("兴趣漂移")?;
    app.wait_for("主题")?;
    assert!(app.shows("ai"));

    Ok(())
}
