//! Web 平台适配：网络走 NSH 引擎的 `fetch`（浏览器同源/CORS 规则），
//! 文件落盘与 OAuth 本地回调在纯 Web 环境不可用，明确返回错误。

use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use nsh_core::element::fetch;
use nsh_core::platform::HttpRequest;

use super::{HttpClient, Platform, Progress, Result};

/// Web 登录态与其他平台分开存放；NSH Storage 在浏览器里落到 localStorage。
const TOKEN_KEY: &str = "gaubee_x_token";

pub struct WebPlatform {
    client: Arc<dyn HttpClient>,
}

impl WebPlatform {
    pub fn new() -> Self {
        Self {
            client: Arc::new(WebClient),
        }
    }
}

impl Default for WebPlatform {
    fn default() -> Self {
        Self::new()
    }
}

/// 登录授权用同标签跳转，授权完成后回到的仍是当前页面，不会多留一个标签。
pub fn navigate_same_tab(url: &str) -> Result<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("只允许 http(s) 链接".into());
    }
    let window = web_sys::window().ok_or_else(|| "浏览器窗口不可用".to_string())?;
    window
        .location()
        .set_href(url)
        .map_err(|error| format!("打开授权页失败：{error:?}"))
}

/// 清掉 OAuth 回跳留在地址栏与当前历史记录里的 fragment。
///
/// token 已经从 URL 读出并交给登录槽；清理地址只动浏览器历史，不影响验证与 Storage 写入。
pub fn clear_auth_fragment() -> Result<()> {
    let window = web_sys::window().ok_or_else(|| "浏览器窗口不可用".to_string())?;
    let location = window.location();
    let path = location.pathname().unwrap_or_else(|_| "/".to_string());
    let search = location.search().unwrap_or_default();
    window
        .history()
        .and_then(|history| {
            history.replace_state_with_url(
                &web_sys::wasm_bindgen::JsValue::NULL,
                "",
                Some(&format!("{path}{search}")),
            )
        })
        .map_err(|error| format!("清理登录地址失败：{error:?}"))
}

impl Platform for WebPlatform {
    fn name(&self) -> &'static str {
        "web"
    }

    fn download_dir(&self) -> PathBuf {
        PathBuf::from("/downloads")
    }

    fn http(&self) -> Arc<dyn HttpClient> {
        self.client.clone()
    }

    fn load_token(&self) -> Option<String> {
        nsh_core::storage::Storage::get_item(TOKEN_KEY)
    }

    fn save_token(&self, token: Option<&str>) -> Result<()> {
        match token {
            Some(token) => nsh_core::storage::Storage::set_item(TOKEN_KEY, token.to_string())
                .map_err(|_| "浏览器存储空间不足，登录态未保存".to_string()),
            None => {
                nsh_core::storage::Storage::remove_item(TOKEN_KEY);
                Ok(())
            }
        }
    }

    fn open_url(&self, url: &str) -> Result<()> {
        if url.starts_with("https://") || url.starts_with("http://") {
            // 在 Web 上就是 window.open；同步 API 里不等结果。
            let _ = nsh_core::element::open_url(url.to_string());
            Ok(())
        } else {
            Err("只允许 http(s) 链接".into())
        }
    }

    fn publish_download(&self, _path: &Path, _file_name: &str) -> Result<String> {
        Err("Web 预览版不支持保存到本地文件".into())
    }

    fn packages_dir(&self) -> PathBuf {
        // Web 没有本地包目录：`scan()` 恒为空（见 `crate::packages` 模块文档）。
        PathBuf::from("/packages")
    }

    fn open_package(&self, _path: &Path) -> Result<()> {
        // NSH 的 wasm 运行时没有包验证与 `runPackage`：签名包在 Web 上没有
        // 可信的验签入口（`nsh-platform-web` 不依赖 `nsh-package`，wasm 导出
        // 表里也没有 `nsh_package_*`）。这里明确拒绝，不做假实现。
        Err("Web 暂不支持运行本地 nshpkg：签名包目前没有 Web 验签路径".into())
    }
}

struct WebClient;

#[async_trait(?Send)]
impl HttpClient for WebClient {
    async fn get_json(&self, url: &str) -> Result<serde_json::Value> {
        request_json(HttpRequest::new("GET", url)).await
    }

    async fn post_form_json(&self, url: &str, form: &[(&str, &str)]) -> Result<serde_json::Value> {
        let mut body = String::new();
        for (index, (key, value)) in form.iter().enumerate() {
            if index > 0 {
                body.push('&');
            }
            body.push_str(&url_encode(key));
            body.push('=');
            body.push_str(&url_encode(value));
        }
        let request = HttpRequest::new("POST", url)
            .header("Content-Type", "application/x-www-form-urlencoded")
            .header("Accept", "application/json")
            .body(body.into_bytes());
        request_json(request).await
    }

    async fn get_json_bearer(&self, url: &str, token: &str) -> Result<serde_json::Value> {
        let request = HttpRequest::new("GET", url)
            .header("Accept", "application/vnd.github+json")
            .header("Authorization", format!("Bearer {token}"))
            .header("X-GitHub-Api-Version", "2022-11-28");
        request_json(request).await
    }

    async fn put_json_bearer(
        &self,
        url: &str,
        token: &str,
        body: serde_json::Value,
    ) -> Result<serde_json::Value> {
        let bytes =
            serde_json::to_vec(&body).map_err(|error| format!("请求体编码失败：{error}"))?;
        let request = HttpRequest::new("PUT", url)
            .header("Content-Type", "application/json")
            .header("Accept", "application/vnd.github+json")
            .header("Authorization", format!("Bearer {token}"))
            .header("X-GitHub-Api-Version", "2022-11-28")
            .body(bytes);
        request_json(request).await
    }

    async fn head_len(&self, _url: &str) -> Result<Option<u64>> {
        // 浏览器 fetch 的 HEAD 也受 CORS 限制；Web 版不做大小预检。
        Ok(None)
    }

    async fn download(&self, _url: &str, _dest: &Path, _progress: Progress) -> Result<u64> {
        Err("Web 预览版不支持下载到本地文件".into())
    }
}

async fn request_json(request: HttpRequest) -> Result<serde_json::Value> {
    let response = fetch(request)
        .await
        .map_err(|error| format!("网络请求失败：{error}"))?;
    if !response.ok() {
        return Err(format!("HTTP {}", response.status()));
    }
    serde_json::from_slice(&response.body).map_err(|error| format!("解析 JSON 失败：{error}"))
}

fn url_encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}
