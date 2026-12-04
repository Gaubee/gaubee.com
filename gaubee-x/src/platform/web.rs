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
