# Change: gaubee-x-solid-glass — 以 nsh-solid-glass 重做 gaubee-x UI 并接入会话登录

## Why

Owner 2026-12-27：安排子代理优化 gaubee-x，用 `jixoai/nsh-solid-glass` 的 UI 重新实现；过程中有价值的组件 PR 回 nsh-solid-glass 并通知巡检会话 review；gaubee-x 最大问题是启动等登录太慢，有后端（auth-server）时应由后端优化，用正经方式开发后端。

## What Changes

- **架构迁移**：gaubee-x 从 Rust 根应用（nsh-core 0.8.1）迁到 **TSX 根应用 + Rust nshm**（nsh 0.11.1；`ext/gaubee-x-native/` 承载全部业务引擎、平台适配、本地包、登录/更新/下载/视频解析/GitHub；`nsh.json` 去 `root`，改为 `dependencies: { gaubee-x-native: { path: "ext/gaubee-x-native" } }`）。
- **UI 重做**：以 git submodule 引入 `gaubee-x/vendor/nsh-solid-glass` 固定 tag `sg-v2.9.11`（`src/sg/**` 公共层 + `theme/solid-glass.json` hash-pinned），本地 barrel `src/ui/solid-glass.ts`，`nsh.json` theme 指向子模块主题并通过 `src/theme.ts` 运行时 `setTheme` 叠品牌覆盖；使用 `AppShell`（可含 `floatingCanvas`）或 `NativeShell` + `SmallWindow` 登录卡、`Card/Btn/Item/Chip/Field/Tabs/Segmented/ScrollArea/Toast/Empty/Skeleton/Dialog` 等组件重建：
  - 锁屏/登录（`SmallWindow`/登录卡，含 `direct=1` 会话快速回调；已保存会话启动立即解锁）
  - 首页（应用搜索、分组网格/卡片、最近使用、更新横幅）
  - 视频下载（X/YouTube 解析、档位列表、推荐、下载进度、保存路径）
  - 收藏（8 子页：搜索/序号/保鲜/分类/时间线/漂移/周流/README 速览）
  - 依赖（溯源/变更/技术采用）
  - X 动态（搜索/作者榜/收藏×X）
  - GitHub 工作区（概览/文件/Issues/编辑/新建文件/文件树）
  - 终端应用命令面板
  - LLM 内存估算
  - 设置（账号/外观/本地包扫描导入打开/更新/关于）
- **平台能力保留**：桌面 `~/.gaubee-x/auth.json`、`GAUBEE_X_TOKEN`、Downloads；Web `x.gaubee.com`（Web 不支持本地包，明确提示）；Android（供支：MediaStore 公共 Downloads、APK 内更新断点续传、系统栏主题、MiniAppActivity 本地 nshpkg——所有业务在 Rust nshm 完成，TSX 层只做平台外壳）；nshpkg 验签扫描/导入/桌面独立窗口启动。
- **会话登录**（与后端并行开发，契约见下）：
  - 登录完成：保存 `{ token, session_token, login, user, expires_at }`；下一次启动**本地验证会话即解锁**（`GET /auth/session`，或签名/本地缓存即刻解锁再后台刷新），不再每次启动等 `auth.gaubee.com` → `github.com` 实时 `/user` 往返。
  - 会话失效/401：静默 `POST /auth/session` 用 GitHub token 换取会话（仍失败才提示重新登录）。
  - OAuth 发起：桌面 `?port=..&direct=1`；回调同时读取 `auth_token`/`auth_session`/`auth_login`；Android scheme nonce、Web portal 兼容旧协议。
  - `engine::auth` 重写为会话优先（`GET /auth/session` → 回退 `POST /auth/session` → 回退旧 `/auth/whoami`）；所有 GitHub API 调用仍用 GitHub token。
- **文档/构建**：更新 gaubee-x/README.md、TODO.md、OpenSpec tasks/spec；grep 旧架构说明；`nsh check` / `nsh test` / `cargo test (ext)` / `nsh build`（web）/ `nsh run` 冒烟；提交中文 emoji/scope。

## Constraints

- 与后端并行开发：后端契约（`/auth/session` GET/POST/refresh/logout、回调新增 `auth_session`/`auth_login`、`direct=1`）以 `gaubee-x-auth-sessions` 规格为准，接口尚未在本地跑通时 gaubee-x 必须有兼容回退（旧协议仍可登录）。
- 不修改 `gaubee-x/vendor/nsh-solid-glass/**`（hash-pinned submodule）；不 import `src/pages/**`、`src/shell/**`、`src/preview/**`、`App.tsx`（demo specimens 禁入）；遵守 AGENTS.md 材质/圆角/动效门禁（token/`corners()`/`motion()`，不硬编码 hex）。
- 共享红线：不打印/提交任何 `.env` 明文或 `CDN_GITHUB_TOKEN`；不碰主仓未跟踪内容文件；不改旧 APK 签名链（`scripts/android-env.sh` 与 `~/.android/debug.keystore`）。
