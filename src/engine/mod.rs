pub mod auth;
pub mod browser_login;
pub mod download;
pub mod model;
pub mod stars;
pub mod x;
pub mod youtube;

use std::sync::Arc;

use crate::platform::Platform;

pub use model::MediaInfo;

/// 按链接自动识别来源并解析。
pub async fn probe(platform: Arc<dyn Platform>, input: &str) -> crate::platform::Result<MediaInfo> {
    let raw = input.trim();
    if raw.is_empty() {
        return Err("请输入 X 或 YouTube 链接".into());
    }
    if x::looks_like_x(raw) {
        x::probe(platform.http(), raw).await
    } else {
        youtube::probe(platform.http(), raw).await
    }
}
