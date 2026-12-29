# gaubee-x TODO

目标：TSX（Solid Glass）+ Rust nshm 的多端工具入口。功能聚合自 gaubee.com，平台差异走适配器层；仅 Owner 登录可用。

## 本轮完成（2026-12-28，nsh 0.11.1 + Solid Glass + 会话登录）

- [x] 迁为 nsh 0.11.1 混合模板：`App.tsx` TSX 根 + `ext/gaubee-x-native` Rust nshm（engine/platform/packages/apps + 14 个桥接模块，全部 JSON String 边界）；旧 Rust UI（`src/lib.rs`、`src/views/`、`src/ui.rs`、根 Cargo）删除。
- [x] 接 `jixoai/nsh-solid-glass` 公共层（submodule `sg-v2.9.12` / `b3fcc6c`）：`src/ui/solid-glass.ts` 唯一 barrel、`theme.json` 复制、`nsh.json` window/capabilities/process env 白名单。
- [x] 会话登录（R5）：Ed25519 内嵌公钥本地验签即时解锁；后台 `GET /auth/session`；401/403 无声 `POST /auth/session`；404/5xx/网络回退 `/auth/whoami`；旧 `{token}`/`gaubee_x_token` 迁移；桌面 0600 auth.json、Web `gaubee_x_auth`+旧 token 键、Android files；OAuth `direct=1` loopback / scheme+nonce / portal；离线保持解锁+非阻塞提示；token 不跨界/不显示。
- [x] UI 全量重建：锁屏（SmallWindow）、首页（搜索/分组/最近使用/更新横幅/Dock）、视频下载、收藏 8 子页、依赖 3 子页、X 3 子页、GitHub 统一工作区（概览/文件/Issues/编辑/新建/文件树）、终端、LLM 估算、设置（账号/外观/本地包/更新/关于）。
- [x] 测试/走查：`cargo test -j 2` 140/0；`nsh check` 0 errors；`nsh test App.test.tsx` 23/23；`nsh build`；`nsh package --target web`（10.3 MB）+ 本地 Playwright 走查；macOS `visual-walk.sh` 21 张截图；`cargo check --target wasm32-unknown-unknown` 与 `aarch64-linux-android` 通过；`build-miniapp-activity.sh` 0.11.1 jar 重建。

## v0.2.1（2026-12-28，Android 稳定性 / 品牌 / 登录预热）

- [x] 品牌：新增 `src/components/brand.tsx`（`BrandMark` 渲染 `assets/brand/mark.png`）与 `assets/brand/{mark,icon}.png`；`nsh.json` 六平台 `icon` 指向 `assets/brand/icon.png`；锁屏 `SmallWindow` 与解锁 `AppShell` 传 `brand.logo`，去除 Solid Glass 品牌文案与副标题。
- [x] Android 设置页崩溃修复（根因：nsh 0.11.1 Android `backdropFilter`/`glassEffect` 每个模糊视图使 Native Heap 暴涨，5 个 panel ~1.8GB 被 lowmemorykiller 杀死；已提 nsh issue #8715）：`src/ui/solid-glass.tsx` 在 Android 对 9 个材质函数与 13 个组件 wrapper 覆盖 `backdropFilter: "none"`；`src/state/theme.ts` 运行时 `setTheme` 把 sidebar/panel/card/popover/field/glass-control/hud-fill 覆盖为不透明 oklch（色相/明度保留）；实测设置页 Native Heap 30MB→1,007MB(死) 降为稳定 ~36MB。
- [x] 抽屉样式：同上的 Android 不透明 sidebar token + 无 blur（`viewStyle("id:sg-shell-drawer")` Android 为 `#ecedf1ff`，暗色 `#090909ff`）。
- [x] Android 返回键：`App.tsx` 注册 `BackHandler.on("press")`，解锁且不在首页时回首页并消费事件，首页交回系统；无头测试 `app.back()` 从设置回首页通过。
- [x] 登录慢：auth-server 新增 `src/github-warm.ts`（启动立即预热 + 每 20s 保活 `api.github.com/rate_limit`、`github.com/robots.txt` 连接，不耗配额），解决香港→GitHub 新建 TLS ~5.1s；`auth-server` 75 测试通过。
- [x] 回归：`nsh check` 0 errors；`nsh test App.test.tsx` 27/27（含 4 个新 Android/品牌用例）；`cargo test -j 2` 全绿；`nsh package --target android`（versionCode 28 / versionName 0.2.1）与 web 打包；APK 签名证书 SHA-256 与 v0.1.x 一致。
- [x] 与 nsh-solid-glass 巡检会话同步 Android backdropFilter OOM 证据与 PR #179（`onBack`）讨论；SG `sg-v2.9.14` 发布后再同步 vendor 接入 `onBack`。

## v0.2.2（2026-12-29，Solid Glass sg-v2.10.0 / 内建 blur-gate + onBack）

- [x] vendor `nsh-solid-glass` 从 `sg-v2.9.12`（`b3fcc6c`）升级到 `sg-v2.10.0`（`33a7d74`）：Android 全 API blur-less（PR #179）、opaque non-native drawer/overlay sidebar、`onBack?: () => boolean`（AppShell/NativeShell/UnifiedShell via `nsh/mobile` BackHandler 单监听）、progressive-blur fallback、`SmallWindowTier` 移除 `"android"`（返回 `"fallback"`）、`rampBaseStyle` 移除（gaubee-x 无引用）。
- [x] `App.tsx` 移除临时 `BackHandler.on("press")` effect 与 `nsh/mobile` import，改用 `<AppShell onBack={handleBack}>`；抽屉打开时由 SG 先关闭再调用 `onBack`。
- [x] 删除本地 Android 降级：`src/ui/solid-glass.tsx` 简化为纯 re-export barrel（原 9 个材质函数 + 13 个组件 wrapper 的 `backdropFilter: "none"` 覆盖移除）；删除 `src/state/theme.ts`（原运行时 `setTheme` 不透明 oklch 覆盖）及 `src/state/app.ts` 的 `applyPlatformTheme()` 调用，由 SG v2.10.0 `blur-gate` 的 `surfaceStyle`/`floatingChrome`/`barSurface`/`nativeSidebarTint` 自动承担不透明合成与无 blur。
- [x] 测试：`App.test.tsx` 增至 28 项，新增「Android 返回键：抽屉打开时先关抽屉，再返回首页」；Android 设置面板/抽屉仍为不透明实底（`#...ff`），无 Solid Glass 品牌文案。
- [x] 版本：`nsh.json` 0.2.2 / build 29、`nsh.lock`、`ext/gaubee-x-native/Cargo.toml`、`Cargo.lock`、`src/lib.rs` `cronish_version`、`settings.tsx` fallback 同步。
- [x] 回归：`nsh check` 0 errors；`nsh test App.test.tsx` 28/28；`cargo test -j 2` 全绿。

## 待办 / 已知限制

- [ ] 桌面端本地 `.nshpkg` 运行：当前仅验签并提示暂不支持（TSX 宿主无 `--open-package` 子进程入口）；Android 走 `MiniAppActivity` 正常路径，Web 不支持。
- [ ] Android 真机补测（v0.2.1 已用无头 `nsh test` 与模拟器内存曲线验证；v0.2.2 已由 SG v2.10.0 内建 blur-gate 无 blur；真机安装/升级/本地包待实机确认）。
- [ ] nsh 修复 Android backdropFilter Native Heap 暴涨（issue longbridge/nsh#8715，官方已确认 NSH bug，修复未合入）后，可等 Solid Glass 放开 Android blur-gate 恢复玻璃通透感；当前 v0.2.2 已由 SG v2.10.0 内建 blur-less 处理。
- [ ] 视频下载：YouTube DASH 分轨合并（MediaMuxer/ffmpeg）；X/YouTube 下载进度在 Web 不支持。
- [ ] Web OAuth 地址栏 fragment 解析：当前通过 `UrlScheme.url()`/`open("open")` 消费；若 `nsh-platform-web` 的初始地址不带 fragment，需要在启动时读 `window.location`（wasm 侧可补）。
- [ ] `nsh package --target web` 依赖本机 wasm-bindgen CLI 0.2.131（与锁文件对齐）和 Homebrew llvm 的 `llvm-ar`（`$(brew --prefix llvm)/bin/llvm-ar`）；可考虑写入脚本的 PATH/版本检查。
- [ ] 完整 GitHub 编辑器/删除文件/分支切换、设备联动/访客模式（原 Todo 遗留）。
