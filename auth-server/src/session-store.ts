/**
 * session-store.ts —— 会话 SQLite 存储（node:sqlite，零新增依赖）与会话身份短 TTL 缓存。
 *
 * 表结构（与 gaubee-x 服务端契约一致）：
 *   sessions(id TEXT PRIMARY KEY, token_hash TEXT UNIQUE, login TEXT, name TEXT,
 *            avatar_url TEXT, created_at INTEGER, expires_at INTEGER,
 *            revoked_at INTEGER, last_seen_at INTEGER)
 * 只存 `sha256(令牌)`，绝不存令牌原文。DB 文件权限收紧到 0600（可行时）。
 */
import { chmodSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

import { sha256Hex } from "./session-token";

// 运行时用同步 require 加载内置 `node:sqlite`：
// - Bun / Node 20.3+ 原生支持，`bun build --compile` 可静态识别内置模块；
// - 避开 vitest 2 内嵌 vite-node 的内置模块白名单缺陷（它不含 node:sqlite，会把
//   静态 import 误解析为第三方包 "sqlite"），无需额外依赖或 mock。
const nodeRequire = createRequire(import.meta.url);
const { DatabaseSync } = nodeRequire("node:sqlite") as { DatabaseSync: typeof DatabaseSyncType };

export interface SessionRecord {
  id: string;
  tokenHash: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: number;
  expiresAt: number;
  revokedAt: number | null;
  lastSeenAt: number | null;
}

export interface CreateSessionInput {
  id: string;
  tokenHash: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  createdAt: number;
  expiresAt: number;
  lastSeenAt?: number | null;
}

export interface RotateSessionInput {
  id: string;
  tokenHash: string;
  createdAt: number;
  expiresAt: number;
}

type RawRow = Record<string, unknown>;

function mapRow(row: unknown): SessionRecord {
  const r = row as RawRow;
  return {
    id: String(r.id),
    tokenHash: String(r.token_hash),
    login: String(r.login),
    name: r.name === null || r.name === undefined ? null : String(r.name),
    avatarUrl: r.avatar_url === null || r.avatar_url === undefined ? null : String(r.avatar_url),
    createdAt: Number(r.created_at),
    expiresAt: Number(r.expires_at),
    revokedAt: r.revoked_at === null || r.revoked_at === undefined ? null : Number(r.revoked_at),
    lastSeenAt:
      r.last_seen_at === null || r.last_seen_at === undefined ? null : Number(r.last_seen_at),
  };
}

export class SessionStore {
  private readonly db: DatabaseSyncType;

  constructor(private readonly dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
    }
    this.db = new DatabaseSync(dbPath);
    if (dbPath !== ":memory:") {
      try {
        chmodSync(dbPath, 0o600);
      } catch {
        /* 权限收紧尽力而为（少数文件系统不支持） */
      }
    }
    this.db.exec(`
			CREATE TABLE IF NOT EXISTS sessions (
				id TEXT PRIMARY KEY,
				token_hash TEXT NOT NULL UNIQUE,
				login TEXT NOT NULL,
				name TEXT,
				avatar_url TEXT,
				created_at INTEGER NOT NULL,
				expires_at INTEGER NOT NULL,
				revoked_at INTEGER,
				last_seen_at INTEGER
			)
		`);
  }

  create(input: CreateSessionInput): SessionRecord {
    const lastSeenAt = input.lastSeenAt === undefined ? input.createdAt : input.lastSeenAt;
    this.db
      .prepare(
        `INSERT INTO sessions
					(id, token_hash, login, name, avatar_url, created_at, expires_at, revoked_at, last_seen_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      )
      .run(
        input.id,
        input.tokenHash,
        input.login,
        input.name,
        input.avatarUrl,
        input.createdAt,
        input.expiresAt,
        lastSeenAt,
      );
    return {
      id: input.id,
      tokenHash: input.tokenHash,
      login: input.login,
      name: input.name,
      avatarUrl: input.avatarUrl,
      createdAt: input.createdAt,
      expiresAt: input.expiresAt,
      revokedAt: null,
      lastSeenAt,
    };
  }

  findByTokenHash(tokenHash: string): SessionRecord | null {
    const row = this.db.prepare("SELECT * FROM sessions WHERE token_hash = ?").get(tokenHash);
    return row ? mapRow(row) : null;
  }

  findById(id: string): SessionRecord | null {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
    return row ? mapRow(row) : null;
  }

  touch(id: string, nowSec: number): void {
    this.db.prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(nowSec, id);
  }

  revoke(id: string, nowSec: number): boolean {
    const res = this.db
      .prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
      .run(nowSec, id);
    return Number(res.changes) > 0;
  }

  revokeByTokenHash(tokenHash: string, nowSec: number): boolean {
    const res = this.db
      .prepare("UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
      .run(nowSec, tokenHash);
    return Number(res.changes) > 0;
  }

  /**
   * 轮换：事务内撤销旧会话并插入新会话（继承 login/name/avatar_url）。
   * 旧会话不存在/已撤销 → null（并发刷新时只有一个成功）。
   */
  rotate(oldId: string, next: RotateSessionInput): SessionRecord | null {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const oldRow = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(oldId);
      if (!oldRow) {
        this.db.exec("ROLLBACK");
        return null;
      }
      const old = mapRow(oldRow);
      if (old.revokedAt !== null) {
        this.db.exec("ROLLBACK");
        return null;
      }
      const updated = this.db
        .prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
        .run(next.createdAt, oldId);
      if (Number(updated.changes) !== 1) {
        this.db.exec("ROLLBACK");
        return null;
      }
      this.db
        .prepare(
          `INSERT INTO sessions
						(id, token_hash, login, name, avatar_url, created_at, expires_at, revoked_at, last_seen_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        )
        .run(
          next.id,
          next.tokenHash,
          old.login,
          old.name,
          old.avatarUrl,
          next.createdAt,
          next.expiresAt,
          next.createdAt,
        );
      this.db.exec("COMMIT");
      return {
        id: next.id,
        tokenHash: next.tokenHash,
        login: old.login,
        name: old.name,
        avatarUrl: old.avatarUrl,
        createdAt: next.createdAt,
        expiresAt: next.expiresAt,
        revokedAt: null,
        lastSeenAt: next.createdAt,
      };
    } catch (err) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        /* ignore rollback failure */
      }
      throw err;
    }
  }

  /**
   * 清理过期/已撤销会话；`retentionSec` 可保留最近一段时间的已过期/撤销记录（默认 0 立即清）。
   */
  cleanup(nowSec: number, retentionSec = 0): number {
    const cutoff = nowSec - Math.max(0, retentionSec);
    const res = this.db
      .prepare(
        "DELETE FROM sessions WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at <= ?)",
      )
      .run(cutoff, cutoff);
    return Number(res.changes);
  }

  close(): void {
    this.db.close();
  }

  get path(): string {
    return this.dbPath;
  }
}

/* -------------------------------------------------------------------------- */
/* GitHub /user 身份短 TTL 缓存（内存；按 sha256(token) 索引，上限约 256 条）     */
/* -------------------------------------------------------------------------- */

export interface CachedGitHubUser {
  login: string;
  name: string | null;
  avatarUrl: string | null;
}

export class GitHubIdentityCache {
  private readonly entries = new Map<string, { user: CachedGitHubUser; expiresAt: number }>();

  constructor(
    private readonly ttlMs = 60_000,
    private readonly maxEntries = 256,
  ) {}

  get(token: string, nowMs = Date.now()): CachedGitHubUser | null {
    const key = sha256Hex(token);
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= nowMs) {
      this.entries.delete(key);
      return null;
    }
    return entry.user;
  }

  set(token: string, user: CachedGitHubUser, nowMs = Date.now()): void {
    const key = sha256Hex(token);
    if (this.entries.has(key)) this.entries.delete(key);
    const limit = Math.max(1, this.maxEntries);
    while (this.entries.size >= limit) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    this.entries.set(key, { user, expiresAt: nowMs + this.ttlMs });
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
