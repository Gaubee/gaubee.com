//! YouTube 解析：调用系统 yt-dlp。
//!
//! rusty_ytdl 在 YouTube 改版后经常拿不到 formats（实测 0 档），而 yt-dlp
//! 持续跟进、能处理 JS challenge。这里把 yt-dlp 当成「提取器后端」，
//! 用 `-J` 拿 JSON，再映射成统一的 Format。
//!
//! 平台适配：`find_ytdlp()` 依次看环境变量 `GAUBEE_X_YTDLP`、PATH 与常见
//! Homebrew 路径。Android 以后换成内嵌 extractor 即可，业务层不变。

use std::process::Command;
use std::sync::Arc;

use serde::Deserialize;

use crate::platform::{HttpClient, Result};

use super::model::{Format, MediaInfo, Source};

pub fn find_ytdlp() -> Option<String> {
    if let Some(path) = crate::env_store::get("GAUBEE_X_YTDLP") {
        if !path.trim().is_empty() {
            return Some(path);
        }
    }
    // 优先用 gaubee-x 自己带的版本（Homebrew 里的可能落后于 YouTube 改版）。
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from);
    if let Some(home) = home {
        let bundled = home.join(".gaubee-x").join("bin").join("yt-dlp");
        if bundled.is_file() {
            return Some(bundled.to_string_lossy().to_string());
        }
    }
    for candidate in [
        "yt-dlp",
        "/opt/homebrew/bin/yt-dlp",
        "/usr/local/bin/yt-dlp",
        "/usr/bin/yt-dlp",
    ] {
        if Command::new(candidate)
            .arg("--version")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
        {
            return Some(candidate.to_string());
        }
    }
    None
}

#[derive(Deserialize)]
struct YtDlpOutput {
    id: String,
    title: String,
    #[serde(default)]
    uploader: Option<String>,
    #[serde(default)]
    channel: Option<String>,
    #[serde(default)]
    duration: Option<f64>,
    #[serde(default)]
    formats: Vec<YtDlpFormat>,
}

#[derive(Deserialize)]
struct YtDlpFormat {
    format_id: String,
    #[serde(default)]
    ext: String,
    #[serde(default)]
    height: Option<u64>,
    #[serde(default)]
    vcodec: Option<String>,
    #[serde(default)]
    acodec: Option<String>,
    #[serde(default)]
    filesize: Option<u64>,
    #[serde(default)]
    filesize_approx: Option<u64>,
    #[serde(default)]
    tbr: Option<f64>,
    #[serde(default)]
    fps: Option<f64>,
    #[serde(default)]
    format_note: Option<String>,
}

fn has_codec(codec: &Option<String>) -> bool {
    matches!(codec.as_deref(), Some(c) if c != "none")
}

fn height_of(label: &str) -> u64 {
    label
        .trim_end_matches('p')
        .parse()
        .ok()
        .unwrap_or(0)
}

pub async fn probe(_http: Arc<dyn HttpClient>, input: &str) -> Result<MediaInfo> {
    let ytdlp = find_ytdlp().ok_or(
        "没有找到 yt-dlp：装一个（brew install yt-dlp），或用 GAUBEE_X_YTDLP 指定路径",
    )?;

    let output = Command::new(&ytdlp)
        .args(["-J", "--no-warnings", "--no-playlist", input])
        .output()
        .map_err(|e| format!("调用 yt-dlp 失败：{e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let first = stderr
            .lines()
            .find(|line| line.contains("ERROR"))
            .unwrap_or("yt-dlp 解析失败")
            .trim()
            .to_string();
        return Err(format!("YouTube 解析失败：{first}"));
    }

    let raw = String::from_utf8_lossy(&output.stdout);
    let parsed: YtDlpOutput =
        serde_json::from_str(&raw).map_err(|e| format!("yt-dlp 输出解析失败：{e}"))?;

    let author = parsed
        .uploader
        .or(parsed.channel)
        .unwrap_or_else(|| "YouTube".into());

    let mut formats = Vec::new();
    for item in &parsed.formats {
        if !has_codec(&item.vcodec) {
            continue;
        }
        let has_audio = has_codec(&item.acodec);
        let label = match item.height {
            Some(h) => format!("{h}p"),
            None => item
                .format_note
                .clone()
                .unwrap_or_else(|| item.format_id.clone()),
        };
        let mut note = Vec::new();
        if let Some(codec) = item.vcodec.as_deref() {
            note.push(codec.to_string());
        }
        if let Some(fps) = item.fps {
            note.push(format!("{}fps", fps.round() as u64));
        }
        if let Some(tbr) = item.tbr {
            note.push(format!("{} kbps", tbr.round() as u64));
        }
        if !has_audio {
            note.push("需合并".into());
        }
        formats.push(Format {
            id: item.format_id.clone(),
            label,
            ext: item.ext.clone(),
            size: item.filesize.or(item.filesize_approx),
            note: note.join(" · "),
            // yt-dlp 的直链带一次性签名，下载时按 format_id 现取。
            url: String::new(),
            downloadable: has_audio && item.ext == "mp4",
        });
    }

    formats.sort_by(|a, b| height_of(&b.label).cmp(&height_of(&a.label)));

    if formats.is_empty() {
        return Err("YouTube 没有返回可下载的视频档位".into());
    }

    Ok(MediaInfo {
        source: Source::YouTube,
        id: parsed.id,
        title: parsed.title,
        author,
        duration_secs: parsed.duration,
        formats,
    })
}
