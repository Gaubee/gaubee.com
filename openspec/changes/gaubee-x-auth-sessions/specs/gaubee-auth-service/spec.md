# Spec: gaubee-auth-service — 会话化登录协议

## R1 会话签发与校验

- `POST /auth/session` 接受 GitHub token（`Authorization: Bearer <gh_token>` 或 JSON `{ "token": "..." }`），校验 `api.github.com/user` 后确认 Owner（不匹配返回 403），签发 `gxs1.<payload>.<sig>` 会话令牌并持久化会话记录；响应含 `session_token`、`expires_at`、`user:{login,name,avatar_url,owner}`、`auth:"session"`。
- `GET /auth/session` 使用 `Authorization: Bearer <session_token>`，仅校验令牌签名/有效期与 DB 中会话未撤销，不发起任何 GitHub 请求；有效返回 `{ ok:true, auth:"session", session:{id,login,name,avatar_url,owner,created_at,expires_at} }`，无效/过期/撤销返回 401。
- 会话持久化于 SQLite，服务重启后仍有效；未配置 `SESSION_SIGNING_KEY` 时自动生成并保存 0600 密钥文件。

## R2 生命周期

- `POST /auth/session/refresh` 以有效会话换发新令牌（原令牌失效或可配置保留），`POST /auth/logout` 立即撤销当前会话；撤销/过期令牌访问 `/auth/session` 返回 401。
- 所有接口不把 GitHub token 或会话令牌写入日志/错误体。

## R3 OAuth 回调与兼容

- `/auth/github/callback` 旧流程字段保持：desktop/scheme/portal 落地均继续携带 `auth_token`（及既有 error 字段）。
- 服务端能从 GitHub 拿到用户资料时，附带 `auth_session` 与 `auth_login`；拿资料失败时不影响旧流程（无会话字段，客户端可后补 `POST /auth/session`）。
- 桌面端请求 `/auth/github?port=<port>&direct=1` 时，回调成功后直接 302 至 `http://127.0.0.1:<port>/#auth_token=...&auth_session=...&auth_login=...`（保留 fragment 不落服务端日志的既有语义）；不带 `direct` 时保持 HTML 落地页 200。
- `GET /auth/whoami`：Bearer 为会话令牌（`gxs1.` 前缀）走本地会话校验并返回与旧字段兼容的 JSON（`login,name,avatar_url,owner` 并带 `auth:"session"`）；Bearer 为 GitHub token 时保持原 GitHub `/user` 实时校验语义（短 TTL 内存/DB 缓存减少重复请求），状态码保持（401/403/502）。
- 旧客户端（不带 direct、不认会话字段）行为零变化。

## R4 验证

- 单测覆盖：签发/验证/过期/伪造签名/撤销/刷新/持久化重启/权限 0600/GitHub 身份缓存/会话令牌 whoami 零 GitHub 调用/回调新字段/资料失败回退/direct=1 302/旧接口回归。
- `bun run test`（vitest）与 `bun run build`（bun-linux-x64 单文件）通过。
