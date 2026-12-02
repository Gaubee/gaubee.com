use std::path::PathBuf;
use std::sync::Arc;

use crate::platform::{Platform, Progress, Result};

use super::model::{sanitize, MediaInfo};

pub async fn download(
    platform: Arc<dyn Platform>,
    info: &MediaInfo,
    format: &super::model::Format,
    progress: Progress,
) -> Result<PathBuf> {
    if !format.downloadable {
        return Err("这个档位是分轨视频，当前版本还不能直接下载".into());
    }
    let dir = platform.download_dir();
    let stem = sanitize(
        &format!("{}-{}-{}", info.source.slug(), info.id, format.label),
        80,
    );
    let mut dest = dir.join(format!("{stem}.{}", format.ext));
    let mut n = 1;
    while dest.exists() {
        dest = dir.join(format!("{stem}-{n}.{}", format.ext));
        n += 1;
    }
    platform
        .http()
        .download(&format.url, &dest, progress)
        .await
        .map_err(|e| {
            if info.source == super::model::Source::YouTube && e.contains("403") {
                "YouTube 拒绝下载（HTTP 403）：出口 IP 变化或触发风控。换稳定网络/手机网络重试。".into()
            } else {
                e
            }
        })?;
    Ok(dest)
}
