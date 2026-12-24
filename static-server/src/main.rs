//! gaubee.com 静态站服务（axum + tower-http，2026-08-15）+ cdn-base
//!（cdn-media-bootstrap plan Phase 1，2026-10-06）。
//!
//! 正交意图：
//! 1. 原始需求（2026-08-15）：nginx 容器 → Rust 自研静态服务，
//!    musl 静态二进制 + scratch 镜像（~15MB 级，nginx:alpine 的三分之一）。
//!    Pingora 是代理/LB 框架、无静态文件模块，故选 axum + tower-http 标准生态。
//! 2. 查找语义与退役的 deploy/nginx.conf 逐条对齐（四级 try_files）：
//!    `$uri` / `$uri/index.html`（ServeDir 内置）→ `$uri.html`（扁平 SSG，fallback 阶段一）
//!    → `$uri/index.html`（目录 SSG，`/` 即预渲染的报纸头版，fallback 阶段二）
//!    → `/app.html`（SPA fallback，阶段三；未知路径由 SPA 渲染 NotFound）。
//! 3. 缓存矩阵（Router::layer 覆盖所有路由含 fallback，2026-12-08 Milestone B 扩充）：
//!    - `/_app/immutable/*`（vite 内容哈希资产）、`/assets/_variants/*`（图片变体）、
//!      `/reader/chunk-*.js` → 一年 immutable
//!    - `/assets|/fonts|/reader/grammars|/pwa-*|/og-*`（稳定文件名媒体）→ 30 天 + SWR
//!    - `/search-index/*`（按需搜索分片）→ 10 分钟 + SWR（内容发布后索引需及时更新）
//!    - `/reader/reader-island.{js,css}`、`/reader/spatial-room.js` 与
//!      `/reader/villa-runtime.js`（文件名稳定、每次构建都会变）→ no-cache
//!    - `/reader/catalog.json`（空间档案室机器目录，文件名稳定、每次发布整体重写）
//!      → no-cache + `X-Robots-Tag: noindex`（精确覆盖 `/reader/` 长缓存前缀）
//!    - HTML 与其他内容 → no-cache（ETag/Last-Modified 协商，发布即时生效）
//!    - `/sw.js` → no-store（Service Worker 更新检查必须穿透所有缓存）
//!    - 所有静态响应补 `Vary: Accept-Encoding` 与弱 ETag（Last-Modified+长度+编码派生），
//!      并自行处理 `If-None-Match` → 304（tower-http 只做 If-Modified-Since）。
//! 4. 传输压缩（2026-12-08 Milestone B）：优先构建期预压缩 `.br`（再 `.gz`），
//!    缺失时才由 CompressionLayer 实时压缩（br/gzip 均启用，quality 5 控 CPU）。
//!    ServeDir/ServeFile 的 precompressed 协商会按 q 值选编码并自动回退原始文件。
//! 5. MIME 修正：`.md` 显式 text/markdown（raw markdown 端点）。
//! 6. cdn-base（R3/R4）：`/cdn-media/:source/*` 独立子路由——挂在无中间件的外层
//!    Router，结构性绕过全局 CompressionLayer 与通用 no-cache 头（A4）；
//!    admin listener 0.0.0.0:8081（A5，compose 只发布宿主 loopback），8080 上
//!    admin 路径显式 404；配置缺失/非法或启动强校验不过 → 启动即败（A9）。
//!
//! 容器内明文 8080/8081（非 root 可绑），TLS 由服务器外层反代负责。

mod admin;
mod cache;
mod config;
mod http_cache;
mod manifest;
mod media;
/// 测试专用支撑：本地 raw mock 上游 + 测试 Config（仅测试构建编译）
#[cfg(test)]
mod test_support;
/// USTAR 头解析（A1）：运行时不解卷（对象按 manifest offset 直取 HTTP Range），
/// 仅测试用本地 staging 卷核对 offset 定位语义
#[cfg(test)]
mod ustar;

use std::collections::HashSet;
use std::convert::Infallible;
use std::env;
use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use axum::http::{header, HeaderValue, Request, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::Router;
use tower::ServiceExt;
use tower_http::compression::predicate::{DefaultPredicate, NotForContentType, Predicate};
use tower_http::compression::{CompressionLayer, CompressionLevel};
use tower_http::services::{ServeDir, ServeFile};

fn main() {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("tokio runtime");
    runtime.block_on(run());
}

/// 主端口解析（r6 P1-2）：PORT=0 与非法值一律拒绝——compose 将宿主端口映射到
/// 容器固定 8080，绑随机端口会使容器端口不可达（健康检查与站点直接失效）。
/// 缺失/空白 = 默认 8080
fn parse_port(raw: Option<String>) -> Result<u16, String> {
    let Some(v) = raw else { return Ok(8080) };
    let cleaned = v.trim();
    if cleaned.is_empty() {
        return Ok(8080);
    }
    let p: u16 = cleaned
        .parse()
        .map_err(|_| format!("PORT={v:?} 解析失败。修复：PORT 必须是 1-65535 的整数"))?;
    if p == 0 {
        return Err("PORT=0 非法（修复：改为有效监听端口，如 8080）".to_owned());
    }
    Ok(p)
}

async fn run() {
    // 1. 配置加载（A9：文件缺失/字段非法 → 启动即败，日志给修复指令）
    let cfg = match config::load(&config::ProcessEnv) {
        Ok(c) => Arc::new(c),
        Err(e) => {
            eprintln!("[cdn-base] 配置错误，启动即败：{e}");
            std::process::exit(1);
        }
    };
    let root = PathBuf::from(env::var("SERVER_ROOT").unwrap_or_else(|_| "/srv".into()));
    // r5 P1-14 / r6 P1-2：env 解析失败与 PORT=0 一律启动即败，绝不静默回退
    let port = match parse_port(env::var("PORT").ok()) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("[cdn-base] {e}，启动即败");
            std::process::exit(1);
        }
    };

    // 2. 缓存恢复 + 磁盘启动强校验（A3：可写探针 / 剩余空间 ≥ high×1.2 / 水位合法）
    let pinned: HashSet<String> = cfg.pinned.keys.iter().cloned().collect();
    let cache: Arc<cache::DiskCache> = match startup_cache_validation(&cfg, &pinned) {
        Ok(c) => Arc::new(c),
        Err(e) => {
            eprintln!("[cdn-base] 缓存目录校验失败，启动即败：{e}");
            std::process::exit(1);
        }
    };

    // 3. manifest 首次加载（A2：重试 4 次、退避 3/6/12/24s）。
    //    失败时：配置了 pinned → 无法核对预算，启动即败；否则降级继续
    //    （冷启动无 LKG：source 视为不可用 503，服务本体照常起）。
    let manifest = Arc::new(manifest::ManifestSource::new(cfg.clone()));
    match manifest.refresh().await {
        Ok(idx) => {
            if let Err(e) = check_pinned_budget(&cfg, &idx) {
                eprintln!("[cdn-base] pinned 预算校验失败，启动即败：{e}");
                std::process::exit(1);
            }
        }
        Err(e) => {
            if !pinned.is_empty() {
                eprintln!(
                    "[cdn-base] manifest 不可用（{e}）且配置了 pinned，无法核对预算，启动即败。\
                     修复：恢复 GitHub 可达后重试，或清空 pinned.keys"
                );
                std::process::exit(1);
            }
            eprintln!("[cdn-base] manifest 首次加载失败（{e}），降级启动：/cdn-media 返回 503");
        }
    }

    // 4. 路由结构（A4 middleware 隔离）：
    //    内层 main_app 逐字节保留原 8080 语义（healthz + 静态 + 压缩 + 缓存矩阵）；
    //    外层只挂 media 子路由（无任何中间件 → 天然无压缩/无 no-cache）与
    //    admin 路径的显式 404（公网 8080 扫描 /cdn-media-admin/* 必须 404，A5）。
    let root_for_log = root.display().to_string();
    // 构建期预压缩：ServeDir/ServeFile 按 Accept-Encoding 的 q 值在 `.br` / `.gz`
    // 与原文件中择优，缺失则自动回退（ssg 构建脚本 scripts/ssg-compress.ts 产出）。
    let main_app = build_main_app(root.clone());

    let media_ctx = Arc::new(media::MediaCtx {
        cfg: cfg.clone(),
        manifest: manifest.clone(),
        cache,
        http: media::MediaCtx::new_client(),
        // r6 P1-3：warm 全局并发闸——跨请求共享（构造即定死上限）
        warm_gate: Arc::new(tokio::sync::Semaphore::new(admin::WARM_CONCURRENCY)),
    });

    let media_router: Router = Router::new()
        .route("/cdn-media/{source}/{*key}", get(media::serve))
        .with_state(media_ctx.clone());

    // Phase 3 兼容路由（A8/R1）：存量 /x-media/* 引用 302 到 /cdn-media/x/*。
    // 挂在无中间件的外层 Router（重定向无需压缩/缓存矩阵）；临时语义——一个版本周期后移除。
    let compat_router: Router = Router::new().route("/x-media/{*rest}", get(media::x_media_compat));

    let admin_block: Router = Router::new()
        .route("/cdn-media-admin", any(admin_not_found))
        .route("/cdn-media-admin/", any(admin_not_found))
        .route("/cdn-media-admin/{*rest}", any(admin_not_found));

    let app: Router = Router::new()
        .merge(media_router)
        .merge(compat_router)
        .merge(admin_block)
        .fallback_service(main_app);

    // admin listener（A5）：8081 独立 Router，无压缩/无缓存矩阵
    let admin_enabled = cfg.admin.enabled;
    let admin_port = cfg.admin.port;
    let admin_app: Router = Router::new()
        .route("/cdn-media-admin/warm", post(admin::warm))
        .route("/cdn-media-admin/stats", get(admin::stats))
        .fallback(admin_not_found)
        .with_state(media_ctx);

    // 5. 双 listener + 后台指针刷新（短 TTL）
    let main_addr = SocketAddr::from(([0, 0, 0, 0], port));
    let admin_addr = SocketAddr::from(([0, 0, 0, 0], admin_port));

    let listener = tokio::net::TcpListener::bind(main_addr)
        .await
        .unwrap_or_else(|e| panic!("bind {main_addr} 失败：{e}"));
    let admin_listener = if admin_enabled {
        Some(
            tokio::net::TcpListener::bind(admin_addr)
                .await
                .unwrap_or_else(|e| panic!("bind {admin_addr} 失败：{e}")),
        )
    } else {
        None
    };
    eprintln!(
        "gaubee-static-server listening on {main_addr}, root={root_for_log}\
        {}, cdn-cache={}",
        if admin_enabled {
            format!(" + admin on {admin_addr}")
        } else {
            String::new()
        },
        cfg.cache.dir
    );

    // 后台刷新：间隔到达时条件拉指针（ETag），成功原子换索引，失败保 LKG
    let manifest_for_refresh = manifest.clone();
    let cfg_for_refresh = cfg.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(manifest_for_refresh.refresh_interval);
        tick.tick().await; // 首个 tick 立即完成（启动时已刷过）
        loop {
            tick.tick().await;
            match manifest_for_refresh.refresh().await {
                Ok(idx) => {
                    // 代际切换后重新核对 pinned 预算（运行期仅告警，不杀服务）
                    if let Err(e) = check_pinned_budget(&cfg_for_refresh, &idx) {
                        eprintln!("[cdn-base] pinned 预算告警（gen 切换后）：{e}");
                    }
                }
                Err(e) => {
                    eprintln!("[cdn-base] manifest 刷新失败（保留 last-known-good）：{e}")
                }
            }
        }
    });

    let main_handle =
        tokio::spawn(async move { axum::serve(listener, app).await.expect("server error") });
    // r5 P1-15：tokio::select! 同时等双 listener——任一结束（含 panic 产生的 JoinError）
    // 即 abort 另一任务并整体退出，不再允许单 listener 孤儿存活
    match admin_listener {
        Some(l) => {
            let mut main_handle = main_handle;
            let mut admin_handle = tokio::spawn(async move {
                axum::serve(l, admin_app).await.expect("admin server error")
            });
            tokio::select! {
                r = &mut main_handle => {
                    eprintln!("[cdn-base] main listener 先行退出（{r:?}）：abort admin 任务并整体退出");
                    admin_handle.abort();
                    std::process::exit(1);
                }
                r = &mut admin_handle => {
                    eprintln!("[cdn-base] admin listener 先行退出（{r:?}）：abort main 任务并整体退出");
                    main_handle.abort();
                    std::process::exit(1);
                }
            }
        }
        None => {
            if main_handle.await.is_err() {
                eprintln!("[cdn-base] main listener 异常退出");
                std::process::exit(1);
            }
        }
    }
}

async fn admin_not_found() -> Response {
    (StatusCode::NOT_FOUND, "not found").into_response()
}

/// 静态站主 Router（抽成函数供集成测试直接构造，不起 listener/网络/mock cdn-base）。
///
/// 分层顺序（axum 的 `.layer()` 后注册 = 更外层）：
///   `cache_and_mime`（最外） → `CompressionLayer` → ServeDir/fallback（最内）
///
/// 为什么缓存层必须在压缩层之外：
/// - ETag 要区分「同一 URL 的 br 表示与 identity 表示」——只有看到压缩后的
///   Content-Encoding 才能派生正确的验证器。
/// - 304 判定必须在压缩前完成，否则白白压一遍再丢弃。
fn build_main_app(root: PathBuf) -> Router {
    let serve_dir = ServeDir::new(&root)
        .append_index_html_on_directories(false)
        // 构建期预压缩（scripts/ssg-compress.ts 产出 .br/.gz），缺失自动回退原文
        .precompressed_br()
        .precompressed_gzip()
        .fallback(tower::service_fn(move |req: Request<axum::body::Body>| {
            fallback(req, root.clone())
        }));

    Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .fallback_service(serve_dir)
        // 实时压缩兜底：预压缩缺失（例如新内容尚未跑压缩脚本）时仍能 br/gzip。
        // quality 5：br 在 5 档已是「近最优体积 + 可接受 CPU」，11 档会把构建期
        // 预压缩的收益还回去（br-11 仅再省 1–2%，但慢一个数量级）。
        //
        // 谓词（2026-12-08 实测补充）：tower-http 的 DefaultPredicate 只排除
        // `image/*`，会去压 .woff2 / .avif / mp4 这类**已经是压缩容器**的格式。
        // 实测 woff2 经 br 后 23728 → 23728 字节（零收益）、gzip 更差（23758）；
        // 这是纯粹的 CPU 与响应头噪音（还多一套 ETag 变体），必须排除。
        .layer(
            CompressionLayer::new()
                .quality(CompressionLevel::Precise(5))
                .compress_when(
                    DefaultPredicate::new()
                        .and(NotForContentType::new("font/"))
                        .and(NotForContentType::new("image/avif"))
                        .and(NotForContentType::new("image/webp"))
                        .and(NotForContentType::new("video/"))
                        .and(NotForContentType::new("audio/")),
                ),
        )
        .layer(middleware::from_fn(cache_and_mime))
}

/// A3 启动强校验：可写探针 → 剩余空间 ≥ high×1.2 → 水位合法 → 恢复 LRU
fn startup_cache_validation(
    cfg: &config::Config,
    pinned: &HashSet<String>,
) -> Result<cache::DiskCache, String> {
    let dir = PathBuf::from(&cfg.cache.dir);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("无法创建缓存目录 {dir:?}：{e}。修复：宿主预创建目录并 chown 65532:65532（A3 bind mount），或修正 cache.dir / env MEDIA_CACHE_DIR"))?;
    let probe = dir.join(".write-probe");
    std::fs::write(&probe, b"probe").map_err(|e| {
        format!("缓存目录 {dir:?} 不可写（UID 65532）：{e}。修复：chown 65532:65532 {dir:?}")
    })?;
    std::fs::remove_file(&probe).map_err(|e| format!("缓存目录 {dir:?} 探针清理失败：{e}"))?;

    let required = cfg.cache.high_bytes.saturating_mul(12) / 10;
    let free = free_disk_bytes(&dir)?;
    if free < required {
        return Err(format!(
            "剩余空间不足：{dir:?} 可用 {free} 字节 < high×1.2 = {required} 字节。修复：清理磁盘或调低 cache.high_bytes"
        ));
    }
    if cfg.cache.low_bytes >= cfg.cache.high_bytes {
        return Err(format!(
            "水位非法：low({}) ≥ high({})。修复：调整 cache.low_bytes / cache.high_bytes",
            cfg.cache.low_bytes, cfg.cache.high_bytes
        ));
    }
    cache::DiskCache::recover(&dir, cfg.cache.high_bytes, cfg.cache.low_bytes, pinned)
        .map_err(|e| format!("缓存目录恢复失败 {dir:?}：{e}"))
}

/// pinned 预算（R3）：key 必须在 manifest 中；合计 ≤ high_bytes，超出启动失败
fn check_pinned_budget(cfg: &config::Config, idx: &manifest::ManifestIndex) -> Result<(), String> {
    if cfg.pinned.keys.is_empty() {
        return Ok(());
    }
    let mut total = 0u64;
    for k in &cfg.pinned.keys {
        let o = idx.lookup(k).ok_or_else(|| {
            format!("pinned key {k:?} 不在 manifest 中（修复：更正 key 或重新打包发布）")
        })?;
        // r6 P1-8：合计 checked——极端 manifest 数据溢出时启动即败，绝不回绕放行
        total = total.checked_add(o.size).ok_or_else(|| {
            format!(
                "pinned 合计字节溢出（key {k}，size {}）——manifest 数据异常",
                o.size
            )
        })?;
    }
    if total > cfg.cache.high_bytes {
        return Err(format!(
            "pinned 合计 {total} 字节 > high {} 字节（修复：缩减 pinned.keys 或调高 cache.high_bytes）",
            cfg.cache.high_bytes
        ));
    }
    Ok(())
}

fn free_disk_bytes(dir: &Path) -> Result<u64, String> {
    let c = std::ffi::CString::new(dir.to_str().ok_or("缓存路径非 UTF-8")?)
        .map_err(|e| format!("路径编码失败：{e}"))?;
    let mut st: libc::statvfs = unsafe { std::mem::zeroed() };
    let rc = unsafe { libc::statvfs(c.as_ptr(), &mut st) };
    if rc != 0 {
        return Err("statvfs 失败（剩余空间不可测）".to_owned());
    }
    Ok(st.f_bavail as u64 * st.f_frsize as u64)
}

/// nginx try_files 的后三级（`$uri` 精确命中由 ServeDir 完成）：
/// 1. `{path}.html` —— SvelteKit SSG 扁平格式（如 /pages → /pages.html）
/// 2. `{path}/index.html` —— SSG 目录格式（如 /pages/archive/）
/// 3. `{root}/app.html` —— SPA fallback（/app/* 工具路由）
///    注：`{root}/index.html` 是预渲染的报纸头版（`/`），不可被 fallback 覆盖。
///
/// 注：`/` 由 ServeDir 的 index 兜不住（append_index 已关），
/// 在此统一按第 2 级（`/` → `//index.html` 归一为 `/index.html`）处理。
///
/// 2026-12-08（Milestone B）：本函数自己读文件，因此**必须自己实现**与 ServeDir
/// 等价的预压缩协商，否则头版与全部 SSG 页会绕过 `.br/.gz`（它们全走这条路径）。
async fn fallback(req: Request<axum::body::Body>, root: PathBuf) -> Result<Response, Infallible> {
    let raw = req.uri().path().to_owned();
    let accepted = precompressed::Accepted::from_headers(req.headers());
    // HEAD 只发头部（见 read_static 的 head_only 说明）
    let head_only = req.method() == axum::http::Method::HEAD;
    // 归一：去首尾斜杠（`/` → 空串 → 阶段 2 拼 `index.html` 命中根 index）
    let path = raw.trim_matches('/').to_owned();

    // 阶段一：扁平 .html（拒绝 ParentDir 段，防穿越）
    if !path.is_empty() {
        let flat = format!("{path}.html");
        if let Some(file) = read_static(&root, &flat, accepted, head_only).await {
            return Ok(file.into_response());
        }
    }

    // 阶段二：目录式 index.html（含 `/` 根路径）
    let dir_index = if path.is_empty() {
        "index.html".to_owned()
    } else {
        format!("{path}/index.html")
    };
    if let Some(file) = read_static(&root, &dir_index, accepted, head_only).await {
        return Ok(file.into_response());
    }

    // 阶段三之前：静态资源缺失必须 404，绝不回退 app.html（P2，独立复核 2026-12-08）。
    //
    // 回退 HTML 会把「图片/清单/脚本不存在」变成「拿到一段 HTML」：浏览器解码图片
    // 报错、`fetch` 成功但 `json()` 抛解析异常、脚本因 MIME 被拒。这类错误比 404
    // 难定位得多。判定只看「是否静态资源」——SPA 客户端路由（/app、/foo/bar 这类
    // 无扩展名路径）仍然走 app.html。
    if is_static_asset_path(&path) {
        return Ok(StatusCode::NOT_FOUND.into_response());
    }

    // 阶段三：SPA fallback（缓存头由外层 cache_and_mime middleware 统一处理）
    // 用 app.html 而非 index.html：后者是预渲染的报纸头版（`/` 的真实产物）。
    //
    // 例外（2026-12-08 Milestone B）：SvelteKit 的数据端点（`__data.json`）在
    // 阅读站不 hydration，已被构建期清理（scripts/postbuild-clean.ts）。
    // 若仍有人请求，必须给 404，绝不能返回 app.html——客户端路由器会把 HTML
    // 当 JSON 解析，得到的是难以定位的解析错误，而不是「路由不存在」。
    if path.ends_with("__data.json") {
        return Ok(StatusCode::NOT_FOUND.into_response());
    }
    match ServeFile::new(root.join("app.html"))
        .precompressed_br()
        .precompressed_gzip()
        .oneshot(req)
        .await
    {
        Ok(resp) => Ok(resp.into_response()),
        Err(_) => Ok(StatusCode::NOT_FOUND.into_response()),
    }
}

/// 请求路径是否属于「静态资源」（缺失时应 404，而不是 SPA fallback）。
///
/// 两类判定（与 `http_cache::cache_control_for` 的路径矩阵互补）：
/// - 已知静态目录：`/assets`、`/fonts`、`/reader`、`/search-index`、`/_app`、
///   `/pwa-*`、`/og-*`、`/tools`、`/demos`、`/skill-graph`、`/cdn-media`；
/// - 已知静态扩展名：JS/CSS/图片/字体/JSON/Markdown/地图等。
///
/// 两个刻意排除：
/// - `/app/**` 是 SPA 客户端路由命名空间（`/app/github/repo/owner/my.repo` 里
///   的点是仓库名的一部分，不是扩展名）。先短路返回 false，避免把带点仓库名
///   误判成静态资源而 404。
/// - `.html`：预渲染页的 `.html` 直链若缺失，回退 app.html 与 SvelteKit 的
///   SPA 行为一致（客户端会渲染 NotFound），不算资源类型错误。
fn is_static_asset_path(path: &str) -> bool {
    if path == "app" || path.starts_with("app/") {
        return false;
    }
    const STATIC_PREFIXES: [&str; 11] = [
        "assets/",
        "fonts/",
        "reader/",
        "reader3d/",
        "reader-environment/",
        "search-index/",
        "_app/",
        "tools/",
        "demos/",
        "skill-graph/",
        "cdn-media/",
    ];
    if STATIC_PREFIXES
        .iter()
        .any(|prefix| path.starts_with(prefix))
    {
        return true;
    }
    if path.starts_with("pwa-") || path.starts_with("og-") {
        return true;
    }

    const STATIC_EXTENSIONS: [&str; 27] = [
        "js",
        "mjs",
        "css",
        "json",
        "map",
        "md",
        "txt",
        "xml",
        "webmanifest",
        "png",
        "jpg",
        "jpeg",
        "gif",
        "svg",
        "ico",
        "webp",
        "avif",
        "gltf",
        "bin",
        "hdr",
        "woff",
        "woff2",
        "ttf",
        "otf",
        "mp4",
        "webm",
        "pdf",
    ];
    match path.rsplit_once('.') {
        Some((_, extension)) => STATIC_EXTENSIONS
            .iter()
            .any(|known| extension.eq_ignore_ascii_case(known)),
        None => false,
    }
}

/// 预压缩协商（Accept-Encoding → .br / .gz 变体）。
///
/// ServeDir 的 precompressed 走 `tower_http::content_encoding`（完整 q 值解析）；
/// 本 fallback 是手写路径，必须复用同一语义的最小实现，否则「ServeDir 命中 br、
/// fallback 命中原文」会让同一站在两种压缩口径下抖。
mod precompressed {
    use axum::http::HeaderMap;

    /// 客户端接受的预压缩档位（按服务端偏好排好序：br 优于 gzip）。
    #[derive(Clone, Copy, Debug, Default)]
    pub struct Accepted {
        br: bool,
        gzip: bool,
    }

    impl Accepted {
        pub fn from_headers(headers: &HeaderMap) -> Self {
            // 显式条目与通配分开记账：`br;q=0, *` 里通配不能把显式拒绝覆盖回去。
            // RFC 9110 §12.5.3：按编码名匹配，最具体的条目优先；通配只作用于
            // 「没有显式条目」的编码。最终求值与列表顺序无关。
            let mut explicit_br: Option<bool> = None;
            let mut explicit_gzip: Option<bool> = None;
            let mut wildcard = false;
            for value in headers.get_all(axum::http::header::ACCEPT_ENCODING).iter() {
                let Ok(value) = value.to_str() else { continue };
                for item in value.split(',') {
                    let mut parts = item.splitn(2, ';');
                    let coding = parts.next().unwrap_or("").trim().to_ascii_lowercase();
                    let q = parts
                        .next()
                        .and_then(|param| param.trim().strip_prefix("q="))
                        .and_then(|q| q.trim().parse::<f32>().ok())
                        .unwrap_or(1.0);
                    let allowed = q > 0.0;
                    match coding.as_str() {
                        "br" => explicit_br = Some(allowed),
                        "gzip" | "x-gzip" => explicit_gzip = Some(allowed),
                        "*" => wildcard = allowed,
                        _ => {}
                    }
                }
            }
            Self {
                br: explicit_br.unwrap_or(wildcard),
                gzip: explicit_gzip.unwrap_or(wildcard),
            }
        }

        /// 服务端偏好顺序：br → gzip（br 在文本上普遍再省 15–20%）。
        pub fn variants(self) -> impl Iterator<Item = (&'static str, &'static str)> {
            let br = self.br.then_some(("br", ".br"));
            let gzip = self.gzip.then_some(("gzip", ".gz"));
            br.into_iter().chain(gzip)
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use axum::http::HeaderValue;

        fn accepted(value: &str) -> Vec<(&'static str, &'static str)> {
            let mut headers = HeaderMap::new();
            headers.insert(
                header_name("accept-encoding"),
                HeaderValue::from_str(value).unwrap(),
            );
            Accepted::from_headers(&headers).variants().collect()
        }

        fn header_name(name: &str) -> axum::http::HeaderName {
            axum::http::HeaderName::from_bytes(name.as_bytes()).unwrap()
        }

        #[test]
        fn br_preferred_over_gzip() {
            assert_eq!(accepted("gzip, br"), vec![("br", ".br"), ("gzip", ".gz")]);
            // 顺序不影响服务端偏好（两边 q 相同）
            assert_eq!(accepted("br, gzip"), vec![("br", ".br"), ("gzip", ".gz")]);
        }

        #[test]
        fn single_encoding() {
            assert_eq!(accepted("gzip"), vec![("gzip", ".gz")]);
            assert_eq!(accepted("br"), vec![("br", ".br")]);
            assert_eq!(accepted("identity"), Vec::new());
            assert_eq!(accepted(""), Vec::new());
        }

        #[test]
        fn zero_quality_is_a_refusal() {
            assert_eq!(accepted("br;q=0, gzip"), vec![("gzip", ".gz")]);
            assert_eq!(accepted("br;q=0.000, gzip;q=0"), Vec::new());
            // P2（独立复核 2026-12-08）：显式 q=0 必须压过通配，
            // 且与书写顺序无关（`*` 在前/在后都不能把 br 放回来）。
            assert_eq!(accepted("br;q=0, *"), vec![("gzip", ".gz")]);
            assert_eq!(accepted("*;q=1, br;q=0"), vec![("gzip", ".gz")]);
            assert_eq!(accepted("gzip;q=0, *"), vec![("br", ".br")]);
            assert_eq!(accepted("br;q=0, gzip;q=0, *"), Vec::new());
        }

        #[test]
        fn wildcard_covers_both() {
            assert_eq!(accepted("*"), vec![("br", ".br"), ("gzip", ".gz")]);
            assert_eq!(accepted("*;q=1"), vec![("br", ".br"), ("gzip", ".gz")]);
        }

        #[test]
        fn case_and_spacing_tolerated() {
            assert_eq!(
                accepted("  BR ; q=0.8 , GZip "),
                vec![("br", ".br"), ("gzip", ".gz")]
            );
            // x-gzip 是 gzip 的历史别名
            assert_eq!(accepted("x-gzip"), vec![("gzip", ".gz")]);
        }
    }
}

/// 预压缩变体名（`br`/`gzip` → 扩展名）在 serve 侧与测试共用，避免两处字符串。
const PRECOMPRESSED_EXTENSIONS: [(&str, &str); 2] = [("br", ".br"), ("gzip", ".gz")];

/// fallback 的文件响应：读原文或预压缩变体，带上 Last-Modified / Content-Encoding。
///
/// 与 `ServeDir` 的关键差异（必须对齐）：MIME 由**原始路径**推断（`.br/.gz` 是
/// 传输编码不是内容类型）；压缩变体缺失时回退原文而不是 404。
///
/// `head_only`：HEAD 请求不能读正文（读 40KB HTML 只为算一个长度是浪费，
/// 且对 /pages/** 全站扫描会是放大攻击面）。`Content-Length` 用元数据填。
/// 也**不**声明 `Accept-Ranges`：本路径不实现 Range（HTML/markdown 不需要），
/// 声明了却不兑现会让客户端（尤其 iOS 视频/字体预取）拿到整包而以为拿到分段。
async fn read_static(
    root: &Path,
    rel: &str,
    accepted: precompressed::Accepted,
    head_only: bool,
) -> Option<Response> {
    let rel_path = PathBuf::from(rel);
    if rel_path
        .components()
        .any(|c| matches!(c, Component::ParentDir | Component::RootDir))
    {
        return None;
    }
    let absolute = root.join(&rel_path);
    let original = tokio::fs::metadata(&absolute).await.ok()?;
    if !original.is_file() {
        return None;
    }

    let mut encoding: Option<&'static str> = None;
    let mut body_meta = original.clone();
    let mut bytes = None;
    for (name, extension) in accepted.variants() {
        debug_assert!(PRECOMPRESSED_EXTENSIONS.contains(&(name, extension)));
        let variant = PathBuf::from(format!("{}{extension}", absolute.display()));
        if let Ok(meta) = tokio::fs::metadata(&variant).await {
            if meta.is_file() {
                encoding = Some(name);
                body_meta = meta;
                if !head_only {
                    match tokio::fs::read(&variant).await {
                        Ok(read) => bytes = Some(read),
                        // 变体存在但读不了（权限/损坏）：退回原文，不能假装命中
                        Err(_) => {
                            encoding = None;
                            body_meta = original.clone();
                        }
                    }
                }
                break;
            }
        }
    }
    if !body_meta.is_file() {
        return None;
    }

    let mime = mime_guess::from_path(&rel_path).first_or_octet_stream();
    let (body, body_len) = match bytes {
        Some(body) => {
            let len = body.len();
            (axum::body::Body::from(body), len)
        }
        None if head_only => (axum::body::Body::empty(), body_meta.len() as usize),
        None => {
            let body = tokio::fs::read(&absolute).await.ok()?;
            let len = body.len();
            (axum::body::Body::from(body), len)
        }
    };

    let mut response = Response::new(body);
    {
        let headers = response.headers_mut();
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_str(mime.as_ref()).ok()?,
        );
        headers.insert(header::CONTENT_LENGTH, HeaderValue::from(body_len));
        if let Some(encoding) = encoding {
            headers.insert(header::CONTENT_ENCODING, HeaderValue::from_static(encoding));
        }
        if let Ok(modified) = body_meta.modified() {
            if let Ok(value) = HeaderValue::from_str(&httpdate::fmt_http_date(modified)) {
                headers.insert(header::LAST_MODIFIED, value);
            }
        }
    }
    Some(response)
}

/// 缓存矩阵 + 协商 + MIME 修正（Router::layer，**最外层**——必须看到
/// CompressionLayer 处理后的最终表示，否则 ETag 会把压缩前后的字节混为一谈）：
/// - 路径 → Cache-Control 见 `http_cache::cache_control_for`（单一事实源）
/// - 参与编码协商的响应补 `Vary: Accept-Encoding`
/// - 带 Last-Modified 的响应生成弱 ETag，并按 `If-None-Match` / `If-Modified-Since`
///   返回 304（保留验证器与缓存策略，去掉正文相关头）
/// - `.md` → 显式 text/markdown（覆盖 mime_guess 的不可靠推断）
async fn cache_and_mime(req: Request<axum::body::Body>, next: Next) -> Response {
    let path = req.uri().path().to_owned();
    let range_request = req.headers().contains_key(header::RANGE);
    let if_none_match = req
        .headers()
        .get(header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let if_modified_since = req
        .headers()
        .get(header::IF_MODIFIED_SINCE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let cacheable_method =
        req.method() == axum::http::Method::GET || req.method() == axum::http::Method::HEAD;

    let mut resp = next.run(req).await;
    let status = resp.status();
    let headers = resp.headers_mut();

    // MIME 修正先于缓存判定（不影响 Cache-Control，但让 ETag/内容类型口径一致）
    if path.ends_with(".md") {
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("text/markdown; charset=utf-8"),
        );
        // raw markdown 是 HTML 页面的同源副本：对搜索引擎去重（canonical 在 HTML 页），
        // 但保留可抓取性给 LLM/AI 爬虫直接读取（2026-11-28 GEO）。
        if path.starts_with("/pages/raw/") {
            headers.insert("x-robots-tag", HeaderValue::from_static("noindex, follow"));
        }
    }

    if path.ends_with(".hdr") {
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("image/vnd.radiance"),
        );
    }
    if path.ends_with(".gltf") {
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("model/gltf+json"),
        );
    }
    if path.ends_with(".bin") {
        headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/octet-stream"),
        );
    }

    // 非 2xx（404/405/503…）不套缓存矩阵（P2 收口，独立复核 2026-12-08）。
    //
    // 缓存矩阵是「路径 → 策略」，不区分响应结果：缺失的 `/_app/immutable/x.css`
    // 会带着 `max-age=31536000, immutable` 的 404 返回，CDN/浏览器可能把
    // 「这个路径不存在」钉住一年；等文件真的发布上来，用户仍看不到。
    // 错误响应统一 no-store，语义是「这次没拿到，不要记」。
    if status.is_client_error() || status.is_server_error() {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
        return resp;
    }

    // 空间档案室目录是 HTML 月页的机器可读副本，不是可索引页面：
    // 精确路径加 noindex，允许 follow（索引页里的月份链接仍可被抓取）。
    if path == "/reader/catalog.json" {
        headers.insert("x-robots-tag", HeaderValue::from_static("noindex, follow"));
    }

    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(http_cache::cache_control_for(&path)),
    );

    // 预压缩命中时 CompressionLayer 不会补 Vary（它对带 Content-Encoding 的响应直接放过），
    // 由这里统一补齐；实时压缩路径已有 Vary，不重复追加。
    if http_cache::needs_vary(headers)
        && !headers.get_all(header::VARY).iter().any(|value| {
            value
                .to_str()
                .map(|text| text.to_ascii_lowercase().contains("accept-encoding"))
                .unwrap_or(false)
        })
    {
        headers.append(header::VARY, HeaderValue::from_static("accept-encoding"));
    }

    if let Some(etag) = http_cache::weak_etag(headers) {
        headers.insert(header::ETAG, etag);
    }

    // 条件请求只在 200 + 非 Range 上生效：Range 请求命中 206 已被上游改写，
    // 用 304 顶替会破坏分段下载语义（媒体/字体客户端依赖字节偏移）。
    if cacheable_method
        && !range_request
        && resp.status() == StatusCode::OK
        && !resp.headers().contains_key(header::CONTENT_RANGE)
    {
        let not_modified = match (&if_none_match, resp.headers().get(header::ETAG)) {
            // RFC 9110 §13.1.2：有 If-None-Match 时忽略 If-Modified-Since
            (Some(candidate), Some(current)) => current
                .to_str()
                .map(|current| http_cache::if_none_match_hit(candidate, current))
                .unwrap_or(false),
            (Some(_), None) => false,
            (None, _) => match (
                &if_modified_since,
                resp.headers().get(header::LAST_MODIFIED),
            ) {
                (Some(since), Some(last_modified)) => {
                    match (
                        httpdate::parse_http_date(since),
                        last_modified
                            .to_str()
                            .ok()
                            .and_then(|v| httpdate::parse_http_date(v).ok()),
                    ) {
                        (Ok(since), Some(modified)) => {
                            // 秒级截断：mtime 带亚秒，直接比较会让「同一秒内」永远判为已修改
                            let since = since
                                .duration_since(std::time::UNIX_EPOCH)
                                .map(|d| d.as_secs())
                                .unwrap_or(0);
                            let modified = modified
                                .duration_since(std::time::UNIX_EPOCH)
                                .map(|d| d.as_secs())
                                .unwrap_or(0);
                            modified <= since
                        }
                        _ => false,
                    }
                }
                _ => false,
            },
        };
        if not_modified {
            http_cache::strip_body_headers(resp.headers_mut());
            *resp.status_mut() = StatusCode::NOT_MODIFIED;
            *resp.body_mut() = axum::body::Body::empty();
        }
    }
    resp
}

#[cfg(test)]
mod tests {
    use super::http_cache::{IMMUTABLE_ONE_YEAR, NO_CACHE, NO_STORE};
    use super::*;
    use std::collections::HashMap;

    // ---- r6 P1-2：主 PORT 解析（0 与非法值一律拒绝） ----

    #[test]
    fn parse_port_matrix() {
        assert_eq!(parse_port(None).unwrap(), 8080);
        assert_eq!(parse_port(Some(String::new())).unwrap(), 8080);
        assert_eq!(parse_port(Some("  ".to_owned())).unwrap(), 8080);
        assert_eq!(parse_port(Some("8080".to_owned())).unwrap(), 8080);
        assert_eq!(parse_port(Some(" 9090 ".to_owned())).unwrap(), 9090);
        assert_eq!(parse_port(Some("1".to_owned())).unwrap(), 1);
        assert_eq!(parse_port(Some("65535".to_owned())).unwrap(), 65535);
        // r6 P1-2 核心：0 拒绝
        let err = parse_port(Some("0".to_owned())).expect_err("PORT=0 必须拒绝");
        assert!(err.contains("PORT=0"), "错误信息必须指认字段：{err}");
        // 非法值拒绝
        assert!(parse_port(Some("not-a-port".to_owned())).is_err());
        assert!(parse_port(Some("-1".to_owned())).is_err());
        assert!(parse_port(Some("65536".to_owned())).is_err());
        // 空白由 trim 收敛：合法数字带尾随换行照常放行
        assert_eq!(parse_port(Some("8080\n".to_owned())).unwrap(), 8080);
    }

    // ---- r6 P1-8：pinned 预算 checked——极端 manifest 数据溢出必须失败 ----

    #[test]
    fn pinned_budget_overflow_fails() {
        let mut cfg: config::Config =
            toml::from_str(include_str!("../config.example.toml")).unwrap();
        cfg.pinned.keys = vec!["x/1970-01/a.jpg".to_owned(), "x/1970-01/b.jpg".to_owned()];
        let idx = manifest::ManifestIndex::new_for_test_full(
            1,
            HashMap::from([
                (
                    "x/1970-01/a.jpg".to_owned(),
                    manifest::MediaObject {
                        volume: "v".to_owned(),
                        offset: 0,
                        size: u64::MAX,
                        sha256: "0".repeat(64),
                        content_type: "image/jpeg".to_owned(),
                    },
                ),
                (
                    "x/1970-01/b.jpg".to_owned(),
                    manifest::MediaObject {
                        volume: "v".to_owned(),
                        offset: 0,
                        size: 1,
                        sha256: "0".repeat(64),
                        content_type: "image/jpeg".to_owned(),
                    },
                ),
            ]),
            HashMap::new(),
            HashMap::new(),
            String::new(),
        );
        let err = check_pinned_budget(&cfg, &idx).expect_err("合计溢出必须失败");
        assert!(err.contains("溢出"), "{err}");
    }

    // ---- Milestone B：缓存矩阵 + 预压缩 + 协商（真实 Router 集成测试） ----
    //
    // 这里不走真实端口：`Router::oneshot` 直接跑完整中间件链，能覆盖
    // 「ServeDir 命中 / fallback 命中 / 压缩层 / 缓存层」四种组合的真实行为。
    // 站点产物用临时目录现场构造（不依赖 build/，测试可在新机器独立运行）。

    mod milestone_b {
        use super::*;
        use axum::body::Body;
        use http_body_util::BodyExt;
        use std::path::PathBuf;
        use tower::ServiceExt;

        /// 临时站点根：调用方负责放进 `tempfile` 风格的唯一目录并清理。
        struct SiteRoot {
            dir: PathBuf,
        }

        impl SiteRoot {
            fn new(label: &str) -> Self {
                // 不用 std::env::temp_dir() 一条路：部分 CI/沙箱把 /tmp 设为只读，
                // 测试要在任何环境可跑。优先 cargo 的 manifest 目录下 target/（
                // 一定有写权，且会被 cargo clean 一并清掉），其次才是系统临时目录。
                let unique = format!(
                    "gaubee-static-server-{label}-{}-{}",
                    std::process::id(),
                    std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| d.as_nanos())
                        .unwrap_or(0)
                );
                let candidates = [
                    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/test-tmp"),
                    std::env::temp_dir(),
                ];
                let mut dir = None;
                for base in candidates {
                    let candidate = base.join(&unique);
                    if std::fs::create_dir_all(&candidate).is_ok() {
                        dir = Some(candidate);
                        break;
                    }
                }
                let dir = dir.expect("找不到可写的测试站点根（target 与 tmp 都不可写）");
                Self { dir }
            }

            fn write(&self, rel: &str, bytes: &[u8]) {
                // 调用方习惯写 URL 形态（前导 `/`），PathBuf::join 会把前导 `/` 当
                // 绝对路径（直接逃出站点根）——必须先归一。
                let path = self.dir.join(rel.trim_start_matches('/'));
                if let Some(parent) = path.parent() {
                    std::fs::create_dir_all(parent).expect("创建子目录");
                }
                std::fs::write(path, bytes).expect("写测试文件");
            }

            /// 写一个「已预压缩」的变体：内容必须是真实的 br/gzip 流，
            /// 否则客户端解压会失败（用固定短字节做压缩，验证的是协商与头部）。
            fn write_variant(&self, rel: &str, extension: &str, body: &[u8]) {
                let compressed = match extension {
                    ".gz" => gzip_bytes(body),
                    ".br" => br_bytes(body),
                    _ => panic!("未支持的预压缩扩展名 {extension}"),
                };
                self.write(&format!("{rel}{extension}"), &compressed);
            }
        }

        impl Drop for SiteRoot {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.dir);
            }
        }

        /// 极简 gzip：固定字典 + 无压缩级别（流合法即够用，测试不关心体积）。
        fn gzip_bytes(body: &[u8]) -> Vec<u8> {
            use std::io::Write;
            let mut out = Vec::new();
            {
                let mut encoder =
                    flate2::write::GzEncoder::new(&mut out, flate2::Compression::none());
                encoder.write_all(body).expect("gzip 写入");
                encoder.finish().expect("gzip 结束");
            }
            out
        }

        /// 极简 br：`brotli` crate 的一次性压缩入口（产出合法流，压缩率不重要）。
        fn br_bytes(body: &[u8]) -> Vec<u8> {
            let mut out = Vec::new();
            brotli::BrotliCompress(
                &mut &body[..],
                &mut out,
                &brotli::enc::BrotliEncoderParams::default(),
            )
            .expect("brotli 压缩");
            out
        }

        fn get(path: &str) -> Request<Body> {
            Request::builder().uri(path).body(Body::empty()).unwrap()
        }

        fn get_with(path: &str, headers: &[(&str, &str)]) -> Request<Body> {
            let mut builder = Request::builder().uri(path);
            for (name, value) in headers {
                builder = builder.header(*name, *value);
            }
            builder.body(Body::empty()).unwrap()
        }

        async fn body_bytes(response: Response) -> Vec<u8> {
            response
                .into_body()
                .collect()
                .await
                .expect("读响应体")
                .to_bytes()
                .to_vec()
        }

        fn header_str<'a>(response: &'a Response, name: &str) -> Option<&'a str> {
            response.headers().get(name).and_then(|v| v.to_str().ok())
        }

        /// 站点骨架：头版 / 文章 / 哈希资产 / 预压缩变体 / sw.js / 搜索索引。
        fn site() -> SiteRoot {
            let root = SiteRoot::new("milestone-b");
            root.write(
                "index.html",
                b"<!doctype html><title>front</title><p>paper</p>",
            );
            root.write("pages.html", b"<!doctype html><title>feed</title>");
            root.write("app.html", b"<!doctype html><title>spa</title>");
            root.write("sw.js", b"const CACHE_VERSION = 'v1';");
            root.write("_app/immutable/entry/app.A1b2C3.js", b"console.log('app');");
            root.write(
                "/assets/article-0017/tianjing1.jpg",
                b"\xff\xd8\xff\xe0binary-image-placeholder",
            );
            root.write("/fonts/misans-regular.latin.woff2", b"wOF2-placeholder");
            root.write("/search-index/manifest.json", br#"{"version":1}"#);
            root.write("/reader/reader-island.js", b"export const boot = () => {};");
            root.write("/reader/chunk-2g6o13Rq.js", b"export const x = 1;");
            root.write("/reader-environment/hawaii_lava_beach_1k.hdr", b"#?RADIANCE\n");
            root.write(
                "/pages/raw/articles/0001.x.md",
                "---\ntitle: 测试\n---\n正文\n".as_bytes(),
            );

            // 头版同时提供 .br 与 .gz：br 优先。变体必须是原文的真实压缩流，
            // 否则「协商命中但解不开」会被测试掩盖。
            root.write_variant(
                "index.html",
                ".br",
                b"<!doctype html><title>front</title><p>paper</p>",
            );
            root.write_variant(
                "index.html",
                ".gz",
                b"<!doctype html><title>front</title><p>paper</p>",
            );
            // 文章页只有 .gz：客户端接受 br+gzip 但必须回退到 gzip
            root.write_variant("pages.html", ".gz", b"<!doctype html><title>feed</title>");
            // 哈希资产只有 .br
            root.write_variant(
                "_app/immutable/entry/app.A1b2C3.js",
                ".br",
                b"console.log('app');",
            );
            root
        }

        fn app_for(root: &SiteRoot) -> Router {
            build_main_app(root.dir.clone())
        }

        #[tokio::test]
        async fn html_stays_no_cache_but_gains_etag() {
            let root = site();
            let app = app_for(&root);
            let response = app.oneshot(get("/pages")).await.unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(header_str(&response, "cache-control"), Some(NO_CACHE));
            // 必须带验证器（弱 ETag 由 Last-Modified 派生）
            let etag = header_str(&response, "etag").expect("HTML 必须带 ETag");
            assert!(etag.starts_with("W/\""), "{etag}");
            assert!(header_str(&response, "last-modified").is_some());
            // 内容协商过的响应必须声明 Vary
            assert_eq!(
                header_str(&response, "vary").map(str::to_ascii_lowercase),
                Some("accept-encoding".to_owned())
            );
        }

        #[tokio::test]
        async fn hashed_asset_is_immutable_and_brotli_preferred() {
            let root = site();
            let app = app_for(&root);
            let response = app
                .clone()
                .oneshot(get_with(
                    "/_app/immutable/entry/app.A1b2C3.js",
                    &[("accept-encoding", "gzip, br")],
                ))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(
                header_str(&response, "cache-control"),
                Some(IMMUTABLE_ONE_YEAR)
            );
            assert_eq!(header_str(&response, "content-encoding"), Some("br"));
            assert_eq!(
                header_str(&response, "content-type"),
                Some("text/javascript"),
                ".br 变体必须用原始路径推断 MIME"
            );

            let response = app
                .oneshot(get("/_app/immutable/entry/app.A1b2C3.js"))
                .await
                .unwrap();
            // 不接受压缩时返回 identity，且没有 Content-Encoding
            assert!(header_str(&response, "content-encoding").is_none());
        }

        #[tokio::test]
        async fn radiance_environment_asset_uses_hdr_mime() {
            let root = site();
            let app = app_for(&root);
            let response = app
                .oneshot(get("/reader-environment/hawaii_lava_beach_1k.hdr"))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(
                header_str(&response, "content-type"),
                Some("image/vnd.radiance")
            );
            assert_eq!(body_bytes(response).await, b"#?RADIANCE\n");
        }

        #[tokio::test]
        async fn reader3d_models_and_textures_have_explicit_mime_and_long_cache() {
            let root = SiteRoot::new("reader3d-assets");
            root.write("reader3d/models/sample/model.gltf", br#"{"asset":{"version":"2.0"}}"#);
            root.write("reader3d/models/sample/model.bin", b"binary-buffer");
            root.write("reader3d/textures/deck.avif", b"avif-bytes");
            root.write("reader-environment/hawaii_lava_beach_4k.avif", b"sky-bytes");
            root.write("app.html", b"<html>spa</html>");
            let app = build_main_app(root.dir.clone());

            for path in [
                "/reader3d/models/sample/model.gltf",
                "/reader3d/models/sample/model.bin",
                "/reader3d/textures/deck.avif",
                "/reader-environment/hawaii_lava_beach_4k.avif",
            ] {
                let response = app.clone().oneshot(get(path)).await.unwrap();
                assert_eq!(response.status(), StatusCode::OK, "{path}");
                assert_eq!(
                    header_str(&response, "cache-control"),
                    Some("public, max-age=2592000, stale-while-revalidate=86400"),
                    "{path} 应使用稳定文件媒体长缓存"
                );
            }

            let gltf = app.clone().oneshot(get("/reader3d/models/sample/model.gltf")).await.unwrap();
            assert_eq!(
                header_str(&gltf, "content-type"),
                Some("model/gltf+json")
            );
            let bin = app.clone().oneshot(get("/reader3d/models/sample/model.bin")).await.unwrap();
            assert_eq!(
                header_str(&bin, "content-type"),
                Some("application/octet-stream")
            );
            let missing = app.oneshot(get("/reader3d/models/missing.gltf")).await.unwrap();
            assert_eq!(missing.status(), StatusCode::NOT_FOUND);
            assert_eq!(header_str(&missing, "cache-control"), Some("no-store"));
        }

        #[tokio::test]
        async fn gzip_fallback_when_brotli_variant_missing() {
            let root = site();
            let app = app_for(&root);
            let response = app
                .clone()
                .oneshot(get_with("/pages.html", &[("accept-encoding", "gzip, br")]))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(
                header_str(&response, "content-encoding"),
                Some("gzip"),
                "只有 .gz 时必须回退到 gzip 而不是 identity"
            );
            // 同一 URL 的 gzip 与 identity 是不同表示 → ETag 必须不同
            let gzip_etag = header_str(&response, "etag").expect("ETag").to_owned();
            let identity = app.oneshot(get("/pages.html")).await.unwrap();
            let identity_etag = header_str(&identity, "etag").expect("ETag").to_owned();
            assert_ne!(gzip_etag, identity_etag);
        }

        #[tokio::test]
        async fn fallback_path_serves_precompressed_brotli() {
            // `/pages` 在站点里只有 pages.html（fallback 阶段一），
            // 而 pages.html 只有 .gz —— 说明 fallback 也走了预压缩协商。
            let root = site();
            let app = app_for(&root);
            let response = app
                .oneshot(get_with("/pages", &[("accept-encoding", "br, gzip")]))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(header_str(&response, "content-encoding"), Some("gzip"));
            assert_eq!(header_str(&response, "content-type"), Some("text/html"));

            // 根路径 `/` 走 fallback 阶段二（index.html），有 .br → br
            let response = app_for(&root)
                .oneshot(get_with("/", &[("accept-encoding", "br, gzip")]))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(header_str(&response, "content-encoding"), Some("br"));
            assert_eq!(header_str(&response, "content-type"), Some("text/html"));
            // 解压后必须真的是原文（不是把 .br 当正文塞回去）
            let raw = br_decompress(&body_bytes(response).await);
            assert!(String::from_utf8(raw).unwrap().contains("paper"));
        }

        #[tokio::test]
        async fn identity_request_returns_original_bytes() {
            let root = site();
            let app = app_for(&root);
            let response = app.oneshot(get("/")).await.unwrap();
            assert!(header_str(&response, "content-encoding").is_none());
            let body = body_bytes(response).await;
            assert!(String::from_utf8(body).unwrap().contains("paper"));
        }

        #[tokio::test]
        async fn precompressed_missing_falls_back_to_runtime_compression() {
            // 完全没有任何 .br/.gz 的站点：CompressionLayer 必须兜底实时压缩
            let root = SiteRoot::new("runtime-compression");
            let mut html = String::new();
            for i in 0..500 {
                html.push_str(&format!("<p>段落 {i} 压缩测试</p>\n"));
            }
            root.write("index.html", html.as_bytes());
            let app = build_main_app(root.dir.clone());

            let response = app
                .clone()
                .oneshot(get_with("/", &[("accept-encoding", "br")]))
                .await
                .unwrap();
            assert_eq!(header_str(&response, "content-encoding"), Some("br"));
            let compressed = body_bytes(response).await;
            assert!(compressed.len() < html.len(), "实时压缩必须真的变小");
            let raw = br_decompress(&compressed);
            assert!(String::from_utf8(raw).unwrap().contains("段落 499"));

            // gzip 同样兜底
            let response = app
                .oneshot(get_with("/", &[("accept-encoding", "gzip")]))
                .await
                .unwrap();
            assert_eq!(header_str(&response, "content-encoding"), Some("gzip"));
        }

        #[tokio::test]
        async fn service_worker_is_no_store() {
            let root = site();
            let app = app_for(&root);
            let response = app.oneshot(get("/sw.js")).await.unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(header_str(&response, "cache-control"), Some(NO_STORE));
        }

        #[tokio::test]
        async fn stable_media_is_long_lived_with_swr_and_not_immutable() {
            let root = site();
            let app = app_for(&root);
            // 注意：/reader/reader-island.{js,css} 与 /reader/spatial-room.js 是「文件名
            // 稳定但每次构建都变」的入口，必须 no-cache；/reader/chunk-<hash>.js 带内容
            // 哈希，属 immutable。两者都不在此列（各有专门用例）。
            for (path, content_type) in [
                ("/assets/article-0017/tianjing1.jpg", Some("image/jpeg")),
                ("/fonts/misans-regular.latin.woff2", Some("font/woff2")),
                ("/search-index/manifest.json", Some("application/json")),
            ] {
                let response = app.clone().oneshot(get(path)).await.unwrap();
                let cache_control = header_str(&response, "cache-control")
                    .unwrap_or_else(|| panic!("{path} 缺少 Cache-Control"));
                assert!(
                    !cache_control.contains("immutable"),
                    "{path} 文件名不含内容哈希，不能承诺 immutable（当前：{cache_control}）"
                );
                assert!(
                    cache_control.contains("max-age"),
                    "{path} 应有明确 max-age（当前：{cache_control}）"
                );
                if let Some(expected) = content_type {
                    assert_eq!(
                        header_str(&response, "content-type"),
                        Some(expected),
                        "{path}"
                    );
                }
            }
            // 图片不压缩 → 不需要 Vary
            let response = app
                .oneshot(get("/assets/article-0017/tianjing1.jpg"))
                .await
                .unwrap();
            assert!(header_str(&response, "vary").is_none());
        }

        #[tokio::test]
        async fn reader_chunk_and_entry_files_have_opposite_policies() {
            let root = SiteRoot::new("reader-policies");
            root.write("/reader/chunk-2g6o13Rq.js", b"export const x = 1;");
            root.write("/reader/reader-island.js", b"export const boot = () => {};");
            root.write("/reader/reader-island.css", b".pswp{}");
            root.write("/reader/spatial-room.js", b"export const mount = () => {};");
            root.write("/reader/villa-runtime.js", b"export const createVillaScene = () => ({});");
            let app = app_for(&root);

            // 带内容哈希的按需 chunk：可承诺不可变
            let chunk = app
                .clone()
                .oneshot(get("/reader/chunk-2g6o13Rq.js"))
                .await
                .unwrap();
            assert_eq!(
                header_str(&chunk, "cache-control"),
                Some(IMMUTABLE_ONE_YEAR),
                "chunk-<hash>.js 是内容哈希路径，应 immutable"
            );
            // 入口文件名稳定、构建即变：必须每次协商，否则旧 island 钉在用户身上
            for path in [
                "/reader/reader-island.js",
                "/reader/reader-island.css",
                "/reader/spatial-room.js",
                "/reader/villa-runtime.js",
            ] {
                let response = app.clone().oneshot(get(path)).await.unwrap();
                assert_eq!(
                    header_str(&response, "cache-control"),
                    Some(NO_CACHE),
                    "{path} 必须 no-cache"
                );
                assert!(
                    header_str(&response, "etag").is_some(),
                    "{path} 必须带 ETag"
                );
            }
        }

        #[tokio::test]
        async fn spatial_catalog_is_no_cache_noindex_with_etag() {
            // /reader/catalog.json 落在 `/reader/` 前缀内：若不精确拦截会拿到
            // 30 天 LONG_SWR。发布后目录变化必须立刻可见，同时保留 304 协商。
            let root = SiteRoot::new("spatial-catalog");
            root.write("reader/catalog.json", br#"{"articles":[],"issues":[]}"#);
            root.write("app.html", b"<html>spa</html>");
            let app = build_main_app(root.dir.clone());

            let response = app
                .clone()
                .oneshot(get("/reader/catalog.json"))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(header_str(&response, "cache-control"), Some(NO_CACHE));
            assert_eq!(
                header_str(&response, "x-robots-tag"),
                Some("noindex, follow"),
                "catalog 是机器目录，不能进搜索索引"
            );
            let etag = header_str(&response, "etag")
                .expect("catalog 必须带 ETag")
                .to_owned();

            // 协商命中仍返回 304，且保留 noindex 与缓存策略
            let response = app
                .oneshot(get_with(
                    "/reader/catalog.json",
                    &[("if-none-match", &etag)],
                ))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::NOT_MODIFIED);
            assert_eq!(header_str(&response, "cache-control"), Some(NO_CACHE));
            assert_eq!(
                header_str(&response, "x-robots-tag"),
                Some("noindex, follow")
            );
        }

        #[tokio::test]
        async fn raw_markdown_keeps_text_markdown_and_noindex() {
            let root = site();
            let app = app_for(&root);
            let response = app
                .oneshot(get("/pages/raw/articles/0001.x.md"))
                .await
                .unwrap();
            assert_eq!(
                header_str(&response, "content-type"),
                Some("text/markdown; charset=utf-8")
            );
            assert_eq!(
                header_str(&response, "x-robots-tag"),
                Some("noindex, follow")
            );
            assert_eq!(header_str(&response, "cache-control"), Some(NO_CACHE));
        }

        #[tokio::test]
        async fn conditional_request_returns_304_with_verifiers() {
            let root = site();
            let app = app_for(&root);

            let first = app.clone().oneshot(get("/pages")).await.unwrap();
            let etag = header_str(&first, "etag")
                .expect("首响应必须有 ETag")
                .to_owned();
            let last_modified = header_str(&first, "last-modified")
                .expect("Last-Modified")
                .to_owned();

            // If-None-Match 命中 → 304，且保留验证器 + Cache-Control
            let response = app
                .clone()
                .oneshot(get_with("/pages", &[("if-none-match", &etag)]))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::NOT_MODIFIED);
            assert_eq!(header_str(&response, "cache-control"), Some(NO_CACHE));
            assert_eq!(header_str(&response, "etag"), Some(etag.as_str()));
            assert!(
                header_str(&response, "content-length").is_none(),
                "304 不能带正文长度"
            );
            assert!(body_bytes(response).await.is_empty());

            // 不匹配的 ETag → 200 全量
            let response = app
                .clone()
                .oneshot(get_with("/pages", &[("if-none-match", "W/\"deadbeef\"")]))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);

            // If-Modified-Since 命中（同秒级）→ 304
            let response = app
                .oneshot(get_with("/pages", &[("if-modified-since", &last_modified)]))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::NOT_MODIFIED);
        }

        #[tokio::test]
        async fn conditional_request_respects_encoding_variance() {
            // br 表示与 identity 表示的 ETag 不同 → 用 identity 的 ETag 发条件请求
            // （而本次请求接受 br）必须拿到 200，否则客户端会拿着旧字节当新字节。
            let root = site();
            let app = app_for(&root);
            let identity = app.clone().oneshot(get("/pages.html")).await.unwrap();
            let identity_etag = header_str(&identity, "etag").unwrap().to_owned();

            let response = app
                .oneshot(get_with(
                    "/pages.html",
                    &[
                        ("accept-encoding", "gzip"),
                        ("if-none-match", &identity_etag),
                    ],
                ))
                .await
                .unwrap();
            assert_eq!(
                response.status(),
                StatusCode::OK,
                "gzip 表示不能与 identity 共享 ETag（304 会让客户端缓存错版本）"
            );
        }

        #[tokio::test]
        async fn range_request_is_not_turned_into_304() {
            // 媒体/字体的 Range 请求不能被缓存层顶成 304
            let root = site();
            let app = app_for(&root);
            let response = app
                .clone()
                .oneshot(get("/assets/article-0017/tianjing1.jpg"))
                .await
                .unwrap();
            let etag = header_str(&response, "etag").unwrap().to_owned();

            let response = app
                .oneshot(get_with(
                    "/assets/article-0017/tianjing1.jpg",
                    &[("if-none-match", &etag), ("range", "bytes=0-3")],
                ))
                .await
                .unwrap();
            assert_ne!(response.status(), StatusCode::NOT_MODIFIED);
        }

        #[tokio::test]
        async fn unknown_path_falls_back_to_app_html() {
            let root = site();
            let app = app_for(&root);
            let response = app
                .oneshot(get("/app/github-editor/repo/x/y"))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            // SPA 入口同一份 HTML，也必须 no-cache + ETag（不能因为「兜底」就长缓存）
            assert_eq!(header_str(&response, "cache-control"), Some(NO_CACHE));
            assert!(header_str(&response, "etag").is_some());
            assert!(String::from_utf8(body_bytes(response).await)
                .unwrap()
                .contains("spa"));
        }

        /// P2（独立复核 2026-12-08）：缺失的静态资源必须 404，不能回退 SPA HTML。
        #[tokio::test]
        async fn missing_static_asset_returns_404_not_app_html() {
            let root = site();
            let app = app_for(&root);
            for path in [
                "/assets/_variants/deadbeef/article-x/photo.720.webp",
                "/assets/_variants/manifest.json",
                "/assets/missing.png",
                "/fonts/missing.woff2",
                "/reader/chunk-XXXX.js",
                "/search-index/articles-9999.json",
                "/_app/immutable/assets/2.ZZZ.css",
                "/pwa-999.png",
            ] {
                let response = app.clone().oneshot(get(path)).await.unwrap();
                assert_eq!(
                    response.status(),
                    StatusCode::NOT_FOUND,
                    "{path} 必须是 404（不能拿到 app.html）"
                );
                // 更不能带 HTML 内容类型（客户端会按图片/JSON/MIME 解析失败）
                assert!(
                    header_str(&response, "content-type")
                        .map(|value| !value.contains("text/html"))
                        .unwrap_or(true),
                    "{path} 不应返回 text/html"
                );
                // 错误响应不能套用「路径 → 缓存」矩阵：404 + immutable 会把
                // 「文件不存在」钉住，文件补上来后用户仍看不到（P2 收口）。
                assert_eq!(
                    header_str(&response, "cache-control"),
                    Some("no-store"),
                    "{path} 的 404 必须 no-store"
                );
            }

            // 对照：无扩展名的 SPA 客户端路由仍然回退 app.html
            let response = app
                .clone()
                .oneshot(get("/app/anything/deep"))
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::OK);

            // 带点的 SPA 客户端路由（仓库名可能是 `my.js` / `x.json`）不能误判成静态资源
            for path in [
                "/app/github/repo/owner/my.repo",
                "/app/github-editor/repo/owner/notes.json",
            ] {
                let response = app.clone().oneshot(get(path)).await.unwrap();
                assert_eq!(response.status(), StatusCode::OK, "{path} 应回退 app.html");
            }
        }

        /// 变体清单不是 immutable（稳定文件名，每次构建整体变化）。
        #[tokio::test]
        async fn variant_manifest_is_not_immutable() {
            let root = SiteRoot::new("variant-manifest");
            root.write("assets/_variants/manifest.json", br#"{"version":1}"#);
            root.write("assets/_variants/abcd1234/a/photo.720.webp", b"webp-bytes");
            root.write("app.html", b"<html>spa</html>");
            let app = build_main_app(root.dir.clone());

            let manifest = app
                .clone()
                .oneshot(get("/assets/_variants/manifest.json"))
                .await
                .unwrap();
            assert_eq!(manifest.status(), StatusCode::OK);
            assert_eq!(
                header_str(&manifest, "cache-control"),
                Some("no-cache"),
                "清单必须每次协商"
            );

            // 变体本身仍是一年 immutable
            let variant = app
                .oneshot(get("/assets/_variants/abcd1234/a/photo.720.webp"))
                .await
                .unwrap();
            assert_eq!(variant.status(), StatusCode::OK);
            assert_eq!(
                header_str(&variant, "cache-control"),
                Some("public, max-age=31536000, immutable")
            );
        }

        #[tokio::test]
        async fn head_request_keeps_headers_without_body() {
            let root = site();
            let app = app_for(&root);
            let request = Request::builder()
                .method(axum::http::Method::HEAD)
                .uri("/_app/immutable/entry/app.A1b2C3.js")
                .body(Body::empty())
                .unwrap();
            let response = app.oneshot(request).await.unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(
                header_str(&response, "cache-control"),
                Some(IMMUTABLE_ONE_YEAR)
            );
            assert!(body_bytes(response).await.is_empty());
        }

        #[tokio::test]
        async fn healthz_is_never_cached() {
            let root = site();
            let app = app_for(&root);
            let response = app.oneshot(get("/healthz")).await.unwrap();
            assert_eq!(response.status(), StatusCode::OK);
            assert_eq!(header_str(&response, "cache-control"), Some(NO_CACHE));
        }

        fn br_decompress(bytes: &[u8]) -> Vec<u8> {
            let mut out = Vec::new();
            brotli::BrotliDecompress(&mut &bytes[..], &mut out).expect("brotli 解压");
            out
        }
    }
}
