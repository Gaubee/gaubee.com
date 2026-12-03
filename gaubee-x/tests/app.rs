//! gaubee-x 的无头 UI 测试：真实引擎、真实定时器，不弹窗口。
//!
//! `cargo test` 直接跑。cliclick + 截图只用于视觉验收（外观无法在无头引擎里证明）。

use nsh_engine::{EngineConfig, Root};
use nsh_testing::Headless;

fn start() -> Headless {
    Headless::start(EngineConfig::new(Root::of::<nsh_app_gaubee_x::App>()))
        .expect("headless engine starts")
}

#[test]
fn home_lists_the_apps() -> Result<(), String> {
    let mut app = start();
    app.wait_for("命令中心")?;
    app.wait_for("X 视频下载")?;
    app.wait_for("YouTube 下载")?;
    app.wait_for("收藏速查")?;
    Ok(())
}

#[test]
fn stars_panel_opens_with_load_button() -> Result<(), String> {
    let mut app = start();
    app.wait_for("收藏速查")?;
    app.press("id:stars-search")?;
    app.wait_for("点「加载收藏」拉取公开星标数据")?;
    app.wait_for("关键词，空格分隔多个词")?;
    app.wait_for("全部")?;
    // 尚未加载时不应出现结果计数。
    assert!(!app.shows("命中 0 个（最多显示 200）"));
    Ok(())
}

#[test]
fn settings_shows_the_local_packages_section() -> Result<(), String> {
    let mut app = start();
    app.wait_for("命令中心")?;
    app.press("id:settings")?;
    app.wait_for("本地包")?;
    app.wait_for("~/.gaubee-x/packages/")?;
    Ok(())
}
