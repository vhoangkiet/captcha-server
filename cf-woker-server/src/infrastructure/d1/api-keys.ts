import type { ApiKey, ApiKeyRepository } from "../../domain/apikey";

interface ApiKeyRow {
  id: string;
  user_id: string;
  prefix: string;
  key_hash: string;
  label: string | null;
  bound_username: string | null;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
}

function mapRow(r: ApiKeyRow): ApiKey {
  return {
    id: r.id,
    userId: r.user_id,
    prefix: r.prefix,
    keyHash: r.key_hash,
    label: r.label,
    boundUsername: r.bound_username,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    revokedAt: r.revoked_at,
  };
}

export class D1ApiKeyRepository implements ApiKeyRepository {
  constructor(private readonly db: D1Database) {}

  async getById(id: string): Promise<ApiKey | null> {
    const r = await this.db.prepare("SELECT * FROM api_keys WHERE id = ?1").bind(id).first<ApiKeyRow>();
    return r ? mapRow(r) : null;
  }

  async getByHash(hash: string): Promise<ApiKey | null> {
    const r = await this.db.prepare("SELECT * FROM api_keys WHERE key_hash = ?1").bind(hash).first<ApiKeyRow>();
    return r ? mapRow(r) : null;
  }

  async listByUser(userId: string): Promise<ApiKey[]> {
    const res = await this.db.prepare("SELECT * FROM api_keys WHERE user_id = ?1 ORDER BY created_at DESC").bind(userId).all<ApiKeyRow>();
    return (res.results ?? []).map(mapRow);
  }

  async countActiveByUser(userId: string): Promise<number> {
    const r = await this.db.prepare("SELECT COUNT(*) AS c FROM api_keys WHERE user_id = ?1 AND revoked_at IS NULL").bind(userId).first<{ c: number }>();
    return r?.c ?? 0;
  }

  async create(key: ApiKey, maxKeys?: number): Promise<boolean> {
    if (maxKeys === undefined) {
      await this.db
        .prepare("INSERT INTO api_keys (id, user_id, prefix, key_hash, label, bound_username, created_at, last_used_at, revoked_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)")
        .bind(key.id, key.userId, key.prefix, key.keyHash, key.label, key.boundUsername, key.createdAt, key.lastUsedAt, key.revokedAt)
        .run();
      return true;
    }
    // Conditional insert: kiểm tra và ghi trong cùng 1 câu, chống race vượt max key.
    const res = await this.db
      .prepare(
        "INSERT INTO api_keys (id, user_id, prefix, key_hash, label, bound_username, created_at, last_used_at, revoked_at) " +
          "SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9 WHERE (SELECT COUNT(*) FROM api_keys WHERE user_id=?2 AND revoked_at IS NULL) < ?10",
      )
      .bind(key.id, key.userId, key.prefix, key.keyHash, key.label, key.boundUsername, key.createdAt, key.lastUsedAt, key.revokedAt, maxKeys)
      .run();
    return (res.meta.changes ?? 0) === 1;
  }

  async revoke(id: string, now: number): Promise<void> {
    await this.db.prepare("UPDATE api_keys SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL").bind(now, id).run();
  }

  async touchLastUsed(id: string, now: number, throttleMs: number): Promise<void> {
    await this.db
      .prepare("UPDATE api_keys SET last_used_at = ?1 WHERE id = ?2 AND (last_used_at IS NULL OR last_used_at < ?3)")
      .bind(now, id, now - throttleMs)
      .run();
  }
}
