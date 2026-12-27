use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Arc;

use crate::platform::{Platform, Progress, Result};

use super::model::{sanitize, MediaInfo, Source};

/// 下载完成后的结果：内部落盘路径 + 给用户看的保存位置。
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
pub struct DownloadedFile {
    /// 应用内最终落盘路径。Android 发布到公共 Downloads 后会清理该 staging 文件。
    pub path: PathBuf,
    /// 用户可见的保存位置；Android 为 `下载/gaubee-x/<文件名>`，桌面为原路径。
    pub display: String,
}

pub async fn download(
    platform: Arc<dyn Platform>,
    info: &MediaInfo,
    format: &super::model::Format,
    progress: Progress,
) -> Result<DownloadedFile> {
    if !format.downloadable {
        return Err("这个档位是分轨视频，当前版本还不能直接下载".into());
    }
    let dir = platform.download_dir();
    let stem = sanitize(
        &format!("{}-{}-{}", info.source.slug(), info.id, format.label),
        80,
    );

    let dest = match info.source {
        // YouTube 的直链带一次性签名，只能由 yt-dlp 现场解析并下载。
        Source::YouTube => {
            download_youtube(platform.clone(), info, format, &dir, &stem, progress).await?
        }
        Source::X => {
            let mut dest = dir.join(format!("{stem}.{}", format.ext));
            let mut n = 1;
            while dest.exists() {
                dest = dir.join(format!("{stem}-{n}.{}", format.ext));
                n += 1;
            }
            platform
                .http()
                .download(&format.url, &dest, progress)
                .await?;
            dest
        }
    };

    let file_name = dest
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or("下载文件名无效")?;
    let display = platform
        .publish_download(&dest, file_name)
        .map_err(|error| {
            format!(
                "{error}；文件仍保留在 {}（未能发布到系统下载目录）",
                dest.display()
            )
        })?;
    Ok(DownloadedFile {
        path: dest,
        display,
    })
}

/// 用 yt-dlp 直接把某个 format_id 落到目标文件，并按 `\r` 分隔的进度行回报。
async fn download_youtube(
    _platform: Arc<dyn Platform>,
    info: &MediaInfo,
    format: &super::model::Format,
    dir: &std::path::Path,
    stem: &str,
    progress: Progress,
) -> Result<PathBuf> {
    let ytdlp = super::youtube::find_ytdlp()
        .ok_or("没有找到 yt-dlp：装一个（brew install yt-dlp），或用 GAUBEE_X_YTDLP 指定路径")?;
    let mut dest = dir.join(format!("{stem}.{}", format.ext));
    let mut n = 1;
    while dest.exists() {
        dest = dir.join(format!("{stem}-{n}.{}", format.ext));
        n += 1;
    }

    let url = format!("https://www.youtube.com/watch?v={}", info.id);
    // yt-dlp 要靠外部 JS 运行时（deno/node）解 YouTube 的签名挑战。
    // 桌面 App 从 Finder 启动时 PATH 往往不含 deno，这里显式补上常见位置。
    let mut command = Command::new(&ytdlp);
    if let Some(path) = std::env::var_os("PATH") {
        let mut paths: Vec<std::path::PathBuf> = std::env::split_paths(&path).collect();
        for extra in [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            ".deno/bin",
            ".bun/bin",
            ".local/bin",
        ] {
            let p = if extra.starts_with('/') {
                std::path::PathBuf::from(extra)
            } else {
                std::env::var_os("HOME")
                    .map(std::path::PathBuf::from)
                    .unwrap_or_default()
                    .join(extra)
            };
            if p.is_dir() && !paths.contains(&p) {
                paths.push(p);
            }
        }
        if let Ok(joined) = std::env::join_paths(paths) {
            command.env("PATH", joined);
        }
    }
    let mut child = command
        .args([
            "-f",
            &format.id,
            "--no-playlist",
            "--no-warnings",
            "--newline",
            "-o",
            &dest.to_string_lossy(),
            &url,
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("启动 yt-dlp 失败：{e}"))?;

    // yt-dlp --newline 会打印 `[download]  12.3% of ~ 25.00MiB at ...`
    if let Some(stdout) = child.stdout.take() {
        let reader = BufReader::new(stdout);
        let progress = progress.clone();
        std::thread::spawn(move || {
            for line in reader.lines().map_while(std::result::Result::ok) {
                let Some(pct) = parse_percent(&line) else {
                    continue;
                };
                // 总量未知时只报百分比对应的伪字节数，UI 会显示百分比。
                progress((pct * 1000.0) as u64, Some(100_000));
            }
        });
    }

    let status = child
        .wait()
        .map_err(|e| format!("等待 yt-dlp 失败：{e}"))?;
    if !status.success() {
        let mut stderr = String::new();
        if let Some(mut err) = child.stderr.take() {
            use std::io::Read;
            let _ = err.read_to_string(&mut stderr);
        }
        let first = stderr
            .lines()
            .find(|line| line.contains("ERROR"))
            .unwrap_or("yt-dlp 下载失败")
            .trim()
            .to_string();
        return Err(format!("YouTube 下载失败：{first}"));
    }
    if !dest.exists() {
        return Err("yt-dlp 没有产出文件".into());
    }
    Ok(dest)
}

fn parse_percent(line: &str) -> Option<f64> {
    let idx = line.find('%')?;
    let before = &line[..idx];
    let start = before
        .rfind(|c: char| !c.is_ascii_digit() && c != '.')
        .map(|i| i + 1)
        .unwrap_or(0);
    before[start..].parse::<f64>().ok()
}
