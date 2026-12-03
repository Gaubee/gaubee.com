# gaubee-x

个人多端工具入口。Rust 内核 + [NSH](https://nsh.dev) 原生 UI，一套代码跑 Android、Windows、macOS、Linux 与 Web（Web 只做部分能力）。

## 当前状态

- [x] NSH Rust 工程启动
- [x] 平台适配器分层（业务只依赖 `platform` trait）
- [x] X 视频解析 + 档位大小 + 下载
- [x] YouTube 解析 + 档位列表（合并 MP4 档位可下载；DASH 分轨待接 MediaMuxer/ffmpeg）
- [x] GitHub 登录（复用 auth.gaubee.com，loopback 回调）
- [x] gaubee.com 工具类应用迁移（收藏 6 / 依赖 3 / X 3 / LLM 估算）
- [~] GitHub 仓库浏览（仓库 + 提交 + 文件 + Issues/PR）；编辑器 / 终端待做
- [ ] 设备联动 / 访客模式

## 目录

```
src/lib.rs              NSH Rust UI（App 根组件）
src/platform/           平台适配层
  mod.rs                Platform / HttpClient / Progress trait
  desktop.rs            macOS / Windows / Linux：reqwest + 本地 Downloads
src/engine/             平台无关的业务
  x.rs                  FxTwitter 解析、HEAD 取大小
  youtube.rs            rusty_ytdl 解析、合并档位筛选
  auth.rs               GitHub 用户校验与 nonce
  browser_login.rs      loopback 授权页与 token 回传
  download.rs           统一落盘与文件名
examples/probe.rs       不开 UI 的 CLI 验证器
```

## 跑

```sh
# 桌面 App（macOS AppKit / Windows Win32 / Linux GTK4）
cargo run

# CLI 验证：解析 + 可选下载第 N 档
cargo run --example probe -- "https://x.com/user/status/123" 0
cargo run --example probe -- "https://www.youtube.com/watch?v=..." 13

# NSH 目标
nsh run --target android
nsh package --target android
```

下载目录：`~/Downloads/gaubee-x/`。

## 测试

```sh
cargo test        # 单元测试 + 无头 UI 测试（真实引擎、真实定时器，不弹窗口）
nsh test          # 先跑 cargo test，再跑 App.test.tsx
```

- `tests/app.rs`：首页应用列表、收藏速查面板打开。
- `tests/tool_apps.rs`：本地 HTTP 夹具驱动收藏 6 个应用、依赖 3 个应用、
  X 3 个应用、LLM 估算与 GitHub 仓库/文件/Issues 浏览的整条 UI 路径，不需要外网，约 2s。
- 各数据地址可用 `GAUBEE_X_STARS_URL` / `GAUBEE_X_TAXONOMY_URL` /
  `GAUBEE_X_DEPS_URL` / `GAUBEE_X_X_URL` / `GAUBEE_X_GRAPH_URL` 覆盖（默认线上公开投影）。
- GitHub 浏览测试用 `GAUBEE_X_GITHUB_API` 指向本地夹具、`GAUBEE_X_TOKEN` 注入假 token；
  生产环境仍读 `~/.gaubee-x/auth.json`。
- 无头测试证明状态、结构、文案；颜色/间距/字体等外观仍需真机截图验收。

## 平台适配器

业务层只拿 `Arc<dyn Platform>`，它提供：

```rust
trait Platform: Send + Sync {
    fn name(&self) -> &'static str;
    fn download_dir(&self) -> PathBuf;
    fn http(&self) -> Arc<dyn HttpClient>;
}
```

Android 下一步实现同一组 trait：`download_dir` 走 SAF/MediaStore，`HttpClient` 可继续 reqwest 或换系统网络栈；分享入口、前台 Service、通知栏进度放在极薄的 Kotlin 平台层，通过 NSH `android.libraries` / `android.application` 接入。Web 端只保留解析与受支持的直链下载。

## GitHub 登录

复用 gaubee.com 已有的 OAuth App（`auth.gaubee.com`），不需要新建 App，也不需要 Device Flow：

```text
gaubee-x                          auth.gaubee.com                     GitHub
   |  起 loopback 127.0.0.1:361xx        |                              |
   |  打开 /auth/github?port=36123  ---> |  authorize（scope=repo user read:org）-> |
   |                                     |  <-- code                    |
   |                                     |  code→token（server secret）  |
   |  <-- 302 落地页（token 在 fragment） |                              |
   |  页面脚本 POST nonce+token 回 loopback                              |
```

- 端口只允许 `127.0.0.1:36100-36199`（`DESKTOP_REDIRECT_PORTS` 可调）
- 桌面登录与 Web 一致：`repo user read:org`（2026-12-03 起按最大权限申请）
- token 落到 `~/.gaubee-x/auth.json`（0600），启动时静默验证
- `GAUBEE_X_GITHUB_LOGIN` 默认 `Gaubee`，其它账号会被拒

```sh
cargo run          # 点「GitHub 登录」即可
```

Android 上把 loopback 换成系统 Custom Tabs + 同样的回调端口、token 存 Keystore；业务层不变。

## YouTube 的现实约束

解析与下载都交给 `yt-dlp`（它负责 YouTube 的 JS challenge 与签名），Rust 侧只做 JSON 映射与进度回报。

- 依赖：`brew install yt-dlp`，或用 `GAUBEE_X_YTDLP` 指定路径
- 2026-12-03 复验：yt-dlp 2026.11.23 配 deno 2.9.4，EJS challenge 正常，
  360p 合并档（#23）真实下载 11.3 MB 成功；此前反复测试触发的 429 已恢复。
- 历史问题（2026-07）：yt-dlp 2026.07.04 的 EJS 求解器报
  `a.addOnDisposeCallback is not a function`，签名解不出 → 下载 403；
  升级 yt-dlp 后消失，不是本项目的代码问题。
- DASH 高清档位（>360p，分轨）目前标记为不可直接下载；后续在 Android 用
  `MediaMuxer`、桌面用 ffmpeg 合并。
