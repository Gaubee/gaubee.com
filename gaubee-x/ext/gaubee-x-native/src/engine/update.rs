//! GitHub Releases 应用更新检查与应用内 APK 下载。
//!
//! Android 上不再把 APK 交给浏览器：应用内多路下载（GitHub 原址 + 代理 +
//! 自建镜像），`.part` 断点续传，完成后直接拉起系统安装器。桌面端没有自动
//! 安装包，更新动作仍是打开发布页。
//!
//! 这个模块只放纯逻辑（候选地址、下载文件名、遗留安装包清理选择、状态机
//! 文案），真实网络与 JNI 在 `platform` 层。

use std::path::{Path, PathBuf};

use crate::platform::{HttpClient, Result};

pub const REPO: &str = "gaubee/gaubee.com";
pub const ASSET: &str = "gaubee-x.apk";

/// 下载来源代理前缀，按优先级排列。GitHub 原址在最前（境外/直连最快），
/// 之后是国内可用的加速代理与自建镜像。
pub const PROXY_PREFIXES: [&str; 2] = ["https://gh-proxy.com/", "https://ghfast.top/"];

/// 自建镜像：`x.gaubee.com/download/gaubee-x.apk`，与 Release 资产同名，
/// 站点部署时同步更新，国内访问稳定。
pub const MIRROR_URL: &str = "https://x.gaubee.com/download/gaubee-x.apk";

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct UpdateInfo {
    pub version: String,
    /// Android 直接下载 APK 的地址。
    pub url: String,
    /// GitHub Release 页面地址（桌面端“打开发布页”用）。
    pub release_url: String,
    pub notes: String,
}

/// 更新检查与下载的完整状态：设置页与首页横条共用同一份事实。
#[derive(Clone, Debug, PartialEq)]
pub enum UpdateState {
    Idle,
    Checking,
    UpToDate,
    Available(UpdateInfo),
    /// Android 应用内下载中；`received`/`total` 来自 `.part` 累计字节。
    Downloading {
        info: UpdateInfo,
        received: u64,
        total: Option<u64>,
    },
    /// APK 已下载完成，可直接交给系统安装器。
    Ready {
        info: UpdateInfo,
        path: PathBuf,
    },
    /// 下载或安装前置失败（权限、全部渠道不可用等）。
    Failed(String),
}

impl UpdateState {
    /// 当前发现的新版本信息（Available / Downloading / Ready 三种状态都有）。
    pub fn info(&self) -> Option<&UpdateInfo> {
        match self {
            UpdateState::Available(info)
            | UpdateState::Downloading { info, .. }
            | UpdateState::Ready { info, .. } => Some(info),
            _ => None,
        }
    }

    /// 仍在检查或下载（UI 需要禁用重复触发）。
    pub fn is_busy(&self) -> bool {
        matches!(
            self,
            UpdateState::Checking | UpdateState::Downloading { .. }
        )
    }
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
///
/// 已登录时带上 token：GitHub 未认证 API 每个 IP 只有 60 次/小时，共享出口
/// 很容易 403；更新检查本身不该受这个限制影响。
pub async fn check(
    http: std::sync::Arc<dyn HttpClient>,
    current: &str,
    token: Option<String>,
) -> Result<Option<UpdateInfo>> {
    let url = format!("https://api.github.com/repos/{REPO}/releases/latest");
    let release = match token.filter(|token| !token.is_empty()) {
        Some(token) => http.get_json_bearer(&url, &token).await?,
        None => http.get_json(&url).await?,
    };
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

/// 按当前状态给出按钮文案（首页横条与设置页共用）。
///
/// Android 走「下载 → 安装」两段；桌面/其它平台仍只有「打开发布页」。
pub fn action_label(state: &UpdateState, android: bool) -> &'static str {
    match state {
        UpdateState::Checking => "检查中…",
        UpdateState::Available(_) => {
            if android {
                "下载"
            } else {
                "打开发布页"
            }
        }
        UpdateState::Downloading { .. } => "下载中…",
        UpdateState::Ready { .. } => {
            if android {
                "安装"
            } else {
                "打开发布页"
            }
        }
        UpdateState::Failed(_) => "重试",
        UpdateState::Idle | UpdateState::UpToDate => "检查更新",
    }
}

/// 下载进度文案：已知总量给百分比，未知给已下载字节。
pub fn progress_label(received: u64, total: Option<u64>) -> String {
    match total {
        Some(total) if total > 0 => {
            let percent = (received as f64 / total as f64 * 100.0).min(100.0);
            format!(
                "{percent:.0}% · {:.1} MB",
                received as f64 / 1024.0 / 1024.0
            )
        }
        _ => format!("{:.1} MB", received as f64 / 1024.0 / 1024.0),
    }
}

/// 更新状态的一行说明（首页横条与设置页共用）。
pub fn status_label(state: &UpdateState) -> String {
    match state {
        UpdateState::Idle => "尚未检查更新".into(),
        UpdateState::Checking => "正在检查更新…".into(),
        UpdateState::UpToDate => "已是最新版本".into(),
        UpdateState::Available(info) => format!("发现新版本 v{}", info.version),
        UpdateState::Downloading {
            info,
            received,
            total,
        } => format!(
            "正在下载 v{} · {}",
            info.version,
            progress_label(*received, *total)
        ),
        UpdateState::Ready { info, .. } => format!("v{} 已下载，等待安装", info.version),
        UpdateState::Failed(error) => format!("更新失败：{error}"),
    }
}

/// 多路下载 APK：按 `urls` 顺序尝试，失败保留 `.part` 换下一路续传。
///
/// 所有候选指向同一份 APK 内容，因此换路只会改变传输路径。全部失败时返回
/// 最后一条错误（附带每一路的原因，便于用户判断是网络还是镜像不可用）。
pub async fn download_apk(
    http: std::sync::Arc<dyn HttpClient>,
    urls: &[String],
    dest: &Path,
    progress: crate::platform::Progress,
) -> Result<PathBuf> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建更新目录失败：{e}"))?;
    }
    let mut errors = Vec::new();
    for (index, url) in urls.iter().enumerate() {
        match http.download_resume(url, dest, progress.clone()).await {
            Ok(_) => return Ok(dest.to_path_buf()),
            Err(error) => {
                errors.push(format!("第 {} 路（{}）：{error}", index + 1, host_of(url)));
            }
        }
    }
    Err(format!(
        "所有下载渠道都失败了（{}）。{}",
        urls.len(),
        errors.join("；")
    ))
}

/// 从 URL 里取出主机名，给多路下载的错误文案用（去掉协议与路径）。
fn host_of(url: &str) -> &str {
    url.split_once("://")
        .map(|(_, rest)| rest)
        .unwrap_or(url)
        .split('/')
        .next()
        .unwrap_or(url)
}

/// Android 的多路下载候选，按优先级排列。
///
/// 第一路是 GitHub 原址（浏览器直连时最快）；之后是加速代理与自建镜像。
/// 所有候选都指向同一个 APK 内容，换路只影响传输层，不会改变版本。
pub fn download_urls(url: &str, android: bool) -> Vec<String> {
    if !android {
        return vec![url.to_string()];
    }
    let mut list = vec![url.to_string()];
    for prefix in PROXY_PREFIXES {
        list.push(format!("{prefix}{url}"));
    }
    let mirror = MIRROR_URL.to_string();
    if !list.contains(&mirror) {
        list.push(mirror);
    }
    list
}

/// 下载到应用私有目录 `updates/gaubee-x-<version>.apk` 的稳定文件名。
///
/// 版本进文件名是断点续传的前提：升级到 v0.1.23 后即使有 v0.1.22 的旧
/// `.part` 也不会被误续传。版本号做文件名字符白名单过滤。
pub fn apk_file_name(version: &str) -> String {
    let safe: String = version
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    format!("gaubee-x-{safe}.apk")
}

/// 更新下载目录：`<platform download dir>/updates`。
pub fn update_dir(download_dir: &Path) -> PathBuf {
    download_dir.join("updates")
}

/// 新版本首次启动时应当清理的旧安装包（纯函数，便于单测）。
///
/// 返回 `updates/` 下所有 `*.apk` 与 `*.part`，但保留：
/// - 与 `keep_name` 同名的当前待安装 APK（安装器可能仍在读它）；
/// - `keep` 路径本身（如果它不在 updates 目录里也跳过）。
///
/// 只按文件名判定，不跟随符号链接；目录不存在时返回空。
pub fn stale_installers(dir: &Path, keep_name: Option<&str>, keep: Option<&Path>) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let keep = keep.map(|path| path.to_path_buf());
    let mut stale = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        let is_installer = name.ends_with(".apk") || name.ends_with(".part");
        if !is_installer {
            continue;
        }
        if keep_name.is_some_and(|keep| keep == name) {
            continue;
        }
        if keep.as_ref().is_some_and(|keep| keep == &path) {
            continue;
        }
        stale.push(path);
    }
    stale.sort();
    stale
}

/// 本版本首次启动的标记文件：记录上次运行看到的版本号。
pub fn version_marker(dir: &Path) -> PathBuf {
    dir.join("last-version")
}

/// 启动清理：读 `updates/last-version`，和 `current` 不同才清理旧包，随后写
/// 回当前版本。返回被删除的文件列表，便于日志与真机取证。
///
/// 语义按需求 4：「新版本首次启动清理旧安装包」。同一版本重启不清理，避免
/// 把用户刚下载好的待安装 APK 删掉。
pub fn clean_after_upgrade(dir: &Path, current: &str, keep: Option<&Path>) -> Vec<PathBuf> {
    let marker = version_marker(dir);
    let previous = std::fs::read_to_string(&marker)
        .ok()
        .map(|text| text.trim().to_string());
    if previous.as_deref() == Some(current) {
        return Vec::new();
    }
    let keep_name = keep
        .and_then(|path| path.file_name())
        .and_then(|name| name.to_str());
    let stale = stale_installers(dir, keep_name, keep);
    for path in &stale {
        let _ = std::fs::remove_file(path);
    }
    if let Some(parent) = marker.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = std::fs::write(&marker, current);
    stale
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
    fn action_labels_track_the_state_machine() {
        let info = parse_release(&release(), "0.1.8").unwrap();
        assert_eq!(action_label(&UpdateState::Checking, true), "检查中…");
        assert_eq!(
            action_label(&UpdateState::Available(info.clone()), true),
            "下载"
        );
        assert_eq!(
            action_label(&UpdateState::Available(info.clone()), false),
            "打开发布页"
        );
        assert_eq!(
            action_label(
                &UpdateState::Downloading {
                    info: info.clone(),
                    received: 1,
                    total: Some(10)
                },
                true
            ),
            "下载中…"
        );
        assert_eq!(
            action_label(
                &UpdateState::Ready {
                    info,
                    path: PathBuf::from("/tmp/a.apk")
                },
                true
            ),
            "安装"
        );
        assert_eq!(action_label(&UpdateState::Failed("x".into()), true), "重试");
        assert_eq!(action_label(&UpdateState::UpToDate, true), "检查更新");
    }

    #[test]
    fn progress_labels_percent_or_bytes() {
        assert_eq!(progress_label(0, Some(100)), "0% · 0.0 MB");
        assert_eq!(progress_label(50, Some(100)), "50% · 0.0 MB");
        // 超过总量不会给出 >100%。
        assert_eq!(progress_label(120, Some(100)), "100% · 0.0 MB");
        assert_eq!(progress_label(1024 * 1024, None), "1.0 MB");
        assert_eq!(progress_label(1024 * 1024, Some(0)), "1.0 MB");
    }

    #[test]
    fn status_labels_cover_every_state() {
        let info = parse_release(&release(), "0.1.8").unwrap();
        assert_eq!(status_label(&UpdateState::Idle), "尚未检查更新");
        assert_eq!(status_label(&UpdateState::Checking), "正在检查更新…");
        assert_eq!(status_label(&UpdateState::UpToDate), "已是最新版本");
        assert_eq!(
            status_label(&UpdateState::Available(info.clone())),
            "发现新版本 v0.1.9"
        );
        assert_eq!(
            status_label(&UpdateState::Downloading {
                info: info.clone(),
                received: 50,
                total: Some(100)
            }),
            "正在下载 v0.1.9 · 50% · 0.0 MB"
        );
        assert_eq!(
            status_label(&UpdateState::Ready {
                info,
                path: PathBuf::from("/tmp/a.apk")
            }),
            "v0.1.9 已下载，等待安装"
        );
        assert_eq!(
            status_label(&UpdateState::Failed("没有网络".into())),
            "更新失败：没有网络"
        );
    }

    #[test]
    fn hosts_are_stripped_from_urls() {
        assert_eq!(host_of("https://github.com/a/b"), "github.com");
        assert_eq!(host_of("https://x.gaubee.com/download"), "x.gaubee.com");
        assert_eq!(host_of("not-a-url"), "not-a-url");
    }

    #[test]
    fn download_urls_tries_github_then_proxies_then_mirror() {
        let url = "https://github.com/gaubee/gaubee.com/releases/download/gaubee-x-v1/gaubee-x.apk";
        let list = download_urls(url, true);
        assert_eq!(list[0], url);
        assert_eq!(list[1], format!("https://gh-proxy.com/{url}"));
        assert_eq!(list[2], format!("https://ghfast.top/{url}"));
        assert_eq!(list.last().unwrap(), MIRROR_URL);
        // 所有候选都是绝对地址且互不重复。
        assert!(list.iter().all(|item| item.starts_with("https://")));
        let mut unique = list.clone();
        unique.dedup();
        assert_eq!(unique.len(), list.len());
    }

    #[test]
    fn download_urls_on_desktop_is_the_url() {
        let url = "https://example.com/gaubee-x.apk";
        assert_eq!(download_urls(url, false), vec![url.to_string()]);
    }

    #[test]
    fn download_urls_does_not_duplicate_mirror_when_it_is_the_source() {
        let list = download_urls(MIRROR_URL, true);
        assert_eq!(list[0], MIRROR_URL);
        assert_eq!(list.iter().filter(|item| *item == MIRROR_URL).count(), 1);
    }

    #[test]
    fn apk_names_are_stable_and_safe() {
        assert_eq!(apk_file_name("0.1.22"), "gaubee-x-0.1.22.apk");
        assert_eq!(apk_file_name("v0.1.22"), "gaubee-x-v0.1.22.apk");
        assert_eq!(apk_file_name("0.1.22/beta"), "gaubee-x-0.1.22_beta.apk");
        assert_eq!(apk_file_name(""), "gaubee-x-.apk");
    }

    #[test]
    fn update_dir_sits_under_the_download_dir() {
        let dir = update_dir(Path::new("/tmp/dl"));
        assert_eq!(dir, Path::new("/tmp/dl/updates"));
    }

    #[test]
    fn state_helpers_expose_info_and_busy() {
        let info = parse_release(&release(), "0.1.8").unwrap();
        assert_eq!(UpdateState::Available(info.clone()).info(), Some(&info));
        let downloading = UpdateState::Downloading {
            info: info.clone(),
            received: 10,
            total: Some(100),
        };
        assert_eq!(downloading.info(), Some(&info));
        assert!(downloading.is_busy());
        let ready = UpdateState::Ready {
            info,
            path: PathBuf::from("/tmp/a.apk"),
        };
        assert!(!ready.is_busy());
        assert!(UpdateState::Checking.is_busy());
        assert_eq!(UpdateState::Idle.info(), None);
    }

    #[test]
    fn stale_installers_picks_apks_and_parts_only() {
        let dir = std::env::temp_dir().join(format!("gaubee-x-stale-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        for name in [
            "gaubee-x-0.1.21.apk",
            "gaubee-x-0.1.21.apk.part",
            "gaubee-x-0.1.20.apk",
            "notes.txt",
        ] {
            std::fs::write(dir.join(name), b"x").unwrap();
        }
        let keep = dir.join("gaubee-x-0.1.21.apk");
        let stale = stale_installers(&dir, Some("gaubee-x-0.1.21.apk"), Some(&keep));
        let names: Vec<String> = stale
            .iter()
            .map(|path| path.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(
            names,
            vec!["gaubee-x-0.1.20.apk", "gaubee-x-0.1.21.apk.part"]
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn clean_after_upgrade_only_runs_on_a_new_version() {
        let dir = std::env::temp_dir().join(format!("gaubee-x-clean-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("gaubee-x-0.1.21.apk"), b"old").unwrap();
        std::fs::write(dir.join("gaubee-x-0.1.21.apk.part"), b"part").unwrap();

        let removed = clean_after_upgrade(&dir, "0.1.22", None);
        assert_eq!(removed.len(), 2);
        assert!(!dir.join("gaubee-x-0.1.21.apk").exists());
        assert!(!dir.join("gaubee-x-0.1.21.apk.part").exists());
        assert_eq!(
            std::fs::read_to_string(version_marker(&dir)).unwrap(),
            "0.1.22"
        );

        // 同一版本再次启动：不清理。
        std::fs::write(dir.join("gaubee-x-0.1.22.apk"), b"new").unwrap();
        let again = clean_after_upgrade(&dir, "0.1.22", Some(&dir.join("gaubee-x-0.1.22.apk")));
        assert!(again.is_empty());
        assert!(dir.join("gaubee-x-0.1.22.apk").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
