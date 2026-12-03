pub mod auth;
#[cfg(not(target_arch = "wasm32"))]
pub mod browser_login;
pub mod cross;
pub mod deps;
#[cfg(not(target_arch = "wasm32"))]
pub mod download;
pub mod github;
pub mod graph;
pub mod llm_mem;
pub mod model;
pub mod stars;
pub mod taxonomy;
pub mod update;
pub mod x;
pub mod xposts;
#[cfg(not(target_arch = "wasm32"))]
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
        #[cfg(not(target_arch = "wasm32"))]
        {
            youtube::probe(platform.http(), raw).await
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = platform;
            Err("Web 预览版只支持 X 链接解析".into())
        }
    }
}
