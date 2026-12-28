# auth-server —— gaubee.com 登录/上传自托管服务

Cloudflare Worker（`worker/`）中除头像反代外的全部职责的自托管实现。
**2026-10-18 kzf 裁决**：登录/上传迁国内服务器（gaubee-cloud），不再依赖 CF；
**2026-11-12 更新**：整个源站（含本服务）迁至阿里云香港 47.82.76.102，
SSH 别名 `gaubee-cloud` 已指向香港（北京旧机改名 `gaubee-cloud-old` 作热备）。
头像反代留守 CF（自定义域 `twimg.tweb.xin`，源站不可达 pbs.twimg.com 实证）。

## 迁移动机与背景

gaubee.com zone 2026-08-15 迁往阿里云 DNS 后，CF 侧 `auth.gaubee.com`
Custom Domain 失效（边缘无证书，全球 TLS alert 40），OAuth 登录中断。
自托管后 `auth.gaubee.com` 由本服务在源站应答（openresty 终结 TLS 反代），
**域名不变** ⇒ GitHub OAuth App 回调、前端 `VITE_AUTH_BASE`、
worker/wrangler.toml 三方一致性清单全部零改动。

## GitHub 连接预热（2026-12-28）

香港源站到 GitHub 的新建 TCP+TLS 连接握手约 5.1s（同连接复用后 0.03–0.4s），导致 OAuth 回调/换会话冷连接慢。
`src/github-warm.ts` 在 `main.ts` 启动时立即预热并每 20s 保活两个连接（不消耗配额）：
`GET https://api.github.com/rate_limit`（匿名，remaining 不变）与 `GET https://github.com/robots.txt`（200 公开）。
仅 `main.ts` 启动（测试 import `createApp` 不触发额外请求）；`WARM_INTERVAL_MS` 可导出供单测注入假定时器。

## 路由（与 CF Worker 逐条对齐）

| 路由                         | 语义                                                                                        | 存储差异                                                                          |
| ---------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `GET /`                      | 健康自检                                                                                    | —                                                                                 |
| `GET /auth/github`           | OAuth 发起（state cookie 防 CSRF；`?port=` 走桌面 loopback，`&direct=1` 回调 302 快交接）   | —                                                                                 |
| `GET /auth/github/callback`  | code 换 token，fragment 回前端 / loopback 回桌面；成功可选附带 `auth_session`、`auth_login` | —                                                                                 |
| `POST /auth/session`         | GitHub token（Bearer 或 JSON `{token}`）校验 Owner → 签发 `gxs1.` 会话令牌                  | SQLite `sessions` + 60s GitHub 身份缓存                                           |
| `GET /auth/session`          | Bearer 会话令牌本地校验（签名 + DB，不访问 GitHub）                                         | SQLite `sessions`                                                                 |
| `POST /auth/session/refresh` | 有效会话换发新令牌并撤销旧令牌（轮换）                                                      | SQLite `sessions`                                                                 |
| `POST /auth/logout`          | 撤销当前会话（幂等 200）                                                                    | SQLite `sessions`                                                                 |
| `GET /auth/whoami`           | `gxs1.` 前缀走本地会话快速路径；GitHub token 保持实时 `/user` 语义 + 60s 缓存               | —                                                                                 |
| `POST /upload/image`         | GitHub Contents API 插图上传                                                                | —                                                                                 |
| `/api/geo`、`/api/geo/rules` | 地区媒体路由                                                                                | CF 版存 Durable Object；本服务存 JSON 文件（CAS 语义对齐，见 `src/geo-store.ts`） |
| `GET /twimg/*`               | 302 → `twimg.tweb.xin`（存量链接兼容；白名单外 404）                                        | CF 版做真实反代 + Cache API                                                       |

访客地理：CF 版取 `request.cf.country`；源站版暂无 geoip，`geoOf()` 返回
undefined → 落规则默认分支（接入点已收敛在 `geo-routes.ts#geoOf`）。

## 会话化登录（2026-12-28，契约见 `openspec/changes/gaubee-x-auth-sessions/`）

gaubee-x 启动原来每次都要等 `auth.gaubee.com` → `api.github.com/user` 实时往返。
本服务引入**服务端会话**：一次 GitHub 校验后签发短小 Ed25519 令牌，客户端本地可验签，
后续 `GET /auth/session` 只查本机签名与 SQLite，零 GitHub 请求。

### 令牌与密钥

- 格式：`gxs1.<b64url_nopad(payload_json)>.<b64url_nopad(ed25519_sig)>`，
  签名输入 ASCII `gxs1.<payload>`；payload `{"sid","sub","iat","exp"}`（unix 秒）。
- 使用 `node:crypto` Ed25519（零新增 npm 依赖，继续单二进制）。
- 客户端内嵌公钥（raw 32 字节 base64url）：`mOJ1J9VHLGNfjIsUMgADMBzGYiHWMEIsxkd1tuRhhc8`。
- 密钥来源：`SESSION_SIGNING_KEY`（32 字节 seed，standard base64）优先；未配置时
  自动读取/生成 `<SESSION_DB_PATH 所在目录>/session-signing-key`（0600，base64 seed）。
  **该文件与 `SESSION_SIGNING_KEY` 都不得入库/入日志/打印**。
- 开发/部署时通过本地 git-ignored 配置或 `SESSION_SIGNING_KEY` 注入与客户端内嵌公钥匹配的 seed；仓库文档与测试不记录任何真实密钥或本机路径。

### 会话存储与权限

- `SESSION_DB_PATH` 默认 `data/sessions.sqlite`（目录不存在自动创建，文件 chmod 0600）。
- 表 `sessions(id, token_hash, login, name, avatar_url, created_at, expires_at, revoked_at, last_seen_at)`。
- DB 只存 `sha256(会话令牌)`，不存令牌原文；服务重启后会话仍有效（签名密钥持久）。
- `SESSION_TTL_DAYS` 默认 30；过期/撤销后 `GET /auth/session`、`/auth/whoami(session)` 返回 401。

### 新接口契约

| 接口                         | 请求                                                         | 响应                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /auth/session`         | `Authorization: Bearer <gh_token>` 或 JSON `{"token":"..."}` | 200 `{session_token,expires_at,auth:"session",user:{login,name,avatar_url,owner:true}}`；非 Owner 403 `{"error":"not owner"}`；GitHub 401 → 401；GitHub 不可达/5xx → 502 |
| `GET /auth/session`          | `Authorization: Bearer <session_token>`                      | 200 `{ok:true,auth:"session",session:{id,login,name,avatar_url,owner,created_at,expires_at}}`；无效/过期/撤销 401（绝不访问 GitHub）                                     |
| `POST /auth/session/refresh` | `Authorization: Bearer <session_token>`                      | 200 同 `POST /auth/session`；旧令牌立即失效；无效 401                                                                                                                    |
| `POST /auth/logout`          | `Authorization: Bearer <session_token>`                      | 200 `{"ok":true}`（未知/无效也幂等 200）                                                                                                                                 |
| `GET /auth/whoami`           | 会话令牌或 GitHub token                                      | 会话：`{login,name,avatar_url,owner,auth:"session"}`；GitHub token：旧形状（无 `auth` 字段），状态码 401/403/502 保持                                                    |

- GitHub `/user` 结果按 `sha256(token)` 做 60s 内存缓存（上限约 256 条），重复调用不重复打 GitHub。
- OAuth 回调：code 换 token 后，若 Owner 匹配且 `GitHub /user` 在 `CALLBACK_USER_TIMEOUT_MS`
  内成功，则签发会话并在 desktop / scheme / portal 落地同时附带 `auth_session`、`auth_login`
  （保留 `auth_token`）。资料获取/签发失败自动回退旧流程，仅带 `auth_token`。
- 桌面 `GET /auth/github?port=<port>&direct=1`：回调成功直接
  `302 Location: http://127.0.0.1:<port>/#auth_token=...&auth_session=...&auth_login=...`
  （失败 `/#auth_error=<reason>`）；不带 `direct=1` 保持 200 HTML 落地页。
- 日志/错误响应/HTML 不包含 GitHub token 或会话令牌。CORS `allowHeaders` 仍含 `Authorization`。

### 旧客户端兼容与回退策略

- 旧客户端（GAUBEE-X 0.1.25 APK、现行 x.gaubee.com）不传 `direct=1`、不识别
  `auth_session`/`auth_login`：落地页仍含 `auth_token`，旧字段与错误分支零破坏；
  `/auth/whoami` 用 GitHub token 的语义与状态码不变。
- 新客户端可按 `auth_session` 本地验签启动，后台 `GET /auth/session` 确认撤销状态；
  `GET /auth/session` 404/5xx（回退旧服务端）时可继续用 `/auth/whoami`。
- 回退/排障：删除 `SESSION_DB_PATH` 与同目录 `session-signing-key`（或清空
  `SESSION_SIGNING_KEY`）会令全部会话失效，客户端自动回到 GitHub token 流程；
  生产按需滚动回退二进制即可，无需改 GitHub OAuth App / DNS。

### 本地性能验收

```bash
cd auth-server && bun scripts/bench-session.ts
```

脚本起本地 `Bun.serve`（随机端口）并拦截 `api.github.com/user`：断言
`GET /auth/session` 与 `GET /auth/whoami`（会话令牌）期间 GitHub 请求次数为 0；
对比旧 whoami 路径（GitHub token、桩延迟 500ms、唯一 token 每次未命中缓存）。
脚本结束时关闭服务器，不残留监听端口。

## 环境变量补充（会话相关，均可选）

| 变量                       | 默认                   | 说明                                                 |
| -------------------------- | ---------------------- | ---------------------------------------------------- |
| `SESSION_DB_PATH`          | `data/sessions.sqlite` | 会话 SQLite 路径；同目录缺省落 `session-signing-key` |
| `SESSION_SIGNING_KEY`      | 无（读/生成密钥文件）  | Ed25519 seed（32 字节 standard base64）              |
| `SESSION_TTL_DAYS`         | `30`                   | 会话有效期天数                                       |
| `CALLBACK_USER_TIMEOUT_MS` | `8000`                 | 回调获取 GitHub `/user` 超时毫秒数                   |

旧必填项（`APP_ORIGIN`、`WORKER_ORIGIN`、`ENVIRONMENT`、`OWNER_LOGIN`、
`GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`）与既有默认值保持不变。

## 出口依赖（部署前已实测 gaubee-cloud 可达）

- `github.com/login/oauth/access_token`（OAuth 换 token）
- `api.github.com`（upload Contents API、owner 身份校验）
- pbs.twimg.com **不需要**（头像在 CF）

## 部署 runbook（gaubee-cloud）

```bash
# 1. 本地构建（交叉编译，服务器无需装运行时）
cd auth-server && bun install && bun run build
#    → dist/gaubee-auth-linux-x64（单文件二进制）

# 2. 上传（二进制 + 环境变量文件 + systemd unit）
scp dist/gaubee-auth-linux-x64 gaubee-cloud:/tmp/gaubee-auth
scp deploy/gaubee-auth.service gaubee-cloud:/tmp/

# 3. 服务器侧（.env 含 GITHUB_CLIENT_SECRET，600 权限，不进 git）
sudo mkdir -p /opt/gaubee-auth/data
sudo mv /tmp/gaubee-auth /opt/gaubee-auth/gaubee-auth && sudo chmod +x $_
#    写 /opt/gaubee-auth/.env：
#      APP_ORIGIN=https://gaubee.com
#      WORKER_ORIGIN=https://auth.gaubee.com
#      ENVIRONMENT=production
#      OWNER_LOGIN=gaubee
#      GITHUB_CLIENT_ID=...  GITHUB_CLIENT_SECRET=...
#      GEO_RULES_PATH=/opt/gaubee-auth/data/geo-rules.json
#      PORT=17090
#      # 会话化登录（可选）：
#      SESSION_DB_PATH=/opt/gaubee-auth/data/sessions.sqlite
#      # SESSION_SIGNING_KEY=<base64 32 字节 seed>  # 不填则自动生成 data/session-signing-key（0600）
#      # SESSION_TTL_DAYS=30
#      # CALLBACK_USER_TIMEOUT_MS=8000
sudo mv /tmp/gaubee-auth.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now gaubee-auth
# 首次启动后确认：ls -la /opt/gaubee-auth/data/ 应见 sessions.sqlite 与 session-signing-key
# （均 600；若自动生成密钥，请备份该文件以免重建后会话全部失效）

# 4. openresty vhost（复用 *.gaubee.com 泛域证书，无需新签）
sudo cp deploy/auth.gaubee.com.conf（仓库内模板） /opt/1panel/apps/openresty/openresty/conf/conf.d/
sudo /usr/local/openresty/nginx/sbin/nginx -t && sudo nginx -s reload   # 路径以服务器实际为准

# 5. DNS 生效前预验证（无需改 DNS 即可全链路演练）
curl --resolve auth.gaubee.com:443:47.82.76.102 https://auth.gaubee.com/

# 6. kzf 在阿里云 DNS 控制台：auth 记录 CNAME(workers.dev) → A 47.82.76.102（香港生产源站）
# 7. geo 规则种子：从 CF DO 导出当前规则写入 /opt/gaubee-auth/data/geo-rules.json
```

## 回滚

阿里云 DNS 把 auth 改回原记录（或任何指向），源站服务与 vhost 可原样保留（无流量即无副作用）；
`systemctl disable --now gaubee-auth` 彻底下线。CF Worker 未删除，可随时改回。

会话化登录回退：

- 客户端/服务端单向兼容：旧客户端只用 `auth_token`，新客户端在 `GET /auth/session`
  返回 404/5xx 时回退 `GET /auth/whoami` + GitHub token；
- 回滚到旧二进制：无需改 `.env`/OAuth App/DB，旧接口语义不变；如需清空会话，
  停止服务后删除 `/opt/gaubee-auth/data/sessions.sqlite` 与 `session-signing-key` 再启动
  （全部会话立即失效，客户端回退 GitHub token 重新签发）。

## 已知边界

- 服务器到 github.com 为「间歇可达」级（历史观察），OAuth 换 token 单次短请求，
  劣化时用户表现为登录偶发失败重试即可；cf 侧无此前缀问题但域名已死，两害取其轻。
- `/api/geo` 的地区判定暂为默认分支（无 geoip）；接入 geoip2 后 geoOf() 一处扩展。
- 本服务不进站点 Docker 镜像（scratch 镜像保持纯净）；CI 自动化构建二进制为后续事项。
