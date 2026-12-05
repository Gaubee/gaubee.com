//! 平台适配层。
//!
//! gaubee-x 的业务代码只依赖这里的 trait，不直接碰 reqwest / 文件系统 / 系统 API。
//! 桌面端用 [`desktop::DesktopPlatform`]；Android 与 Web 以后各加一个实现即可，
//! 业务层（解析、下载、登录、设备联动）不用改。

#[cfg(target_os = "android")]
pub mod android;
#[cfg(not(target_arch = "wasm32"))]
pub mod desktop;
#[cfg(target_arch = "wasm32")]
pub mod web;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;

pub type Result<T> = std::result::Result<T, String>;

/// MediaStore 的列名是实际存储字段，不是 `MediaColumns.DISPLAY_NAME` 这类 Java 常量名。
/// 直接写错常量名会让 `insert` 忽略字段或失败，这里集中定义并单测锁住。
#[cfg(any(target_os = "android", test))]
const MEDIA_COLUMN_DISPLAY_NAME: &str = "_display_name";
#[cfg(any(target_os = "android", test))]
const MEDIA_COLUMN_MIME_TYPE: &str = "mime_type";
#[cfg(any(target_os = "android", test))]
const MEDIA_COLUMN_RELATIVE_PATH: &str = "relative_path";
#[cfg(any(target_os = "android", test))]
const MEDIA_COLUMN_IS_PENDING: &str = "is_pending";

/// Android 公共 Downloads 下的应用子目录；系统目录常量是单数 `Download`。
#[cfg(any(target_os = "android", test))]
const ANDROID_DOWNLOAD_RELATIVE_PATH: &str = "Download/gaubee-x";

/// 按文件扩展名选择 MediaStore 的 MIME 类型。
#[cfg(any(target_os = "android", test))]
fn download_mime_type(file_name: &str) -> &'static str {
    let ext = Path::new(file_name)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "m4a" => "audio/mp4",
        "mp3" => "audio/mpeg",
        "mov" => "video/quicktime",
        _ => "application/octet-stream",
    }
}

/// Android 公共 Downloads 的用户可见路径，不暴露 `content://` URI。
#[cfg(any(target_os = "android", test))]
fn android_public_display(file_name: &str) -> String {
    format!("下载/gaubee-x/{file_name}")
}

/// Android 10 以下的兜底展示：文件只能留在应用私有目录。
#[cfg(any(target_os = "android", test))]
fn android_private_display(path: &Path) -> String {
    format!("Android 10 以下暂存应用内：{}", path.display())
}

/// 下载进度：(已写入字节, 总字节)。总字节未知时为 `None`。
pub type Progress = Arc<dyn Fn(u64, Option<u64>) + Send + Sync>;

/// HTTP 能力。桌面端走 reqwest，Web 走 NSH 的 fetch。
/// wasm 的 fetch future 不是 Send，因此 Web 上的 trait 用 `?Send`。
#[cfg_attr(not(target_arch = "wasm32"), async_trait)]
#[cfg_attr(target_arch = "wasm32", async_trait(?Send))]
pub trait HttpClient: Send + Sync {
    async fn get_json(&self, url: &str) -> Result<serde_json::Value>;
    async fn post_form_json(&self, url: &str, form: &[(&str, &str)]) -> Result<serde_json::Value>;
    async fn get_json_bearer(&self, url: &str, token: &str) -> Result<serde_json::Value>;
    /// PUT JSON（GitHub Contents 写接口）：Bearer + GitHub 媒体类型。
    async fn put_json_bearer(
        &self,
        url: &str,
        token: &str,
        body: serde_json::Value,
    ) -> Result<serde_json::Value>;
    async fn head_len(&self, url: &str) -> Result<Option<u64>>;
    async fn download(&self, url: &str, dest: &Path, progress: Progress) -> Result<u64>;
}

/// 一个平台的完整适配器。业务层拿 `Arc<dyn Platform>` 就能跑。
pub trait Platform: Send + Sync {
    fn name(&self) -> &'static str;
    fn download_dir(&self) -> PathBuf;
    fn http(&self) -> Arc<dyn HttpClient>;
    /// 读取本地保存的登录 token（没有则 None）。
    fn load_token(&self) -> Option<String>;
    /// 保存或清除 token。
    fn save_token(&self, token: Option<&str>) -> Result<()>;
    /// 用系统浏览器打开一个 URL。
    fn open_url(&self, url: &str) -> Result<()>;
    /// 把已下载完成的文件发布到平台的公开下载目录，返回给用户展示的保存位置。
    ///
    /// 默认桌面行为：文件本来就在最终位置，直接返回路径。Android 覆盖为
    /// MediaStore 公共 Downloads；Web 覆盖为明确错误。
    fn publish_download(&self, path: &Path, file_name: &str) -> Result<String> {
        let _ = file_name;
        Ok(path.display().to_string())
    }
}

/// 按平台构造默认适配器。
pub fn default_platform() -> Arc<dyn Platform> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        Arc::new(desktop::DesktopPlatform::new())
    }
    #[cfg(target_arch = "wasm32")]
    {
        Arc::new(web::WebPlatform::new())
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    #[test]
    fn media_store_columns_use_real_storage_names() {
        assert_eq!(MEDIA_COLUMN_DISPLAY_NAME, "_display_name");
        assert_eq!(MEDIA_COLUMN_MIME_TYPE, "mime_type");
        assert_eq!(MEDIA_COLUMN_RELATIVE_PATH, "relative_path");
        assert_eq!(MEDIA_COLUMN_IS_PENDING, "is_pending");
        assert_eq!(ANDROID_DOWNLOAD_RELATIVE_PATH, "Download/gaubee-x");
    }

    #[test]
    fn media_mime_types_cover_download_formats() {
        assert_eq!(download_mime_type("x-youtube-360p.mp4"), "video/mp4");
        assert_eq!(download_mime_type("clip.WEBM"), "video/webm");
        assert_eq!(download_mime_type("audio.m4a"), "audio/mp4");
        assert_eq!(download_mime_type("audio.mp3"), "audio/mpeg");
        assert_eq!(download_mime_type("clip.mov"), "video/quicktime");
        assert_eq!(
            download_mime_type("archive.zip"),
            "application/octet-stream"
        );
        assert_eq!(
            download_mime_type("no-extension"),
            "application/octet-stream"
        );
    }

    #[test]
    fn android_display_paths_are_user_facing() {
        assert_eq!(
            android_public_display("x-123-360p.mp4"),
            "下载/gaubee-x/x-123-360p.mp4"
        );
        assert_eq!(
            android_private_display(Path::new("/data/user/0/com.gaubee.x/files/downloads/a.mp4")),
            "Android 10 以下暂存应用内：/data/user/0/com.gaubee.x/files/downloads/a.mp4"
        );
    }

    #[test]
    fn desktop_publish_keeps_original_path() {
        let path = Path::new("/tmp/gaubee-x/a.mp4");
        let platform = crate::platform::desktop::DesktopPlatform::new();
        assert_eq!(
            platform.publish_download(path, "a.mp4").unwrap(),
            path.display().to_string()
        );
    }
}
