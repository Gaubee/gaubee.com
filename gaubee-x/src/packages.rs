//! 本地 nshpkg 包：扫描 `~/.gaubee-x/packages/*.nshpkg` 并用内置 root 公钥验签。
//!
//! 目前只做“发现 + 验签 + 元数据”，宿主打开包的窗口加载在后续接。

#[cfg(not(target_arch = "wasm32"))]
use std::path::Path;
use std::path::PathBuf;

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
/// 扫描目录里的 `.nshpkg`。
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

/// 扫描默认目录。Web 预览版没有本地包。
pub fn scan() -> Vec<LocalPackage> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        scan_dir(&packages_dir())
    }
    #[cfg(target_arch = "wasm32")]
    {
        Vec::new()
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn read_package(path: &Path) -> LocalPackage {
    let mut store = TrustStore::new();
    let Some(root) = root_key() else {
        return invalid(path, "内置 root 公钥无法解析");
    };
    store.add_root(root);
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) => return invalid(path, &format!("读取失败：{error}")),
    };
    match store.verify(&bytes, nsh_engine::BYTECODE_VERSION) {
        Ok(package) => LocalPackage {
            path: path.to_path_buf(),
            id: package.app.id.clone(),
            name: package.app.name.clone(),
            version: package.app.version.clone(),
            build: package.app.build,
            valid: true,
            error: None,
        },
        Err(error) => invalid(path, &error.to_string()),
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
}
