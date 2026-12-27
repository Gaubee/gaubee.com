# Tasks: gaubee-x-solid-glass

## 1. 基础接入

- [ ] submodule `gaubee-x/vendor/nsh-solid-glass` @ `sg-v2.9.11`（已添加）；本地 barrel `src/ui/solid-glass.ts`；`theme/solid-glass.json` 复制为 `gaubee-x/theme.json`（或运行时 setTheme 覆盖）
- [ ] `nsh.json` 迁 TSX：`entry: "App.tsx"`、`dependencies: { "gaubee-x-native": { "path": "ext/gaubee-x-native" } }`、`theme`、`window`、`capabilities`（network hosts、clipboard、windows、application、openUrl、statusBar、文件 capabilities 如需要）
- [ ] `ext/gaubee-x-native/`：nsh-core/nsh-base 0.11.1 的 nshm crate 承载全部业务（engine/platform/packages/update/...）；`#[native_module("gaubee-x-native")]` 导出模块与类；`Cargo.toml`/`src/lib.rs` 分层搬迁旧 crate（保留旧 `src/**` 的引擎源码与单测至 ext 中）
- [ ] `cargo test`（ext）全绿；`nsh check` 0 errors

## 2. 会话登录与启动速度

- [ ] 平台层：保存 `{token, session_token, login, avatar_url, expires_at}`（desktop auth.json / web Storage key 兼容旧 `gaubee_x_token` 单 token 迁移 / android files）；旧 token 仍可读
- [ ] `engine::auth` 会话优先：`GET /auth/session` 本地快速校验；`POST /auth/session` token 换会话；回退旧 `/auth/whoami`；401 自动换会话；保存/更新/清理
- [ ] OAuth：桌面 `direct=1`，回调解析 `auth_session`/`auth_login`（desktop loopback、Android scheme、Web fragment）
- [ ] 锁屏/启动：有会话/凭据时本地即刻解锁或极短等待；无网络/会话服务不可用时的明确状态与重试；错误文案保持旧测试关键文案（`用 GitHub 解锁` / `GitHub 登录`）
- [ ] 单测（Rust）：会话优先路径、回退、401 刷新、direct 回调解析、存储迁移、不泄露 token

## 3. Solid Glass UI 重建

- [ ] 共享模型：应用注册表（APPS/分组/搜索/最近使用）、RemoteState 等以类/模块暴露给 TSX；TSX 侧 API 封装 `src/api/`
- [ ] 外壳：`AppShell`（或 `NativeShell`）+ 桌面 `floatingCanvas`、移动端抽屉；`SmallWindow`/登录卡；外观亮/暗（含 `theme().background` 对应应用页不透明底）；Dock/侧栏导航
- [ ] 首页（搜索、分组应用卡片、最近使用、更新横幅、设置入口）
- [ ] 视频下载页（链接输入、解析、媒体摘要、档位/推荐、下载进度、保存路径、错误/空态）
- [ ] 收藏 8 子页（`Tabs`/`Segmented` + 搜索/过滤/列表行/空态）
- [ ] 依赖 3 子页、X 3 子页、LLM 内存估算
- [ ] GitHub 统一工作区（概览/文件/Issues/编辑/新建、仓库搜索/筛选/临时仓库折叠、仓库概览/最近提交/文件树）
- [ ] 终端命令面板、设置（账号/外观/本地包/更新/关于）
- [ ] 全部可见文案中文；`testID` 保留/映射 `stars-search`、`settings`、`x-video-download`、`github`、`dock-settings`、`video-parse`、`back` 等供测试与走查
- [ ] `nsh check` + `nsh build` 通过；`nsh test`（TSX 侧）与 `cargo test` 通过

## 4. 平台与打包

- [ ] Web：`nsh package --target web`（或 `scripts/deploy-web.sh` 更新）产物可加载，`x.gaubee.com` 走查脚本更新；Web 本地包提示保持
- [ ] Android：`scripts/android-env.sh`/`build-miniapp-activity.sh`（NSH_VERSION 0.11.1 的 `nsh-embed-android.zip` 已核验存在）、`nsh package --target android` 配置保持（jar、权限、application Activity、scheme）；JNI MediaStore/install/status bar 迁移到 ext 编译通过（`cargo check --target aarch64-linux-android` 至少）
- [ ] nshpkg 扫描/导入/打开（桌面 `--open-package` 子进程或等价）在 TSX+Rust nshm 下可用（或明确 web/android 能力边界）
- [ ] 视觉冒烟：`nsh run` 或 `nsh test --target macos` 截图到 `tests/screens/solid-glass/`（亮/暗/移动宽度）；0 console/page errors

## 5. 收口

- [ ] 更新 `gaubee-x/README.md`（架构：TSX+solid-glass+Rust nshm；登录协议会话化；测试/打包命令）、根 `TODO.md`
- [ ] `nsh check`、`cargo test`（ext）、`nsh test`、web 构建 冒烟；记录数字
- [ ] 提交（中文 emoji/scope，拆分清晰）并汇报：文件清单、测试输出、已知限制/风险
