//! 收藏速查的端到端无头测试：本地 HTTP 夹具 + 真实 UI 按钮路径。
//!
//! 单独一个测试文件（独立进程）：`GAUBEE_X_STARS_URL` 是进程级环境变量，
//! 不与其它测试互相影响。

use std::io::{Read, Write};
use std::net::TcpListener;

use nsh_engine::{EngineConfig, Root};
use nsh_testing::Headless;

const FIXTURE: &str = r#"{"repos":[
  {"name":"sveltejs/svelte","url":"https://github.com/sveltejs/svelte","desc":"cybernetically enhanced web apps","lang":"TypeScript","stars":100},
  {"name":"tokio-rs/tokio","url":"https://github.com/tokio-rs/tokio","desc":"async runtime","lang":"Rust","stars":200}
]}"#;

/// 起一个只应答一次的 HTTP 服务，返回夹具的 stars 地址。
fn serve_fixture_once() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind fixture server");
    let addr = listener.local_addr().expect("fixture address");
    std::thread::spawn(move || {
        let Ok((mut stream, _)) = listener.accept() else {
            return;
        };
        let mut request = [0u8; 4096];
        let _ = stream.read(&mut request);
        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            FIXTURE.len(),
            FIXTURE
        );
        let _ = stream.write_all(response.as_bytes());
    });
    format!("http://{addr}/stars.json")
}

#[test]
fn load_search_and_language_filter_work_through_the_ui() -> Result<(), String> {
    let stars_url = serve_fixture_once();
    // 进程级环境变量：本文件只有这一个测试，且在任何引擎线程启动前设置。
    unsafe { std::env::set_var("GAUBEE_X_STARS_URL", stars_url) };

    let mut app = Headless::start(EngineConfig::new(Root::of::<nsh_app_gaubee_x::App>()))
        .expect("headless engine starts");

    app.wait_for("收藏速查")?;
    app.press("收藏速查")?;
    app.wait_for("加载收藏")?;
    app.press("加载收藏")?;

    // 线程 + 槽 + 200ms 轮询：状态必须离开「加载中…」。
    app.wait_for_within("已加载 2 个收藏", std::time::Duration::from_secs(10))?;
    app.wait_for("命中 2 个（最多显示 200）")?;
    app.wait_for("TypeScript 1")?;
    app.wait_for("Rust 1")?;

    // 关键词过滤。
    app.type_text("关键词，空格分隔多个词", "svelte")?;
    app.wait_for("命中 1 个（最多显示 200）")?;
    assert!(app.shows("sveltejs/svelte"));
    assert!(!app.shows("tokio-rs/tokio"));

    // 清空关键词，按语言过滤。
    app.clear("text:svelte")?;
    app.wait_for("命中 2 个（最多显示 200）")?;
    app.press("Rust 1")?;
    app.wait_for("命中 1 个（最多显示 200）")?;
    assert!(app.shows("tokio-rs/tokio"));
    assert!(!app.shows("sveltejs/svelte"));

    Ok(())
}
