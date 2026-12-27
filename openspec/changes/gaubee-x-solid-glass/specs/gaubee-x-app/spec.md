# Spec: gaubee-x-app — Solid Glass UI 与后端会话登录

## R1 外壳与视觉

- 应用以 nsh 0.11.1 TSX 入口 + `ext/gaubee-x-native` Rust nshm 组成；UI 全部通过 `gaubee-x/vendor/nsh-solid-glass/src/sg/index.ts` 公共层（submodule tag `sg-v2.9.12`）的 token/materials/kit/shell；不 import demo specimens。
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

## R5 Exact auth-server contract (parallel backend branch)

- Session token `gxs1.<payload>.<sig>`; client embeds Ed25519 public key `mOJ1J9VHLGNfjIsUMgADMBzGYiHWMEIsxkd1tuRhhc8`. Local signature+expiry validation unlocks immediately at startup; background `GET /auth/session` confirms revocation.
- `GET /auth/session` (Bearer session_token) → `{ok:true,auth:"session",session:{id,login,name,avatar_url,owner,created_at,expires_at}}` (401 if invalid/revoked/expired).
- `POST /auth/session` (`Authorization: Bearer <github_token>` or body `{token}`) → `{session_token,expires_at,auth:"session",user:{login,name,avatar_url,owner}}` (403 non-owner, 401 bad token, 502 unreachable).
- `POST /auth/session/refresh`, `POST /auth/logout`.
- `GET /auth/whoami`: session token fast path (`auth:"session"`) or legacy GitHub token path — keep as fallback when `/auth/session` returns 404/5xx (old server / partial deploy).
- Credential store `~/.gaubee-x/auth.json`: `{token, session_token, login, name, avatar_url, expires_at}`; legacy `{token}` automatically upgraded via `POST /auth/session`; web storage keeps `gaubee_x_token` (compat) plus `gaubee_x_session` JSON; Android app private files via JNI.
- OAuth URLs/params: desktop `https://auth.gaubee.com/auth/github?port=<p>&direct=1` (callback may 302 to `http://127.0.0.1:<p>/#auth_token=...&auth_session=...&auth_login=...`), Android `?scheme=gaubee-x&nonce=...` (intent query carries the same three params), portal `?origin=https://x.gaubee.com` (fragment carries the same three params). Client parsers accept `auth_session`/`auth_login` optionally and fall back to calling `POST /auth/session` with `auth_token`.
- Startup rule: credentials with locally-valid session → unlock without waiting on network; background verify/refresh; network failure keeps unlocked (offline-friendly) and surfaces a non-blocking status; 401/revoked triggers silent `POST /auth/session` using stored GitHub token; failure locks with clear message. No credentials → lock screen («用 GitHub 解锁» / «GitHub 登录» texts kept for tests).
