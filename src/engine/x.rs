use std::collections::HashSet;
use std::sync::Arc;

use crate::platform::{HttpClient, Result};

use super::model::{Format, MediaInfo, Source};

pub fn looks_like_x(input: &str) -> bool {
    let lower = input.to_ascii_lowercase();
    lower.contains("x.com/") || lower.contains("twitter.com/") || lower.contains("status/")
}

/// 从 `x.com/.../status/<id>` 或纯数字里取推文 ID。
pub fn extract_id(input: &str) -> Option<String> {
    let raw = input.trim();
    if let Some(pos) = raw.find("status/") {
        let digits: String = raw[pos + "status/".len()..]
            .chars()
            .take_while(|c| c.is_ascii_digit())
            .collect();
        if digits.len() >= 6 {
            return Some(digits);
        }
    }
    if raw.len() >= 6 && raw.chars().all(|c| c.is_ascii_digit()) {
        return Some(raw.to_string());
    }
    None
}

fn resolution_from_url(url: &str) -> Option<String> {
    url.split('/').find_map(|seg| {
        let (w, h) = seg.split_once('x')?;
        if w.len() >= 2
            && h.len() >= 2
            && w.chars().all(|c| c.is_ascii_digit())
            && h.chars().all(|c| c.is_ascii_digit())
        {
            Some(seg.to_string())
        } else {
            None
        }
    })
}

fn resolution_height(label: &str) -> u64 {
    label
        .split('x')
        .nth(1)
        .and_then(|h| h.parse().ok())
        .unwrap_or(0)
}

fn first_line(text: &str) -> String {
    let line = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("").trim();
    let mut out: String = line.chars().take(90).collect();
    if line.chars().count() > 90 {
        out.push('…');
    }
    out
}

pub async fn probe(http: Arc<dyn HttpClient>, input: &str) -> Result<MediaInfo> {
    let id = extract_id(input).ok_or("没能从链接里找到推文 ID")?;
    let body = http
        .get_json(&format!("https://api.fxtwitter.com/status/{id}"))
        .await?;
    if let Some(message) = body.get("message").and_then(|v| v.as_str()) {
        if body.get("tweet").is_none() {
            return Err(format!("X 解析失败：{message}"));
        }
    }
    let tweet = body.get("tweet").ok_or("X 解析失败：响应里没有 tweet")?;
    let author = tweet
        .pointer("/author/screen_name")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown");
    let author_name = tweet
        .pointer("/author/name")
        .and_then(|v| v.as_str())
        .unwrap_or(author);
    let text = tweet.get("text").and_then(|v| v.as_str()).unwrap_or("");
    let title = {
        let line = first_line(text);
        if line.is_empty() {
            format!("@{author} 的视频")
        } else {
            line
        }
    };

    let videos: Vec<&serde_json::Value> = tweet
        .pointer("/media/all")
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter(|item| item.get("type").and_then(|t| t.as_str()) == Some("video"))
                .collect()
        })
        .unwrap_or_default();

    if videos.is_empty() {
        return Err("这条帖子没有可下载的视频".into());
    }

    let mut formats = Vec::new();
    let mut seen = HashSet::new();
    let mut duration = None;
    for video in videos {
        if duration.is_none() {
            duration = video.get("duration").and_then(|v| v.as_f64());
        }
        let Some(items) = video.get("formats").and_then(|v| v.as_array()) else {
            continue;
        };
        for item in items {
            if item.get("container").and_then(|v| v.as_str()) != Some("mp4") {
                continue;
            }
            let Some(url) = item.get("url").and_then(|v| v.as_str()) else {
                continue;
            };
            let resolution = resolution_from_url(url).unwrap_or_else(|| {
                let w = video.get("width").and_then(|v| v.as_u64()).unwrap_or(0);
                let h = video.get("height").and_then(|v| v.as_u64()).unwrap_or(0);
                format!("{w}x{h}")
            });
            if !seen.insert(resolution.clone()) {
                continue;
            }
            let size = http.head_len(url).await.ok().flatten();
            let bitrate = item.get("bitrate").and_then(|v| v.as_u64());
            let codec = item.get("codec").and_then(|v| v.as_str()).unwrap_or("mp4");
            let note = match bitrate {
                Some(bps) => format!("{} kbps · {codec}", bps / 1000),
                None => codec.to_string(),
            };
            formats.push(Format {
                id: resolution.clone(),
                label: resolution,
                ext: "mp4".into(),
                size,
                note,
                url: url.to_string(),
                downloadable: true,
            });
        }
    }
    formats.sort_by(|a, b| resolution_height(&b.label).cmp(&resolution_height(&a.label)));
    if formats.is_empty() {
        return Err("这条帖子没有 MP4 档位".into());
    }

    Ok(MediaInfo {
        source: Source::X,
        id,
        title,
        author: format!("@{author} · {author_name}"),
        duration_secs: duration,
        formats,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_status_id() {
        assert_eq!(
            extract_id("https://x.com/prasenx/status/2127035541594296533?s=20"),
            Some("2127035541594296533".into())
        );
        assert_eq!(extract_id("2127035541594296533"), Some("2127035541594296533".into()));
        assert_eq!(extract_id("https://x.com/prasenx"), None);
    }

    #[test]
    fn reads_resolution_from_media_url() {
        assert_eq!(
            resolution_from_url("https://video.twimg.com/amplify_video/1/vid/avc1/1280x720/x.mp4"),
            Some("1280x720".into())
        );
        assert_eq!(resolution_height("1920x1080"), 1080);
    }
}
