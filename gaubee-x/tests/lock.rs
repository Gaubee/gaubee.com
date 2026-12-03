//! 未登录时启动锁屏（不设置 GAUBEE_X_SKIP_LOGIN，单独一个测试进程）。

use nsh_engine::{EngineConfig, Root};
use nsh_testing::Headless;

#[test]
fn starts_locked_without_login() -> Result<(), String> {
    let mut app = Headless::start(EngineConfig::new(Root::of::<nsh_app_gaubee_x::App>()))
        .map_err(|error| error.to_string())?;
    app.wait_for("用 GitHub 解锁")?;
    app.wait_for("GitHub 登录")?;
    Ok(())
}
