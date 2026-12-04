//! GitHub Releases 应用更新检查。
//!
//! Android 不能静默安装 APK，所以这里只负责“发现新版本 + 给出可下载地址”，
//! 由系统浏览器/下载器完成安装；国内默认走 gh-proxy 镜像。
//! 桌面端暂时没有自动安装包，更新动作就是打开 Release 页面。

use std::sync::Arc;

use crate::platform::{HttpClient, Result};

pub const REPO: &str = "gaubee/gaubee.com";
pub const ASSET: &str = "gaubee-x.apk";

#[derive(Clone, Debug, PartialEq)]
pub struct UpdateInfo {
    pub version: String,
    /// Android 直接下载 APK 的地址。
    pub url: String,
    /// GitHub Release 页面地址（桌面端“打开发布页”用）。
    pub release_url: String,
    pub notes: String,
}

/// 更新检查的完整状态：设置页与首页横条共用同一份事实。
#[derive(Clone, Debug, PartialEq)]
pub enum UpdateState {
    Idle,
    Checking,
    UpToDate,
    Available(UpdateInfo),
    Failed(String),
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

/// release JSON → 更新信息。纯函数，便于单测。
///
/// 没有 APK 资产或版本不比 `current` 新时返回 `None`；`html_url` 缺失时
/// 退回仓库 Releases 列表页，保证桌面端始终有可打开的页面。
pub fn parse_release(release: &serde_json::Value, current: &str) -> Option<UpdateInfo> {
    let tag = release.get("tag_name")?.as_str()?;
    let version = tag
        .trim_start_matches("gaubee-x-v")
        .trim_start_matches('v')
        .to_string();
    if version.is_empty() || !is_newer(&version, current) {
        return None;
    }
    let url = release
        .get("assets")?
        .as_array()?
        .iter()
        .find_map(|asset| {
            (asset.get("name").and_then(|value| value.as_str()) == Some(ASSET))
                .then(|| {
                    asset
                        .get("browser_download_url")?
                        .as_str()
                        .map(str::to_owned)
                })
                .flatten()
        })?;
    let release_url = release
        .get("html_url")
        .and_then(|value| value.as_str())
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| format!("https://github.com/{REPO}/releases"));
    let notes = release
        .get("body")
        .and_then(|value| value.as_str())
        .unwrap_or_default()
        .to_string();
    Some(UpdateInfo {
        version,
        url,
        release_url,
        notes,
    })
}

/// 查询最新 Release；没有 APK 资产或没有更新时返回 None。
pub async fn check(http: Arc<dyn HttpClient>, current: &str) -> Result<Option<UpdateInfo>> {
    let release = http
        .get_json(&format!(
            "https://api.github.com/repos/{REPO}/releases/latest"
        ))
        .await?;
    Ok(parse_release(&release, current))
}

/// 把 Markdown Release Notes 压成一段可读摘要：
/// 去掉标题 `#`、列表符号、引用符与分隔线，合并多余空行，按字符截断加 `…`。
pub fn summarize_notes(notes: &str, max_chars: usize) -> String {
    let mut lines: Vec<&str> = Vec::new();
    for raw in notes.lines() {
        let mut line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if line.starts_with('#') {
            line = line.trim_start_matches('#').trim_start();
        }
        if let Some(rest) = line.strip_prefix('>') {
            line = rest.trim_start();
        }
        if matches!(line, "---" | "***" | "___") {
            continue;
        }
        line = line
            .strip_prefix("- ")
            .or_else(|| line.strip_prefix("* "))
            .or_else(|| line.strip_prefix("+ "))
            .unwrap_or(line);
        if !line.is_empty() {
            lines.push(line);
        }
    }
    let joined = lines.join("\n");
    let mut chars = joined.chars();
    let truncated: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{truncated}…")
    } else {
        truncated
    }
}

/// 首页/设置页更新按钮文案：Android 下载 APK，桌面打开发布页。
pub fn release_action_label(android: bool) -> &'static str {
    if android {
        "下载 APK"
    } else {
        "打开发布页"
    }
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
    use serde_json::json;

    fn release() -> serde_json::Value {
        json!({
            "tag_name": "gaubee-x-v0.1.9",
            "html_url": "https://github.com/gaubee/gaubee.com/releases/tag/gaubee-x-v0.1.9",
            "body": "## 更新内容\n\n- 新版更新中心\n\n- 修复下载",
            "assets": [
                {
                    "name": "gaubee-x.apk",
                    "browser_download_url": "https://example.com/gaubee-x.apk"
                }
            ]
        })
    }

    #[test]
    fn compares_versions() {
        assert!(is_newer("0.1.1", "0.1.0"));
        assert!(is_newer("v0.2.0", "0.1.9"));
        assert!(!is_newer("0.1.0", "0.1.0"));
        assert!(!is_newer("0.1.0", "0.1.1"));
    }

    #[test]
    fn parses_release_and_html_url() {
        let info = parse_release(&release(), "0.1.8").expect("newer release");
        assert_eq!(info.version, "0.1.9");
        assert_eq!(info.url, "https://example.com/gaubee-x.apk");
        assert_eq!(
            info.release_url,
            "https://github.com/gaubee/gaubee.com/releases/tag/gaubee-x-v0.1.9"
        );
        assert!(info.notes.contains("新版更新中心"));
    }

    #[test]
    fn ignores_same_or_older_versions() {
        assert!(parse_release(&release(), "0.1.9").is_none());
        assert!(parse_release(&release(), "0.2.0").is_none());
    }

    #[test]
    fn ignores_releases_without_apk() {
        let mut release = release();
        release["assets"] = json!([]);
        assert!(parse_release(&release, "0.1.8").is_none());
    }

    #[test]
    fn falls_back_to_releases_page_without_html_url() {
        let mut release = release();
        release.as_object_mut().unwrap().remove("html_url");
        let info = parse_release(&release, "0.1.8").expect("newer release");
        assert_eq!(
            info.release_url,
            "https://github.com/gaubee/gaubee.com/releases"
        );
    }

    #[test]
    fn summarizes_markdown_notes() {
        let notes = "## 更新内容\n\n- 新版更新中心\n\n- 修复下载\n\n---\n";
        assert_eq!(
            summarize_notes(notes, 100),
            "更新内容\n新版更新中心\n修复下载"
        );
        assert_eq!(summarize_notes("> 引用\n\n### 标题", 100), "引用\n标题");
    }

    #[test]
    fn summarizes_by_chars_and_adds_ellipsis() {
        assert_eq!(summarize_notes("一二三四五", 3), "一二三…");
        assert_eq!(summarize_notes("一二三", 3), "一二三");
        assert_eq!(summarize_notes("", 10), "");
        assert_eq!(summarize_notes("## \n\n", 10), "");
    }

    #[test]
    fn labels_follow_the_platform() {
        assert_eq!(release_action_label(true), "下载 APK");
        assert_eq!(release_action_label(false), "打开发布页");
    }
}
