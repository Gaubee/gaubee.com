//! 未登录时启动锁屏（不设置 GAUBEE_X_SKIP_LOGIN，单独一个测试进程）。

use nsh_engine::{EngineConfig, Root};
use nsh_testing::Headless;

/// 隔离本机的登录态：HOME 指向临时目录，避免 `~/.gaubee-x/auth.json`
/// 或外部注入的 token 让锁屏直接进入「验证已保存的登录…」。
fn isolate_login_state() {
    let home = std::env::temp_dir().join(format!("gaubee-x-lock-test-{}", std::process::id()));
    std::fs::create_dir_all(&home).expect("create temp home");
    // SAFETY: 这个测试二进制只跑一个用例，环境变量在 App 启动前设置。
    unsafe {
        std::env::remove_var("GAUBEE_X_SKIP_LOGIN");
        std::env::remove_var("GAUBEE_X_TOKEN");
        std::env::set_var("HOME", &home);
        std::env::remove_var("USERPROFILE");
    }
}

#[test]
fn starts_locked_without_login() -> Result<(), String> {
    isolate_login_state();
    let mut app = Headless::start(EngineConfig::new(Root::of::<nsh_app_gaubee_x::App>()))
        .map_err(|error| error.to_string())?;
    app.wait_for("用 GitHub 解锁")?;
    app.wait_for("GitHub 登录")?;
    Ok(())
}
