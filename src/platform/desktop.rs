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
}

impl DesktopPlatform {
    pub fn new() -> Self {
        let download_dir = home_dir().join("Downloads").join("gaubee-x");
        let _ = fs::create_dir_all(&download_dir);
        Self {
            client: Arc::new(ReqwestClient::new()),
            download_dir,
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
        "desktop"
    }

    fn download_dir(&self) -> PathBuf {
        self.download_dir.clone()
    }

    fn http(&self) -> Arc<dyn HttpClient> {
        self.client.clone()
    }
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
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
            .build()
            .expect("reqwest client");
        Self { client }
    }
}

#[async_trait]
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
}
