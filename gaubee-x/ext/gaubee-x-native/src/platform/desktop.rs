use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use futures_util::StreamExt;

use super::{HttpClient, Platform, Progress, Result};

pub struct DesktopPlatform {
    client: Arc<dyn HttpClient>,
    download_dir: PathBuf,
    auth_path: PathBuf,
}

impl DesktopPlatform {
    /// 默认平台：JSON / GitHub API 走 NSH 引擎 `fetch`（与 TSX 同一网络栈，
    /// 测试桩可拦截），下载走平台层的 reqwest 通道（`with_download_client`）。
    pub fn new() -> Self {
        let home = home_dir();
        let download_dir = home.join("Downloads").join("gaubee-x");
        let _ = fs::create_dir_all(&download_dir);
        Self {
            client: Arc::new(super::fetch::FetchClient),
            download_dir,
            auth_path: home.join(".gaubee-x").join("auth.json"),
        }
    }

    /// 需要流式下载（媒体 / 更新包）时使用的平台：HTTP 客户端换成 reqwest。
    /// 注意：它必须在有 tokio runtime 的线程里使用（`reqwest` 需要 reactor）。
    #[cfg(not(target_arch = "wasm32"))]
    pub fn with_download_client() -> Self {
        let home = home_dir();
        let download_dir = home.join("Downloads").join("gaubee-x");
        let _ = fs::create_dir_all(&download_dir);
        Self {
            client: Arc::new(ReqwestClient::new()),
            download_dir,
            auth_path: home.join(".gaubee-x").join("auth.json"),
        }
    }
}

impl Default for DesktopPlatform {
    fn default() -> Self {
        Self::new()
    }
}

impl Platform for DesktopPlatform {
    fn name(&self) -> &'static str {
        #[cfg(target_os = "android")]
        {
            "android"
        }
        #[cfg(not(target_os = "android"))]
        {
            "desktop"
        }
    }

    fn download_dir(&self) -> PathBuf {
        self.download_dir.clone()
    }

    fn http(&self) -> Arc<dyn HttpClient> {
        self.client.clone()
    }

    fn load_token(&self) -> Option<String> {
        // 测试/CI 可注入 token，避免依赖本机登录态。
        if let Some(token) = crate::env_store::get("GAUBEE_X_TOKEN") {
            return Some(token);
        }
        let raw = fs::read_to_string(&self.auth_path).ok()?;
        let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
        value
            .get("token")
            .and_then(|v| v.as_str())
            .filter(|v| !v.is_empty())
            .map(|v| v.to_string())
    }

    fn save_token(&self, token: Option<&str>) -> super::Result<()> {
        match token {
            Some(token) => {
                let creds = crate::engine::auth::Credentials {
                    token: Some(token.to_string()),
                    ..Default::default()
                };
                self.save_credentials(Some(&creds))
            }
            None => self.save_credentials(None),
        }
    }

    fn load_credentials(&self) -> Option<crate::engine::auth::Credentials> {
        // 测试/CI 注入：GAUBEE_X_TOKEN 若同时无会话，则作为仅有 GitHub token 的凭据。
        if let Some(token) = crate::env_store::get("GAUBEE_X_TOKEN") {
            let mut creds = self
                .auth_path
                .is_file()
                .then(|| fs::read_to_string(&self.auth_path).ok())
                .flatten()
                .and_then(|raw| serde_json::from_str::<crate::engine::auth::Credentials>(&raw).ok())
                .unwrap_or_default();
            creds.token = Some(token);
            return Some(creds);
        }
        let raw = fs::read_to_string(&self.auth_path).ok()?;
        let value: serde_json::Value = serde_json::from_str(&raw).ok()?;
        match serde_json::from_value::<crate::engine::auth::Credentials>(value.clone()) {
            Ok(creds) if creds.github_token().is_some() || creds.session_token().is_some() => {
                Some(creds)
            }
            _ => value
                .get("token")
                .and_then(|v| v.as_str())
                .filter(|v| !v.is_empty())
                .map(|token| crate::engine::auth::Credentials {
                    token: Some(token.to_string()),
                    ..Default::default()
                }),
        }
    }

    fn save_credentials(
        &self,
        creds: Option<&crate::engine::auth::Credentials>,
    ) -> super::Result<()> {
        match creds {
            Some(creds) => {
                if let Some(parent) = self.auth_path.parent() {
                    fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败：{e}"))?;
                }
                let raw = serde_json::to_string(creds)
                    .map_err(|e| format!("序列化登录态失败：{e}"))?;
                fs::write(&self.auth_path, raw).map_err(|e| format!("保存登录态失败：{e}"))?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = fs::set_permissions(&self.auth_path, fs::Permissions::from_mode(0o600));
                }
                Ok(())
            }
            None => {
                let _ = fs::remove_file(&self.auth_path);
                Ok(())
            }
        }
    }

    fn open_url(&self, url: &str) -> super::Result<()> {
        #[cfg(target_os = "android")]
        {
            let url = url.to_string();
            let _ = nsh_core::element::run_on_main_thread(move || {
                let _ = nsh_core::element::open_url(url);
            });
            Ok(())
        }
        #[cfg(not(target_os = "android"))]
        {
            #[cfg(target_os = "macos")]
            let opener = "open";
            #[cfg(target_os = "linux")]
            let opener = "xdg-open";
            #[cfg(target_os = "windows")]
            let opener = "cmd";
            #[cfg(target_os = "windows")]
            let mut command = {
                let mut c = std::process::Command::new(opener);
                c.args(["/C", "start", "", url]);
                c
            };
            #[cfg(not(target_os = "windows"))]
            let mut command = {
                let mut c = std::process::Command::new(opener);
                c.arg(url);
                c
            };
            command
                .spawn()
                .map(|_| ())
                .map_err(|e| format!("打开浏览器失败：{e}"))
        }
    }

    fn publish_download(&self, path: &Path, file_name: &str) -> super::Result<String> {
        #[cfg(target_os = "android")]
        {
            super::android::publish_download(path, file_name)
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = file_name;
            Ok(path.display().to_string())
        }
    }

    fn update_dir(&self) -> PathBuf {
        #[cfg(target_os = "android")]
        {
            // FilesProvider 只服务应用私有目录；`HOME` 不保证在 files/ 下。
            super::android::files_dir()
                .map(|dir| dir.join("updates"))
                .unwrap_or_else(|_| self.download_dir.join("updates"))
        }
        #[cfg(not(target_os = "android"))]
        {
            self.download_dir.join("updates")
        }
    }

    fn can_install_apps(&self) -> super::Result<bool> {
        #[cfg(target_os = "android")]
        {
            super::android::can_install_apps()
        }
        #[cfg(not(target_os = "android"))]
        {
            Ok(false)
        }
    }

    fn open_install_settings(&self) -> super::Result<()> {
        #[cfg(target_os = "android")]
        {
            super::android::open_install_settings()
        }
        #[cfg(not(target_os = "android"))]
        {
            Err("当前平台不支持应用内安装".into())
        }
    }

    fn install_apk(&self, path: &Path) -> super::Result<()> {
        #[cfg(target_os = "android")]
        {
            super::android::install_apk(path)
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = path;
            Err("当前平台不支持应用内安装".into())
        }
    }

    fn set_system_bar_theme(&self, dark_theme: bool) -> super::Result<()> {
        #[cfg(target_os = "android")]
        {
            super::android::set_system_bar_theme(dark_theme)
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = dark_theme;
            Ok(())
        }
    }

    fn system_dark_theme(&self) -> bool {
        #[cfg(target_os = "android")]
        {
            super::android::system_dark_theme().unwrap_or(false)
        }
        #[cfg(not(target_os = "android"))]
        {
            false
        }
    }

    fn packages_dir(&self) -> PathBuf {
        #[cfg(target_os = "android")]
        {
            // 移动端没有 `~/.gaubee-x/packages`：包放在应用私有 files/packages。
            super::android::packages_dir().unwrap_or_else(|_| self.download_dir.join("packages"))
        }
        #[cfg(not(target_os = "android"))]
        {
            crate::packages::packages_dir()
        }
    }

    fn open_package(&self, path: &Path) -> super::Result<()> {
        crate::packages::launch(path)
    }
}

fn home_dir() -> PathBuf {
    // Android 的进程环境没有 HOME，NSH 的 `data_dir()` 在 Android 也返回
    // None；直接问 Context 要 files/，token 才会真正跨重启保存。
    #[cfg(target_os = "android")]
    if let Ok(dir) = super::android::files_dir() {
        return dir;
    }
    // 桌面：HOME 可写就用；其它平台退回 NSH 的 app data dir。
    crate::env_store::get("HOME")
        .or_else(|| crate::env_store::get("USERPROFILE"))
        .map(PathBuf::from)
        .filter(|path| path.is_dir())
        .or_else(nsh_core::element::data_dir)
        .unwrap_or_else(|| PathBuf::from("."))
}

struct ReqwestClient {
    client: reqwest::Client,
}

impl ReqwestClient {
    fn new() -> Self {
        let client = reqwest::Client::builder()
            .user_agent("gaubee-x/0.1 (+https://gaubee.com)")
            .connect_timeout(std::time::Duration::from_secs(20))
            // 30s 没有任何新字节就判当前下载路失败，换下一路续传。
            .read_timeout(std::time::Duration::from_secs(30))
            .build()
            .expect("reqwest client");
        Self { client }
    }
}

#[async_trait(?Send)]
impl HttpClient for ReqwestClient {
    async fn get_json(&self, url: &str) -> Result<serde_json::Value> {
        let res = self
            .client
            .get(url)
            .timeout(std::time::Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| format!("请求失败：{e}"))?;
        let status = res.status();
        if !status.is_success() {
            return Err(format!("请求失败（HTTP {status}）"));
        }
        res.json::<serde_json::Value>()
            .await
            .map_err(|e| format!("解析 JSON 失败：{e}"))
    }

    async fn post_form_json(&self, url: &str, form: &[(&str, &str)]) -> Result<serde_json::Value> {
        let res = self
            .client
            .post(url)
            .header(reqwest::header::ACCEPT, "application/json")
            .form(form)
            .timeout(std::time::Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| format!("请求失败：{e}"))?;
        let status = res.status();
        if !status.is_success() {
            return Err(format!("请求失败（HTTP {status}）"));
        }
        res.json::<serde_json::Value>()
            .await
            .map_err(|e| format!("解析 JSON 失败：{e}"))
    }

    async fn get_json_bearer(&self, url: &str, token: &str) -> Result<serde_json::Value> {
        let res = self
            .client
            .get(url)
            .header(reqwest::header::ACCEPT, "application/vnd.github+json")
            .bearer_auth(token)
            .timeout(std::time::Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| format!("请求失败：{e}"))?;
        let status = res.status();
        if !status.is_success() {
            return Err(format!("GitHub 返回 HTTP {status}"));
        }
        res.json::<serde_json::Value>()
            .await
            .map_err(|e| format!("解析 JSON 失败：{e}"))
    }

    async fn put_json_bearer(
        &self,
        url: &str,
        token: &str,
        body: serde_json::Value,
    ) -> Result<serde_json::Value> {
        let res = self
            .client
            .put(url)
            .header(reqwest::header::ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .bearer_auth(token)
            .json(&body)
            .timeout(std::time::Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| format!("请求失败：{e}"))?;
        let status = res.status();
        if !status.is_success() {
            return Err(format!("GitHub 返回 HTTP {status}"));
        }
        res.json::<serde_json::Value>()
            .await
            .map_err(|e| format!("解析 JSON 失败：{e}"))
    }

    async fn head_len(&self, url: &str) -> Result<Option<u64>> {
        let res = self
            .client
            .head(url)
            .timeout(std::time::Duration::from_secs(20))
            .send()
            .await
            .map_err(|e| format!("HEAD 失败：{e}"))?;
        if !res.status().is_success() {
            return Ok(None);
        }
        Ok(res
            .headers()
            .get(reqwest::header::CONTENT_LENGTH)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok()))
    }

    async fn request_json(
        &self,
        method: &str,
        url: &str,
        bearer: Option<&str>,
        body: Option<serde_json::Value>,
    ) -> Result<(u16, serde_json::Value)> {
        let method = reqwest::Method::from_bytes(method.as_bytes())
            .map_err(|e| format!("请求方法无效：{e}"))?;
        let mut request = self
            .client
            .request(method, url)
            .header(reqwest::header::ACCEPT, "application/json");
        if let Some(token) = bearer {
            request = request.bearer_auth(token);
        }
        if let Some(body) = body {
            request = request.json(&body);
        }
        let res = request
            .timeout(std::time::Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| format!("请求失败：{e}"))?;
        let status = res.status().as_u16();
        let text = res.text().await.map_err(|e| format!("读取响应失败：{e}"))?;
        let value = if text.trim().is_empty() {
            serde_json::Value::Null
        } else {
            serde_json::from_str(&text).unwrap_or(serde_json::Value::String(text))
        };
        Ok((status, value))
    }

    async fn download(&self, url: &str, dest: &Path, progress: Progress) -> Result<u64> {
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败：{e}"))?;
        }
        let part = dest.with_extension("part");
        let res = self
            .client
            .get(url)
            .timeout(std::time::Duration::from_secs(60 * 60))
            .send()
            .await
            .map_err(|e| format!("下载失败：{e}"))?;
        let status = res.status();
        if !status.is_success() {
            return Err(format!("下载失败（HTTP {status}）"));
        }
        let total = res.content_length();
        let mut file = File::create(&part).map_err(|e| format!("写入失败：{e}"))?;
        let mut stream = res.bytes_stream();
        let mut written = 0u64;
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| format!("下载中断：{e}"))?;
            file.write_all(&chunk)
                .map_err(|e| format!("写入失败：{e}"))?;
            written += chunk.len() as u64;
            progress(written, total);
        }
        file.flush().map_err(|e| format!("写入失败：{e}"))?;
        drop(file);
        fs::rename(&part, dest).map_err(|e| format!("保存失败：{e}"))?;
        Ok(written)
    }

    /// 断点续传：`.part` 已在时用 `Range` 追加；失败不删 `.part`，换路可续。
    ///
    /// 状态判定交给 `plan_resume`（纯函数，单测覆盖 206/200/416），这里只做
    /// HTTP 与落盘。请求头用 `If-Range` 不适用（没有 ETag/Last-Modified 的
    /// 稳定值），整包校验交给下载完成后的 `ready` 状态与安装器。
    async fn download_resume(&self, url: &str, dest: &Path, progress: Progress) -> Result<u64> {
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败：{e}"))?;
        }
        let part = dest.with_extension("part");
        let have = fs::metadata(&part).map(|m| m.len()).unwrap_or(0);
        let mut request = self
            .client
            .get(url)
            .timeout(std::time::Duration::from_secs(60 * 60));
        if have > 0 {
            request = request.header(reqwest::header::RANGE, format!("bytes={have}-"));
        }
        let res = request.send().await.map_err(|e| format!("下载失败：{e}"))?;
        let status = res.status().as_u16();
        let content_range = res
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned);
        let content_length = res.content_length();
        let plan = super::plan_resume(status, content_range.as_deref(), content_length, have)
            .inspect_err(|_| {
                // 失败时保留 `.part`：换下一路候选仍是同一份内容，可以续。
            })?;
        if plan.complete {
            fs::rename(&part, dest).map_err(|e| format!("保存失败：{e}"))?;
            progress(have, plan.total);
            return Ok(have);
        }
        let mut file = if plan.truncate {
            File::create(&part).map_err(|e| format!("写入失败：{e}"))?
        } else {
            fs::OpenOptions::new()
                .append(true)
                .create(true)
                .open(&part)
                .map_err(|e| format!("写入失败：{e}"))?
        };
        if plan.append_from > 0 {
            progress(plan.append_from, plan.total);
        }
        let mut written = plan.append_from;
        let mut stream = res.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| {
                // 保留已写入的字节，调用方可以换路继续。
                format!("下载中断（已存 {} 字节）：{e}", written)
            })?;
            file.write_all(&chunk)
                .map_err(|e| format!("写入失败：{e}"))?;
            written += chunk.len() as u64;
            progress(written, plan.total);
        }
        file.flush().map_err(|e| format!("写入失败：{e}"))?;
        drop(file);
        if let Some(total) = plan.total {
            if written < total {
                return Err(format!("下载未完成：{written}/{total} 字节，已保留断点"));
            }
        }
        fs::rename(&part, dest).map_err(|e| format!("保存失败：{e}"))?;
        Ok(written)
    }
}
