//! GitHub 设备授权登录（OAuth Device Flow）。
//!
//! 不依赖回调端口，适合桌面/Android：显示一个 8 位 code，
//! 用户在浏览器里输入并授权，客户端轮询拿 token。

use std::sync::Arc;

use serde::Deserialize;

use crate::platform::{HttpClient, Result};

const DEVICE_CODE_URL: &str = "https://github.com/login/device/code";
const TOKEN_URL: &str = "https://github.com/login/oauth/access_token";
const USER_URL: &str = "https://api.github.com/user";

/// OAuth App 的 client id。设备流不需要 client secret。
pub fn client_id() -> Result<String> {
    match std::env::var("GAUBEE_X_GITHUB_CLIENT_ID") {
        Ok(value) if !value.trim().is_empty() => Ok(value),
        _ => Err("未配置 GAUBEE_X_GITHUB_CLIENT_ID：先在 GitHub 建一个 OAuth App（启用 Device Flow），再设置这个环境变量".into()),
    }
}

/// 只允许这个 GitHub 账号登录。
pub fn allowed_login() -> String {
    std::env::var("GAUBEE_X_GITHUB_LOGIN").unwrap_or_else(|_| "Gaubee".into())
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct DeviceLogin {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PollOutcome {
    Pending,
    SlowDown(u64),
    Token(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GitHubUser {
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: Option<String>,
    error: Option<String>,
    interval: Option<u64>,
}

pub async fn start(http: Arc<dyn HttpClient>) -> Result<DeviceLogin> {
    let client_id = client_id()?;
    let value = http
        .post_form_json(
            DEVICE_CODE_URL,
            &[("client_id", client_id.as_str()), ("scope", "read:user")],
        )
        .await?;
    serde_json::from_value(value).map_err(|e| format!("GitHub 设备码响应异常：{e}"))
}

pub async fn poll(
    http: Arc<dyn HttpClient>,
    device_code: &str,
) -> Result<PollOutcome> {
    let client_id = client_id()?;
    let value = http
        .post_form_json(
            TOKEN_URL,
            &[
                ("client_id", client_id.as_str()),
                ("device_code", device_code),
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ],
        )
        .await?;
    let response: TokenResponse =
        serde_json::from_value(value).map_err(|e| format!("GitHub token 响应异常：{e}"))?;
    if let Some(token) = response.access_token {
        return Ok(PollOutcome::Token(token));
    }
    match response.error.as_deref() {
        Some("authorization_pending") => Ok(PollOutcome::Pending),
        Some("slow_down") => Ok(PollOutcome::SlowDown(response.interval.unwrap_or(10))),
        Some(other) => Err(format!("GitHub 授权失败：{other}")),
        None => Err("GitHub 授权失败：没有 token".into()),
    }
}

pub async fn user(http: Arc<dyn HttpClient>, token: &str) -> Result<GitHubUser> {
    let value = http.get_json_bearer(USER_URL, token).await?;
    let login = value
        .get("login")
        .and_then(|v| v.as_str())
        .ok_or("GitHub 用户响应里没有 login")?
        .to_string();
    let allowed = allowed_login();
    if !allowed.is_empty() && login != allowed {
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
