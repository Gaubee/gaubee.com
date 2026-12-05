//! gaubee-x 的无头 UI 测试：真实引擎、真实定时器，不弹窗口。
//!
//! `cargo test` 直接跑。cliclick + 截图只用于视觉验收（外观无法在无头引擎里证明）。

use nsh_engine::{EngineConfig, Root};
use nsh_testing::Headless;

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
fn home_lists_the_apps() -> Result<(), String> {
    let mut app = start();
    app.wait_for("收藏")?;
    app.wait_for("视频下载")?;
    app.wait_for("收藏")?;
    Ok(())
}

#[test]
fn stars_panel_opens_with_load_button() -> Result<(), String> {
    let mut app = start();
    app.wait_for("收藏")?;
    app.press("id:stars-search")?;
    app.wait_for("关键词，空格分隔多个词")?;
    app.wait_for("全部")?;
    // 进入应用即自动加载，不再要求用户再点一次「加载收藏」。
    app.wait_for_within("text:/已加载/", std::time::Duration::from_secs(10))?;
    Ok(())
}

#[test]
fn settings_shows_the_local_packages_section() -> Result<(), String> {
    let mut app = start();
    app.wait_for("收藏")?;
    app.press("id:settings")?;
    app.wait_for("本地包")?;
    app.wait_for("~/.gaubee-x/packages/")?;
    Ok(())
}

#[test]
fn back_from_app_returns_home() -> Result<(), String> {
    let mut app = start();
    app.wait_for("收藏")?;
    app.press("id:settings")?;
    app.wait_for("本地包")?;
    // Android 返回手势/返回键应消费在应用内，而不是退出 App。
    app.back()?;
    app.wait_for("收藏")?;
    Ok(())
}

#[test]
fn dock_opens_apps_from_home() -> Result<(), String> {
    let mut app = start();
    app.wait_for("收藏")?;
    // Dock 已提升为系统层：在页面栈之外，首页仍可正常点开应用。
    app.press("id:dock-settings")?;
    app.wait_for("本地包")?;
    app.back()?;
    app.wait_for("收藏")?;
    Ok(())
}
