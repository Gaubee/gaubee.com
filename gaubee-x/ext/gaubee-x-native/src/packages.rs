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
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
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
    home_dir().join(".gaubee-x").join("packages")
}

/// 当前宿主 home 目录（用于 auth.json 等）。
pub fn home_dir() -> PathBuf {
    #[cfg(target_os = "android")]
    if let Ok(dir) = crate::platform::android::files_dir() {
        return dir;
    }
    crate::env_store::get("HOME")
        .or_else(|| crate::env_store::get("USERPROFILE"))
        .map(PathBuf::from)
        .filter(|path| path.is_dir())
        .unwrap_or_else(|| PathBuf::from("."))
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

/// 桌面端：TSX 宿主没有等价的 `--open-package` 启动入口，这里只做验签，
/// 通过后明确提示暂不支持直接运行（不伪造成功，也不保留不可用的子进程分支）。
#[cfg(any(target_os = "macos", target_os = "linux", target_os = "windows"))]
pub fn launch(path: &Path) -> Result<(), String> {
    verified(path)?;
    Err("桌面端暂不支持直接运行本地 nshpkg（签名已验证）；可在 Android 应用内运行".into())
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

/// 导入结果：成功时的包摘要（`path` 是复制后的最终路径）。
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct ImportedPackage {
    pub package: LocalPackage,
    /// 目标文件名因冲突被改过（`true` 时 UI 应提示）。
    pub renamed: bool,
}

/// Web 上没有任何包验签路径，导入入口不显示；这里保留同签名以便 UI 代码
/// 在 wasm 目标下也能编译，调用即拒绝。
#[cfg(target_arch = "wasm32")]
pub fn import(_path: &Path, _packages_dir: &Path) -> Result<ImportedPackage, String> {
    Err("Web 暂不支持导入本地 nshpkg：签名包目前没有 Web 验签路径".into())
}

/// 从 picker 给的路径导入一个 `.nshpkg` 到 `packages_dir`。
///
/// 纯逻辑，不依赖 UI/平台：iOS/Android 的系统 picker 会把选中的文件复制进
/// 应用 cache，这里的输入是那份可读副本。步骤：
/// 1. 扩展名白名单：只接受 `.nshpkg`（不区分大小写）；
/// 2. 先宿主验签：未通过签名的文件不落盘（避免让设置页出现一个「验签失败」
///    的本地包，也避免占空间）；
/// 3. 复制到 `packages_dir`（目录不存在则创建）；文件名以**验签后的 app id**
///    与 build 为准（`<id>-<build>.nshpkg`），不使用 picker 给的原始文件名，
///    避免路径穿越/奇怪字符；
/// 4. 目标已存在：内容逐字节相同则复用（`renamed: false`，不重复写）；内容
///    不同则加安全后缀 `-<n>`，绝不覆盖已有包；
/// 5. 写入采用 `<name>.part` 再 rename，失败时清掉临时文件。
#[cfg(not(target_arch = "wasm32"))]
pub fn import(path: &Path, packages_dir: &Path) -> Result<ImportedPackage, String> {
    let extension = path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase());
    if extension.as_deref() != Some("nshpkg") {
        return Err("只支持 .nshpkg 包（签名包才能运行）".into());
    }
    // 验签决定 app id 与 build，也保证坏包不会落盘。
    let verified = verified(path)?;
    let file_name = format!(
        "{}-{}.nshpkg",
        safe_file_stem(&verified.app.id),
        verified.app.build
    );
    std::fs::create_dir_all(packages_dir).map_err(|error| format!("创建包目录失败：{error}"))?;
    let bytes = std::fs::read(path).map_err(|error| format!("读取失败：{error}"))?;
    let (dest, renamed) = unique_destination(packages_dir, &file_name, &bytes)?;
    if dest.exists() {
        // 已存在完全相同的内容：直接复用，不重写。
        let package = read_package(&dest);
        return Ok(ImportedPackage { package, renamed });
    }
    let part = dest.with_extension("nshpkg.part");
    std::fs::write(&part, &bytes).map_err(|error| format!("写入失败：{error}"))?;
    if let Err(error) = std::fs::rename(&part, &dest) {
        let _ = std::fs::remove_file(&part);
        return Err(format!("保存失败：{error}"));
    }
    let package = read_package(&dest);
    Ok(ImportedPackage { package, renamed })
}

/// 目标路径：同名且内容相同→复用；同名但内容不同→加 `-<n>` 后缀；
/// 返回是否改名。
#[cfg(not(target_arch = "wasm32"))]
fn unique_destination(
    dir: &Path,
    file_name: &str,
    bytes: &[u8],
) -> Result<(PathBuf, bool), String> {
    let stem = file_name
        .strip_suffix(".nshpkg")
        .ok_or("内部错误：导入文件名缺少 .nshpkg 后缀")?;
    for index in 0..1000 {
        let candidate = if index == 0 {
            file_name.to_string()
        } else {
            format!("{stem}-{index}.nshpkg")
        };
        let dest = dir.join(candidate);
        match std::fs::read(&dest) {
            // 完全相同：复用，不覆盖也不改名。
            Ok(existing) if existing == bytes => return Ok((dest, index != 0)),
            Ok(_) => continue,
            Err(_) => return Ok((dest, index != 0)),
        }
    }
    Err("同名包过多，放弃导入".into())
}

/// 文件名安全化：只保留字母数字与 `-_.`，其余替换成 `-`；不以 `.` 开头，
/// 截断到 64 字符，空则用 `package`。
#[cfg(not(target_arch = "wasm32"))]
fn safe_file_stem(input: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for c in input.chars() {
        let keep = c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.');
        if keep {
            out.push(c);
            last_dash = false;
        } else if !last_dash {
            out.push('-');
            last_dash = true;
        }
        if out.chars().count() >= 64 {
            break;
        }
    }
    let trimmed = out.trim_matches(|c| c == '-' || c == '.').to_string();
    if trimmed.is_empty() {
        "package".into()
    } else {
        trimmed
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
        let java = include_str!("../../../android/java/com/gaubee/x/gaubee/MiniAppActivity.java");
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

    /// Activity 只接受应用私有包目录内的文件；锁住 Activity 里的目录常量与
    /// Android bridge（`platform/android.rs` 的 `packages_dir()`）一致。
    /// 桌面的 `~/.gaubee-x/packages` 不参与这条断言（Android 不走它）。
    #[test]
    fn android_package_dir_name_matches_activity() {
        let java = include_str!("../../../android/java/com/gaubee/x/gaubee/MiniAppActivity.java");
        assert!(
            java.contains("getFilesDir(), \"packages\""),
            "MiniAppActivity 的包目录校验不是 files/packages"
        );
        let bridge = include_str!("platform/android.rs");
        assert!(
            bridge.contains("files_dir()?.join(\"packages\")"),
            "platform/android.rs 的 packages_dir 不是 files/packages"
        );
    }

    /// 反漂移：`android/libraries/miniapp-activity.jar` 里的类必须真的编译进了
    /// 当前 Java 源码的常量（root 公钥、天花板 JSON、签名中的方法名）。
    /// jar 由 `cf0`（不压缩）生成，存储条目可直接按字节读取，不需要解压。
    #[test]
    fn bundled_jar_contains_the_activity_compiled_from_current_source() {
        let jar = std::fs::read(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../android/libraries/miniapp-activity.jar"),
        )
        .expect("读取 miniapp-activity.jar 失败：请跑 scripts/build-miniapp-activity.sh");
        let class = stored_zip_entry(&jar, "com/gaubee/x/gaubee/MiniAppActivity.class")
            .expect("jar 里没有 MiniAppActivity.class");
        let expected_root = root_public_key_base64();
        // 类文件常量池按 UTF8 原样保存字符串。
        assert!(
            contains_bytes(class, expected_root.as_bytes()),
            "jar 里的 MiniAppActivity 不含当前 root 公钥；改过 Java 后要重建 jar"
        );
        assert!(
            contains_bytes(class, ANDROID_CEILING_JSON.as_bytes()),
            "jar 里的 MiniAppActivity 不含当前天花板 JSON；改过 Java 后要重建 jar"
        );
        for method in [
            b"setGrantedCapabilities".as_slice(),
            b"openPackage",
            b"runPackage",
            b"handleBack",
            b"getCanonicalFile",
        ] {
            assert!(
                contains_bytes(class, method),
                "jar 里的 MiniAppActivity 缺少 {method:?}：看起来是用旧源码编译的"
            );
        }
        // 从 Java 源里取出两个常量字面量，断言它们也在 class 里：只改 Java、
        // 不重建 jar 时，这条会失败（比只对比 Rust 常量更贴近真实漂移）。
        let java = include_str!("../../../android/java/com/gaubee/x/gaubee/MiniAppActivity.java");
        let java_root = java_string_literal(java, "ROOT_PUBLIC_KEY")
            .expect("Java 源里没有 ROOT_PUBLIC_KEY 字面量");
        let java_ceiling =
            java_string_literal(java, "CEILING_JSON").expect("Java 源里没有 CEILING_JSON 字面量");
        for (name, literal) in [
            ("ROOT_PUBLIC_KEY", java_root.as_str()),
            ("CEILING_JSON", java_ceiling.as_str()),
        ] {
            assert!(
                contains_bytes(class, literal.as_bytes()),
                "jar 里的 MiniAppActivity 不含 Java 源当前的 {name}；改过 Java 后要跑 scripts/build-miniapp-activity.sh"
            );
        }
        // Java 源与 Rust 常量还必须一致（Activity 不从 Intent 读它们）。
        assert_eq!(java_root, expected_root, "Java 源与 root.pub 不一致");
        assert_eq!(
            java_ceiling, ANDROID_CEILING_JSON,
            "Java 源与 ANDROID_CEILING_JSON 不一致"
        );
    }

    /// 从 `… NAME = "…";` 里取出字符串字面量（处理 `\"` 转义；只处理本仓库这一
    /// 种写法，够用）。
    #[cfg(not(target_arch = "wasm32"))]
    fn java_string_literal(source: &str, name: &str) -> Option<String> {
        let start = source.find(&format!("{name} = \""))?;
        let rest = &source[start + name.len() + 4..];
        let mut literal = String::new();
        let mut chars = rest.chars();
        while let Some(c) = chars.next() {
            match c {
                '\\' => match chars.next()? {
                    'n' => literal.push('\n'),
                    't' => literal.push('\t'),
                    'r' => literal.push('\r'),
                    other => literal.push(other),
                },
                '"' => return Some(literal),
                c => literal.push(c),
            }
        }
        None
    }

    /// 从 ZIP 里读一个 **stored**（不压缩）条目的字节；找不到或压缩了返回 None。
    /// 只支持本仓库 jar 的形态（`jar cf0` 不压缩），够用来做反漂移。
    #[cfg(not(target_arch = "wasm32"))]
    fn stored_zip_entry<'a>(zip: &'a [u8], name: &str) -> Option<&'a [u8]> {
        const LOCAL: [u8; 4] = [0x50, 0x4b, 0x03, 0x04];
        let mut offset = 0;
        while offset + 30 <= zip.len() {
            if zip[offset..offset + 4] != LOCAL {
                offset += 1;
                continue;
            }
            let method = u16::from_le_bytes([zip[offset + 8], zip[offset + 9]]);
            let size = u32::from_le_bytes([
                zip[offset + 18],
                zip[offset + 19],
                zip[offset + 20],
                zip[offset + 21],
            ]) as usize;
            let name_len = u16::from_le_bytes([zip[offset + 26], zip[offset + 27]]) as usize;
            let extra_len = u16::from_le_bytes([zip[offset + 28], zip[offset + 29]]) as usize;
            let entry_name = &zip[offset + 30..offset + 30 + name_len];
            if entry_name == name.as_bytes() {
                if method != 0 {
                    return None; // 压缩条目：重建 jar 时请用 cf0。
                }
                let start = offset + 30 + name_len + extra_len;
                return zip.get(start..start + size);
            }
            offset += 30 + name_len + extra_len.max(0) + size;
        }
        None
    }

    /// `haystack` 是否包含 `needle` 的连续字节。
    #[cfg(not(target_arch = "wasm32"))]
    fn contains_bytes(haystack: &[u8], needle: &[u8]) -> bool {
        needle.len() <= haystack.len() && haystack.windows(needle.len()).any(|w| w == needle)
    }

    /// 导入纯逻辑：合法 fixture 成功、落到 `packages_dir`、文件名以验签后的
    /// app id + build 生成（不用 picker 的原始名）。
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn import_accepts_a_verified_fixture() {
        let source = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/com.gaubee.x.llm-mem-fit-1.nshpkg");
        let temp = std::env::temp_dir().join(format!("gaubee-x-import-ok-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        let target = temp.join("packages");
        let imported = import(&source, &target).expect("合法 fixture 应导入成功");
        assert!(imported.package.valid, "{:?}", imported.package.error);
        assert_eq!(imported.package.id, "com.gaubee.x.llm-mem-fit");
        assert_eq!(imported.package.build, 1);
        assert!(!imported.renamed);
        assert_eq!(
            imported.package.path,
            target.join("com.gaubee.x.llm-mem-fit-1.nshpkg"),
            "文件名应由验签后的 app id + build 生成"
        );
        assert!(imported.package.path.exists());
        // 再扫一遍能看到这个包。
        let scanned = scan_dir(&target);
        assert_eq!(scanned.len(), 1);
        assert!(scanned[0].valid);
        let _ = std::fs::remove_dir_all(&temp);
    }

    /// 非 `.nshpkg` 扩展名直接拒绝（不看内容）。
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn import_rejects_a_non_nshpkg_extension() {
        let temp = std::env::temp_dir().join(format!("gaubee-x-import-ext-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        std::fs::create_dir_all(&temp).expect("temp");
        let source = temp.join("package.zip");
        std::fs::write(&source, b"not a package").expect("write");
        let target = temp.join("packages");
        let error = import(&source, &target).expect_err("应拒绝非 nshpkg");
        assert!(error.contains(".nshpkg"), "{error}");
        assert!(!target.exists(), "拒绝时不应创建包目录");
        let _ = std::fs::remove_dir_all(&temp);
    }

    /// 未过验签的 `.nshpkg`（内容被改过/伪造）拒绝，且不落盘。
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn import_rejects_an_unverified_package() {
        let temp = std::env::temp_dir().join(format!("gaubee-x-import-bad-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        std::fs::create_dir_all(&temp).expect("temp");
        // 合法 fixture 的字节改一位：签名不再匹配。
        let source_fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/com.gaubee.x.llm-mem-fit-1.nshpkg");
        let mut bytes = std::fs::read(&source_fixture).expect("fixture");
        let mid = bytes.len() / 2;
        bytes[mid] ^= 0x01;
        let source = temp.join("tampered.nshpkg");
        std::fs::write(&source, &bytes).expect("write");
        let target = temp.join("packages");
        let error = import(&source, &target).expect_err("篡改包应被拒绝");
        assert!(!error.is_empty());
        assert!(
            !target.exists() || scan_dir(&target).is_empty(),
            "拒绝的包不应落盘"
        );
        let _ = std::fs::remove_dir_all(&temp);
    }

    /// 同名冲突：同内容复用同名文件（不重复写、不改名）；不同内容加 `-n`
    /// 后缀，绝不覆盖已有包。
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn import_never_overwrites_an_existing_file() {
        let temp =
            std::env::temp_dir().join(format!("gaubee-x-import-conflict-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        let target = temp.join("packages");
        let source = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/com.gaubee.x.llm-mem-fit-1.nshpkg");

        // 第一次导入：正常落下。
        let first = import(&source, &target).expect("第一次导入");
        let first_path = first.package.path.clone();
        let first_bytes = std::fs::read(&first_path).expect("read");
        assert_eq!(
            first_path.file_name().and_then(|n| n.to_str()),
            Some("com.gaubee.x.llm-mem-fit-1.nshpkg")
        );

        // 同内容再导一次：复用同名文件，内容不变，不改名。
        let same = import(&source, &target).expect("重复导入");
        assert!(!same.renamed);
        assert_eq!(same.package.path, first_path);
        assert_eq!(
            std::fs::read(&same.package.path).expect("read"),
            first_bytes
        );

        // 在目标目录里放一个同名但内容不同的文件（模拟已有旧包/占位），
        // 导入必须改名而不是覆盖。
        let blocker = target.join("com.gaubee.x.llm-mem-fit-1.nshpkg");
        std::fs::write(&blocker, b"a different file that must survive").expect("blocker");
        let different = import(&source, &target).expect("冲突导入");
        assert!(different.renamed, "同名不同内容应改名");
        assert_eq!(
            std::fs::read(&blocker).expect("blocker"),
            b"a different file that must survive",
            "已有文件不能被覆盖"
        );
        assert_eq!(
            different.package.path.file_name().and_then(|n| n.to_str()),
            Some("com.gaubee.x.llm-mem-fit-1-1.nshpkg")
        );
        let _ = std::fs::remove_dir_all(&temp);
    }

    /// picker 给的文件名不可信：即便原名为恶意路径片段，也只用验签后的
    /// id + build 命名。
    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn import_ignores_the_picker_file_name() {
        let temp =
            std::env::temp_dir().join(format!("gaubee-x-import-name-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp);
        std::fs::create_dir_all(&temp).expect("temp");
        let source_fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/com.gaubee.x.llm-mem-fit-1.nshpkg");
        let source = temp.join("..weird name.nshpkg");
        std::fs::copy(&source_fixture, &source).expect("copy");
        let target = temp.join("packages");
        let imported = import(&source, &target).expect("导入");
        assert_eq!(
            imported.package.path.file_name().and_then(|n| n.to_str()),
            Some("com.gaubee.x.llm-mem-fit-1.nshpkg")
        );
        let _ = std::fs::remove_dir_all(&temp);
    }
}
