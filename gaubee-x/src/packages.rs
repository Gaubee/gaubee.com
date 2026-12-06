//! 本地 nshpkg 包：扫描 `~/.gaubee-x/packages/*.nshpkg` 并用内置 root 公钥验签。
//!
//! 打开方式按平台分三条路：
//!
//! - 桌面：`--open-package` 子进程独立窗口（[`launch`]）。
//! - Android：把包交给 NSH 的 `NshTrust`/`NshView.runPackage`，在独立的
//!   `MiniAppActivity`（`nsh.json` 的 `android.application` 注入）里运行。验签、
//!   解包、rollback 保护都由 NSH 运行时完成；宿主只负责两件事：
//!   1. 用内置 root 公钥建 trust store，`openPackage` 验签（NSH 的
//!      `NshTrust.java`，任何线程）；
//!   2. 给 `NshView` 设一个**最小能力天花板**，再 `runPackage`（UI 线程）。
//!      见 [`android_ceiling`]：包声明了 `process`/`fs`/`host` 也不放行，
//!      网络默认全关。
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
/// 明确的拒绝原因，而不是「Activity 打开后黑屏报错」。两次验签都是
/// 同一套 root 公钥与同一份包字节，结论一致。
#[cfg(target_os = "android")]
pub fn launch(path: &Path) -> Result<(), String> {
    let package = verified(path)?;
    crate::platform::android::launch_package(
        path,
        &package.app.name,
        &package.app.id,
        &package.app.version,
        package.app.build,
        &root_public_key_base64(),
        &android_ceiling_json(),
    )
}

/// Android：内置 root 公钥的 base64（逗号分隔的多把 key 由调用方拼接）。
#[cfg(target_os = "android")]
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
/// （含 `network.hosts: ["*"]`、`webview: ["*"]`、clipboard、application、
/// homeDir、openUrl 全 scheme 等）。因此运行**未受信作者**的包之前必须显式
/// 设天花板，否则一个签名包可以读走 `~/.gaubee-x/auth.json` 或执行同用户
/// 命令。
///
/// 这里的策略是**保守常量**，不是与包声明的交集：包声明里本来就不该出现
/// `process`/`fs`/`host`，出现了也一律不放行。保留的只有「一个有界面的
/// 小应用合理需要」的那几项：
///
/// - `network.hosts: []`：默认不允许任何网络请求（当前的试点包只算本地公式，
///   不需要网络）；将来需要联网的包，应在这里加显式域名白名单，而不是放开。
/// - `statusBar: true`：允许包按自己的主题设置状态栏前景色。
/// - `openUrl.schemes: ["https", "mailto"]`：只允许打开网页与邮件，不允许
///   自定义 scheme（防 `intent://` 之类的跳转）。
///
/// 其余（`webview`、`clipboard`、`picker`、`share`、`speech`、
/// `notifications`、`audio`、`application`、`homeDir`、`windows`、
/// `process`、`fs`、`host`）全部不给。
pub fn android_ceiling() -> serde_json::Value {
    serde_json::json!({
        "network": { "hosts": [], "http": [] },
        "statusBar": true,
        "openUrl": { "schemes": ["https", "mailto"] },
    })
}

/// 天花板 JSON 的字符串形式（JNI 只收 String）。
pub fn android_ceiling_json() -> String {
    android_ceiling().to_string()
}

/// 把天花板与包声明做交集，返回实际授予的能力（用于展示与单测）。
///
/// 语义与 NSH 的 `Access::each` 一致：一项能力必须在**两者**里都允许。
/// `declared` 是包 `capabilities` 的 JSON（`None` 表示未声明，此时 NSH 视为
/// 全开，交集就等于天花板本身）。
pub fn granted_ceiling(declared: Option<&serde_json::Value>) -> serde_json::Value {
    let ceiling = android_ceiling();
    let Some(declared) = declared else {
        return ceiling;
    };
    // 逐项求交：只有天花板给了、包也声明了的布尔项才保留；网络取两者
    // hosts 的交集（天花板为空列表时结果必为空）。
    let mut granted = serde_json::Map::new();
    let ceiling_obj = ceiling.as_object().expect("天花板是对象");
    let declared_obj = declared.as_object();
    for (key, ceiling_value) in ceiling_obj {
        let declared_value = declared_obj.and_then(|obj| obj.get(key));
        match ceiling_value {
            serde_json::Value::Bool(true) => {
                let allowed = match declared_value {
                    None => false,
                    Some(serde_json::Value::Bool(declared)) => *declared,
                    Some(_) => false,
                };
                if allowed {
                    granted.insert(key.clone(), serde_json::Value::Bool(true));
                }
            }
            serde_json::Value::Object(_) => match (key.as_str(), declared_value) {
                ("network", Some(serde_json::Value::Object(declared_network))) => {
                    let ceiling_hosts = ceiling_value
                        .get("hosts")
                        .and_then(|hosts| hosts.as_array())
                        .cloned()
                        .unwrap_or_default();
                    let declared_hosts = declared_network
                        .get("hosts")
                        .and_then(|hosts| hosts.as_array())
                        .cloned()
                        .unwrap_or_default();
                    let mut hosts = Vec::new();
                    for host in ceiling_hosts {
                        if declared_hosts.contains(&host) {
                            hosts.push(host);
                        }
                    }
                    let mut network = serde_json::Map::new();
                    network.insert("hosts".into(), serde_json::Value::Array(hosts));
                    network.insert("http".into(), serde_json::Value::Array(Vec::new()));
                    granted.insert("network".into(), serde_json::Value::Object(network));
                }
                ("openUrl", Some(serde_json::Value::Object(declared_open))) => {
                    let ceiling_schemes = ceiling_value
                        .get("schemes")
                        .and_then(|schemes| schemes.as_array())
                        .cloned()
                        .unwrap_or_default();
                    let declared_schemes = declared_open
                        .get("schemes")
                        .and_then(|schemes| schemes.as_array())
                        .cloned()
                        .unwrap_or_default();
                    let mut schemes = Vec::new();
                    for scheme in ceiling_schemes {
                        if declared_schemes.contains(&scheme) {
                            schemes.push(scheme);
                        }
                    }
                    if !schemes.is_empty() {
                        granted.insert("openUrl".into(), serde_json::json!({ "schemes": schemes }));
                    }
                }
                _ => {}
            },
            _ => {}
        }
    }
    serde_json::Value::Object(granted)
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

    #[test]
    fn ceiling_without_declaration_stays_conservative() {
        // 未声明 capabilities 的包在 NSH 里是全开的，但天花板必须把它压回来。
        let granted = granted_ceiling(None);
        let text = granted.to_string();
        for forbidden in ["process", "fs", "host", "webview", "clipboard", "homeDir"] {
            assert!(
                granted.get(forbidden).is_none(),
                "授予里不应有 {forbidden}：{text}"
            );
        }
        let hosts = granted["network"]["hosts"].as_array().expect("hosts");
        assert!(hosts.is_empty(), "{text}");
        assert_eq!(granted["openUrl"]["schemes"][0], "https");
        assert_eq!(granted["statusBar"], true);
    }

    #[test]
    fn ceiling_refuses_overreaching_declaration() {
        // 一个恶意包：声明执行 shell、读 home、任意网络。交集后必须一项都不剩。
        let declared = serde_json::json!({
            "process": { "execute": ["/bin/sh"] },
            "fs": { "read": ["${homeDir}"] },
            "host": true,
            "network": { "hosts": ["*"] },
            "webview": { "hosts": ["*"] },
            "clipboard": true,
            "application": true,
            "homeDir": true,
            "openUrl": true,
            "windows": true,
        });
        let granted = granted_ceiling(Some(&declared));
        let text = granted.to_string();
        for forbidden in ["process", "fs", "host", "webview", "clipboard", "homeDir"] {
            assert!(
                granted.get(forbidden).is_none(),
                "授予里不应有 {forbidden}：{text}"
            );
        }
        // 网络：天花板空列表 ∩ 任意声明 = 空。
        assert!(
            granted["network"]["hosts"].as_array().unwrap().is_empty(),
            "{text}"
        );
        // openUrl: 声明是布尔 true（全 scheme），不等于天花板的具体 scheme 列表，
        // 交集为空（不授予），这是保守的正确结果。
        assert!(granted.get("openUrl").is_none(), "{text}");
    }

    #[test]
    fn ceiling_keeps_a_matching_declaration() {
        let declared = serde_json::json!({
            "network": { "hosts": [] },
            "statusBar": true,
            "openUrl": { "schemes": ["https"] },
        });
        let granted = granted_ceiling(Some(&declared));
        assert_eq!(granted["statusBar"], true);
        assert_eq!(granted["openUrl"]["schemes"][0], "https");
        assert!(granted["network"]["hosts"].as_array().unwrap().is_empty());
    }

    #[test]
    fn ceiling_json_is_parseable_by_nsh() {
        // NSH 用 `parse_capabilities`（lenient）读授予 JSON；这里至少保证
        // 它是合法 JSON 且包含我们声明的键。
        let json = android_ceiling_json();
        let parsed: serde_json::Value = serde_json::from_str(&json).expect("合法 JSON");
        assert!(parsed.get("network").is_some());
        assert!(parsed.get("statusBar").is_some());
        assert!(parsed.get("openUrl").is_some());
    }
}
