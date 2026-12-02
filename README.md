# gaubee-x

个人多端工具入口。Rust 内核 + [NSH](https://nsh.dev) 原生 UI，一套代码跑 Android、Windows、macOS、Linux 与 Web（Web 只做部分能力）。

## 当前状态

- [x] NSH Rust 工程启动
- [x] 平台适配器分层（业务只依赖 `platform` trait）
- [x] X 视频解析 + 档位大小 + 下载
- [x] YouTube 解析 + 档位列表（合并 MP4 档位可下载；DASH 分轨待接 MediaMuxer/ffmpeg）
- [ ] GitHub 登录
- [ ] gaubee.com 应用迁移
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

走 OAuth Device Flow，不需要回调端口或 client secret：

1. GitHub → Settings → Developer settings → OAuth Apps → New OAuth App，勾选 **Enable Device Flow**。
2. 设置环境变量后启动：
   ```sh
   export GAUBEE_X_GITHUB_CLIENT_ID="Ov23li..."
   export GAUBEE_X_GITHUB_LOGIN="Gaubee"   # 可选，默认只允许 Gaubee
   cargo run
   ```
3. 点「GitHub 登录」，在浏览器输入界面显示的 8 位 code；客户端轮询到 token 后写到
   `~/.gaubee-x/auth.json`（0600），下次启动静默验证。

Android 上把 token 存进 Keystore、把打开浏览器换成系统 Intent 即可，业务层不变。

## YouTube 的现实约束

YouTube 对机房/代理 IP 会返回 `Sign in to confirm you're not a bot`，`googlevideo` 直链也可能因出口 IP 轮换返回 403。当前实现会在解析失败时提示需要 cookies 或换网络；代理出口不轮换的网络（如手机移动网络）成功率更高。DASH 高清档位需要音视频合并，后续在 Android 用 `MediaMuxer`、桌面用 ffmpeg 补齐。
