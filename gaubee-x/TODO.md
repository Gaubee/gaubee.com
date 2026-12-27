# gaubee-x TODO

目标：TSX（Solid Glass）+ Rust nshm 的多端工具入口。功能聚合自 gaubee.com，平台差异走适配器层；仅 Owner 登录可用。

## 本轮完成（2026-12-28，nsh 0.11.1 + Solid Glass + 会话登录）

- [x] 迁为 nsh 0.11.1 混合模板：`App.tsx` TSX 根 + `ext/gaubee-x-native` Rust nshm（engine/platform/packages/apps + 14 个桥接模块，全部 JSON String 边界）；旧 Rust UI（`src/lib.rs`、`src/views/`、`src/ui.rs`、根 Cargo）删除。
- [x] 接 `jixoai/nsh-solid-glass` 公共层（submodule `sg-v2.9.12` / `b3fcc6c`）：`src/ui/solid-glass.ts` 唯一 barrel、`theme.json` 复制、`nsh.json` window/capabilities/process env 白名单。
- [x] 会话登录（R5）：Ed25519 内嵌公钥本地验签即时解锁；后台 `GET /auth/session`；401/403 无声 `POST /auth/session`；404/5xx/网络回退 `/auth/whoami`；旧 `{token}`/`gaubee_x_token` 迁移；桌面 0600 auth.json、Web `gaubee_x_auth`+旧 token 键、Android files；OAuth `direct=1` loopback / scheme+nonce / portal；离线保持解锁+非阻塞提示；token 不跨界/不显示。
- [x] UI 全量重建：锁屏（SmallWindow）、首页（搜索/分组/最近使用/更新横幅/Dock）、视频下载、收藏 8 子页、依赖 3 子页、X 3 子页、GitHub 统一工作区（概览/文件/Issues/编辑/新建/文件树）、终端、LLM 估算、设置（账号/外观/本地包/更新/关于）。
- [x] 测试/走查：`cargo test -j 2` 140/0；`nsh check` 0 errors；`nsh test App.test.tsx` 23/23；`nsh build`；`nsh package --target web`（10.3 MB）+ 本地 Playwright 走查；macOS `visual-walk.sh` 21 张截图；`cargo check --target wasm32-unknown-unknown` 与 `aarch64-linux-android` 通过；`build-miniapp-activity.sh` 0.11.1 jar 重建。

## 待办 / 已知限制

- [ ] 桌面端本地 `.nshpkg` 运行：当前仅验签并提示暂不支持（TSX 宿主无 `--open-package` 子进程入口）；Android 走 `MiniAppActivity` 正常路径，Web 不支持。
- [ ] Android 打包/真机验证：`scripts/android-env.sh` 与 `build-miniapp-activity.sh` 已适配 0.11.1；`nsh package --target android` 与真机安装/更新/本地包需在有 keystore 的机器补测。
- [ ] 视频下载：YouTube DASH 分轨合并（MediaMuxer/ffmpeg）；X/YouTube 下载进度在 Web 不支持。
- [ ] Web OAuth 地址栏 fragment 解析：当前通过 `UrlScheme.url()`/`open("open")` 消费；若 `nsh-platform-web` 的初始地址不带 fragment，需要在启动时读 `window.location`（wasm 侧可补）。
- [ ] `nsh package --target web` 依赖本机 wasm-bindgen CLI 0.2.131（与锁文件对齐）和 Homebrew llvm 的 `llvm-ar`（`$(brew --prefix llvm)/bin/llvm-ar`）；可考虑写入脚本的 PATH/版本检查。
- [ ] 完整 GitHub 编辑器/删除文件/分支切换、设备联动/访客模式（原 Todo 遗留）。
