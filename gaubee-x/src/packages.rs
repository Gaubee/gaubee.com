//! 本地 nshpkg 包：扫描 `~/.gaubee-x/packages/*.nshpkg` 并用内置 root 公钥验签。
//!
//! 打开方式按平台分三条路：
//!
//! - 桌面：`--open-package` 子进程独立窗口（[`launch`]）。
//! - Android：把包交给 NSH 的 `NshTrust`/`NshView.runPackage`，在独立的
//!   `MiniAppActivity`（`nsh.json` 的 `android.application` 注入）里运行。验签与
//!   解包由 NSH 运行时完成；宿主只负责：
//!   1. 设置页点击时先做一次宿主侧验签，给出即时的拒绝原因（`launch`）；
//!   2. Activity 里用**编译期常量**的 root 公钥与**最小能力天花板**
//!      （`NshView.setGrantedCapabilities`）再验一次、再运行。天花板见
//!      [`ANDROID_CEILING_JSON`]：除 network（同样为空）外全部关闭，
//!      包声明了 `process`/`fs`/`host`/`fs` 也不放行。
//!   NSH 的 trust store 持久化每个 app 已接受的最高 build（防降级）；
//!   revocation 列表未接线（没有调用 `updateRevocations`）。
//! - Web：NSH 的 wasm 运行时没有包验证与 `runPackage`（`nsh-platform-web`
//!   不依赖 `nsh-package`，wasm 导出表里也没有 `nsh_package_*`），不能运行
//!   `.nshpkg`；[`scan`] 返回空，[`launch`] 给出准确原因。替代方案见
//!   `README.md` 的「本地包」一节。

use std::path::{Path, PathBuf};

#[cfg(not(target_arch = "wasm32"))]
use nsh_package::{PublicKey, TrustStore};

/// 一个本地包的摘要。
#[derive(Clone, Debug, PartialEq)]
pub struct LocalPackage {
    pub path: PathBuf,
    pub id: String,
    pub name: String,
    pub version: String,
    pub build: u64,
    pub valid: bool,
    pub error: Option<String>,
}

/// `~/.gaubee-x/packages`；没有 HOME 时退回当前目录。
pub fn packages_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".gaubee-x")
        .join("packages")
}

#[cfg(not(target_arch = "wasm32"))]
/// 内置的 root 公钥（`assets/nshpkg/root.pub`，公开信息）。
fn root_key() -> Option<PublicKey> {
    let raw = include_str!("../assets/nshpkg/root.pub");
    PublicKey::from_base64(raw).ok()
}

#[cfg(not(target_arch = "wasm32"))]
fn verified(path: &Path) -> Result<nsh_package::VerifiedPackage, String> {
    let mut store = TrustStore::new();
    let root = root_key().ok_or("内置 root 公钥无法解析")?;
    store.add_root(root);
    let bytes = std::fs::read(path).map_err(|error| format!("读取失败：{error}"))?;
    store
        .verify(&bytes, nsh_engine::BYTECODE_VERSION)
        .map_err(|error| error.to_string())
}

/// 验签并构造可运行的 bundle（子进程 `--open-package` 用）。
#[cfg(any(target_os = "macos", target_os = "linux", target_os = "windows"))]
pub fn load_bundle(path: &Path) -> Result<(nsh_engine::Bundle, String, String), String> {
    let package = verified(path)?;
    let bundle = nsh_engine::Bundle::from_package(&package)?;
    Ok((bundle, package.app.name.clone(), package.app.id.clone()))
}

/// 用当前二进制新开一个进程，在独立窗口里运行包。
#[cfg(any(target_os = "macos", target_os = "linux", target_os = "windows"))]
pub fn launch(path: &Path) -> Result<(), String> {
    verified(path)?;
    let exe = std::env::current_exe().map_err(|error| format!("找不到可执行文件：{error}"))?;
    std::process::Command::new(exe)
        .arg("--open-package")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("启动包窗口失败：{error}"))
}

/// Android：验签后交给 `MiniAppActivity` 在应用内独立页面运行。
///
/// 真正的验签与解包在 Activity 里由 NSH 的 `NshTrust.openPackage` 完成
/// （`NshTrust.java`）；这里先做一次宿主侧验签，好处是设置页能即时给出
/// 明确的拒绝原因，而不是「Activity 打开后黑屏报错」。Activity 会再验一次
/// （同一套 root 公钥、同一份包字节），加上启动扫描，一共三次；结论一致，
/// 多出的那一次也挡不住「扫描后被换包」这类 TOCTOU，所以点击时重验是必要的。
#[cfg(target_os = "android")]
pub fn launch(path: &Path) -> Result<(), String> {
    verified(path)?;
    crate::platform::android::launch_package(path)
}

/// Android：内置 root 公钥的 base64。`MiniAppActivity` 里有同一个常量，
/// 单测 `android_activity_constants_match_host` 保证两者一致。
pub fn root_public_key_base64() -> String {
    include_str!("../assets/nshpkg/root.pub").trim().to_string()
}

#[cfg(not(any(
    target_os = "macos",
    target_os = "linux",
    target_os = "windows",
    target_os = "android"
)))]
pub fn launch(_path: &Path) -> Result<(), String> {
    Err("当前平台暂不支持打开本地包".into())
}

/// 扫描目录里的 `.nshpkg`。
#[cfg(not(target_arch = "wasm32"))]
pub fn scan_dir(dir: &Path) -> Vec<LocalPackage> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut packages: Vec<LocalPackage> = entries
        .filter_map(|entry| entry.ok())
        .filter(|entry| {
            entry
                .path()
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("nshpkg"))
        })
        .map(|entry| read_package(&entry.path()))
        .collect();
    packages.sort_by(|a, b| a.id.cmp(&b.id).then(b.build.cmp(&a.build)));
    packages
}

/// 扫描默认目录（桌面语义：`~/.gaubee-x/packages`）。Web 预览版恒为空。
///
/// 应用内请用 [`scan_in`] 配合 `Platform::packages_dir()`，Android 的包在
/// 应用私有 `files/packages/`。
pub fn scan() -> Vec<LocalPackage> {
    scan_in(&packages_dir())
}

/// 扫描 `dir` 里的 `.nshpkg`；Web 上恒为空（没有包验证路径）。
pub fn scan_in(dir: &Path) -> Vec<LocalPackage> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        scan_dir(dir)
    }
    #[cfg(target_arch = "wasm32")]
    {
        let _ = dir;
        Vec::new()
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn read_package(path: &Path) -> LocalPackage {
    match verified(path) {
        Ok(package) => LocalPackage {
            path: path.to_path_buf(),
            id: package.app.id.clone(),
            name: package.app.name.clone(),
            version: package.app.version.clone(),
            build: package.app.build,
            valid: true,
            error: None,
        },
        Err(error) => invalid(path, &error),
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn invalid(path: &Path, error: &str) -> LocalPackage {
    LocalPackage {
        path: path.to_path_buf(),
        id: path
            .file_stem()
            .and_then(|stem| stem.to_str())
            .unwrap_or("unknown")
            .to_string(),
        name: "未通过验签".into(),
        version: String::new(),
        build: 0,
        valid: false,
        error: Some(error.to_string()),
    }
}

/// 宿主给第三方包的能力天花板（Android `NshView.setGrantedCapabilities`）。
///
/// NSH 的规则是「包声明 ∩ 宿主授予」，没有天花板时包声明什么就有什么；
/// 而包未声明 `capabilities` 时 NSH 默认按 `Capabilities::all()` 放行
/// （含 `network.hosts: ["*"]`、`webview: ["*"]`、clipboard、picker、share、
/// speech、notifications、audio、application、homeDir、openUrl 全 scheme、
/// windows 等）。因此运行**未受信作者**的包之前必须显式设天花板，否则一个
/// 签名包可以读走 `~/.gaubee-x/auth.json` 或执行同用户命令。
///
/// `Capabilities::all()` 本身不含 `process`/`fs`/`host`/`sockets`（这些永远
/// 需要显式声明），所以能越权的是**显式声明** `fs`/`process` 的包——天花板
/// 同样要挡住它们。
///
/// 这里的策略是最保守的常量：**除 network 外全部关闭**，network 的
/// `hosts`/`http` 也为空。当前试点包只算本地公式，不需要网络、文件、进程、
/// host 函数、webview、剪贴板、picker、share、speech、通知、音频、
/// application、homeDir、windows 或打开外部 URL。将来需要联网的包，应在
/// 这里加显式域名白名单，而不是放开 `*`。
pub const ANDROID_CEILING_JSON: &str = r#"{"network":{"hosts":[],"http":[],"sockets":[]}}"#;

/// 天花板 JSON 的字符串形式（JNI 与单测用）。
pub fn android_ceiling_json() -> String {
    ANDROID_CEILING_JSON.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_fixture_verifies() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/com.gaubee.x.llm-mem-fit-1.nshpkg");
        let package = read_package(&path);
        assert!(package.valid, "{:?}", package.error);
        assert_eq!(package.id, "com.gaubee.x.llm-mem-fit");
        assert_eq!(package.version, "0.1.0");
        assert_eq!(package.build, 1);
    }

    #[test]
    fn missing_directory_is_empty() {
        assert!(scan_dir(Path::new("/definitely/not/a/dir")).is_empty());
    }

    /// 生产天花板 JSON 用 NSH 自己的解析函数（Android `Native.setGranted` 也用它），
    /// 逐项断言**什么都不能做**。包未声明 capabilities 时 NSH 视为全开，
    /// 所以只看天花板本身就决定了上限。
    #[test]
    fn android_ceiling_grants_nothing() {
        let ceiling = nsh_engine::parse_capabilities(ANDROID_CEILING_JSON)
            .expect("内置天花板必须能被 NSH 解析");
        // 用一个什么都不声明的包（`Capabilities::default()`，即全拒）当对照，
        // 再把天花板作为授予，确认 NSH 的实际判定全部拒绝。
        let access = nsh_engine::Access {
            declared: nsh_engine::Capabilities::all(),
            granted: Some(ceiling),
        };
        assert!(!access.is_unrestricted());

        // process：命令、退出、额外环境变量。
        assert!(!access.allows_process("/bin/sh"));
        assert!(!access.allows_exit());
        assert!(!access.allows_env("HOME"));
        assert!(!access.allows_env("PATH"));

        // fs：读写任意路径都拒绝（含 home 与数据目录）。
        let data_dir = Path::new("/data/app/files");
        assert!(
            access
                .authorize_file(Path::new("/etc/passwd"), data_dir, false)
                .is_err()
        );
        assert!(
            access
                .authorize_file(Path::new("/tmp/x"), data_dir, true)
                .is_err()
        );
        assert!(
            access
                .authorize_file(Path::new("/home/user/auth.json"), data_dir, false)
                .is_err()
        );

        // network：HTTP、WebSocket、裸 socket 全拒绝。
        assert!(!access.allows_http("GET", "https://example.com/"));
        assert!(!access.allows_http("POST", "https://api.github.com/user"));
        assert!(!access.allows_websocket("wss://example.com/ws"));
        assert!(!access.allows_socket("example.com", 443));
        assert!(!access.allows_media("https://example.com/a.png"));

        // webview：不给、不输入、不采集、不 runtime origin。
        assert!(!access.allows_webviews());
        assert!(!access.allows_webview("https://example.com"));
        assert!(!access.allows_web_input());
        assert!(!access.allows_web_media(nsh_core::access::WebMedia::Microphone));
        assert!(!access.allows_web_media(nsh_core::access::WebMedia::Camera));
        assert!(!access.allows_runtime_origin());

        // 其余布尔能力：全部关闭。
        assert!(!access.allows_status_bar());
        assert!(!access.allows_share());
        assert!(!access.allows_clipboard());
        assert!(!access.allows_picker());
        assert!(!access.allows_speech());
        assert!(!access.allows_notifications());
        assert!(!access.allows_audio());
        assert!(!access.allows_application());
        assert!(!access.allows_home_dir());

        // host 函数：任何名字（含 "*"）都不给。
        assert!(!access.allows_host("*"));
        assert!(!access.allows_host("anything"));

        // openUrl：https / mailto / 自定义 scheme 全拒绝。
        assert!(!access.allows_open_url("https://example.com"));
        assert!(!access.allows_open_url("mailto:someone@example.com"));
        assert!(!access.allows_open_url("intent://scan/#Intent;scheme=zxing;end"));

        // windows：不能开自己的窗口（连普通窗口都不行）。
        assert!(
            access
                .check_window(
                    nsh_core::desktop::WindowKind::Normal,
                    &nsh_core::desktop::WindowAttributes::default(),
                    0
                )
                .is_err()
        );
    }

    /// 一个恶意包显式声明 shell、home、任意网络等，经 NSH 的「声明 ∩ 授予」
    /// 后仍然一项都不能用。这条测试走 `Access` 的真实判定路径，不用自造交集。
    #[test]
    fn malicious_declaration_grants_nothing() {
        let declared = nsh_engine::parse_capabilities(
            r#"{
                "process": { "execute": ["/bin/sh", "/bin/bash"], "exit": true, "env": ["HOME"] },
                "fs": { "read": ["${homeDir}", "/"], "write": ["${homeDir}"] },
                "network": {
                    "hosts": ["*"],
                    "http": [{ "host": "*", "methods": ["GET", "POST"] }],
                    "sockets": ["example.com:443"]
                },
                "webview": { "hosts": ["*"], "input": true, "media": ["microphone", "camera"] },
                "statusBar": true,
                "clipboard": true,
                "picker": true,
                "share": true,
                "speech": true,
                "notifications": true,
                "audio": true,
                "application": true,
                "homeDir": true,
                "host": ["*"],
                "openUrl": true,
                "windows": { "overlay": true }
            }"#,
        )
        .expect("恶意声明本身是合法 JSON");
        let ceiling = nsh_engine::parse_capabilities(ANDROID_CEILING_JSON).expect("天花板");
        let access = nsh_engine::Access {
            declared,
            granted: Some(ceiling),
        };
        assert!(!access.is_unrestricted());
        assert!(!access.allows_process("/bin/sh"));
        assert!(!access.allows_exit());
        assert!(!access.allows_env("HOME"));
        let data_dir = Path::new("/data/app/files");
        assert!(
            access
                .authorize_file(Path::new("/etc/passwd"), data_dir, false)
                .is_err()
        );
        assert!(
            access
                .authorize_file(Path::new("/tmp/x"), data_dir, true)
                .is_err()
        );
        assert!(
            access
                .authorize_file(Path::new("/home/user/auth.json"), data_dir, false)
                .is_err()
        );
        assert!(!access.allows_http("GET", "https://example.com/"));
        assert!(!access.allows_websocket("wss://example.com/ws"));
        assert!(!access.allows_socket("example.com", 443));
        assert!(!access.allows_media("https://example.com/a.png"));
        assert!(!access.allows_webviews());
        assert!(!access.allows_webview("https://example.com"));
        assert!(!access.allows_web_input());
        assert!(!access.allows_web_media(nsh_core::access::WebMedia::Microphone));
        assert!(!access.allows_runtime_origin());
        assert!(!access.allows_status_bar());
        assert!(!access.allows_share());
        assert!(!access.allows_clipboard());
        assert!(!access.allows_picker());
        assert!(!access.allows_speech());
        assert!(!access.allows_notifications());
        assert!(!access.allows_audio());
        assert!(!access.allows_application());
        assert!(!access.allows_home_dir());
        assert!(!access.allows_host("*"));
        assert!(!access.allows_open_url("https://example.com"));
        assert!(!access.allows_open_url("mailto:someone@example.com"));
        assert!(
            access
                .check_window(
                    nsh_core::desktop::WindowKind::Normal,
                    &nsh_core::desktop::WindowAttributes::default(),
                    0
                )
                .is_err()
        );
    }

    /// Java 层的常量必须与 Rust 的 root 公钥和天花板完全一致：Activity 不从
    /// Intent 读这两个值，这份一致性由本测试锁住。
    #[test]
    fn android_activity_constants_match_host() {
        let java = include_str!("../android/java/com/gaubee/x/gaubee/MiniAppActivity.java");
        let root = root_public_key_base64();
        let escaped_json = ANDROID_CEILING_JSON.replace('"', "\\\"");
        assert!(
            java.contains(&format!("ROOT_PUBLIC_KEY = \"{root}\"")),
            "MiniAppActivity 的 ROOT_PUBLIC_KEY 与 assets/nshpkg/root.pub 不一致"
        );
        assert!(
            java.contains(&format!("CEILING_JSON = \"{escaped_json}\"")),
            "MiniAppActivity 的 CEILING_JSON 与 ANDROID_CEILING_JSON 不一致"
        );
    }

    /// Activity 只接受应用私有包目录内的文件；这里锁住目录名与本模块一致。
    #[test]
    fn android_package_dir_name_matches_activity() {
        let java = include_str!("../android/java/com/gaubee/x/gaubee/MiniAppActivity.java");
        assert!(
            java.contains("getFilesDir(), \"packages\""),
            "MiniAppActivity 的包目录校验与 packages_dir() 不一致"
        );
        assert!(packages_dir().ends_with(".gaubee-x/packages"));
    }
}
