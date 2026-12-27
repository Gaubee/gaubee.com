//! 运行时环境覆盖：TSX 的 `process.env` 只在该侧可见（nsh test 的 modules 桩
//! 也只作用于 TSX），这里让 TSX 把 `GAUBEE_X_*` 前缀的变量注入 Rust，URL 与
//! 测试 token 的读取顺序统一为「注入覆盖 → 真实环境变量 → 默认值」。

use std::collections::HashMap;
use std::sync::Mutex;

static OVERRIDES: Mutex<Option<HashMap<String, String>>> = Mutex::new(None);

/// 用 JSON 对象（字符串值）替换注入的覆盖表。
pub fn configure(json: &str) -> Result<(), String> {
    let value: serde_json::Value =
        serde_json::from_str(json).map_err(|error| format!("环境覆盖格式错误：{error}"))?;
    let object = value.as_object().ok_or("环境覆盖必须是 JSON 对象")?;
    let mut map = HashMap::new();
    for (key, value) in object {
        if let Some(text) = value.as_str() {
            map.insert(key.clone(), text.to_string());
        }
    }
    if let Ok(mut guard) = OVERRIDES.lock() {
        *guard = Some(map);
    }
    Ok(())
}

/// 清空注入的覆盖表（换一个 app 实例时调用）。
pub fn reset() {
    if let Ok(mut guard) = OVERRIDES.lock() {
        *guard = None;
    }
}

/// 读取一个变量：注入覆盖（非空）优先，其次真实进程环境变量。
pub fn get(key: &str) -> Option<String> {
    if let Ok(guard) = OVERRIDES.lock() {
        if let Some(map) = guard.as_ref() {
            if let Some(value) = map.get(key) {
                if !value.is_empty() {
                    return Some(value.clone());
                }
            }
        }
    }
    std::env::var(key).ok().filter(|value| !value.is_empty())
}

/// `get_os` 的 String 版本。
pub fn get_os(key: &str) -> Option<String> {
    get(key)
}

/// 未设置时返回 `fallback`。
pub fn get_or(key: &str, fallback: &str) -> String {
    get(key).unwrap_or_else(|| fallback.to_string())
}
