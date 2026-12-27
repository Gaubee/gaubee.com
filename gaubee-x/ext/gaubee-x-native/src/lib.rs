//! gaubee-x 的 Rust 业务内核（nshm `gaubee-x-native`）：平台无关业务
//! （数据投影、视频/YouTube、GitHub 工作区、终端纯逻辑、LLM 估算、本地包
//! 验签/导入、会话登录）都在这里；TSX 只做外壳与页面。
//!
//! 所有跨边界返回值均为 JSON `String`（TSX 侧解析为 TS 接口）；数据集在
//! Rust 内缓存，避免把数百 KB JSON 反复跨边界传递。下载/更新进度用
//! static 状态 + TSX 定时轮询 `status()`。

pub mod apps;
pub mod engine;
pub mod env_store;
pub mod packages;
pub mod platform;

use std::sync::{Arc, Mutex, OnceLock};

use nsh_core::prelude::*;

use crate::engine::auth::{self, Credentials, SessionOutcome};
use crate::engine::model::{Format, MediaInfo};
use crate::engine::stars::StarRepo;
use crate::engine::taxonomy::TaxonomySection;
use crate::platform::{HttpClient, Platform, Progress};

#[nsh_core::element::native_module("gaubee-x-native")]
fn native(registry: &mut Registry) {
    registry
        .module::<PlatformApi>()
        .module::<AppsApi>()
        .module::<AuthApi>()
        .module::<MediaApi>()
        .module::<StarsApi>()
        .module::<DepsApi>()
        .module::<XApi>()
        .module::<GraphApi>()
        .module::<GithubApi>()
        .module::<TerminalApi>()
        .module::<LlmApi>()
        .module::<UpdateApi>()
        .module::<PackagesApi>()
        .module::<StorageApi>();
}

/// 桌面/Android 平台下载客户端需要的 tokio 运行时（惰性创建，2 线程）。
#[cfg(not(target_arch = "wasm32"))]
pub fn runtime() -> &'static tokio::runtime::Runtime {
    static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("tokio runtime")
    })
}

fn to_json<T: serde::Serialize>(value: &T) -> Result<String, String> {
    serde_json::to_string(value).map_err(|error| format!("JSON 序列化失败：{error}"))
}

fn platform() -> Arc<dyn Platform> {
    platform::default_platform()
}

fn http() -> Arc<dyn HttpClient> {
    platform().http()
}

/// 读取 GitHub token（始终用 GitHub token 调 GitHub/GitHub 工作区接口）。
fn github_token() -> Result<String, String> {
    platform()
        .load_credentials()
        .and_then(|creds| creds.github_token().map(str::to_string))
        .ok_or_else(|| "请先登录 GitHub".to_string())
}

/// 供 TSX 消费的凭据摘要：不含任何 token 字段（避免跨边界/显示泄露）。
/// `github_token` / `session_token` 仅作为布尔能力位跨边界，TSX 的
/// SessionSummary 不持久化、不显示 token 本身。
#[derive(serde::Serialize)]
#[serde(rename_all = "snake_case")]
struct SessionSummary {
    state: String,
    offline: bool,
    message: String,
    login: Option<String>,
    name: Option<String>,
    avatar_url: Option<String>,
    expires_at: Option<u64>,
    has_github_token: bool,
    has_session: bool,
}

fn summarize(outcome: &SessionOutcome) -> SessionSummary {
    let creds = outcome.credentials.as_ref();
    SessionSummary {
        state: outcome.state.clone(),
        offline: outcome.offline,
        message: outcome.message.clone(),
        login: outcome.login.clone(),
        name: outcome.name.clone(),
        avatar_url: outcome.avatar_url.clone(),
        expires_at: creds.and_then(|c| c.expires_at),
        has_github_token: creds.and_then(|c| c.github_token()).is_some(),
        has_session: creds.and_then(|c| c.session_token()).is_some(),
    }
}

fn summarize_creds(creds: Option<&Credentials>) -> SessionSummary {
    SessionSummary {
        state: if creds.is_some() { "unlocked".into() } else { "locked".into() },
        offline: false,
        message: String::new(),
        login: creds.and_then(|c| c.login.clone()),
        name: creds.and_then(|c| c.name.clone()),
        avatar_url: creds.and_then(|c| c.avatar_url.clone()),
        expires_at: creds.and_then(|c| c.expires_at),
        has_github_token: creds.and_then(|c| c.github_token()).is_some(),
        has_session: creds.and_then(|c| c.session_token()).is_some(),
    }
}

// ---------------------------------------------------------------------------
// Platform
// ---------------------------------------------------------------------------

/// 平台信息与系统动作。
#[module]
pub struct PlatformApi;

#[module]
impl PlatformApi {
    /// 注入 TSX 侧 `process.env` 中 GAUBEE_X_* 的覆盖（nsh test modules 桩只到 JS 侧）。
    pub fn configure_env(json: String) -> Result<(), String> {
        env_store::configure(&json)
    }

    /// 平台摘要 JSON：{ name, web, android, desktop, os, version, downloadDir, packagesDir, dataDir }
    pub async fn info() -> Result<String, String> {
        let plat = platform();
        let web = platform::is_web_host();
        let android = platform::is_android_host();
        let packages_dir = plat.packages_dir();
        let packages_dir_label = if web {
            None
        } else if let Some(home) = env_store::get("HOME") {
            let canonical = std::path::Path::new(&home)
                .join(".gaubee-x")
                .join("packages");
            if packages_dir == canonical {
                Some("~/.gaubee-x/packages/".to_string())
            } else {
                Some(packages_dir.display().to_string())
            }
        } else {
            Some(packages_dir.display().to_string())
        };
        to_json(&serde_json::json!({
            "name": if web { "web" } else if android { "android" } else { "desktop" },
            "web": web,
            "android": android,
            "desktop": plat.name() != "web" && !android,
            "os": nsh_core::element::platform_name(),
            "version": env!("CARGO_PKG_VERSION"),
            "downloadDir": plat.download_dir().display().to_string(),
            "packagesDir": packages_dir.display().to_string(),
            "packagesDirLabel": packages_dir_label,
            "dataDir": nsh_core::element::data_dir().map(|p| p.display().to_string()),
        }))
    }

    /// 用系统浏览器打开 URL（桌面 `open` / Android Intent / Web window.open）。
    pub async fn open_url(url: String) -> Result<bool, String> {
        if cfg!(target_os = "android") && !platform::is_android_host() {
            // 非 Android 宿主二进制（例如 headless 测试声明 platform: android）：
            // 用桌面命令打开，不触碰 Android JNI。
        }
        let opened = nsh_core::element::open_url(url).await;
        Ok(opened)
    }

    /// 写系统剪贴板（登录锁屏「复制授权链接」用）。
    pub async fn copy_text(text: String) -> Result<bool, String> {
        let write = nsh_core::element::set_clipboard_text(text).await;
        Ok(!matches!(write, nsh_core::element::ClipboardWrite::Failed))
    }
}

// ---------------------------------------------------------------------------
// Apps
// ---------------------------------------------------------------------------

/// 应用注册表（APPS / 分组 / 关键词 / 收藏与 X 子页定义）。
#[module]
pub struct AppsApi;

#[module]
impl AppsApi {
    /// 应用列表与子页定义 JSON。
    pub fn list() -> Result<String, String> {
        apps::apps_json()
    }
}

// ---------------------------------------------------------------------------
// Auth / sessions
// ---------------------------------------------------------------------------

#[cfg(not(target_arch = "wasm32"))]
static LOOPBACK: Mutex<Option<(std::net::TcpListener, String)>> = Mutex::new(None);
static ANDROID_NONCE: Mutex<Option<String>> = Mutex::new(None);

/// 会话登录与 OAuth 回调。
#[module]
pub struct AuthApi;

#[module]
impl AuthApi {
    /// 启动即时状态（不等待网络）：本地有效会话立即解锁；仅有 GitHub token
    /// 返回 `checking`；无凭据返回 `locked`。返回值不含 token。
    pub async fn immediate() -> Result<String, String> {
        let plat = platform();
        let creds = plat.load_credentials();
        let outcome = auth::immediate_state(creds);
        to_json(&summarize(&outcome))
    }

    /// 后台确认会话（GET /auth/session → 401 静默 POST /auth/session → 回退
    /// whoami）：网络失败且本地会话有效时保持解锁并标记 offline。
    pub async fn confirm() -> Result<String, String> {
        let plat = platform();
        let creds = plat.load_credentials();
        let outcome = auth::confirm_session(plat.http(), creds.clone()).await;
        if outcome.state == "unlocked" {
            if let Some(updated) = outcome.credentials.as_ref() {
                let _ = plat.save_credentials(Some(updated));
            }
        } else if outcome.state == "locked" {
            // 明确失效（401/403/非 Owner）时清理；网络类失败保留 GitHub token 以便重试。
            if let Some(old) = creds {
                if outcome.keep_github_token && old.github_token().is_some() {
                    let cleaned = Credentials {
                        token: old.token.clone(),
                        login: old.login.clone(),
                        name: old.name.clone(),
                        avatar_url: old.avatar_url.clone(),
                        ..Credentials::default()
                    };
                    let _ = plat.save_credentials(Some(&cleaned));
                } else {
                    let _ = plat.save_credentials(None);
                }
            }
        }
        to_json(&summarize(&outcome))
    }

    /// 开始 OAuth 授权：桌面绑定 loopback 并返回 `direct=1` 授权 URL；
    /// Android 返回 scheme+nonce URL；Web 返回 portal URL。
    pub async fn start_oauth() -> Result<String, String> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            if !platform::is_web_host() {
                if cfg!(target_os = "android") && platform::is_android_host() {
                    let nonce = auth::make_nonce();
                    if let Ok(mut guard) = ANDROID_NONCE.lock() {
                        *guard = Some(nonce.clone());
                    }
                    let url = engine::browser_login::authorize_url_scheme(&nonce);
                    return to_json(
                        &serde_json::json!({"kind": "scheme", "url": url, "nonce": nonce}),
                    );
                }
                let (listener, port) = engine::browser_login::bind_loopback()?;
                let nonce = auth::make_nonce();
                let url = engine::browser_login::authorize_url(port);
                if let Ok(mut guard) = LOOPBACK.lock() {
                    *guard = Some((listener, nonce));
                }
                return to_json(
                    &serde_json::json!({"kind": "loopback", "url": url, "port": port}),
                );
            }
        }
        let origin = engine::browser_login::web_origin();
        let url = engine::browser_login::authorize_url_portal(&origin);
        to_json(&serde_json::json!({"kind": "portal", "url": url}))
    }

    /// 桌面 loopback：阻塞等待浏览器回调（在专用线程上，不占引擎线程），
    /// 完成后换取/保存会话并返回摘要。
    pub async fn wait_loopback() -> Result<String, String> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let taken = LOOPBACK
                .lock()
                .ok()
                .and_then(|mut guard| guard.take())
                .ok_or("尚未开始桌面授权")?;
            let (listener, nonce) = taken;
            let handle = runtime().spawn_blocking(move || {
                engine::browser_login::wait_for_login(listener, &nonce)
            });
            let callback = handle
                .await
                .map_err(|error| format!("等待授权失败：{error}"))??;
            if let Some(error) = callback.error {
                return Err(format!("授权未完成：{error}"));
            }
            let plat = platform();
            let creds = auth::complete_login(
                plat.http(),
                callback.token,
                callback.session,
                callback.login,
            )
            .await?;
            plat.save_credentials(Some(&creds))?;
            to_json(&summarize_creds(Some(&creds)))
        }
        #[cfg(target_arch = "wasm32")]
        {
            Err("桌面授权在当前平台不可用".into())
        }
    }

    /// 解析系统交给应用的回跳 URL（Android scheme / Web fragment）：
    /// 校验 nonce（Android）、换取会话并保存。
    pub async fn handle_callback(url: String) -> Result<String, String> {
        let callback = if platform::is_web_host() {
            engine::browser_login::parse_web_callback(&url)
        } else {
            engine::browser_login::parse_callback(&url)
                .or_else(|| engine::browser_login::parse_web_callback(&url))
        };
        let Some(callback) = callback else {
            return Err("回调地址不是登录回调".into());
        };
        if let Some(error) = callback.error {
            return Err(format!("授权未完成：{error}"));
        }
        let expected = ANDROID_NONCE
            .lock()
            .ok()
            .and_then(|mut guard| guard.take());
        if let Some(expected) = expected {
            if callback.nonce.as_deref() != Some(expected.as_str()) {
                return Err("登录回调 nonce 不匹配".into());
            }
        }
        let plat = platform();
        let creds = auth::complete_login(plat.http(), callback.token, callback.session, callback.login).await?;
        plat.save_credentials(Some(&creds))?;
        to_json(&summarize_creds(Some(&creds)))
    }

    /// 退出登录：尽力通知 `POST /auth/logout`，然后清除本地凭据。
    pub async fn logout() -> Result<String, String> {
        let plat = platform();
        if let Some(session) = plat
            .load_credentials()
            .and_then(|creds| creds.session_token().map(str::to_string))
        {
            let _ = auth::logout(plat.http(), &session).await;
        }
        plat.save_credentials(None)?;
        to_json(&summarize_creds(None))
    }

    /// 测试/脚本用：注入登录 token（`GAUBEE_X_TOKEN` 语义），保存为凭据。
    pub async fn save_token(token: String) -> Result<String, String> {
        let plat = platform();
        let creds = Credentials {
            token: Some(token),
            ..Credentials::default()
        };
        plat.save_credentials(Some(&creds))?;
        to_json(&summarize_creds(Some(&creds)))
    }

    /// 本地验签是否有效（供设置页显示）。
    pub async fn local_valid() -> Result<bool, String> {
        Ok(platform()
            .load_credentials()
            .is_some_and(|creds| auth::credentials_locally_valid(&creds)))
    }
}

// ---------------------------------------------------------------------------
// Media (video download)
// ---------------------------------------------------------------------------

static LAST_PROBE: Mutex<Option<MediaInfo>> = Mutex::new(None);
#[derive(Clone, serde::Serialize)]
struct DownloadProgress {
    busy: bool,
    format_id: String,
    received: u64,
    total: Option<u64>,
    done: bool,
    saved: String,
    error: String,
}
static DOWNLOAD_STATE: Mutex<DownloadProgress> = Mutex::new(DownloadProgress {
    busy: false,
    format_id: String::new(),
    received: 0,
    total: None,
    done: false,
    saved: String::new(),
    error: String::new(),
});

/// 视频链接解析与下载。
#[module]
pub struct MediaApi;

#[module]
impl MediaApi {
    /// 解析 X / YouTube 链接，返回 MediaInfo JSON。
    pub async fn probe(url: String) -> Result<String, String> {
        let plat = platform();
        let raw = url.trim();
        if raw.is_empty() {
            return Err("请输入 X 或 YouTube 链接".into());
        }
        let info = engine::probe(plat, raw).await?;
        if let Ok(mut guard) = LAST_PROBE.lock() {
            *guard = Some(info.clone());
        }
        to_json(&info)
    }

    /// 下载一个档位。`infoJson` 为解析结果，`formatId` 为所选档位 id；
    /// 进度写入 static 状态，TSX 用 `downloadStatus()` 轮询。
    pub async fn download(info_json: String, format_id: String) -> Result<String, String> {
        let info: MediaInfo =
            serde_json::from_str(&info_json).map_err(|e| format!("媒体信息格式错误：{e}"))?;
        let format: Format = info
            .formats
            .iter()
            .find(|item| item.id == format_id)
            .cloned()
            .ok_or("没有找到所选档位")?;
        if !format.downloadable {
            return Err("这个档位是分轨视频，当前版本还不能直接下载".into());
        }
        if platform::is_web_host() {
            return Err("Web 预览版不支持下载到本地".into());
        }
        if let Ok(mut state) = DOWNLOAD_STATE.lock() {
            *state = DownloadProgress {
                busy: true,
                format_id: format_id.clone(),
                received: 0,
                total: format.size,
                done: false,
                saved: String::new(),
                error: String::new(),
            };
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let plat: Arc<dyn Platform> =
                Arc::new(platform::desktop::DesktopPlatform::with_download_client());
            let info_clone = info.clone();
            let format_clone = format.clone();
            let result: Result<engine::download::DownloadedFile, String> = {
                // 下载 future 非 Send（HttpClient 用 ?Send），放到独立线程的
                // current-thread runtime 上 block_on，既不阻塞引擎线程，也不要求 Send。
                let handle = std::thread::spawn(move || {
                    let rt = tokio::runtime::Builder::new_current_thread()
                        .enable_all()
                        .build()
                        .map_err(|e| format!("下载运行时创建失败：{e}"))?;
                    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<(u64, Option<u64>)>();
                    let on_progress: Progress = Arc::new(move |done, total| {
                        let _ = tx.send((done, total));
                    });
                    std::thread::spawn(move || {
                        while let Some((done, total)) = rx.blocking_recv() {
                            if let Ok(mut state) = DOWNLOAD_STATE.lock() {
                                state.received = done;
                                state.total = total;
                            }
                        }
                    });
                    rt.block_on(engine::download::download(plat, &info_clone, &format_clone, on_progress))
                });
                handle
                    .join()
                    .map_err(|_| "下载线程崩溃".to_string())?
            };
            match result {
                Ok(file) => {
                    if let Ok(mut state) = DOWNLOAD_STATE.lock() {
                        state.busy = false;
                        state.done = true;
                        state.saved = file.display.clone();
                    }
                    to_json(&file)
                }
                Err(error) => {
                    if let Ok(mut state) = DOWNLOAD_STATE.lock() {
                        state.busy = false;
                        state.error = error.clone();
                    }
                    Err(error)
                }
            }
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (info, format);
            if let Ok(mut state) = DOWNLOAD_STATE.lock() {
                state.busy = false;
                state.error = "Web 预览版不支持下载到本地".into();
            }
            Err("Web 预览版不支持下载到本地".into())
        }
    }

    /// 当前下载进度 JSON。
    pub fn download_status() -> Result<String, String> {
        let state = DOWNLOAD_STATE
            .lock()
            .map_err(|_| "下载状态锁损坏".to_string())?
            .clone();
        to_json(&state)
    }
}

// ---------------------------------------------------------------------------
// Stars / taxonomy
// ---------------------------------------------------------------------------

static STARS: Mutex<Option<Vec<StarRepo>>> = Mutex::new(None);
static TAXONOMY: Mutex<Option<Vec<TaxonomySection>>> = Mutex::new(None);

/// 收藏数据（stars.json / taxonomy.json）与本地查询。
#[module]
pub struct StarsApi;

#[module]
impl StarsApi {
    /// 拉取收藏数据并缓存。
    pub async fn load() -> Result<String, String> {
        let repos = engine::stars::load(http()).await?;
        let count = repos.len();
        if let Ok(mut guard) = STARS.lock() {
            *guard = Some(repos);
        }
        to_json(&serde_json::json!({"count": count}))
    }

    /// 加载标记：已加载返回数量，未加载返回 null。
    pub fn loaded() -> Result<String, String> {
        let count = STARS.lock().map(|g| g.as_ref().map(|r| r.len())).unwrap_or(None);
        to_json(&serde_json::json!({"count": count}))
    }

    /// 收藏数据概览 JSON（语言分布 + 总数）。
    pub fn overview() -> Result<String, String> {
        let data = STARS.lock().map(|g| g.clone()).unwrap_or(None);
        let Some(repos) = data else {
            return to_json(&serde_json::json!({"loaded": false}));
        };
        let langs: Vec<serde_json::Value> = engine::stars::languages(&repos)
            .into_iter()
            .map(|(lang, count)| serde_json::json!({"lang": lang, "count": count}))
            .collect();
        to_json(&serde_json::json!({"loaded": true, "count": repos.len(), "languages": langs}))
    }

    /// 多关键词 + 语言筛选（最多 200 条）；返回命中总数与列表。
    pub fn search(query: String, lang: String) -> Result<String, String> {
        let repos = STARS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        let only = if lang.is_empty() { None } else { Some(lang.as_str()) };
        let hits = engine::stars::search(&repos, &query, only);
        let total = hits.len();
        let items: Vec<&StarRepo> = hits.into_iter().take(200).collect();
        to_json(&serde_json::json!({"total": total, "items": items}))
    }

    /// 收藏序号/仓库名反查。
    pub fn star_at(query: String) -> Result<String, String> {
        let repos = STARS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::stars::star_at(&repos, &query))
    }

    /// 保鲜检查（archived + 超过 years 年未推送）。
    pub fn stale(years: u64) -> Result<String, String> {
        let repos = STARS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::stars::stale_repos(&repos, years))
    }

    /// 最近 since_days 天新增/累计时间线。
    pub fn timeline(since_days: u64) -> Result<String, String> {
        let repos = STARS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::stars::timeline(&repos, since_days))
    }

    /// 主题漂移（最近 days 天 vs 前 days 天）。
    pub fn drift(days: u64) -> Result<String, String> {
        let repos = STARS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::stars::topic_drift(&repos, days))
    }

    /// 拉取分类数据并缓存。
    pub async fn load_taxonomy() -> Result<String, String> {
        let sections = engine::taxonomy::load(http()).await?;
        let count = sections.len();
        if let Ok(mut guard) = TAXONOMY.lock() {
            *guard = Some(sections);
        }
        to_json(&serde_json::json!({"count": count}))
    }

    /// 分类浏览（按 taxonomy 顺序，支持关键词与分类过滤）。
    pub fn browse(query: String, section: String) -> Result<String, String> {
        let repos = STARS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        let sections = TAXONOMY.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        let only = if section.is_empty() { None } else { Some(section.as_str()) };
        let hits = engine::taxonomy::browse(&sections, &repos, &query, only);
        let sections_json: Vec<serde_json::Value> = TAXONOMY
            .lock()
            .map(|g| g.clone())
            .unwrap_or(None)
            .unwrap_or_default()
            .into_iter()
            .map(|s| serde_json::json!({"section": s.section}))
            .collect();
        to_json(&serde_json::json!({"hits": hits, "sections": sections_json}))
    }

    /// 星标周流向（最近 days 天新增按策展分类聚合）。
    pub fn flow(days: u64) -> Result<String, String> {
        let repos = STARS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        let sections = TAXONOMY.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::stars::weekly_star_flow(&repos, &sections, days))
    }
}

// ---------------------------------------------------------------------------
// Deps
// ---------------------------------------------------------------------------

static DEPS: Mutex<Option<Vec<engine::deps::DepRepo>>> = Mutex::new(None);
static DEPS_CHANGES: Mutex<Option<engine::deps::DepsChanges>> = Mutex::new(None);

/// 依赖图谱（溯源与变更快照）。
#[module]
pub struct DepsApi;

#[module]
impl DepsApi {
    /// 拉取依赖数据并缓存。
    pub async fn load() -> Result<String, String> {
        let repos = engine::deps::load(http()).await?;
        let count = repos.len();
        if let Ok(mut guard) = DEPS.lock() {
            *guard = Some(repos);
        }
        to_json(&serde_json::json!({"count": count}))
    }

    /// 拉取依赖变更快照并缓存。
    pub async fn load_changes() -> Result<String, String> {
        let changes = engine::deps::load_changes(http()).await?;
        let summary = to_json(&changes)?;
        if let Ok(mut guard) = DEPS_CHANGES.lock() {
            *guard = Some(changes);
        }
        Ok(summary)
    }

    /// 缓存中的依赖变更快照。
    pub fn changes() -> Result<String, String> {
        let value = DEPS_CHANGES.lock().map(|g| g.clone()).unwrap_or(None);
        to_json(&value)
    }

    /// 依赖溯源：某包被哪些公开项目使用。
    pub fn find(pkg: String) -> Result<String, String> {
        let repos = DEPS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::deps::find_dep(&repos, &pkg))
    }
}

// ---------------------------------------------------------------------------
// X
// ---------------------------------------------------------------------------

static XPOSTS: Mutex<Option<Vec<engine::xposts::XItem>>> = Mutex::new(None);

/// X 动态投影（搜索 / 作者榜 / 收藏 × X 交叉）。
#[module]
pub struct XApi;

#[module]
impl XApi {
    /// 拉取 X 动态数据并缓存。
    pub async fn load() -> Result<String, String> {
        let items = engine::xposts::load(http()).await?;
        let count = items.len();
        if let Ok(mut guard) = XPOSTS.lock() {
            *guard = Some(items);
        }
        to_json(&serde_json::json!({"count": count}))
    }

    /// 搜索（多关键词 AND，可限定作者；最多 60 条）。
    pub fn search(query: String, author: String) -> Result<String, String> {
        let items = XPOSTS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        let hits: Vec<_> = engine::xposts::search(&items, &query)
            .into_iter()
            .filter(|it| author.is_empty() || it.author == author)
            .take(60)
            .collect();
        to_json(&serde_json::json!({"total": hits.len(), "items": hits}))
    }

    /// 作者榜（按出现次数、最近日期排序）。
    pub fn authors(limit: u64) -> Result<String, String> {
        let items = XPOSTS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::xposts::top_authors(&items, limit as usize))
    }

    /// 某作者的动态（时间倒序）。
    pub fn by_author(author: String, limit: u64) -> Result<String, String> {
        let items = XPOSTS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::xposts::by_author(&items, &author, limit as usize))
    }

    /// 收藏 × X 交叉分析（使用已缓存的 stars 与 x 数据）。
    pub fn cross(query: String) -> Result<String, String> {
        let stars = STARS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        let posts = XPOSTS.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::cross::star_x_cross(&stars, &posts, &query))
    }
}

// ---------------------------------------------------------------------------
// Graph
// ---------------------------------------------------------------------------

static GRAPH: Mutex<Option<engine::graph::SkillGraph>> = Mutex::new(None);

/// 技术采用图谱。
#[module]
pub struct GraphApi;

#[module]
impl GraphApi {
    /// 拉取技术图谱并缓存。
    pub async fn load() -> Result<String, String> {
        let graph = engine::graph::load(http()).await?;
        let summary = to_json(&serde_json::json!({
            "stats": graph.stats,
        }))?;
        if let Ok(mut guard) = GRAPH.lock() {
            *guard = Some(graph);
        }
        Ok(summary)
    }

    /// 图谱统计（未加载返回 null）。
    pub fn stats() -> Result<String, String> {
        let graph = GRAPH.lock().map(|g| g.clone()).unwrap_or(None);
        to_json(&serde_json::json!({"stats": graph.as_ref().map(|g| g.stats.clone())}))
    }

    /// 技术 → 项目 / 项目 → 技术（各最多 12 个匹配）。
    pub fn adoption(query: String) -> Result<String, String> {
        let graph = GRAPH.lock().map(|g| g.clone()).unwrap_or(None).unwrap_or_default();
        to_json(&engine::graph::tech_adoption(&graph, &query))
    }
}

// ---------------------------------------------------------------------------
// LLM
// ---------------------------------------------------------------------------

/// LLM 内存/显存估算（纯计算）。
#[module]
pub struct LlmApi;

#[module]
impl LlmApi {
    /// 输入 JSON（MemFitInput 字段）→ MemFit JSON。
    pub fn estimate(input_json: String) -> Result<String, String> {
        let input: engine::llm_mem::MemFitInput = serde_json::from_str(&input_json)
            .map_err(|error| format!("估算输入格式错误：{error}"))?;
        to_json(&engine::llm_mem::estimate(input))
    }
}

// ---------------------------------------------------------------------------
// GitHub
// ---------------------------------------------------------------------------

/// GitHub 工作区（仓库 / 提交 / 文件 / Issues / README / 提交）。
#[module]
pub struct GithubApi;

#[module]
impl GithubApi {
    /// 登录用户的仓库列表（分页拉全）。
    pub async fn list_repos() -> Result<String, String> {
        let token = github_token()?;
        let repos = engine::github::list_repos(http(), &token).await?;
        to_json(&repos)
    }

    /// 仓库最近 30 条提交。
    pub async fn list_commits(repo: String) -> Result<String, String> {
        let token = github_token()?;
        let commits = engine::github::list_commits(http(), &token, &repo).await?;
        to_json(&commits)
    }

    /// 仓库目录（目录优先、再按名称排序）。
    pub async fn list_contents(repo: String, path: String) -> Result<String, String> {
        let token = github_token()?;
        let entries = engine::github::list_contents(http(), &token, &repo, &path).await?;
        to_json(&entries)
    }

    /// 读取文件正文与 blob sha。
    pub async fn read_file(repo: String, path: String) -> Result<String, String> {
        let token = github_token()?;
        let (text, sha) = engine::github::read_file_with_sha(http(), &token, &repo, &path).await?;
        to_json(&serde_json::json!({"text": text, "sha": sha}))
    }

    /// 提交单个文件（新建时 sha 为空，PUT 不带 sha）。
    pub async fn commit_file(
        repo: String,
        path: String,
        content: String,
        message: String,
        sha: String,
    ) -> Result<String, String> {
        let token = github_token()?;
        let result =
            engine::github::commit_file(http(), &token, &repo, &path, &content, &message, &sha)
                .await?;
        to_json(&result)
    }

    /// Issues / PR 列表（state: open | closed | all）。
    pub async fn list_issues(repo: String, state: String) -> Result<String, String> {
        let token = github_token()?;
        let items = engine::github::list_issues(http(), &token, &repo, &state).await?;
        to_json(&items)
    }

    /// 拉取默认分支 README（前 4000 字）。
    pub async fn readme(repo: String) -> Result<String, String> {
        let token = github_token()?;
        let readme = engine::github::repo_readme(http(), &token, &repo).await?;
        to_json(&readme)
    }

    /// 仓库摘要归一化（剥离 Markdown 链接描述 → 纯文本、语言占位「未标注」、
    /// 临时仓库标记），返回 TSX 可直接展示的列表。
    pub fn normalize_repos(repos_json: String) -> Result<String, String> {
        let repos: Vec<engine::github::RepoSummary> =
            serde_json::from_str(&repos_json).map_err(|e| format!("仓库列表格式错误：{e}"))?;
        let rows: Vec<serde_json::Value> = repos
            .iter()
            .map(|repo| {
                let description = engine::github::description_text(repo.description.as_deref());
                serde_json::json!({
                    "fullName": repo.full_name,
                    "name": repo.name,
                    "description": description,
                    "hasDescription": !description.trim().is_empty(),
                    "private": repo.private,
                    "fork": repo.fork,
                    "archived": repo.archived,
                    "language": engine::github::language_label(repo.language.as_deref()),
                    "stars": repo.stargazers_count,
                    "pushedAt": repo.pushed_at.chars().take(10).collect::<String>(),
                    "defaultBranch": repo.default_branch,
                    "isTemp": engine::github::is_temp_repo(&repo.full_name),
                })
            })
            .collect();
        to_json(&rows)
    }
}

// ---------------------------------------------------------------------------
// Terminal
// ---------------------------------------------------------------------------

/// 终端应用命令面板（纯逻辑在 Rust，网络执行走 GitHub API）。
#[module]
pub struct TerminalApi;

#[module]
impl TerminalApi {
    /// 执行一条输入：返回 `{kind:"done"|"network", log, status, clear, job}`。
    pub fn step(command: String, repo: String) -> Result<String, String> {
        let step = engine::terminal::step(&command, &repo);
        match step {
            engine::terminal::Step::Done { log, status, clear } => to_json(&serde_json::json!({
                "kind": "done", "log": log, "status": status, "clear": clear
            })),
            engine::terminal::Step::Network { job, status } => to_json(&serde_json::json!({
                "kind": "network",
                "status": status,
                "job": match &job {
                    engine::terminal::Job::Ls { repo, path } => serde_json::json!({"kind":"ls","repo":repo,"path":path, "label":"ls"}),
                    engine::terminal::Job::Cat { repo, path } => serde_json::json!({"kind":"cat","repo":repo,"path":path, "label":"cat"}),
                    engine::terminal::Job::Readme { repo } => serde_json::json!({"kind":"readme","repo":repo,"label":"readme"}),
                }
            })),
        }
    }

    /// 执行网络命令：返回 `{log, status}`；失败时 `log` 含中文错误、`status` 标失败。
    pub async fn exec(job_json: String) -> Result<String, String> {
        let value: serde_json::Value =
            serde_json::from_str(&job_json).map_err(|e| format!("命令格式错误：{e}"))?;
        let kind = value.get("kind").and_then(|v| v.as_str()).unwrap_or("");
        let repo = value.get("repo").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let path = value.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let job = match kind {
            "ls" => engine::terminal::Job::Ls { repo, path },
            "cat" => engine::terminal::Job::Cat { repo, path },
            "readme" => engine::terminal::Job::Readme { repo },
            _ => return Err("未知的网络命令".into()),
        };
        let token = match github_token() {
            Ok(token) => token,
            Err(error) => {
                let (log, _) = engine::terminal::format_outcome(&job, Err(error));
                return to_json(&serde_json::json!({"log": log, "status": "未登录"}));
            }
        };
        let result = engine::terminal::run_job(http(), &token, &job).await;
        let (log, status) = engine::terminal::format_outcome(&job, result);
        to_json(&serde_json::json!({"log": log, "status": status}))
    }
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

#[derive(Clone, serde::Serialize)]
struct UpdateStatus {
    state: String,
    version: Option<String>,
    release_url: Option<String>,
    notes_summary: Option<String>,
    received: u64,
    total: Option<u64>,
    message: String,
    action_label: String,
    status_label: String,
    progress_label: Option<String>,
    installed: bool,
}

static UPDATE: Mutex<Option<engine::update::UpdateState>> = Mutex::new(None);

/// 应用更新检查与应用内 APK 下载/安装。
#[module]
pub struct UpdateApi;

fn current_version() -> String {
    cronish_version()
}

/// 当前应用版本：与 nsh.json 的 version 同步（不依赖 TSX 传入）。
fn cronish_version() -> String {
    "0.2.0".to_string()
}

fn update_json(android: bool) -> Result<String, String> {
    let state = UPDATE
        .lock()
        .map(|g| g.clone())
        .unwrap_or(None)
        .unwrap_or(engine::update::UpdateState::Idle);
    let info = match &state {
        engine::update::UpdateState::Available(info)
        | engine::update::UpdateState::Downloading { info, .. }
        | engine::update::UpdateState::Ready { info, .. } => Some(info.clone()),
        _ => None,
    };
    let (kind, received, total, message, path) = match &state {
        engine::update::UpdateState::Idle => ("idle", 0, None, String::new(), None),
        engine::update::UpdateState::Checking => ("checking", 0, None, String::new(), None),
        engine::update::UpdateState::UpToDate => ("upToDate", 0, None, String::new(), None),
        engine::update::UpdateState::Available(_) => ("available", 0, None, String::new(), None),
        engine::update::UpdateState::Downloading { received, total, .. } => {
            ("downloading", *received, *total, String::new(), None)
        }
        engine::update::UpdateState::Ready { path, .. } => {
            ("ready", 0, None, String::new(), Some(path.display().to_string()))
        }
        engine::update::UpdateState::Failed(error) => {
            ("failed", 0, None, error.clone(), None)
        }
    };
    let progress_label = if kind == "downloading" {
        Some(engine::update::progress_label(received, total))
    } else {
        None
    };
    to_json(&UpdateStatus {
        state: kind.into(),
        version: info.as_ref().map(|i| i.version.clone()),
        release_url: info.as_ref().map(|i| i.release_url.clone()),
        notes_summary: info
            .as_ref()
            .map(|i| engine::update::summarize_notes(&i.notes, 200)),
        received,
        total,
        message,
        action_label: engine::update::action_label(&state, android).into(),
        status_label: engine::update::status_label(&state),
        progress_label,
        installed: path.is_some(),
    })
}

#[module]
impl UpdateApi {
    /// 检查最新 GitHub Release（带登录 token 避免匿名限流）。
    pub async fn check(manual: bool) -> Result<String, String> {
        let android = platform::is_android_host();
        if UPDATE
            .lock()
            .map(|g| g.as_ref().is_some_and(|s| s.is_busy()))
            .unwrap_or(false)
        {
            return update_json(android);
        }
        if let Ok(mut guard) = UPDATE.lock() {
            if manual {
                *guard = Some(engine::update::UpdateState::Checking);
            }
        }
        let token = platform()
            .load_credentials()
            .and_then(|creds| creds.github_token().map(str::to_string));
        let result = engine::update::check(http(), &current_version(), token).await;
        let outcome: Result<(), String> = match result {
            Ok(Some(info)) => {
                if let Ok(mut guard) = UPDATE.lock() {
                    *guard = Some(engine::update::UpdateState::Available(info));
                }
                Ok(())
            }
            Ok(None) => {
                if let Ok(mut guard) = UPDATE.lock() {
                    *guard = Some(engine::update::UpdateState::UpToDate);
                }
                Ok(())
            }
            Err(error) if manual => {
                if let Ok(mut guard) = UPDATE.lock() {
                    *guard = Some(engine::update::UpdateState::Failed(error));
                }
                Ok(())
            }
            Err(_) => {
                // 后台检查失败不打扰界面。
                Ok(())
            }
        };
        outcome?;
        update_json(android)
    }

    /// 当前更新状态 JSON（首页横条与设置页共用）。
    pub fn status() -> Result<String, String> {
        update_json(platform::is_android_host())
    }

    /// Android 应用内多路下载 APK（`.part` 断点续传），完成后直接拉起安装器。
    pub async fn download() -> Result<String, String> {
        if !platform::is_android_host() {
            return Err("桌面端暂未提供应用内自动安装包，请打开发布页".into());
        }
        #[cfg(target_os = "android")]
        {
            let info = UPDATE
                .lock()
                .ok()
                .and_then(|g| g.as_ref().and_then(|s| s.info().cloned()));
            let Some(info) = info else {
                return Err("没有可下载的新版本".into());
            };
            let plat = platform();
            let dest = plat
                .update_dir()
                .join(engine::update::apk_file_name(&info.version));
            if dest.is_file() {
                if let Ok(mut guard) = UPDATE.lock() {
                    *guard = Some(engine::update::UpdateState::Ready {
                        info,
                        path: dest.clone(),
                    });
                }
                return update_json(true);
            }
            let urls = engine::update::download_urls(&info.url, true);
            let received = std::fs::metadata(dest.with_extension("part"))
                .map(|m| m.len())
                .unwrap_or(0);
            if let Ok(mut guard) = UPDATE.lock() {
                *guard = Some(engine::update::UpdateState::Downloading {
                    info: info.clone(),
                    received,
                    total: None,
                });
            }
            // Android 上 plat.http() 是引擎 fetch 客户端（不支持流式下载/续传）；
            // APK 下载改用 reqwest 流式客户端。
            let download_plat: Arc<dyn Platform> =
                Arc::new(platform::desktop::DesktopPlatform::with_download_client());
            let http = download_plat.http();
            let dest_for_progress = dest.clone();
            let progress: Progress = Arc::new(move |done, total| {
                if let Ok(mut guard) = UPDATE.lock() {
                    if let Some(engine::update::UpdateState::Downloading {
                        info,
                        received,
                        total: total_slot,
                    }) = guard.as_mut()
                    {
                        *received = done;
                        *total_slot = total;
                        let _ = &dest_for_progress;
                    }
                }
            });
            match engine::update::download_apk(http, &urls, &dest, progress).await {
                Ok(path) => {
                    if let Ok(mut guard) = UPDATE.lock() {
                        *guard = Some(engine::update::UpdateState::Ready {
                            info: info.clone(),
                            path: path.clone(),
                        });
                    }
                    match plat.can_install_apps() {
                        Ok(true) => {
                            if let Err(error) = plat.install_apk(&path) {
                                return update_json_with_hint(error);
                            }
                        }
                        Ok(false) => {
                            let _ = plat.open_install_settings();
                        }
                        Err(error) => return update_json_with_hint(error),
                    }
                    update_json(true)
                }
                Err(error) => {
                    if let Ok(mut guard) = UPDATE.lock() {
                        *guard = Some(engine::update::UpdateState::Failed(error.clone()));
                    }
                    Err(error)
                }
            }
        }
        #[cfg(not(target_os = "android"))]
        {
            Err("当前平台不支持应用内安装".into())
        }
    }

    /// 已下载完成后再次拉起安装器。
    pub async fn install() -> Result<String, String> {
        #[cfg(target_os = "android")]
        {
            let plat = platform();
            let path = UPDATE
                .lock()
                .ok()
                .and_then(|g| g.as_ref().and_then(|s| match s {
                    engine::update::UpdateState::Ready { path, .. } => Some(path.clone()),
                    _ => None,
                }))
                .ok_or("还没有下载完成的安装包")?;
            if !plat.can_install_apps()? {
                plat.open_install_settings()?;
                return update_json_with_hint("尚未允许安装未知应用，已打开设置页".into());
            }
            plat.install_apk(&path)?;
            update_json(true)
        }
        #[cfg(not(target_os = "android"))]
        {
            Err("当前平台不支持应用内安装".into())
        }
    }
}

#[cfg(target_os = "android")]
fn update_json_with_hint(hint: String) -> Result<String, String> {
    let base = update_json(true)?;
    let mut value: serde_json::Value = serde_json::from_str(&base).unwrap_or_default();
    if let Some(obj) = value.as_object_mut() {
        obj.insert("message".into(), serde_json::Value::String(hint));
    }
    to_json(&value)
}

// ---------------------------------------------------------------------------
// Packages (local nshpkg)
// ---------------------------------------------------------------------------

/// 本地 nshpkg 扫描、验签、导入与平台打开。
#[module]
pub struct PackagesApi;

#[module]
impl PackagesApi {
    /// 平台摘要 + 当前包列表 JSON。
    pub async fn info() -> Result<String, String> {
        let plat = platform();
        let web = platform::is_web_host();
        let android = platform::is_android_host();
        let dir = plat.packages_dir();
        let dir_label = if web {
            None
        } else {
            env_store::get("HOME").and_then(|home| {
                let canonical = std::path::Path::new(&home)
                    .join(".gaubee-x")
                    .join("packages");
                (dir == canonical).then(|| "~/.gaubee-x/packages/".to_string())
            }).or_else(|| Some(dir.display().to_string()))
        };
        let packages = if web {
            Vec::new()
        } else {
            packages::scan_in(&dir)
        };
        let footnote = if web {
            "Web 暂不支持运行本地 nshpkg：签名包目前没有 Web 验签路径。".to_string()
        } else if android {
            "每个应用一个包；验签通过后点一下，会在应用内独立页面运行（能力受限：无网络/文件/进程）。".to_string()
        } else {
            "每个应用一个包；签名已验证；桌面端暂不支持直接运行本地 nshpkg（可在 Android 应用内运行）。".to_string()
        };
        let open_message = if web {
            "Web 暂不支持运行本地 nshpkg".to_string()
        } else if android {
            "已发起打开（是否运行以打开后的页面为准）".to_string()
        } else {
            "桌面端暂不支持直接运行本地 nshpkg（签名已验证）".to_string()
        };
        to_json(&serde_json::json!({
            "web": web,
            "android": android,
            "packagesDir": if web { None } else { Some(dir.display().to_string()) },
            "dirLabel": dir_label,
            "packages": packages,
            "footnote": footnote,
            "openMessage": open_message,
            "canImport": !web,
            "canRun": android,
        }))
    }

    /// 重新扫描默认目录，返回包列表 JSON。
    pub fn scan() -> Result<String, String> {
        let plat = platform();
        if platform::is_web_host() {
            return to_json(&Vec::<packages::LocalPackage>::new());
        }
        to_json(&packages::scan_in(&plat.packages_dir()))
    }

    /// 打开系统文件选择器导入 .nshpkg 到包目录；返回 `{message, packages}`。
    pub async fn import_from_picker() -> Result<String, String> {
        if platform::is_web_host() {
            return Err("Web 暂不支持导入本地 nshpkg：签名包目前没有 Web 验签路径".into());
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let plat = platform();
            let dir = plat.packages_dir();
            let dialog = nsh_core::prelude::FileDialog::new()
                .title("导入 nshpkg 包")
                .filter(nsh_core::prelude::FileFilter::new("nshpkg", ["nshpkg"]));
            let picked = dialog.open_files().await;
            let paths = match picked {
                Ok(paths) if paths.is_empty() => {
                    return to_json(&serde_json::json!({
                        "message": "已取消导入", "packages": packages::scan_in(&dir)
                    }));
                }
                Ok(paths) => paths,
                Err(error) => return Err(format!("打开选择器失败：{error}")),
            };
            let mut messages = Vec::new();
            for path in paths {
                match packages::import(&path, &dir) {
                    Ok(imported) => messages.push(format!(
                        "已导入 {}（build {}）{}",
                        imported.package.id,
                        imported.package.build,
                        if imported.renamed { "，同名已存，另存为新文件" } else { "" }
                    )),
                    Err(error) => {
                        messages.push(format!("导入失败：{error}"));
                        break;
                    }
                }
            }
            if messages.is_empty() {
                messages.push("没有可导入的文件".into());
            }
            to_json(&serde_json::json!({
                "message": messages.join("；"),
                "packages": packages::scan_in(&dir),
            }))
        }
        #[cfg(target_arch = "wasm32")]
        {
            Err("Web 暂不支持导入本地 nshpkg：签名包目前没有 Web 验签路径".into())
        }
    }

    /// 打开一个已验签本地包（Android 应用内独立 Activity；桌面仅验签并明确提示）。
    pub fn open(path: String) -> Result<String, String> {
        if platform::is_web_host() {
            return Err("Web 暂不支持运行本地 nshpkg：签名包目前没有 Web 验签路径".into());
        }
        let plat = platform();
        match plat.open_package(std::path::Path::new(&path)) {
            Ok(()) => {
                let msg = if platform::is_android_host() {
                    "已发起打开（是否运行以打开后的页面为准）"
                } else {
                    "已在独立窗口打开"
                };
                Ok(msg.to_string())
            }
            Err(error) => Err(error),
        }
    }
}

// ---------------------------------------------------------------------------
// Storage (JS-visible storage for host tests / settings)
// ---------------------------------------------------------------------------

/// 读取 NSH Storage（appearance / web token 兼容脚本用）。
#[module]
pub struct StorageApi;

#[module]
impl StorageApi {
    /// 读一个键；不存在返回 null。
    pub async fn get(key: String) -> Option<String> {
        nsh_core::storage::Storage::get_item(&key)
    }

    /// 写一个键。
    pub async fn set(key: String, value: String) -> Result<(), String> {
        nsh_core::storage::Storage::set_item(key, value)
            .map_err(|_| "存储空间不足".to_string())
    }

    /// 删一个键。
    pub async fn remove(key: String) -> Result<(), String> {
        nsh_core::storage::Storage::remove_item(&key);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_summary_never_contains_tokens() {
        let summary = SessionSummary {
            state: "unlocked".into(),
            offline: false,
            message: String::new(),
            login: Some("Gaubee".into()),
            name: None,
            avatar_url: None,
            expires_at: Some(42),
            has_github_token: true,
            has_session: true,
        };
        let json = to_json(&summary).unwrap();
        assert!(!json.contains("SECRET"), "token must not cross the boundary: {json}");
        assert!(!json.contains("token\":\""));
        assert!(json.contains("has_github_token"));
    }

    #[test]
    fn update_status_json_serializes_idle() {
        let json = update_json(false).unwrap();
        let value: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert!(value.get("state").is_some());
        assert!(value.get("status_label").is_some());
    }
}
