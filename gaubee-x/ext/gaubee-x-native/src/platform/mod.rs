//! 平台适配层。
//!
//! gaubee-x 的业务代码只依赖这里的 trait，不直接碰 reqwest / 文件系统 / 系统 API。
//! 桌面端用 [`desktop::DesktopPlatform`]；Android 与 Web 以后各加一个实现即可，
//! 业务层（解析、下载、登录、设备联动）不用改。

#[cfg(target_os = "android")]
pub mod android;
#[cfg(not(target_arch = "wasm32"))]
pub mod desktop;
pub mod web;

pub mod fetch;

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

/// `.part` 断点续传的落盘计划（纯逻辑，便于单测）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ResumePlan {
    /// 本次响应从 `.part` 的哪个字节开始追加（0 表示从零写）。
    pub append_from: u64,
    /// 服务器声明的整包长度；`None` 表示未知。
    pub total: Option<u64>,
    /// 先清空 `.part` 再写（服务器返回了整包，或偏移对不上）。
    pub truncate: bool,
    /// `.part` 已等于整包：不用再读响应体，直接改名成最终文件。
    pub complete: bool,
}

/// 解析 `Content-Range`：`bytes 100-199/2000` → (Some(100), Some(2000))，
/// 416 的 `bytes */2000` → (None, Some(2000))，总长 `*` 时为 `None`。
pub fn parse_content_range(value: &str) -> Option<(Option<u64>, Option<u64>)> {
    let rest = value.trim().strip_prefix("bytes ")?;
    let (range, total) = rest.split_once('/')?;
    let total = if total.trim() == "*" {
        None
    } else {
        Some(total.trim().parse::<u64>().ok()?)
    };
    if range.trim() == "*" {
        return Some((None, total));
    }
    let (start, _end) = range.split_once('-')?;
    let start = start.trim().parse::<u64>().ok()?;
    Some((Some(start), total))
}

/// 依据 HTTP 状态、`Content-Range`、`Content-Length` 与 `.part` 现有字节数，
/// 决定续传方式：
///
/// - `206 Partial Content`：按服务器给的起点追加；起点和本地不一致就整包重下。
/// - `200 OK`：服务器忽略了 `Range`，清空 `.part` 整包重下。
/// - `416 Range Not Satisfiable`：`.part` 恰好等于整包时算完成，否则报错重来。
/// - 其它状态：失败（`.part` 保留，下次/换路可继续）。
pub fn plan_resume(
    status: u16,
    content_range: Option<&str>,
    content_length: Option<u64>,
    have: u64,
) -> Result<ResumePlan> {
    match status {
        206 => {
            let Some((Some(start), total)) = content_range.and_then(parse_content_range) else {
                return Err("断点续传失败：206 响应缺少可解析的 Content-Range".into());
            };
            if start != have {
                // 换路后服务器给的不是我们请求的偏移：放弃旧数据，整包重下。
                return Ok(ResumePlan {
                    append_from: 0,
                    total,
                    truncate: true,
                    complete: false,
                });
            }
            Ok(ResumePlan {
                append_from: have,
                total,
                truncate: false,
                complete: false,
            })
        }
        200 => Ok(ResumePlan {
            append_from: 0,
            total: content_length,
            truncate: true,
            complete: false,
        }),
        416 => {
            let total = content_range
                .and_then(parse_content_range)
                .and_then(|(_, total)| total);
            if total == Some(have) && have > 0 {
                Ok(ResumePlan {
                    append_from: have,
                    total,
                    truncate: false,
                    complete: true,
                })
            } else {
                Err(format!(
                    "断点续传失败：服务器拒绝该区间（已下载 {have} 字节，整包 {total:?}）"
                ))
            }
        }
        other => Err(format!("下载失败（HTTP {other}）")),
    }
}

/// HTTP 能力。所有平台的 JSON 请求都走 NSH 引擎的 `fetch`（与 TSX `fetch`
/// 同一条网络栈，nsh test 的 network 桩也能拦截）；只有下载由平台层用
/// reqwest 的流式通道完成。`element::fetch` 的 future 不是 `Send`，因此 trait
/// 统一用 `?Send`，调用点在引擎任务里 await。
#[async_trait(?Send)]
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
    /// 通用 JSON 请求：返回（HTTP 状态码, 解析后的 JSON 或文本/Null）。
    /// 网络错误走 Err；非 2xx 也返回状态码，由调用方判断语义。
    async fn request_json(
        &self,
        method: &str,
        url: &str,
        bearer: Option<&str>,
        body: Option<serde_json::Value>,
    ) -> Result<(u16, serde_json::Value)>;
    async fn download(&self, url: &str, dest: &Path, progress: Progress) -> Result<u64>;
    /// 同一文件的续传下载：默认实现忽略 `.part`（Web 等不支持续传的平台）。
    ///
    /// `dest.part` 存在时请求 `Range: bytes=<len>-`，206 追加、200 重下、
    /// 416 视为已完成；其它错误保留 `.part`，让调用方换下一路候选继续。
    async fn download_resume(&self, url: &str, dest: &Path, progress: Progress) -> Result<u64> {
        self.download(url, dest, progress).await
    }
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
    /// 读取本地保存的会话凭据（旧 `{token}` 自动映射为 Credentials）。
    fn load_credentials(&self) -> Option<crate::engine::auth::Credentials> {
        self.load_token().map(|token| crate::engine::auth::Credentials {
            token: Some(token),
            ..Default::default()
        })
    }
    /// 保存完整会话凭据；`None` 清除本地登录态。
    fn save_credentials(&self, creds: Option<&crate::engine::auth::Credentials>) -> Result<()> {
        match creds.and_then(|c| c.github_token()) {
            Some(token) => self.save_token(Some(token)),
            None => self.save_token(None),
        }
    }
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

    /// 应用更新包的落盘目录：默认 `<download_dir>/updates`，Android 覆盖为
    /// 应用私有 `files/updates`（FilesProvider 只服务应用私有目录）。
    fn update_dir(&self) -> PathBuf {
        self.download_dir().join("updates")
    }

    /// 是否已允许「安装未知应用」。桌面/Web 默认 false（不支持应用内安装）。
    fn can_install_apps(&self) -> Result<bool> {
        Ok(false)
    }

    /// 打开系统的「安装未知应用」授权页；Android 之后。
    fn open_install_settings(&self) -> Result<()> {
        Err("当前平台不支持应用内安装".into())
    }

    /// 用系统安装器打开已下载的 APK。Android 之后。
    fn install_apk(&self, _path: &Path) -> Result<()> {
        Err("当前平台不支持应用内安装".into())
    }

    /// 系统栏（状态栏 + 导航栏）前景色跟随应用主题。
    /// `dark_theme=true` 用亮色图标，`false` 用深色图标；桌面/Web 无操作。
    fn set_system_bar_theme(&self, _dark_theme: bool) -> Result<()> {
        Ok(())
    }

    /// 系统当前是否处于深色模式（「跟随系统」时决定系统栏图标颜色）。
    fn system_dark_theme(&self) -> bool {
        false
    }

    /// 本地包目录（`scan()` 扫这里）：默认 `~/.gaubee-x/packages`，Android
    /// 覆盖为应用私有目录（移动端没有 `$HOME` 语义的共享目录，包由宿主的
    /// 安装流程落进应用私有 `files/packages`）。
    fn packages_dir(&self) -> PathBuf {
        #[cfg(target_os = "android")]
        {
            crate::platform::android::packages_dir().unwrap_or_else(|_| crate::packages::packages_dir())
        }
        #[cfg(not(target_os = "android"))]
        {
            crate::packages::packages_dir()
        }
    }

    /// 打开一个本地包（平台各自实现；见 `crate::packages`）。
    fn open_package(&self, path: &Path) -> Result<()> {
        crate::packages::launch(path)
    }
}

/// 按平台构造默认适配器。Web 构建与 nsh test 的 `platform: "web"` 走 WebPlatform
/// （localStorage 语义 + NSH fetch），其余桌面/移动宿主走 DesktopPlatform。
pub fn default_platform() -> Arc<dyn Platform> {
    #[cfg(target_arch = "wasm32")]
    {
        return Arc::new(web::WebPlatform::new());
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let name = nsh_core::element::platform_name();
        if name == "web" {
            Arc::new(web::WebPlatform::new())
        } else {
            Arc::new(desktop::DesktopPlatform::new())
        }
    }
}

/// 当前是否 Web 宿主（浏览器或 nsh test `platform: "web"`）。
pub fn is_web_host() -> bool {
    #[cfg(target_arch = "wasm32")]
    {
        true
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        nsh_core::element::platform_name() == "web"
    }
}

/// 当前是否 Android 宿主。
pub fn is_android_host() -> bool {
    #[cfg(target_os = "android")]
    {
        true
    }
    #[cfg(not(target_os = "android"))]
    {
        // headless/开发测试可能声明 platform: "android"，但宿主二进制不是 Android。
        false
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

    #[test]
    fn content_range_parses_common_forms() {
        assert_eq!(
            parse_content_range("bytes 100-199/2000"),
            Some((Some(100), Some(2000)))
        );
        assert_eq!(parse_content_range("bytes 0-999/*"), Some((Some(0), None)));
        assert_eq!(
            parse_content_range("bytes */2000"),
            Some((None, Some(2000)))
        );
        assert_eq!(parse_content_range("bytes */"), None);
        assert_eq!(parse_content_range("chars 0-1/2"), None);
        assert_eq!(parse_content_range(""), None);
    }

    #[test]
    fn resume_plan_appends_on_206() {
        let plan = plan_resume(206, Some("bytes 100-199/2000"), Some(100), 100).unwrap();
        assert_eq!(
            plan,
            ResumePlan {
                append_from: 100,
                total: Some(2000),
                truncate: false,
                complete: false,
            }
        );
    }

    #[test]
    fn resume_plan_restarts_when_206_starts_elsewhere() {
        // 换路后服务器给了不同偏移：旧数据不可信，整包重下。
        let plan = plan_resume(206, Some("bytes 0-1999/2000"), Some(2000), 100).unwrap();
        assert!(plan.truncate);
        assert_eq!(plan.append_from, 0);
        assert_eq!(plan.total, Some(2000));
    }

    #[test]
    fn resume_plan_restarts_on_200() {
        let plan = plan_resume(200, None, Some(2000), 100).unwrap();
        assert!(plan.truncate);
        assert_eq!(plan.append_from, 0);
        assert_eq!(plan.total, Some(2000));
    }

    #[test]
    fn resume_plan_completes_on_416_when_part_matches() {
        let plan = plan_resume(416, Some("bytes */2000"), None, 2000).unwrap();
        assert!(plan.complete);
        assert_eq!(plan.total, Some(2000));
        // `.part` 为空或长度对不上时是真失败。
        assert!(plan_resume(416, Some("bytes */2000"), None, 0).is_err());
        assert!(plan_resume(416, Some("bytes */2000"), None, 1999).is_err());
    }

    #[test]
    fn resume_plan_reports_http_failures() {
        assert!(plan_resume(404, None, None, 0).is_err());
        assert!(plan_resume(500, None, None, 10).is_err());
        // 206 却没有 Content-Range：无法判断偏移，报错而不是猜测。
        assert!(plan_resume(206, None, Some(10), 10).is_err());
    }
}
