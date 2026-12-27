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

## R5 Exact API contract (shared with gaubee-x client)

- **Session token format**: `gxs1.<b64url_nopad(payload_json)>.<b64url_nopad(ed25519_sig)>`, signature over the ASCII string `gxs1.<payload>` with the Ed25519 private key; payload JSON `{"sid":"<uuid>","sub":"<login>","iat":<unix_secs>,"exp":<unix_secs>}`.
- **Key**: Ed25519 seed (32 bytes, standard base64). Env `SESSION_SIGNING_KEY`; if absent, read/create file `<SESSION_DB_PATH dir>/session-signing-key` (mode 0600, base64 seed). Public key (base64 raw 32 bytes) is embedded in the gaubee-x client: `mOJ1J9VHLGNfjIsUMgADMBzGYiHWMEIsxkd1tuRhhc8` (local dev seed: `~/.config/gaubee/auth-session-signing-key.seed`; never print or commit the seed).
- **DB**: `SESSION_DB_PATH` (default `<data>/sessions.sqlite`), permissions 0600 where possible. Tables: `sessions(id TEXT PRIMARY KEY, token_hash TEXT UNIQUE, login TEXT, name TEXT, avatar_url TEXT, created_at INTEGER, expires_at INTEGER, revoked_at INTEGER, last_seen_at INTEGER)`; optional `identity_cache` or in-memory cache.
- **TTL**: `SESSION_TTL_DAYS` (default 30).
- **`POST /auth/session`** request: `Authorization: Bearer <github_token>` or JSON body `{"token":"<github_token>"}`. 200 response: `{"session_token":"gxs1...","expires_at":<unix_secs>,"auth":"session","user":{"login":"...","name":...|null,"avatar_url":...|null,"owner":true}}`. Non-owner → 403 `{"error":"not owner"}`; invalid GitHub token → 401; GitHub unreachable → 502. GitHub `/user` result cached (keyed by sha256(token), TTL 60s, capped ~256 entries) so repeated calls do not hit GitHub.
- **`GET /auth/session`** request: `Authorization: Bearer <session_token>`. 200: `{"ok":true,"auth":"session","session":{"id":"...","login":"...","name":...|null,"avatar_url":...|null,"owner":true,"created_at":<secs>,"expires_at":<secs>}}`. Invalid/expired/revoked → 401 `{"error":"..."}`. No GitHub request ever.
- **`POST /auth/session/refresh`** request: `Authorization: Bearer <session_token>`. 200: same shape as `POST /auth/session` (`session_token`, `expires_at`, `auth`, `user`); the old token is revoked (rotated). Invalid → 401.
- **`POST /auth/logout`** request: `Authorization: Bearer <session_token>`. 200 `{"ok":true}`; always idempotent 200 for unknown tokens.
- **`GET /auth/whoami`** response compatibility: for `gxs1.` session token → local verify, 200 `{"login","name","avatar_url","owner","auth":"session"}` (no GitHub call; 401 if invalid/expired/revoked); for GitHub token → existing behavior (401/403/502 mapping preserved) with identity cache.
- **OAuth callback**: after exchanging code, when `OWNER_LOGIN` matches (case-insensitive) and the GitHub `/user` lookup succeeds within timeout (configurable `CALLBACK_USER_TIMEOUT_MS`, default 8000), create a session and append `auth_session=<session_token>&auth_login=<login>` alongside `auth_token=<github_token>` in:
  - desktop landing URL fragment `http://127.0.0.1:<port>/#auth_token=...&auth_session=...&auth_login=...` (and `auth_error=<reason>` on failure);
  - Android intent/direct scheme URL query `auth_token=...&auth_session=...&auth_login=...&nonce=...`;
  - portal redirect fragment `<portal>/#auth_token=...&auth_session=...&auth_login=...`.
  If session issuance fails, the legacy fields still flow unchanged.
- **Desktop fast handoff**: `/auth/github?port=<p>&direct=1` → on callback success respond `302 Location: http://127.0.0.1:<p>/#auth_token=...&auth_session=...&auth_login=...` (on failure `302 Location: http://127.0.0.1:<p>/#auth_error=<reason>`); without `direct=1` keep the 200 HTML landing page (now also passing session params in its `location.replace` target). The nonce/loopback POST flow of the existing desktop client remains.
