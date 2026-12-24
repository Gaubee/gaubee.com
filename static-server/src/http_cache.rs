//! 静态站 HTTP 缓存策略 + 压缩协商（2026-12-08 Milestone B）。
//!
//! 正交意图：
//! 1. 原始需求：首开性能——可缓存的必须能缓存，不可缓存的绝不长缓存。
//! 2. 单一事实源：**路径 → 缓存策略** 与 **响应头 → 弱 ETag** 都在本模块，
//!    main.rs 的 middleware 与 fallback 文件读取共用，不允许两处各写一份。
//! 3. 安全边界（不可调和）：
//!    - HTML 与 reader island 入口（`/reader/reader-island.{js,css}`、
//!      `/reader/spatial-room.js`）是发布即变的内容 → `no-cache`（每次协商）
//!      + 弱 ETag / Last-Modified，保留 304 能力（省带宽而不是省往返）。
//!    - `/sw.js` → `no-store`：Service Worker 的更新检查必须穿透所有缓存。
//!      旧版 SW 一旦被浏览器缓存超过一天，用户会被钉在旧 SW 上。
//!    - 稳定文件名媒体（`/assets/` 原图、`/fonts/`）不是内容哈希 → 只用
//!      「长 TTL + stale-while-revalidate」，不用 `immutable`：
//!      否则图片修正在返回用户身上永久不生效（不可撤回的承诺）。
//!    - 内容哈希路径（`/_app/immutable/`、`/assets/_variants/<hash>/`、
//!      `/reader/chunk-<hash>.js`）才给一年 `immutable`。
//!
//! 弱 ETag 的粒度：由 `Last-Modified + Content-Length + Content-Encoding` 派生。
//! Last-Modified 是秒级——同一秒内、同长度的内容变更理论上会撞 ETag。这与
//! 改造前的行为一致（此前只靠 If-Modified-Since 协商，粒度同为秒级），
//! 因此不是回退；真正需要「变了就必须重下」的 HTML 每次都要发条件请求。

use axum::http::{header, HeaderMap, HeaderValue};
use sha2::{Digest, Sha256};

/// 一年（内容哈希资产：文件名变了 URL 就变，可以无条件承诺不可变）。
pub const IMMUTABLE_ONE_YEAR: &str = "public, max-age=31536000, immutable";
/// 30 天 + 1 天 stale-while-revalidate（稳定文件名媒体：长缓存但可修正）。
pub const LONG_SWR: &str = "public, max-age=2592000, stale-while-revalidate=86400";
/// 10 分钟 + 1 天 SWR（搜索索引分片：内容发布后要尽快刷新）。
pub const INDEX_SWR: &str = "public, max-age=600, stale-while-revalidate=86400";
/// 每次协商（HTML 与其它「发布即生效」内容）。
pub const NO_CACHE: &str = "no-cache";
/// 完全不落盘（Service Worker 脚本）。
pub const NO_STORE: &str = "no-store";

/// 路径 → Cache-Control 值（唯一事实源，见模块注释的边界说明）。
pub fn cache_control_for(path: &str) -> &'static str {
    // vite 内容哈希：文件名即内容指纹
    if path.starts_with("/_app/immutable/") {
        return IMMUTABLE_ONE_YEAR;
    }
    // 图片变体目录是「原图相对路径 + 档位 + 内容哈希」，可承诺不可变。
    // 例外：`_variants/manifest.json` 文件名稳定、随每次构建整体变化
    // （P2，独立复核 2026-12-08）——它若被 immutable 钉住，新增/删除图片后
    // 客户端会一直读旧清单，srcset 指向已不存在的变体或漏掉新图。
    if path.starts_with("/assets/_variants/") {
        if path.ends_with("/manifest.json") || path == "/assets/_variants/manifest.json" {
            return NO_CACHE;
        }
        return IMMUTABLE_ONE_YEAR;
    }
    // reader island 的按需 chunk 带内容哈希；grammars 是稳定文件名（不算在内）
    if path.starts_with("/reader/chunk-") {
        return IMMUTABLE_ONE_YEAR;
    }
    // Service Worker：更新检查必须穿透缓存
    if path == "/sw.js" {
        return NO_STORE;
    }
    // reader island 与空间档案室入口：文件名稳定、每次构建都会变 → 必须协商
    // （按需 chunk 已带内容哈希，见上面的 /reader/chunk- 分支）
    // villa-runtime.js 也是稳定文件名（villa-runtime chunk 入口，每次构建变）→ 必须协商；
    // 它落在下面的 /reader/ 长缓存前缀内，若不精确拦截会拿 30 天 LONG_SWR。
    if path.starts_with("/reader/reader-island.")
        || path == "/reader/spatial-room.js"
        || path == "/reader/villa-runtime.js"
    {
        return NO_CACHE;
    }
    // 空间档案室目录（/reader/catalog.json）：文件名稳定、每次发布整体重写。
    // 它落在下面的 `/reader/` 长缓存前缀内，若不精确拦截会拿到 30 天 LONG_SWR；
    // 新发布的内容在客户端目录里消失一个月。用 NO_CACHE + ETag 保留 304，
    // 与 deploy/nginx.conf 的 exact location 保持一致。
    if path == "/reader/catalog.json" {
        return NO_CACHE;
    }
    // Villa 资产清单（/reader3d/villa/manifest.json）：文件名稳定、每次烘焙整体重写，
    // 运行时先读它取资产版本号（再给其余 g4pack/贴图加 ?v=）。不能落进下面的
    // `/reader3d/` 30 天 SWR 前缀，否则旧版本号被钉住、新资产永远取不到。
    if path == "/reader3d/villa/manifest.json" {
        return NO_CACHE;
    }
    // 搜索索引分片（/search-index/{app}-{NNNN}.json）：文件名稳定、内容随发布变
    if path.starts_with("/search-index/") {
        return INDEX_SWR;
    }
    // 稳定文件名的长缓存资源（可修正，不承诺 immutable）
    const LONG_LIVED_PREFIXES: [&str; 10] = [
        "/assets/",
        "/fonts/",
        "/reader/",
        "/reader3d/",
        "/reader-environment/",
        "/pwa-",
        "/og-",
        "/tools/",
        "/demos/",
        "/skill-graph/",
    ];
    if LONG_LIVED_PREFIXES
        .iter()
        .any(|prefix| path.starts_with(prefix))
    {
        return LONG_SWR;
    }
    // HTML / markdown / feed.xml / sitemap.xml / llms*.txt / 一切其它内容
    NO_CACHE
}

/// 该响应是否参与了 `Accept-Encoding` 协商（需要 `Vary`）。
///
/// 两种来源都必须标：① ServeDir 命中了预压缩 `.br/.gz`（响应带 Content-Encoding，
/// 但 CompressionLayer 对「已压缩」的响应**不会**补 Vary）；② CompressionLayer
/// 实时压缩过（它会自己补，但这里统一判定，避免两套口径）。
pub fn needs_vary(headers: &HeaderMap) -> bool {
    if headers.contains_key(header::CONTENT_ENCODING) {
        return true;
    }
    let Some(content_type) = headers.get(header::CONTENT_TYPE) else {
        return false;
    };
    let Ok(content_type) = content_type.to_str() else {
        return false;
    };
    let content_type = content_type.to_ascii_lowercase();
    if content_type.starts_with("image/") {
        // SVG 是文本，必须协商；其它图片按字节存，不压缩
        return content_type.contains("svg");
    }
    content_type.starts_with("text/")
        || content_type.contains("json")
        || content_type.contains("xml")
        || content_type.contains("javascript")
        || content_type.contains("font")
}

/// 弱 ETag：由 Last-Modified + Content-Length + Content-Encoding 派生。
///
/// 没有 Last-Modified 的响应（动态端点）一律不生成——这类响应本就不可缓存。
/// 编码参与派生：同一路径的 br 版本与 identity 版本是不同表示，ETag 必须不同。
pub fn weak_etag(headers: &HeaderMap) -> Option<HeaderValue> {
    let last_modified = headers.get(header::LAST_MODIFIED)?;
    let text = etag_string(
        last_modified.as_bytes(),
        headers.get(header::CONTENT_LENGTH).map(|v| v.as_bytes()),
        headers.get(header::CONTENT_ENCODING).map(|v| v.as_bytes()),
    );
    HeaderValue::from_str(&text).ok()
}

/// ETag 字符串本体（抽出来便于单测比对，不依赖 HeaderValue 的构造成败）。
fn etag_string(
    last_modified: &[u8],
    content_length: Option<&[u8]>,
    content_encoding: Option<&[u8]>,
) -> String {
    let mut hasher = Sha256::new();
    hasher.update(last_modified);
    hasher.update(b"\x1f");
    if let Some(length) = content_length {
        hasher.update(length);
    }
    hasher.update(b"\x1f");
    if let Some(encoding) = content_encoding {
        hasher.update(encoding.to_ascii_lowercase());
    }
    let digest = hasher.finalize();
    // 取前 16 字节（32 个十六进制字符）：碰撞概率与完整 sha256 的实用差距可忽略，
    // 但头更短。W/ 前缀 = 弱校验（字节级可能不同，语义等价）。
    let hex: String = digest[..16]
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    format!("W/\"{hex}\"")
}

/// `If-None-Match` 是否命中当前 ETag（RFC 9110 §13.1.2 弱比较）。
///
/// `*` 匹配任意当前表示；逗号分隔列表逐项比对，忽略 `W/` 前缀差异。
pub fn if_none_match_hit(if_none_match: &str, current: &str) -> bool {
    let current_opaque = strip_weak_prefix(current);
    for candidate in if_none_match.split(',') {
        let candidate = candidate.trim();
        if candidate == "*" {
            return true;
        }
        if strip_weak_prefix(candidate) == current_opaque {
            return true;
        }
    }
    false
}

fn strip_weak_prefix(tag: &str) -> &str {
    tag.strip_prefix("W/")
        .or_else(|| tag.strip_prefix("w/"))
        .unwrap_or(tag)
}

/// 304 响应必须去掉正文与正文长度/编码头，但保留验证器与缓存策略。
///
/// 只改响应头：正文替换（空 body）由调用方做——本模块不依赖 http-body 类型。
pub fn strip_body_headers(headers: &mut HeaderMap) {
    headers.remove(header::CONTENT_LENGTH);
    headers.remove(header::CONTENT_ENCODING);
    headers.remove(header::CONTENT_TYPE);
    headers.remove(header::ACCEPT_RANGES);
    headers.remove(header::CONTENT_RANGE);
    headers.remove(header::CONTENT_LANGUAGE);
    headers.remove(header::CONTENT_TYPE);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashed_assets_are_immutable() {
        assert_eq!(
            cache_control_for("/_app/immutable/entry/app.A1b2C3.js"),
            IMMUTABLE_ONE_YEAR
        );
        assert_eq!(
            cache_control_for("/assets/_variants/0123456789abcdef/720/article-0017/tianjing1.webp"),
            IMMUTABLE_ONE_YEAR
        );
        assert_eq!(
            cache_control_for("/reader/chunk-2g6o13Rq.js"),
            IMMUTABLE_ONE_YEAR
        );
    }

    /// P2（独立复核 2026-12-08）：清单文件是稳定文件名，不能承诺不可变。
    #[test]
    fn variant_manifest_is_never_immutable() {
        for path in [
            "/assets/_variants/manifest.json",
            "/assets/_variants/0123456789abcdef/manifest.json",
        ] {
            assert_eq!(
                cache_control_for(path),
                NO_CACHE,
                "{path} 是稳定文件名，必须每次协商"
            );
        }
    }

    #[test]
    fn html_is_never_long_cached() {
        // 头版 / 文章 / 兜底 .html 直链都必须每次协商
        for path in [
            "/",
            "/index.html",
            "/pages.html",
            "/pages/archive",
            "/pages/archive/index.html",
            "/pages/article/articles/0060.ai-lifeform",
            "/pages/raw/articles/0001.x.md",
            "/feed.xml",
            "/sitemap.xml",
            "/llms.txt",
            "/app.html",
        ] {
            assert_eq!(cache_control_for(path), NO_CACHE, "path={path}");
        }
    }

    #[test]
    fn service_worker_is_never_cached() {
        // 严格 no-store：SW 更新检查必须能看到新版本
        assert_eq!(cache_control_for("/sw.js"), NO_STORE);
    }

    #[test]
    fn stable_name_media_is_long_but_correctable() {
        // 原图文件名不含内容哈希 → 不能 immutable（否则修正永远不生效）
        for path in [
            "/assets/article-0017/tianjing1.jpg",
            "/fonts/misans-regular.han-common.woff2",
            "/pwa-192.png",
            "/og-default.jpg",
            "/reader/grammars/javascript.js",
            "/tools/index.json",
            "/demos/lqip-paper/lqip.css",
            "/skill-graph/data.json",
        ] {
            assert_eq!(cache_control_for(path), LONG_SWR, "path={path}");
        }
    }

    #[test]
    fn reader_entries_always_revalidate() {
        // 入口文件名不含哈希，构建一次就变一次 → 长缓存会把旧岛钉在用户身上
        for path in [
            "/reader/reader-island.js",
            "/reader/reader-island.css",
            "/reader/spatial-room.js",
            "/reader/villa-runtime.js",
        ] {
            assert_eq!(cache_control_for(path), NO_CACHE, "path={path}");
        }
        // 但 grammars（按语言名、内容随 microlighter 版本走）可以长缓存 + SWR
        assert_eq!(
            cache_control_for("/reader/grammars/javascript.js"),
            LONG_SWR
        );
    }

    #[test]
    fn search_index_gets_medium_ttl() {
        assert_eq!(cache_control_for("/search-index/manifest.json"), INDEX_SWR);
        assert_eq!(
            cache_control_for("/search-index/event-0003.json"),
            INDEX_SWR
        );
        // 前缀必须精确：不能因为 /search-index 就把别的长缓存带偏
        assert_eq!(cache_control_for("/search-index-other/x"), NO_CACHE);
    }

    #[test]
    fn villa_manifest_is_never_long_cached() {
        // Villa 资产清单承载内容版本号，文件名稳定、每次烘焙重写 → 必须协商
        assert_eq!(cache_control_for("/reader3d/villa/manifest.json"), NO_CACHE);
        // 其余版本化资产 URL（?v=）仍走 /reader3d/ 长缓存前缀
        assert_eq!(
            cache_control_for("/reader3d/villa/core-solid.g4pack"),
            LONG_SWR
        );
        assert_eq!(
            cache_control_for("/reader3d/villa/tex/oak.avif"),
            LONG_SWR
        );
    }

    #[test]
    fn spatial_catalog_is_never_long_cached() {
        // /reader/catalog.json 是每次发布整体重写的稳定文件名目录；它落在
        // `/reader/` 长缓存前缀内，必须精确覆盖成协商缓存（ETag 保留 304）。
        assert_eq!(cache_control_for("/reader/catalog.json"), NO_CACHE);
        // 相邻的 reader 稳定文件名媒体仍保持原策略（不能被本条误伤）
        assert_eq!(
            cache_control_for("/reader/grammars/javascript.js"),
            LONG_SWR
        );
    }

    #[test]
    fn etag_depends_on_encoding_and_length() {
        let base = etag_string(b"Mon, 08 Dec 2026 10:00:00 GMT", Some(b"1000"), None);
        assert!(base.starts_with("W/\""), "{base}");
        assert_ne!(
            base,
            etag_string(b"Mon, 08 Dec 2026 10:00:00 GMT", Some(b"1000"), Some(b"br")),
            "br 与 identity 必须是不同 ETag"
        );
        assert_ne!(
            base,
            etag_string(b"Mon, 08 Dec 2026 10:00:00 GMT", Some(b"1001"), None),
            "长度变化必须换 ETag"
        );
        assert_ne!(
            base,
            etag_string(b"Mon, 08 Dec 2026 10:00:01 GMT", Some(b"1000"), None),
            "Last-Modified 变化必须换 ETag"
        );
        // 同一输入必须稳定（跨进程、跨请求都一致，否则协商永远不命中）
        assert_eq!(
            base,
            etag_string(b"Mon, 08 Dec 2026 10:00:00 GMT", Some(b"1000"), None)
        );
        // 大小写不同的编码名归一（BR / br 都是 brotli）
        assert_eq!(
            etag_string(b"x", Some(b"1"), Some(b"BR")),
            etag_string(b"x", Some(b"1"), Some(b"br"))
        );
    }

    #[test]
    fn if_none_match_semantics() {
        let current = "W/\"abc123\"";
        assert!(if_none_match_hit(current, current));
        assert!(
            if_none_match_hit("\"abc123\"", current),
            "弱前缀差异不算不同表示"
        );
        assert!(if_none_match_hit("W/\"abc123\"", "W/\"abc123\""));
        assert!(if_none_match_hit("*", current));
        assert!(if_none_match_hit("\"other\", W/\"abc123\"", current));
        assert!(!if_none_match_hit("\"other\"", current));
        assert!(!if_none_match_hit("", current));
        // 近似值不能误命中
        assert!(!if_none_match_hit("\"abc12\"", current));
    }

    #[test]
    fn vary_is_declared_for_negotiated_responses() {
        let mut headers = HeaderMap::new();
        assert!(!needs_vary(&headers), "无 content-type 不协商");

        // 预压缩命中：带 Content-Encoding 就必须 Vary
        headers.insert(header::CONTENT_ENCODING, HeaderValue::from_static("br"));
        assert!(needs_vary(&headers));

        // 图片（非 SVG）不压缩、不需要 Vary
        let mut headers = HeaderMap::new();
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("image/webp"));
        assert!(!needs_vary(&headers));

        // SVG 是文本
        let mut headers = HeaderMap::new();
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("image/svg+xml"),
        );
        assert!(needs_vary(&headers));

        // 典型文本类型
        for content_type in [
            "text/html; charset=utf-8",
            "text/css",
            "text/markdown; charset=utf-8",
            "application/json",
            "application/javascript",
            "application/xml",
            "font/woff2",
        ] {
            let mut headers = HeaderMap::new();
            headers.insert(
                header::CONTENT_TYPE,
                HeaderValue::from_str(content_type).unwrap(),
            );
            assert!(needs_vary(&headers), "content-type={content_type}");
        }
    }

    #[test]
    fn strip_body_headers_drops_representation_headers() {
        let mut headers = HeaderMap::new();
        headers.insert(header::CONTENT_LENGTH, HeaderValue::from_static("1234"));
        headers.insert(header::CONTENT_ENCODING, HeaderValue::from_static("br"));
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/html"));
        headers.insert(
            header::LAST_MODIFIED,
            HeaderValue::from_static("Mon, 08 Dec 2026 10:00:00 GMT"),
        );
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static(NO_CACHE));
        strip_body_headers(&mut headers);
        assert!(!headers.contains_key(header::CONTENT_LENGTH));
        assert!(!headers.contains_key(header::CONTENT_ENCODING));
        assert!(!headers.contains_key(header::CONTENT_TYPE));
        // 验证器与缓存策略必须留（否则 304 无法续命缓存）
        assert!(headers.contains_key(header::LAST_MODIFIED));
        assert!(headers.contains_key(header::CACHE_CONTROL));
    }
}
