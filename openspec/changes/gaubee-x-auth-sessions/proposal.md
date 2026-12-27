# Change: gaubee-x-auth-sessions — 后端会话化登录与快速启动校验

## Why

Owner 2026-12-27 反馈：gaubee-x 启动等登录太慢；有自有后端（auth-server）时，登录与身份校验应在后端优化，而不是前端每次等 auth.gaubee.com → github.com 的回调/实时 /user 往返。

实测（本机经代理）：`GET https://auth.gaubee.com/` 0.94–2.44s；`GET /auth/whoami`（无效 Bearer）7.18s（服务端 15s 超时打 `api.github.com/user`）；gaubee-x 启动验证登录态即走该链路，登录回调后还要第二次 whoami 才解锁。

## What Changes

- auth-server 引入**服务端会话**：SQLite（`node:sqlite`，零新依赖）持久化 `sessions`，Ed25519 签发短小会话令牌 `gxs1.<payload>.<sig>`（payload 含 sid/sub/iat/exp）；令牌签名可本地验证，DB 记录用于撤销/刷新/审计。
- 新增接口：
  - `POST /auth/session`：以 GitHub token（Bearer 或 body）校验 Owner 并签发会话；已有有效 GitHub token 缓存（短 TTL）减少重复 `/user`。
  - `GET /auth/session`：Bearer 会话令牌快速校验（仅签名+DB，不打 GitHub），返回 `{ ok, session, auth:"session" }`。
  - `POST /auth/session/refresh`：续期/轮换令牌。
  - `POST /auth/logout`：撤销会话。
  - `GET /auth/whoami` 保持**完全向后兼容**：会话令牌走本地快速路径；GitHub token 保持原有 GitHub `/user` 行为（加缓存）。
- OAuth 回调（`/auth/github/callback`）：换 token 后服务端尝试拿一次 GitHub 用户资料（短超时；失败自动回退旧流程仍发 `auth_token`），成功则签发会话并在各落地页同时附带 `auth_token`、`auth_session`、`auth_login`（桌面 fragment/query、Android `intent://`、Web fragment）。
- 桌面 loopback 支持 `direct=1` 协议：回调成功时直接 302 到 `http://127.0.0.1:<port>/#auth_token=...&auth_session=...&auth_login=...`（或 `/auth?...` query 直交，按实现约定），省掉落地页渲染与脚本等待；未带 `direct=1` 的旧客户端保持原 HTML 落地页。
- 安全与运维：令牌不落日志；DB/密钥文件权限 0600；`SESSION_SIGNING_KEY`（32 字节 Ed25519 seed，base64）与 `SESSION_DB_PATH` 环境变量；未配置密钥时从 `SESSION_DB_PATH` 同目录 `session-signing-key` 持久生成（0600）保证重启会话不失效；README 更新，`data/*.sqlite*` 入 gitignore。

## Constraints

- 零新增运行时 npm 依赖（仅 `node:sqlite` / `node:crypto` 内置，继续 `bun build --compile` 单二进制）。
- 旧客户端（gaubee-x 0.1.25 APK、现行 x.gaubee.com）协议零破坏：原测试全部保持通过（仅在不改变旧语义前提下补充新断言）。
- 不触碰生产服务器部署与 .env 明文；本地验证完成后交由主线程部署。
