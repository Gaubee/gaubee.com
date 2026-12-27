# Spec: gaubee-x-app — Solid Glass UI 与后端会话登录

## R1 外壳与视觉

- 应用以 nsh 0.11.1 TSX 入口 + `ext/gaubee-x-native` Rust nshm 组成；UI 全部通过 `gaubee-x/vendor/nsh-solid-glass/src/sg/index.ts` 公共层（submodule tag `sg-v2.9.11`）的 token/materials/kit/shell；不 import demo specimens。
- 颜色只用 `token()` / Solid Glass materials，不硬编码 hex；圆角走 `corners()`/`concentric()`；动效走 `motion()`；亮/暗两套由 `colorScheme()` 跟随；桌面用 `AppShell`（含侧栏/状态条契约），移动端（Android/Web）保持可用布局与安全区。
- 登录页用 `SmallWindow` 或等价 Solid Glass 登录卡（锁屏必须含「用 GitHub 解锁」与「GitHub 登录」文案，兼容无登录态启动测试）。

## R2 功能等价

- 应用定义与旧 `apps.rs` 对齐（id/名称/分组/关键词/needs_auth）：首页搜索/分组/最近使用；视频下载（X/YouTube 解析 + 档位 + 下载进度 + 保存）；收藏 8 子页；依赖 3；X 3；GitHub 工作区（仓库概览/文件/Issues/编辑/新建文件）；终端命令面板（help/clear/repo/use/ls/cat/readme/json）；LLM 内存估算；设置（账号/外观/本地包/更新/关于）。
- 数据来源 URL 可被既有环境变量覆盖（`GAUBEE_X_STARS_URL`、`GAUBEE_X_TAXONOMY_URL`、`GAUBEE_X_DEPS_URL`、`GAUBEE_X_X_URL`、`GAUBEE_X_GRAPH_URL`、`GAUBEE_X_GITHUB_API`、`GAUBEE_X_TOKEN`、`GAUBEE_X_SKIP_LOGIN`）。
- 测试/走查稳定性：保留 `stars-search`、`settings`、`x-video-download`、`github`、`dock-settings`、`video-parse`、`back` 等 testID 或更新走查脚本并同步。

## R3 会话登录（与 auth-server 契约）

- 登录凭据保存 `{ token, session_token, login, avatar_url, expires_at }`（兼容旧 `{token}`/单 token 存储并自动补会话）。
- 启动有凭据：优先本地/快速会话校验（`GET /auth/session` 签名+DB，服务端不访问 GitHub），不再强制每次启动等 GitHub 实时 `/user`；会话不可用/失效时静默 `POST /auth/session` 用 GitHub token 换新会话；仍失败才提示重新登录并保留/清理策略明确。
- OAuth：桌面 `/auth/github?port=<p>&direct=1`（回调可 302 直交手机构造），Android `scheme+nonce`，Web `origin=portal`；回调可携带 `auth_session` 与 `auth_login`（旧 `auth_token` 保持）；解析并保存到上述凭据结构。
- `engine::auth` 必须保留旧 `/auth/whoami` 回退，协议兼容时均可登录；所有业务 GitHub 请求仍使用 GitHub token。

## R4 平台与打包

- 保持 `nsh.json` id `com.gaubee.x`、scheme `gaubee-x`、Android 权限/Activity/jar 声明、版本号/build 递增规则；macOS 桌面与 Web 可构建；Android 目标 Rust 编译通过。
- 本地包 `.nshpkg`：桌面扫描 `~/.gaubee-x/packages/` 并启动（独立窗或等价），Android 走 MiniAppActivity/`NshTrust`/`NshView.runPackage`，Web 明确不支持提示；验签与天花板常量单测保持。
- `nsh check`、`cargo test`（ext）、`nsh test`、`nsh package --target web` 通过；关键页面截图（亮/暗、桌面/手机宽）0 错误。
