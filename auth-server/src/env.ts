/**
 * env.ts —— auth-server 环境变量（与 worker/src/env.ts 字段对齐，运行时从 process.env 读）。
 *
 * 三方一致性：WORKER_ORIGIN / 前端 VITE_AUTH_BASE / GitHub OAuth App callback URL
 * 三处必须同域（见 worker/wrangler.toml 同名清单）。自托管后该域为
 * https://auth.gaubee.com（openresty vhost 终结 TLS，反代本服务）。
 */
export interface Env {
  /** OAuth 成功后回跳的前端 origin（CORS 与 redirect 目标白名单用）。 */
  APP_ORIGIN: string;
  /** 本服务对外域名（构造 OAuth redirect_uri 用，反代下 c.req.url 不可靠）。 */
  WORKER_ORIGIN: string;
  /** production 时 state cookie 加 Secure、CORS 严格白名单。 */
  ENVIRONMENT: string;
  /** geo 规则唯一允许的 GitHub login（大小写不敏感）。 */
  OWNER_LOGIN: string;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  /**
   * 桌面客户端（gaubee-x）的 loopback 回跳端口的允许区间（默认
   * `36100-36199`，与 kzf 的 36000~36999 本地端口约定一致）。
   * 为空表示不开放桌面登录；设成 `none` 可显式关闭。
   */
  DESKTOP_REDIRECT_PORTS?: string;
  /**
   * 移动端回跳允许的自定义 URL scheme（默认 `gaubee-x`，逗号分隔）。
   * 设成 `none` 表示关闭移动端 scheme 登录。
   */
  DESKTOP_URL_SCHEMES?: string;
  /**
   * 允许作为 Web OAuth 回跳的站点 origin（逗号分隔，默认
   * `https://x.gaubee.com`）。只做精确匹配，避免开放重定向。
   */
  PORTAL_ORIGINS?: string;
  /** geo 规则文档落盘路径（默认 ./data/geo-rules.json）。 */
  GEO_RULES_PATH?: string;
  /** 监听端口（默认 17090，只绑 127.0.0.1，由 openresty 反代）。 */
  PORT?: string;
  /**
   * 会话 SQLite 路径（默认 `data/sessions.sqlite`；目录不存在自动创建）。
   * 未配置 `SESSION_SIGNING_KEY` 时，签名密钥文件落在同目录 `session-signing-key`（0600）。
   */
  SESSION_DB_PATH?: string;
  /** Ed25519 会话签名 seed（32 字节，standard base64）。不配置则自动读取/生成同目录密钥文件。 */
  SESSION_SIGNING_KEY?: string;
  /** 会话有效期天数（默认 30）。 */
  SESSION_TTL_DAYS?: string;
  /** OAuth 回调中获取 GitHub `/user` 的超时毫秒数（默认 8000；超时自动回退旧流程）。 */
  CALLBACK_USER_TIMEOUT_MS?: string;
}

export function loadEnv(processEnv: Record<string, string | undefined>): Env {
  const required = [
    "APP_ORIGIN",
    "WORKER_ORIGIN",
    "ENVIRONMENT",
    "OWNER_LOGIN",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
  ] as const;
  for (const key of required) {
    if (!processEnv[key]) throw new Error(`missing required env: ${key}`);
  }
  return {
    APP_ORIGIN: processEnv.APP_ORIGIN!,
    WORKER_ORIGIN: processEnv.WORKER_ORIGIN!,
    ENVIRONMENT: processEnv.ENVIRONMENT!,
    OWNER_LOGIN: processEnv.OWNER_LOGIN!,
    GITHUB_CLIENT_ID: processEnv.GITHUB_CLIENT_ID!,
    GITHUB_CLIENT_SECRET: processEnv.GITHUB_CLIENT_SECRET!,
    DESKTOP_REDIRECT_PORTS: processEnv.DESKTOP_REDIRECT_PORTS ?? "36100-36199",
    DESKTOP_URL_SCHEMES: processEnv.DESKTOP_URL_SCHEMES ?? "gaubee-x",
    PORTAL_ORIGINS: processEnv.PORTAL_ORIGINS ?? "https://x.gaubee.com",
    GEO_RULES_PATH: processEnv.GEO_RULES_PATH,
    PORT: processEnv.PORT,
    SESSION_DB_PATH: processEnv.SESSION_DB_PATH ?? "data/sessions.sqlite",
    SESSION_SIGNING_KEY: processEnv.SESSION_SIGNING_KEY || undefined,
    SESSION_TTL_DAYS: processEnv.SESSION_TTL_DAYS ?? "30",
    CALLBACK_USER_TIMEOUT_MS: processEnv.CALLBACK_USER_TIMEOUT_MS ?? "8000",
  };
}
