//! GitHub Releases 应用更新检查。
//!
//! Android 不能静默安装 APK，所以这里只负责“发现新版本 + 给出可下载地址”，
//! 由系统浏览器/下载器完成安装；国内默认走 gh-proxy 镜像。

use std::sync::Arc;

use crate::platform::{HttpClient, Result};

pub const REPO: &str = "gaubee/gaubee.com";
pub const ASSET: &str = "gaubee-x.apk";

#[derive(Clone, Debug, PartialEq)]
pub struct UpdateInfo {
    pub version: String,
    pub url: String,
    pub notes: String,
}

/// 比较 `a` 是否比 `b` 新（点分数字，够本项目用）。
pub fn is_newer(a: &str, b: &str) -> bool {
    let parse = |value: &str| -> Vec<u64> {
        value
            .trim_start_matches('v')
            .split(['.', '-', '+'])
            .map(|part| part.parse().unwrap_or(0))
            .collect()
    };
    let left = parse(a);
    let right = parse(b);
    for index in 0..left.len().max(right.len()) {
        let a = left.get(index).copied().unwrap_or(0);
        let b = right.get(index).copied().unwrap_or(0);
        if a != b {
            return a > b;
        }
    }
    false
}

/// 查询最新 Release；没有 APK 资产或没有更新时返回 None。
pub async fn check(http: Arc<dyn HttpClient>, current: &str) -> Result<Option<UpdateInfo>> {
    let release = http
        .get_json(&format!(
            "https://api.github.com/repos/{REPO}/releases/latest"
        ))
        .await?;
    let tag = release
        .get("tag_name")
        .and_then(|value| value.as_str())
        .unwrap_or_default();
    let version = tag
        .trim_start_matches("gaubee-x-v")
        .trim_start_matches('v')
        .to_string();
    let url = release
        .get("assets")
        .and_then(|value| value.as_array())
        .and_then(|assets| {
            assets.iter().find_map(|asset| {
                (asset.get("name").and_then(|v| v.as_str()) == Some(ASSET))
                    .then(|| {
                        asset
                            .get("browser_download_url")?
                            .as_str()
                            .map(str::to_owned)
                    })
                    .flatten()
            })
        });
    let Some(url) = url else {
        return Ok(None);
    };
    if version.is_empty() || !is_newer(&version, current) {
        return Ok(None);
    }
    let notes = release
        .get("body")
        .and_then(|value| value.as_str())
        .unwrap_or_default()
        .to_string();
    Ok(Some(UpdateInfo {
        version,
        url,
        notes,
    }))
}

/// Android 上优先用 gh-proxy；桌面直接 GitHub。
pub fn download_url(url: &str, android: bool) -> String {
    if android {
        format!("https://gh-proxy.com/{url}")
    } else {
        url.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert!(is_newer("0.1.1", "0.1.0"));
        assert!(is_newer("v0.2.0", "0.1.9"));
        assert!(!is_newer("0.1.0", "0.1.0"));
        assert!(!is_newer("0.1.0", "0.1.1"));
    }
}
