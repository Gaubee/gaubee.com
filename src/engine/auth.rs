//! GitHub 登录：复用 gaubee.com 已有的 OAuth App（`auth.gaubee.com`）。
//!
//! 不再依赖 Device Flow（那两个 App 都没开这个开关），改成：
//! 本地 loopback 收 token，服务端负责 code→token 与回跳。

use std::sync::Arc;

use crate::platform::{HttpClient, Result};

const USER_URL: &str = "https://api.github.com/user";

/// 只允许这个 GitHub 账号登录。
pub fn allowed_login() -> String {
    std::env::var("GAUBEE_X_GITHUB_LOGIN").unwrap_or_else(|_| "Gaubee".into())
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GitHubUser {
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
}

pub async fn user(http: Arc<dyn HttpClient>, token: &str) -> Result<GitHubUser> {
    let value = http.get_json_bearer(USER_URL, token).await.map_err(|e| {
        // 403 在 GitHub 上既可能是 token 失效，也可能是出口 IP 触发了匿名限流；
        // 这时候直接说清楚怎么判断，别让人对着「失败」两个字猜。
        if e.contains("403") {
            format!("{e}（若 token 有效，多半是这台机器的出口 IP 撞上了匿名限流，等几分钟或换网络重试）")
        } else {
            e
        }
    })?;
    let login = value
        .get("login")
        .and_then(|v| v.as_str())
        .ok_or("GitHub 用户响应里没有 login")?
        .to_string();
    let allowed = allowed_login();
    if !allowed.is_empty() && !login.eq_ignore_ascii_case(&allowed) {
        return Err(format!(
            "这个 GitHub 账号（@{login}）不在允许名单里，只允许 @{allowed}"
        ));
    }
    Ok(GitHubUser {
        login,
        name: value.get("name").and_then(|v| v.as_str()).map(String::from),
        avatar_url: value
            .get("avatar_url")
            .and_then(|v| v.as_str())
            .map(String::from),
    })
}

/// 一次性 nonce：防止本机其它进程伪造 token 回传。
pub fn make_nonce() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    // 不引入额外依赖：用时间 + 进程 id + 地址熵拼一个足够随机的串。
    let addr = &nanos as *const u128 as usize;
    format!("{nanos:016x}{:x}{addr:x}", std::process::id())
}
