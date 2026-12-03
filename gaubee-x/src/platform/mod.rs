//! 平台适配层。
//!
//! gaubee-x 的业务代码只依赖这里的 trait，不直接碰 reqwest / 文件系统 / 系统 API。
//! 桌面端用 [`desktop::DesktopPlatform`]；Android 与 Web 以后各加一个实现即可，
//! 业务层（解析、下载、登录、设备联动）不用改。

pub mod desktop;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;

pub type Result<T> = std::result::Result<T, String>;

/// 下载进度：(已写入字节, 总字节)。总字节未知时为 `None`。
pub type Progress = Arc<dyn Fn(u64, Option<u64>) + Send + Sync>;

/// HTTP 能力。桌面端走 reqwest，Android/Web 以后可换成系统网络栈。
#[async_trait]
pub trait HttpClient: Send + Sync {
    async fn get_json(&self, url: &str) -> Result<serde_json::Value>;
    async fn post_form_json(
        &self,
        url: &str,
        form: &[(&str, &str)],
    ) -> Result<serde_json::Value>;
    async fn get_json_bearer(&self, url: &str, token: &str) -> Result<serde_json::Value>;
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
}

/// 按平台构造默认适配器。Android/Web 的真实实现接上之前，先回退到桌面实现。
pub fn default_platform() -> Arc<dyn Platform> {
    Arc::new(desktop::DesktopPlatform::new())
}
