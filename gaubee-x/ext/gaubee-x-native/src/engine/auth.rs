//! GitHub 登录与会话：复用 gaubee.com 已有的 OAuth App（`auth.gaubee.com`）。
//!
//! 会话令牌 `gxs1.<payload_b64url>.<sig_b64url>`（Ed25519 签名，payload
//! `{sid,sub,iat,exp}`）。客户端内嵌公钥做本地验签 + 过期检查，启动时有
//! 本地有效会话即可立即解锁，不等待网络；后台再走 `GET /auth/session`
//! 确认撤销状态，401/403 时用 GitHub token 静默换新会话，网络失败保持解锁。
//! 仅有旧 GitHub token 时先 `POST /auth/session`，404/网络失败回退旧
//! `GET /auth/whoami`，保证旧服务端仍可登录。

use std::sync::Arc;
use std::time::Duration;

use base64::Engine as _;
use serde::{Deserialize, Serialize};

use crate::platform::{HttpClient, Result};

/// 内嵌的会话验签公钥（Ed25519 raw 32 字节，base64）。
pub const SESSION_PUBLIC_KEY: &str = "mOJ1J9VHLGNfjIsUMgADMBzGYiHWMEIsxkd1tuRhhc8";

/// 会话令牌前缀。
pub const SESSION_PREFIX: &str = "gxs1.";

/// auth 服务基址；测试/本地调试可覆盖。
pub const AUTH_BASE: &str = "https://auth.gaubee.com";

pub fn auth_base() -> String {
    crate::env_store::get_or("GAUBEE_X_AUTH_BASE", AUTH_BASE)
}

/// 启动校验/换会话的网络超时（8–10 秒）。
pub fn session_timeout() -> Duration {
    Duration::from_secs(8)
}

/// 本地保存的登录凭据。
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Credentials {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_token: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub login: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<u64>,
}

impl Credentials {
    pub fn github_token(&self) -> Option<&str> {
        self.token.as_deref().filter(|t| !t.trim().is_empty())
    }

    pub fn session_token(&self) -> Option<&str> {
        self.session_token.as_deref().filter(|t| !t.trim().is_empty())
    }

    pub fn login(&self) -> Option<&str> {
        self.login.as_deref().filter(|l| !l.trim().is_empty())
    }
}

/// 会话令牌 payload。
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SessionClaims {
    pub sid: String,
    pub sub: String,
    pub iat: u64,
    pub exp: u64,
}

pub fn now_unix() -> u64 {
    #[cfg(target_arch = "wasm32")]
    {
        (js_sys::Date::now() / 1000.0) as u64
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        use std::time::{SystemTime, UNIX_EPOCH};
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
    }
}

fn b64url_decode(input: &str) -> std::result::Result<Vec<u8>, String> {
    let engine = base64::engine::general_purpose::URL_SAFE_NO_PAD;
    engine
        .decode(input)
        .map_err(|error| format!("base64url 解码失败：{error}"))
}

/// 本地验证会话令牌：格式、Ed25519 签名（对 ASCII `gxs1.<payload>`）、过期。
/// 不发起任何网络请求；成功返回 claims。
pub fn verify_session_token(token: &str) -> std::result::Result<SessionClaims, String> {
    verify_session_token_at(token, now_unix())
}

pub fn verify_session_token_at(
    token: &str,
    now: u64,
) -> std::result::Result<SessionClaims, String> {
    let rest = token
        .strip_prefix(SESSION_PREFIX)
        .ok_or("会话令牌格式错误：缺少 gxs1. 前缀")?;
    let (payload_part, sig_part) = rest
        .rsplit_once('.')
        .filter(|(payload, sig)| !payload.is_empty() && !sig.is_empty())
        .ok_or("会话令牌格式错误")?;
    let payload_bytes = b64url_decode(payload_part)?;
    let sig_bytes = b64url_decode(sig_part)?;
    if sig_bytes.len() != 64 {
        return Err("会话令牌签名长度不对".into());
    }

    // 公钥是 base64url 无填充（raw 32 字节）。
    let key_bytes = b64url_decode(SESSION_PUBLIC_KEY)
        .map_err(|error| format!("内嵌公钥解码失败：{error}"))?;
    let key_array: [u8; 32] = key_bytes
        .try_into()
        .map_err(|_| "内嵌公钥长度不是 32 字节".to_string())?;
    let verifying_key = ed25519_dalek::VerifyingKey::from_bytes(&key_array)
        .map_err(|error| format!("内嵌公钥无效：{error}"))?;
    let sig_array: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| "会话令牌签名长度不对".to_string())?;
    let signature = ed25519_dalek::Signature::from_bytes(&sig_array);
    let message = format!("{SESSION_PREFIX}{payload_part}");
    verifying_key
        .verify_strict(message.as_bytes(), &signature)
        .map_err(|_| "会话令牌签名无效".to_string())?;

    let claims: SessionClaims = serde_json::from_slice(&payload_bytes)
        .map_err(|error| format!("会话令牌 payload 无法解析：{error}"))?;
    if claims.sub.trim().is_empty() || claims.exp == 0 {
        return Err("会话令牌 payload 字段不完整".into());
    }
    if claims.exp <= now {
        return Err("会话令牌已过期".into());
    }
    Ok(claims)
}

/// 本地凭据是否可直接解锁（有签名有效且未过期的会话令牌）。
pub fn credentials_locally_valid(creds: &Credentials) -> bool {
    creds
        .session_token()
        .is_some_and(|token| verify_session_token(token).is_ok())
}

/// 只允许这个 GitHub 账号登录。
pub fn allowed_login() -> String {
    crate::env_store::get_or("GAUBEE_X_GITHUB_LOGIN", "Gaubee")
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct GitHubUser {
    pub login: String,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
    pub owner: bool,
}

fn user_from_github_value(value: &serde_json::Value) -> Result<GitHubUser> {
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
        owner: true,
    })
}

fn user_from_session_value(value: &serde_json::Value) -> Option<GitHubUser> {
    let login = value
        .get("login")
        .and_then(|v| v.as_str())
        .filter(|v| !v.is_empty())?;
    Some(GitHubUser {
        login: login.to_string(),
        name: value.get("name").and_then(|v| v.as_str()).map(String::from),
        avatar_url: value
            .get("avatar_url")
            .and_then(|v| v.as_str())
            .map(String::from),
        owner: value.get("owner").and_then(|v| v.as_bool()).unwrap_or(true),
    })
}

/// 旧接口：身份校验（`/auth/whoami` 优先，失败直连 GitHub `/user`）。
pub async fn user(http: Arc<dyn HttpClient>, token: &str) -> Result<GitHubUser> {
    let whoami_url = format!("{}/auth/whoami", auth_base());
    let (status, value) = http
        .request_json("GET", &whoami_url, Some(token), None)
        .await?;
    if (200..300).contains(&status) {
        return user_from_github_value(&value);
    }
    // auth 服务不可达/未部署时退回直连 GitHub。
    let direct_url = "https://api.github.com/user";
    match http.request_json("GET", direct_url, Some(token), None).await {
        Ok((direct_status, value)) if (200..300).contains(&direct_status) => {
            user_from_github_value(&value)
        }
        Ok((direct_status, _)) => Err(format!(
            "身份校验失败：auth 服务（HTTP {status}）；直连 GitHub（HTTP {direct_status}）"
        )),
        Err(error) => Err(format!(
            "身份校验失败：auth 服务（HTTP {status}）；直连 GitHub（{error}）"
        )),
    }
}

/// 网络请求带超时的结果分类：调用方据此决定「静默换会话 / 回退旧接口 / 保持解锁」。
#[derive(Clone, Debug, PartialEq)]
pub enum SessionHttp {
    Ok(serde_json::Value),
    /// 明确的未授权/拒绝（401/403）。
    Denied(u16),
    /// 接口不存在（404）——旧服务端/部分部署。
    NotFound,
    /// 服务端错误（5xx）。
    ServerError(u16),
    /// 其他非 2xx。
    HttpError(u16),
    /// 网络失败或超时。
    Network(String),
}

fn classify(status: u16, value: serde_json::Value) -> SessionHttp {
    match status {
        200..=299 => SessionHttp::Ok(value),
        401 | 403 => SessionHttp::Denied(status),
        404 | 405 => SessionHttp::NotFound,
        500..=599 => SessionHttp::ServerError(status),
        other => SessionHttp::HttpError(other),
    }
}

async fn timed_request(
    http: Arc<dyn HttpClient>,
    method: &'static str,
    url: String,
    bearer: String,
    body: Option<serde_json::Value>,
) -> SessionHttp {
    let fetch = async move { http.request_json(method, &url, Some(&bearer), body).await };
    let timeout = session_timeout();
    let timer = nsh_core::element::timer(timeout);
    futures_util::pin_mut!(fetch, timer);
    match futures_util::future::select(fetch, timer).await {
        futures_util::future::Either::Left((result, _)) => match result {
            Ok((status, value)) => classify(status, value),
            Err(error) => SessionHttp::Network(error),
        },
        futures_util::future::Either::Right((_, _)) => {
            SessionHttp::Network("请求超时".into())
        }
    }
}

/// `GET /auth/session`（Bearer session_token）→ 本地签名/DB 校验，服务端不访问 GitHub。
pub async fn get_session(http: Arc<dyn HttpClient>, session_token: &str) -> SessionHttp {
    let url = format!("{}/auth/session", auth_base());
    timed_request(http, "GET", url, session_token.to_string(), None).await
}

/// `POST /auth/session`（Bearer GitHub token）→ 换发会话。
pub async fn post_session(http: Arc<dyn HttpClient>, github_token: &str) -> SessionHttp {
    let url = format!("{}/auth/session", auth_base());
    timed_request(http, "POST", url, github_token.to_string(), None).await
}

/// `POST /auth/logout`（Bearer session_token）。
pub async fn logout(http: Arc<dyn HttpClient>, session_token: &str) -> SessionHttp {
    let url = format!("{}/auth/logout", auth_base());
    timed_request(http, "POST", url, session_token.to_string(), None).await
}

/// `GET /auth/whoami`。
pub async fn whoami(http: Arc<dyn HttpClient>, token: &str) -> SessionHttp {
    let url = format!("{}/auth/whoami", auth_base());
    timed_request(http, "GET", url, token.to_string(), None).await
}

/// 把 `POST /auth/session` 的 200 响应应用到凭据上。
pub fn apply_session_response(creds: &mut Credentials, value: &serde_json::Value) -> Result<()> {
    let session_token = value
        .get("session_token")
        .and_then(|v| v.as_str())
        .filter(|v| !v.is_empty())
        .ok_or("会话响应缺少 session_token")?
        .to_string();
    // 本地可验签就同时校验一次，避免保存损坏的会话。
    if let Err(error) = verify_session_token(&session_token) {
        return Err(format!("服务端签发的会话无法本地校验：{error}"));
    }
    let expires_at = value
        .get("expires_at")
        .and_then(|v| v.as_u64())
        .or_else(|| {
            verify_session_token(&session_token)
                .ok()
                .map(|claims| claims.exp)
        });
    let user = value.get("user");
    creds.session_token = Some(session_token);
    creds.expires_at = expires_at;
    if let Some(user) = user {
        if let Some(login) = user.get("login").and_then(|v| v.as_str()) {
            creds.login = Some(login.to_string());
        }
        creds.name = user.get("name").and_then(|v| v.as_str()).map(String::from);
        creds.avatar_url = user
            .get("avatar_url")
            .and_then(|v| v.as_str())
            .map(String::from);
    }
    if creds.login.is_none() && creds.session_token.is_some() {
        if let Ok(claims) = verify_session_token(creds.session_token.as_deref().unwrap_or("")) {
            creds.login = Some(claims.sub);
        }
    }
    Ok(())
}

/// 将 OAuth 回调（含 auth_token / auth_session / auth_login）落成完整凭据：
/// 三字段齐全且本地校验通过 → 直接保存；仅有 token 时 `POST /auth/session`
/// 补齐；会话接口不可用（404/网络失败）回退旧 `whoami`。
pub async fn complete_login(
    http: Arc<dyn HttpClient>,
    token: Option<String>,
    session_token: Option<String>,
    login: Option<String>,
) -> Result<Credentials> {
    let token = token.filter(|t| !t.trim().is_empty());
    let session_token = session_token.filter(|t| !t.trim().is_empty());
    if token.is_none() && session_token.is_none() {
        return Err("授权回调里没有登录信息".into());
    }
    let mut creds = Credentials {
        token: token.clone(),
        session_token: session_token.clone(),
        login: login.filter(|l| !l.trim().is_empty()),
        ..Credentials::default()
    };
    if let Some(session) = creds.session_token() {
        match verify_session_token(session) {
            Ok(claims) => {
                if creds.login.is_none() {
                    creds.login = Some(claims.sub);
                }
                if creds.expires_at.is_none() {
                    creds.expires_at = Some(claims.exp);
                }
                // 只有会话、没有 GitHub token 时，仍需 GitHub token 调用 API；
                // 若确实缺失就让后续 API 报需要重新登录。
                return Ok(creds);
            }
            Err(_) => {
                // 会话损坏：丢弃，走 token 换会话路径。
                creds.session_token = None;
            }
        }
    }
    let Some(github_token) = creds.github_token() else {
        return Err("会话无效且没有 GitHub token，请重新登录".into());
    };
    match post_session(http.clone(), github_token).await {
        SessionHttp::Ok(value) => {
            apply_session_response(&mut creds, &value)?;
            if creds.login.is_none() {
                creds.login = user_from_session_value(&value).map(|user| user.login);
            }
            Ok(creds)
        }
        SessionHttp::Denied(status) => Err(format!(
            "换取会话被拒绝（HTTP {status}），请重新登录"
        )),
        SessionHttp::NotFound | SessionHttp::ServerError(_) | SessionHttp::Network(_) => {
            // 旧服务端回退：用旧 whoami 验证身份并保存 GitHub token。
            match whoami(http, github_token).await {
                SessionHttp::Ok(value) => {
                    let user = user_from_github_value(&value)?;
                    creds.login = Some(user.login);
                    creds.name = user.name;
                    creds.avatar_url = user.avatar_url;
                    Ok(creds)
                }
                SessionHttp::Denied(status) => {
                    Err(format!("身份校验失败（HTTP {status}），请重新登录"))
                }
                SessionHttp::Network(error) => Err(format!("身份校验失败：{error}")),
                SessionHttp::NotFound => Err("auth 服务未部署（404）".into()),
                SessionHttp::ServerError(status) | SessionHttp::HttpError(status) => {
                    Err(format!("身份校验失败（HTTP {status}）"))
                }
            }
        }
        SessionHttp::HttpError(status) => Err(format!("换取会话失败（HTTP {status}）")),
    }
}

/// 启动/确认会话的结果（TSX 状态机消费）。
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SessionOutcome {
    /// `unlocked` / `locked`
    pub state: String,
    /// 是否离线（网络失败但保留本地解锁）
    pub offline: bool,
    /// 非阻塞提示或锁定原因
    pub message: String,
    pub login: Option<String>,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
    pub credentials: Option<Credentials>,
    /// 锁定/失败时是否保留已存的 GitHub token（网络类失败保留以便下次重试；
    /// 明确 401/403/非 Owner 清除）。
    #[serde(skip)]
    pub keep_github_token: bool,
}

impl SessionOutcome {
    pub fn locked(message: impl Into<String>) -> Self {
        Self {
            state: "locked".into(),
            offline: false,
            message: message.into(),
            login: None,
            name: None,
            avatar_url: None,
            credentials: None,
            keep_github_token: false,
        }
    }
    pub fn locked_keep_token(message: impl Into<String>) -> Self {
        let mut outcome = Self::locked(message);
        outcome.keep_github_token = true;
        outcome
    }
    pub fn unlocked(creds: Credentials, offline: bool, message: impl Into<String>) -> Self {
        let message = message.into();
        Self {
            state: "unlocked".into(),
            offline,
            message,
            login: creds.login.clone(),
            name: creds.name.clone(),
            avatar_url: creds.avatar_url.clone(),
            credentials: Some(creds),
            keep_github_token: true,
        }
    }
}

/// 启动时没有网络确认，仅依据本地凭据给出即时状态。
/// 有本地有效会话 → 立即解锁；仅有 GitHub token → 需要网络换会话，返回
/// `state: "checking"`（由后续 confirm 决定）；无凭据 → 锁屏。
pub fn immediate_state(creds: Option<Credentials>) -> SessionOutcome {
    let Some(creds) = creds else {
        return SessionOutcome::locked("用 GitHub 解锁");
    };
    if credentials_locally_valid(&creds) {
        return SessionOutcome::unlocked(creds, false, "");
    }
    if creds.github_token().is_some() {
        return SessionOutcome {
            state: "checking".into(),
            offline: false,
            message: "正在验证已保存的登录…".into(),
            login: creds.login.clone(),
            name: creds.name.clone(),
            avatar_url: creds.avatar_url.clone(),
            credentials: Some(creds),
            keep_github_token: true,
        };
    }
    SessionOutcome::locked("用 GitHub 解锁")
}

/// 后台确认/刷新会话的纯异步逻辑（不碰存储；存与清由调用方处理）。
/// 返回结果同时给出需要保存的新凭据（`credentials` 为 None 时表示清除）。
pub async fn confirm_session(
    http: Arc<dyn HttpClient>,
    creds: Option<Credentials>,
) -> SessionOutcome {
    let Some(mut creds) = creds else {
        return SessionOutcome::locked("用 GitHub 解锁");
    };
    let local_valid = credentials_locally_valid(&creds);

    if let Some(session) = creds.session_token().map(str::to_string) {
        match get_session(http.clone(), &session).await {
            SessionHttp::Ok(value) => {
                if let Some(session_obj) = value.get("session") {
                    if let Some(user) = user_from_session_value(session_obj) {
                        creds.login = Some(user.login);
                        creds.name = user.name;
                        creds.avatar_url = user.avatar_url;
                    }
                    if let Some(exp) = session_obj.get("expires_at").and_then(|v| v.as_u64()) {
                        creds.expires_at = Some(exp);
                    }
                }
                if creds.login.is_none() {
                    if let Ok(claims) = verify_session_token(&session) {
                        creds.login = Some(claims.sub);
                    }
                }
                return SessionOutcome::unlocked(creds, false, "");
            }
            SessionHttp::Denied(_) => {
                // 会话被撤销/过期：用 GitHub token 静默换新会话。
                if let Some(github_token) = creds.github_token().map(str::to_string) {
                    match post_session(http.clone(), &github_token).await {
                        SessionHttp::Ok(value) => {
                            if let Err(error) = apply_session_response(&mut creds, &value) {
                                return SessionOutcome::locked(format!("刷新会话失败：{error}"));
                            }
                            return SessionOutcome::unlocked(creds, false, "");
                        }
                        SessionHttp::Denied(status) => {
                            return SessionOutcome::locked(format!(
                                "会话已失效，重新换取被拒绝（HTTP {status}）"
                            ));
                        }
                        SessionHttp::Network(error) => {
                            return SessionOutcome::locked_keep_token(format!(
                                "刷新会话失败：{error}"
                            ));
                        }
                        SessionHttp::NotFound | SessionHttp::ServerError(_) => {
                            // 会话服务暂不可用：本地签名仍有效/曾有效时尝试旧 whoami。
                            match whoami(http.clone(), &session).await {
                                SessionHttp::Ok(value) => {
                                    if let Some(user) = user_from_session_value(&value) {
                                        creds.login = Some(user.login);
                                        creds.name = user.name;
                                        creds.avatar_url = user.avatar_url;
                                    }
                                    return SessionOutcome::unlocked(creds, false, "");
                                }
                                _ if local_valid => {
                                    return SessionOutcome::unlocked(
                                        creds,
                                        true,
                                        "会话服务暂不可用，保持本地解锁",
                                    );
                                }
                                _ if creds.github_token().is_some() => {
                                    return SessionOutcome::locked_keep_token(
                                        "会话服务暂不可用",
                                    );
                                }
                                _ => return SessionOutcome::locked("会话服务暂不可用"),
                            }
                        }
                        SessionHttp::HttpError(status) => {
                            return SessionOutcome::locked(format!("刷新会话失败（HTTP {status}）"));
                        }
                    }
                }
                return SessionOutcome::locked("会话已失效，请重新登录");
            }
            SessionHttp::NotFound | SessionHttp::ServerError(_) | SessionHttp::Network(_) => {
                // 会话接口不可用/网络失败：本地签名+exp 有效则保持解锁（离线友好）。
                if local_valid {
                    // 5xx/404 说明服务端暂时不可用（保留离线提示）；网络失败必然离线。
                    return SessionOutcome::unlocked(
                        creds,
                        true,
                        "无法连接 auth 服务，保持本地解锁",
                    );
                }
                // 本地会话无效（过期/损坏）且服务端不可达：尝试用 GitHub token 换会话。
                if let Some(github_token) = creds.github_token().map(str::to_string) {
                    match post_session(http.clone(), &github_token).await {
                        SessionHttp::Ok(value) => {
                            if apply_session_response(&mut creds, &value).is_ok() {
                                return SessionOutcome::unlocked(creds, false, "");
                            }
                        }
                        SessionHttp::Denied(status) => {
                            return SessionOutcome::locked(format!(
                                "会话已失效，重新换取被拒绝（HTTP {status}）"
                            ));
                        }
                        SessionHttp::Network(error) => {
                            return SessionOutcome::locked_keep_token(format!(
                                "无法验证登录：{error}"
                            ));
                        }
                        SessionHttp::NotFound
                        | SessionHttp::ServerError(_)
                        | SessionHttp::HttpError(_) => {
                            return SessionOutcome::locked_keep_token(
                                "会话已过期，请重新登录",
                            );
                        }
                    }
                }
                return SessionOutcome::locked("会话已过期，请重新登录");
            }
            SessionHttp::HttpError(status) => {
                return SessionOutcome::locked(format!("会话校验失败（HTTP {status}）"));
            }
        }
    }

    // 没有会话令牌：旧 token 路径 → POST /auth/session，回退 /auth/whoami。
    let Some(github_token) = creds.github_token().map(str::to_string) else {
        return SessionOutcome::locked("用 GitHub 解锁");
    };
    match complete_login(http, Some(github_token), None, creds.login.clone()).await {
        Ok(updated) => SessionOutcome::unlocked(updated, false, ""),
        Err(error) => {
            let clear = error.contains("401")
                || error.contains("403")
                || error.contains("不在允许名单")
                || error.contains("重新登录")
                || error.contains("被拒绝");
            if clear {
                SessionOutcome::locked(error)
            } else {
                SessionOutcome::locked_keep_token(error)
            }
        }
    }
}

/// 一次性 nonce：防止本机其它进程伪造 token 回传。
pub fn make_nonce() -> String {
    // 不引入额外依赖：用时间 + 进程 id + 地址熵拼一个足够随机的串。
    // wasm32-unknown-unknown 没有 SystemTime/进程 id：用 JS 时钟 + 计数器。
    #[cfg(target_arch = "wasm32")]
    {
        use std::sync::atomic::{AtomicU64, Ordering};
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let nanos = (js_sys::Date::now() * 1_000_000.0) as u64;
        let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
        format!("{nanos:016x}{seq:x}{:x}", &COUNTER as *const _ as usize)
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        use std::sync::atomic::{AtomicU64, Ordering};
        use std::time::{SystemTime, UNIX_EPOCH};
        // 同一纳秒内连续调用（或时钟精度不足）时，时间戳会重复；加原子序号保证唯一。
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
        let addr = &nanos as *const u128 as usize;
        format!("{nanos:016x}{seq:x}{:x}{addr:x}", std::process::id())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::Progress;
    use async_trait::async_trait;
    use std::path::Path;

    /// 由开发种子签出的固定测试向量（不含 seed 本身）：payload
    /// `{"sid":"test-session","sub":"Gaubee","iat":1764000000,"exp":4102444800}`，
    /// 公钥与内嵌 `SESSION_PUBLIC_KEY` 一致。exp 到 2100 年；公钥更换时需重签。
    const DEV_SESSION_VECTOR: &str = "gxs1.eyJzaWQiOiJ0ZXN0LXNlc3Npb24iLCJzdWIiOiJHYXViZWUiLCJpYXQiOjE3NjQwMDAwMDAsImV4cCI6NDEwMjQ0NDgwMH0.gvkgr62proID9AbyN_UFgQk5Nr6ViX2drdWhI3Fw0dq2K-0yY9-pbqF5HK7Id-tpLTGFo8HP_dyyl4Obz6XrBw";

    fn b64url(bytes: &[u8]) -> String {
        use base64::Engine as _;
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
    }

    #[test]
    fn public_key_decodes_to_32_bytes() {
        use base64::Engine as _;
        let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(SESSION_PUBLIC_KEY)
            .unwrap();
        assert_eq!(raw.len(), 32);
    }

    #[test]
    fn rejects_wrong_prefix_and_garbage() {
        assert!(verify_session_token("nope").is_err());
        assert!(verify_session_token("gxs1.abc").is_err());
        assert!(verify_session_token("gxs1..").is_err());
        assert!(verify_session_token("gxs1.!!!.!!").is_err());
    }

    #[test]
    fn verifies_dev_signed_test_vector() {
        let claims = verify_session_token(DEV_SESSION_VECTOR).expect("开发公钥应能验证测试向量");
        assert_eq!(claims.sid, "test-session");
        assert_eq!(claims.sub, "Gaubee");
        assert_eq!(claims.iat, 1_764_000_000);
        assert_eq!(claims.exp, 4_102_444_800);
    }

    #[test]
    fn rejects_tampered_payload_and_signature() {
        let (payload_part, sig_part) = DEV_SESSION_VECTOR
            .strip_prefix("gxs1.")
            .and_then(|rest| rest.rsplit_once('.'))
            .unwrap();
        // 改 payload 保留签名：签名必须失败。
        let other_payload = b64url(
            br#"{"sid":"test-session","sub":"Attacker","iat":1764000000,"exp":4102444800}"#,
        );
        let tampered = format!("gxs1.{other_payload}.{sig_part}");
        assert!(verify_session_token(&tampered).is_err());
        // 改签名保留 payload：签名必须失败。
        let mut bytes = b64url_decode(sig_part).unwrap();
        bytes[0] ^= 0x01;
        let bad_sig = format!("gxs1.{payload_part}.{}", b64url(&bytes));
        assert!(verify_session_token(&bad_sig).is_err());
        // 截断签名长度。
        let short = format!("gxs1.{payload_part}.{}", b64url(&bytes[..32]));
        assert!(verify_session_token(&short).is_err());
    }

    #[test]
    fn expired_token_is_rejected_after_signature_check() {
        // 真实签名的向量在 exp 之后必须判过期。
        let error = verify_session_token_at(DEV_SESSION_VECTOR, 4_102_444_801).unwrap_err();
        assert!(error.contains("过期"), "{error}");
        // 伪造签名 + 过期：先报签名错误，不泄露/误判过期。
        let payload = b64url(br#"{"sid":"s","sub":"Gaubee","iat":1,"exp":2000000000}"#);
        let token = format!("gxs1.{payload}.{}", b64url(&[7u8; 64]));
        let error = verify_session_token_at(&token, 9_999_999_999).unwrap_err();
        assert!(error.contains("签名"), "{error}");
    }

    #[test]
    fn make_nonce_is_unique_enough() {
        let a = make_nonce();
        let b = make_nonce();
        assert!(!a.is_empty());
        assert_ne!(a, b);
    }

    #[test]
    fn immediate_state_unlocks_locally_valid_session_without_network() {
        let creds = Credentials {
            token: Some("gh-token".into()),
            session_token: Some(DEV_SESSION_VECTOR.into()),
            login: Some("Gaubee".into()),
            expires_at: Some(4_102_444_800),
            ..Credentials::default()
        };
        assert!(credentials_locally_valid(&creds));
        let outcome = immediate_state(Some(creds.clone()));
        assert_eq!(outcome.state, "unlocked");
        assert!(!outcome.offline);
        assert_eq!(outcome.login.as_deref(), Some("Gaubee"));
        assert_eq!(outcome.credentials.unwrap().session_token(), Some(DEV_SESSION_VECTOR));

        // 只有旧 GitHub token（或损坏会话）：需要网络，返回 checking。
        let legacy = Credentials {
            token: Some("gh-token".into()),
            session_token: Some("gxs1.bad.bad".into()),
            login: Some("Gaubee".into()),
            ..Credentials::default()
        };
        let outcome = immediate_state(Some(legacy));
        assert_eq!(outcome.state, "checking");
        assert!(outcome.credentials.is_some());

        let none = immediate_state(None);
        assert_eq!(none.state, "locked");
        assert_eq!(none.message, "用 GitHub 解锁");
    }

    #[test]
    fn apply_session_response_requires_valid_session() {
        let mut creds = Credentials::default();
        let value = serde_json::json!({
            "token": "gh",
            "auth": "session",
            "user": {"login": "Gaubee", "name": "G", "avatar_url": "https://a", "owner": true}
        });
        assert!(apply_session_response(&mut creds, &value).is_err());

        let value = serde_json::json!({
            "token": "gh",
            "session_token": "gxs1.abc.def",
            "expires_at": 123,
            "user": {"login": "Gaubee", "owner": true}
        });
        assert!(apply_session_response(&mut creds, &value).is_err());

        let value = serde_json::json!({
            "session_token": DEV_SESSION_VECTOR,
            "expires_at": 4_102_444_800u64,
            "auth": "session",
            "user": {"login": "Gaubee", "name": "G", "avatar_url": "https://a", "owner": true}
        });
        assert!(apply_session_response(&mut creds, &value).is_ok());
        assert_eq!(creds.session_token(), Some(DEV_SESSION_VECTOR));
        assert_eq!(creds.login.as_deref(), Some("Gaubee"));
        assert_eq!(creds.name.as_deref(), Some("G"));
        assert_eq!(creds.expires_at, Some(4_102_444_800));
    }

    // 内存假的 HTTP 客户端：按「方法 路径」映射响应，并记录调用次数。
    struct FakeHttp {
        routes: Vec<(String, Result<(u16, serde_json::Value)>)>,
        calls: std::sync::Mutex<Vec<String>>,
    }

    impl FakeHttp {
        fn new(routes: Vec<(&str, Result<(u16, serde_json::Value)>)>) -> Arc<Self> {
            Arc::new(FakeHttp {
                routes: routes.into_iter().map(|(k, v)| (k.to_string(), v)).collect(),
                calls: std::sync::Mutex::new(Vec::new()),
            })
        }
        fn calls(&self) -> Vec<String> {
            self.calls.lock().unwrap().clone()
        }
    }

    #[async_trait(?Send)]
    impl HttpClient for FakeHttp {
        async fn get_json(&self, _url: &str) -> Result<serde_json::Value> {
            Err("未实现".into())
        }
        async fn post_form_json(
            &self,
            _url: &str,
            _form: &[(&str, &str)],
        ) -> Result<serde_json::Value> {
            Err("未实现".into())
        }
        async fn get_json_bearer(&self, _url: &str, _token: &str) -> Result<serde_json::Value> {
            Err("未实现".into())
        }
        async fn put_json_bearer(
            &self,
            _url: &str,
            _token: &str,
            _body: serde_json::Value,
        ) -> Result<serde_json::Value> {
            Err("未实现".into())
        }
        async fn head_len(&self, _url: &str) -> Result<Option<u64>> {
            Ok(None)
        }
        async fn request_json(
            &self,
            method: &str,
            url: &str,
            _bearer: Option<&str>,
            _body: Option<serde_json::Value>,
        ) -> Result<(u16, serde_json::Value)> {
            let path = url
                .split("://")
                .nth(1)
                .and_then(|rest| rest.find('/').map(|i| &rest[i..]))
                .unwrap_or(url);
            let key = format!("{method} {path}");
            self.calls.lock().unwrap().push(key.clone());
            for (pattern, response) in &self.routes {
                if pattern == &key
                    || pattern
                        .strip_prefix('*')
                        .is_some_and(|suffix| key.ends_with(suffix))
                {
                    return response.clone();
                }
            }
            Ok((404, serde_json::json!({"error":"not found"})))
        }
        async fn download(&self, _url: &str, _dest: &Path, _progress: Progress) -> Result<u64> {
            Err("未实现".into())
        }
    }

    #[tokio::test]
    async fn confirm_without_credentials_locks() {
        let http = FakeHttp::new(vec![]);
        let outcome = confirm_session(http.clone(), None).await;
        assert_eq!(outcome.state, "locked");
        assert!(http.calls().is_empty());
    }

    #[tokio::test]
    async fn confirm_offline_with_local_valid_session_stays_unlocked() {
        let http = FakeHttp::new(vec![
            ("GET /auth/session".into(), Err("连接失败".to_string())),
            ("POST /auth/session".into(), Err("连接失败".to_string())),
            ("GET /auth/whoami".into(), Err("连接失败".to_string())),
        ]);
        let creds = Credentials {
            token: Some("gh-token".into()),
            session_token: Some(DEV_SESSION_VECTOR.into()),
            login: Some("Gaubee".into()),
            ..Credentials::default()
        };
        let outcome = confirm_session(http.clone(), Some(creds)).await;
        assert_eq!(outcome.state, "unlocked");
        assert!(outcome.offline, "offline flag should be set");
        assert!(outcome.message.contains("无法连接"), "{}", outcome.message);
        // 本地有效会话离线时只试一次 GET，不拿 GitHub token 反复换会话。
        assert_eq!(http.calls(), vec!["GET /auth/session".to_string()]);
        assert_eq!(
            outcome.credentials.unwrap().session_token(),
            Some(DEV_SESSION_VECTOR)
        );
    }

    #[tokio::test]
    async fn confirm_online_with_local_valid_session_uses_get_session() {
        let http = FakeHttp::new(vec![(
            "GET /auth/session".into(),
            Ok((
                200,
                serde_json::json!({
                    "ok": true,
                    "auth": "session",
                    "session": {
                        "id": "test-session",
                        "login": "Gaubee",
                        "name": "G",
                        "avatar_url": "https://a",
                        "owner": true,
                        "created_at": 1_764_000_000u64,
                        "expires_at": 4_102_444_800u64
                    }
                }),
            )),
        )]);
        let creds = Credentials {
            token: Some("gh-token".into()),
            session_token: Some(DEV_SESSION_VECTOR.into()),
            ..Credentials::default()
        };
        let outcome = confirm_session(http.clone(), Some(creds)).await;
        assert_eq!(outcome.state, "unlocked");
        assert!(!outcome.offline);
        let saved = outcome.credentials.unwrap();
        assert_eq!(saved.login.as_deref(), Some("Gaubee"));
        assert_eq!(saved.name.as_deref(), Some("G"));
        assert_eq!(saved.avatar_url.as_deref(), Some("https://a"));
        assert_eq!(http.calls(), vec!["GET /auth/session".to_string()]);
    }

    #[tokio::test]
    async fn confirm_revoked_session_silently_exchanges_with_github_token() {
        let http = FakeHttp::new(vec![
            (
                "GET /auth/session".into(),
                Ok((401, serde_json::json!({"error":"revoked"}))),
            ),
            (
                "POST /auth/session".into(),
                Ok((
                    200,
                    serde_json::json!({
                        "session_token": DEV_SESSION_VECTOR,
                        "expires_at": 4_102_444_800u64,
                        "auth": "session",
                        "user": {"login":"Gaubee","name":"G","avatar_url":"https://a","owner":true}
                    }),
                )),
            ),
        ]);
        let creds = Credentials {
            token: Some("gh-token".into()),
            session_token: Some(DEV_SESSION_VECTOR.into()),
            ..Credentials::default()
        };
        let outcome = confirm_session(http.clone(), Some(creds)).await;
        assert_eq!(outcome.state, "unlocked");
        assert!(!outcome.offline);
        assert_eq!(
            http.calls(),
            vec!["GET /auth/session".to_string(), "POST /auth/session".to_string()]
        );
    }

    #[tokio::test]
    async fn confirm_revoked_session_and_rejected_exchange_locks() {
        let http = FakeHttp::new(vec![
            (
                "GET /auth/session".into(),
                Ok((401, serde_json::json!({"error":"revoked"}))),
            ),
            (
                "POST /auth/session".into(),
                Ok((403, serde_json::json!({"error":"not owner"}))),
            ),
        ]);
        let creds = Credentials {
            token: Some("gh-token".into()),
            session_token: Some(DEV_SESSION_VECTOR.into()),
            ..Credentials::default()
        };
        let outcome = confirm_session(http, Some(creds)).await;
        assert_eq!(outcome.state, "locked");
        assert!(outcome.message.contains("403"), "{}", outcome.message);
    }

    #[tokio::test]
    async fn legacy_token_exchanges_session_network_failure_falls_back_to_whoami() {
        let http = FakeHttp::new(vec![
            ("POST /auth/session".into(), Err("连接失败".to_string())),
            (
                "GET /auth/whoami".into(),
                Ok((
                    200,
                    serde_json::json!({"login":"Gaubee","name":"G","avatar_url":"https://a"}),
                )),
            ),
        ]);
        let creds = Credentials {
            token: Some("gh-token".into()),
            ..Credentials::default()
        };
        let outcome = confirm_session(http.clone(), Some(creds)).await;
        assert_eq!(outcome.state, "unlocked");
        let saved = outcome.credentials.expect("saved creds");
        assert_eq!(saved.login.as_deref(), Some("Gaubee"));
        assert_eq!(saved.token.as_deref(), Some("gh-token"));
        assert!(saved.session_token.is_none());
        assert_eq!(
            http.calls(),
            vec!["POST /auth/session".to_string(), "GET /auth/whoami".to_string()]
        );
    }

    #[tokio::test]
    async fn legacy_token_non_owner_whoami_locks() {
        let http = FakeHttp::new(vec![
            ("POST /auth/session".into(), Ok((404, serde_json::json!({})))),
            (
                "GET /auth/whoami".into(),
                Ok((200, serde_json::json!({"login":"someone-else"}))),
            ),
        ]);
        crate::env_store::configure(r#"{"GAUBEE_X_GITHUB_LOGIN":"Gaubee"}"#).unwrap();
        let creds = Credentials {
            token: Some("gh-token".into()),
            ..Credentials::default()
        };
        let outcome = confirm_session(http, Some(creds)).await;
        crate::env_store::reset();
        assert_eq!(outcome.state, "locked");
        assert!(outcome.message.contains("不在允许名单"), "{}", outcome.message);
    }

    #[tokio::test]
    async fn expired_local_session_without_network_locks() {
        // 损坏/非内嵌公钥签发的会话 + 网络失败且没有 GitHub token → 锁屏。
        let http = FakeHttp::new(vec![("GET /auth/session".into(), Err("timeout".into()))]);
        let creds = Credentials {
            session_token: Some("gxs1.bad.bad".into()),
            ..Credentials::default()
        };
        let outcome = confirm_session(http, Some(creds)).await;
        assert_eq!(outcome.state, "locked");
        assert!(outcome.message.contains("过期") || outcome.message.contains("重新登录"), "{}", outcome.message);
    }

    #[tokio::test]
    async fn whoami_not_found_reports_deployment_error() {
        let http = FakeHttp::new(vec![
            ("POST /auth/session".into(), Ok((404, serde_json::json!({})))),
            ("GET /auth/whoami".into(), Ok((404, serde_json::json!({})))),
        ]);
        let creds = Credentials {
            token: Some("gh-token".into()),
            ..Credentials::default()
        };
        let outcome = confirm_session(http, Some(creds)).await;
        assert_eq!(outcome.state, "locked");
        assert!(outcome.message.contains("404") || outcome.message.contains("未部署"), "{}", outcome.message);
    }

    #[test]
    fn credentials_serialize_roundtrip_and_legacy_migration() {
        let legacy = serde_json::json!({"token":"gh-only"});
        let creds: Credentials = serde_json::from_value(legacy).unwrap();
        assert_eq!(creds.token.as_deref(), Some("gh-only"));
        assert!(creds.session_token.is_none());
        let full = Credentials {
            token: Some("gh".into()),
            session_token: Some(DEV_SESSION_VECTOR.into()),
            login: Some("Gaubee".into()),
            name: Some("G".into()),
            avatar_url: Some("https://a".into()),
            expires_at: Some(4_102_444_800),
        };
        let json = serde_json::to_value(&full).unwrap();
        for key in ["token", "session_token", "login", "name", "avatar_url", "expires_at"] {
            assert!(json.get(key).is_some(), "missing {key}");
        }
        let back: Credentials = serde_json::from_value(json).unwrap();
        assert_eq!(back, full);
    }

    #[tokio::test]
    async fn complete_login_with_invalid_session_and_401_locks() {
        let http = FakeHttp::new(vec![(
            "POST /auth/session".into(),
            Ok((401, serde_json::json!({"error":"bad token"}))),
        )]);
        let error = complete_login(http, Some("gh".into()), None, None)
            .await
            .expect_err("401 应报错");
        assert!(error.contains("401"), "{error}");
    }

    #[tokio::test]
    async fn complete_login_prefers_valid_callback_session_without_network() {
        let http = FakeHttp::new(vec![]);
        let creds = complete_login(
            http.clone(),
            Some("gh".into()),
            Some(DEV_SESSION_VECTOR.into()),
            Some("Gaubee".into()),
        )
        .await
        .expect("三字段齐全应直接落地");
        assert_eq!(creds.token.as_deref(), Some("gh"));
        assert_eq!(creds.session_token(), Some(DEV_SESSION_VECTOR));
        assert_eq!(creds.login.as_deref(), Some("Gaubee"));
        assert_eq!(creds.expires_at, Some(4_102_444_800));
        assert!(http.calls().is_empty());
    }

    #[tokio::test]
    async fn complete_login_invalid_callback_session_falls_back_to_token_exchange() {
        let http = FakeHttp::new(vec![(
            "POST /auth/session".into(),
            Ok((
                200,
                serde_json::json!({
                    "session_token": DEV_SESSION_VECTOR,
                    "expires_at": 4_102_444_800u64,
                    "auth": "session",
                    "user": {"login":"Gaubee","name":"G","avatar_url":"https://a","owner":true}
                }),
            )),
        )]);
        let creds = complete_login(http, Some("gh".into()), Some("gxs1.bad.bad".into()), None)
            .await
            .expect("会话损坏时应回退 POST");
        assert_eq!(creds.session_token(), Some(DEV_SESSION_VECTOR));
        assert_eq!(creds.login.as_deref(), Some("Gaubee"));
    }
}
