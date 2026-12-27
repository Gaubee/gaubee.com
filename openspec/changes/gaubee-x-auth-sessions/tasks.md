# Tasks: gaubee-x-auth-sessions

## 1. 会话存储与令牌

- [ ] `src/session-store.ts`：`node:sqlite` 打开/建表（sessions / identity_cache / meta），权限 0600，方法 create/get/touch/revoke/rotate/cleanup、按 token hash 缓存 GitHub 身份
- [ ] `src/session-token.ts`：Ed25519 令牌 `gxs1.<payload_b64url>.<sig_b64url>` 签发/校验（exp、sid、sub；常数时间/格式校验）；密钥来源 `SESSION_SIGNING_KEY` 或同目录 `session-signing-key` 文件（0600）
- [ ] `src/env.ts`：`SESSION_DB_PATH`、`SESSION_SIGNING_KEY`、`SESSION_TTL_DAYS` 可选配置

## 2. HTTP 接口

- [ ] `POST /auth/session`：GitHub token 校验 Owner → 签发会话（含 login/name/avatar_url/owner/expires_at）；`/user` 短 TTL 缓存
- [ ] `GET /auth/session`：Bearer 会话令牌快速校验（无 GitHub 请求），返回 `{ ok, session, auth:"session" }`
- [ ] `POST /auth/session/refresh`、`POST /auth/logout`
- [ ] `GET /auth/whoami`：会话令牌快速路径；GitHub token 兼容路径 + 缓存；响应兼容旧形状
- [ ] `/auth/github/callback`：签发会话并附带 `auth_session`/`auth_login` 到 desktop/scheme/portal；GitHub `/user` 失败自动回退旧流程；桌面 `direct=1` 302 快速交接
- [ ] CORS/allowHeaders 保持含 Authorization；日志不含 token

## 3. 测试与验证

- [ ] `test/session.test.ts`：签发/校验/过期/伪造/撤销/刷新/持久化/权限/缓存/兼容 whoami/回调新字段/direct=1/回退路径
- [ ] 既有 `test/app.test.ts`、`test/geo-store.test.ts` 全绿（必要的旧断言仅限契约新增）
- [ ] `bun install && bun run test && bun run build` 通过（单二进制）
- [ ] 性能对比记录：会话校验无 GitHub 请求（fetch 桩断言 0 次），本机实测 `/auth/session` 相对 `/auth/whoami`(GitHub) 的耗时差
- [ ] README 更新（新接口/环境变量/部署 runbook/兼容说明）；`.gitignore` 增加 `data/*.sqlite*`

## 4. 交接

- [ ] 提交（中文 emoji/scope）并汇报：改动文件、测试输出、构建产物、未决风险；不部署生产
