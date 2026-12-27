/**
 * session-token.ts —— gxs1 会话令牌（Ed25519，零新增依赖）。
 *
 * 令牌格式（与 gaubee-x 客户端共享的精确契约）：
 *   gxs1.<b64url_nopad(payload_json)>.<b64url_nopad(ed25519_sig)>
 * - 签名输入：ASCII 字符串 `gxs1.<payload>`；
 * - payload：`{"sid":"<uuid>","sub":"<login>","iat":<unix_secs>,"exp":<unix_secs>}`；
 * - 密钥：Ed25519 32 字节 seed（standard base64）。优先 `SESSION_SIGNING_KEY`，
 *   缺省读取/生成 `<SESSION_DB_PATH 所在目录>/session-signing-key`（0600）。
 *
 * 安全约束：任何错误信息/日志都不得包含 seed 或令牌原文。
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { Env } from "./env";

export const DEFAULT_SESSION_DB_PATH = "data/sessions.sqlite";
export const SESSION_SIGNING_KEY_FILENAME = "session-signing-key";

const TOKEN_PREFIX = "gxs1";
const MAX_TOKEN_LENGTH = 4096;
const SIGNATURE_BYTES = 64;

/** Ed25519 PKCS#8 DER 头部 + 32 字节 seed = 48 字节私钥 DER。 */
const ED25519_PKCS8_DER_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const BASE64_STANDARD_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export interface SessionTokenPayload {
  /** 会话 id（UUID），与 DB sessions.id 对应。 */
  sid: string;
  /** 用户 GitHub login，与 DB sessions.login 对应。 */
  sub: string;
  /** 签发时间（unix secs）。 */
  iat: number;
  /** 过期时间（unix secs）。 */
  exp: number;
}

export type SessionTokenVerifyResult =
  | { ok: true; payload: SessionTokenPayload }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

/** sha256 十六进制摘要（令牌哈希与身份缓存 key 共用；不落原文）。 */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function decodeBase64UrlStrict(segment: string): Buffer | null {
  if (!segment || !BASE64URL_RE.test(segment)) return null;
  const buf = Buffer.from(segment, "base64url");
  // 拒绝非规范编码（多余填充/非零尾比特），保证一个令牌只有一种写法
  if (buf.toString("base64url") !== segment) return null;
  return buf;
}

function decodeSeedBase64(raw: string): Buffer {
  const trimmed = raw.trim();
  if (!trimmed || !BASE64_STANDARD_RE.test(trimmed)) {
    throw new Error("invalid session signing key: expected base64-encoded 32-byte Ed25519 seed");
  }
  const padded = trimmed.endsWith("=")
    ? trimmed
    : trimmed + "=".repeat((4 - (trimmed.length % 4)) % 4);
  const seed = Buffer.from(padded, "base64");
  if (seed.length !== 32 || seed.toString("base64") !== padded) {
    throw new Error("invalid session signing key: expected base64-encoded 32-byte Ed25519 seed");
  }
  return seed;
}

function isSessionPayload(value: unknown): value is SessionTokenPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.sid === "string" &&
    v.sid.length > 0 &&
    typeof v.sub === "string" &&
    v.sub.length > 0 &&
    typeof v.iat === "number" &&
    Number.isInteger(v.iat) &&
    typeof v.exp === "number" &&
    Number.isInteger(v.exp)
  );
}

/** Ed25519 会话令牌编解码器（签发 + 本地校验，不触网、不触 DB）。 */
export class SessionTokenCodec {
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;

  constructor(seedBase64: string) {
    const seed = decodeSeedBase64(seedBase64);
    this.privateKey = createPrivateKey({
      key: Buffer.concat([ED25519_PKCS8_DER_PREFIX, seed]),
      format: "der",
      type: "pkcs8",
    });
    this.publicKey = createPublicKey(this.privateKey);
  }

  sign(payload: SessionTokenPayload): string {
    const payloadSegment = Buffer.from(
      JSON.stringify({
        sid: payload.sid,
        sub: payload.sub,
        iat: payload.iat,
        exp: payload.exp,
      }),
      "utf8",
    ).toString("base64url");
    const signingInput = Buffer.from(`${TOKEN_PREFIX}.${payloadSegment}`, "ascii");
    const signature = sign(null, signingInput, this.privateKey).toString("base64url");
    return `${TOKEN_PREFIX}.${payloadSegment}.${signature}`;
  }

  verify(token: string, nowSec = Math.floor(Date.now() / 1000)): SessionTokenVerifyResult {
    if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      return { ok: false, reason: "malformed" };
    }
    if (!token.startsWith(`${TOKEN_PREFIX}.`)) {
      return { ok: false, reason: "malformed" };
    }
    const parts = token.split(".");
    if (parts.length !== 3) return { ok: false, reason: "malformed" };
    const [prefix, payloadSegment, signatureSegment] = parts;
    if (prefix !== TOKEN_PREFIX) return { ok: false, reason: "malformed" };

    const payloadBytes = decodeBase64UrlStrict(payloadSegment);
    const signatureBytes = decodeBase64UrlStrict(signatureSegment);
    if (!payloadBytes || !signatureBytes || signatureBytes.length !== SIGNATURE_BYTES) {
      return { ok: false, reason: "malformed" };
    }

    let signatureOk = false;
    try {
      signatureOk = verify(
        null,
        Buffer.from(`${prefix}.${payloadSegment}`, "ascii"),
        this.publicKey,
        signatureBytes,
      );
    } catch {
      signatureOk = false;
    }
    if (!signatureOk) return { ok: false, reason: "bad_signature" };

    let parsed: unknown;
    try {
      parsed = JSON.parse(payloadBytes.toString("utf8"));
    } catch {
      return { ok: false, reason: "malformed" };
    }
    if (!isSessionPayload(parsed)) return { ok: false, reason: "malformed" };
    if (parsed.exp <= nowSec) return { ok: false, reason: "expired" };
    return {
      ok: true,
      payload: { sid: parsed.sid, sub: parsed.sub, iat: parsed.iat, exp: parsed.exp },
    };
  }

  /** 由私钥导出的 raw 32 字节公钥（base64url nopad，客户端内嵌同款）。 */
  publicKeyBase64Url(): string {
    const jwk = this.publicKey.export({ format: "jwk" }) as { x?: string };
    if (!jwk.x) throw new Error("unable to export session signing public key");
    return jwk.x;
  }
}

export interface SigningSeedResolution {
  seedBase64: string;
  source: "env" | "file";
  keyPath: string | null;
}

/** 解析会话 DB 路径（默认 data/sessions.sqlite）。 */
export function resolveSessionDbPath(env: Pick<Env, "SESSION_DB_PATH">): string {
  const configured = env.SESSION_DB_PATH?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_SESSION_DB_PATH;
}

/**
 * 加载签名 seed：
 * 1. `SESSION_SIGNING_KEY`（base64 32 字节）优先；
 * 2. 否则读取 `<SESSION_DB_PATH 目录>/session-signing-key`；
 * 3. 仍不存在则生成随机 seed 并以 0600 写入该文件（重启后会话仍有效）。
 */
export function resolveSigningSeed(
  env: Pick<Env, "SESSION_DB_PATH" | "SESSION_SIGNING_KEY">,
): SigningSeedResolution {
  const envKey = env.SESSION_SIGNING_KEY?.trim();
  if (envKey) {
    decodeSeedBase64(envKey); // 校验但不输出内容
    return { seedBase64: envKey, source: "env", keyPath: null };
  }

  const dbPath = resolveSessionDbPath(env);
  const keyPath = join(dirname(dbPath), SESSION_SIGNING_KEY_FILENAME);
  mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });

  let existing: string | null = null;
  try {
    existing = readFileSync(keyPath, "utf8").trim();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new Error("unable to read session signing key file");
    }
  }
  if (existing !== null) {
    decodeSeedBase64(existing);
    try {
      chmodSync(keyPath, 0o600);
    } catch {
      /* 权限收紧尽力而为 */
    }
    return { seedBase64: existing, source: "file", keyPath };
  }

  const generated = randomBytes(32).toString("base64");
  try {
    writeFileSync(keyPath, generated, { encoding: "utf8", mode: 0o600, flag: "wx" });
    try {
      chmodSync(keyPath, 0o600);
    } catch {
      /* 权限收紧尽力而为 */
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      // 并发启动时另一进程先创建：按文件内容为准
      const concurrent = readFileSync(keyPath, "utf8").trim();
      decodeSeedBase64(concurrent);
      return { seedBase64: concurrent, source: "file", keyPath };
    }
    throw new Error("unable to create session signing key file");
  }
  return { seedBase64: generated, source: "file", keyPath };
}
