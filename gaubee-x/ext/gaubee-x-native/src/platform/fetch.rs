//! 统一 HttpClient 实现：走 NSH 引擎的 `fetch`（`nsh_core::element::fetch`）。
//! 与 TSX `fetch` 共享同一条网络栈与能力检查，在 `nsh test` 里会被测试
//! `open({ network })` 桩拦截；所有平台（桌面 / Web / Android）通用。
//! 流式下载不走这里：桌面/Android 由平台层的 reqwest 通道完成。

use super::{HttpClient, Progress, Result};
use async_trait::async_trait;
use nsh_core::element::fetch;
use nsh_core::platform::HttpRequest;
use std::path::Path;

pub struct FetchClient;

impl FetchClient {
    pub fn new() -> Self {
        Self
    }
}

impl Default for FetchClient {
    fn default() -> Self {
        Self::new()
    }
}

async fn send_json(request: HttpRequest) -> Result<(u16, serde_json::Value)> {
    let response = fetch(request)
        .await
        .map_err(|error| format!("网络请求失败：{error}"))?;
    let status = response.status();
    let text = response.text();
    let value = if text.trim().is_empty() {
        serde_json::Value::Null
    } else {
        serde_json::from_str(&text).unwrap_or(serde_json::Value::String(text))
    };
    Ok((status, value))
}

async fn ok_json(request: HttpRequest, what: &str) -> Result<serde_json::Value> {
    let (status, value) = send_json(request).await?;
    if !(200..300).contains(&status) {
        return Err(format!("{what}（HTTP {status}）"));
    }
    if let serde_json::Value::String(text) = &value {
        return Err(format!("解析 JSON 失败：{text}"));
    }
    Ok(value)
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

#[async_trait(?Send)]
impl HttpClient for FetchClient {
    async fn get_json(&self, url: &str) -> Result<serde_json::Value> {
        let request = HttpRequest::new("GET", url).header("Accept", "application/json");
        ok_json(request, "请求失败").await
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
        ok_json(request, "请求失败").await
    }

    async fn get_json_bearer(&self, url: &str, token: &str) -> Result<serde_json::Value> {
        let request = HttpRequest::new("GET", url)
            .header("Accept", "application/vnd.github+json")
            .header("Authorization", format!("Bearer {token}"))
            .header("X-GitHub-Api-Version", "2022-11-28");
        ok_json(request, "GitHub 返回").await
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
        ok_json(request, "GitHub 返回").await
    }

    async fn head_len(&self, _url: &str) -> Result<Option<u64>> {
        // HEAD 在 nsh fetch 里没有独立的大小接口；大小由 API 字段给出。
        Ok(None)
    }

    async fn request_json(
        &self,
        method: &str,
        url: &str,
        bearer: Option<&str>,
        body: Option<serde_json::Value>,
    ) -> Result<(u16, serde_json::Value)> {
        let mut request = HttpRequest::new(method, url).header("Accept", "application/json");
        if let Some(token) = bearer {
            request = request.header("Authorization", format!("Bearer {token}"));
        }
        if let Some(body) = body {
            let bytes =
                serde_json::to_vec(&body).map_err(|error| format!("请求体编码失败：{error}"))?;
            request = request
                .header("Content-Type", "application/json")
                .body(bytes);
        }
        send_json(request).await
    }

    async fn download(&self, _url: &str, _dest: &Path, _progress: Progress) -> Result<u64> {
        Err("当前网络客户端不支持流式下载（请用平台下载客户端）".into())
    }
}
