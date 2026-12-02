use std::sync::Arc;

use rusty_ytdl::Video;

use crate::platform::{HttpClient, Result};

use super::model::{Format, MediaInfo, Source};

fn height_of(label: &str) -> u64 {
    label
        .trim_end_matches('p')
        .parse()
        .ok()
        .or_else(|| label.split('x').nth(1).and_then(|h| h.parse().ok()))
        .unwrap_or(0)
}

pub async fn probe(http: Arc<dyn HttpClient>, input: &str) -> Result<MediaInfo> {
    let video = Video::new(input).map_err(|e| format!("YouTube 链接无法识别：{e:?}"))?;
    let info = video.get_info().await.map_err(|e| {
        let detail = format!("{e:?}");
        if detail.contains("Private") || detail.contains("SignIn") || detail.contains("Bot") {
            "YouTube 解析失败：视频不可用或触发了风控（可能需要 cookies，或换网络）".to_string()
        } else {
            format!("YouTube 解析失败：{detail}")
        }
    })?;

    let details = &info.video_details;
    let author = details
        .author
        .as_ref()
        .map(|a| a.name.clone())
        .unwrap_or_else(|| "YouTube".into());
    let duration = details.length_seconds.parse::<f64>().ok();

    let mut formats = Vec::new();
    for item in &info.formats {
        let has_video = item.mime_type.video_codec.is_some();
        if !has_video {
            continue;
        }
        let has_audio = item.mime_type.audio_codec.is_some();
        let container = item.mime_type.container.clone();
        let label = item
            .quality_label
            .clone()
            .or_else(|| item.height.map(|h| format!("{h}p")))
            .unwrap_or_else(|| format!("itag-{}", item.itag));
        let mut note_parts = Vec::new();
        if let Some(codec) = &item.mime_type.video_codec {
            note_parts.push(codec.clone());
        }
        if let Some(fps) = item.fps {
            note_parts.push(format!("{fps}fps"));
        }
        note_parts.push(format!("{} kbps", item.bitrate / 1000));
        if !has_audio {
            note_parts.push("需合并".into());
        }
        let size = item.content_length.as_ref().and_then(|v| v.parse::<u64>().ok());
        formats.push(Format {
            id: format!("itag-{}", item.itag),
            label,
            ext: container.clone(),
            size,
            note: note_parts.join(" · "),
            url: item.url.clone(),
            // 只有音视频一体的 MP4 能直接落盘；DASH 分轨要 MediaMuxer/ffmpeg。
            downloadable: has_audio && container == "mp4",
        });
    }
    formats.sort_by(|a, b| height_of(&b.label).cmp(&height_of(&a.label)));
    formats.dedup_by(|a, b| a.id == b.id);
    // 合并档位（可直接下载）如果缺大小，用 HEAD 补上。
    for format in formats.iter_mut() {
        if format.size.is_none() && format.downloadable {
            format.size = http.head_len(&format.url).await.ok().flatten();
        }
    }
    // 第一版只暴露音视频一体的 MP4；DASH 分轨等 MediaMuxer/ffmpeg 接上再放出来。
    formats.retain(|format| format.downloadable);
    if formats.is_empty() {
        return Err("YouTube 没有返回可下载的视频档位".into());
    }

    Ok(MediaInfo {
        source: Source::YouTube,
        id: details.video_id.clone(),
        title: details.title.clone(),
        author,
        duration_secs: duration,
        formats,
    })
}
