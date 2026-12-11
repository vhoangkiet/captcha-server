export interface Session {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  ip: string | null;
  userAgent: string | null;
}

interface SessionRow {
  token_hash: string;
  user_id: string;
  created_at: number;
  expires_at: number;
  ip: string | null;
  user_agent: string | null;
}

function mapRow(r: SessionRow): Session {
  return {
    tokenHash: r.token_hash,
    userId: r.user_id,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    ip: r.ip,
    userAgent: r.user_agent,
  };
}

export class D1SessionRepository {
  constructor(private readonly db: D1Database) {}

  async create(s: Session): Promise<void> {
    await this.db
      .prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip, user_agent) VALUES (?1,?2,?3,?4,?5,?6)")
      .bind(s.tokenHash, s.userId, s.createdAt, s.expiresAt, s.ip, s.userAgent)
      .run();
  }

  async getByTokenHash(hash: string): Promise<Session | null> {
    const r = await this.db.prepare("SELECT * FROM sessions WHERE token_hash = ?1").bind(hash).first<SessionRow>();
    return r ? mapRow(r) : null;
  }

  async deleteByTokenHash(hash: string): Promise<void> {
    await this.db.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(hash).run();
  }

  async deleteByUser(userId: string): Promise<void> {
    await this.db.prepare("DELETE FROM sessions WHERE user_id = ?1").bind(userId).run();
  }

  async deleteExpired(now: number): Promise<number> {
    const res = await this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?1").bind(now).run();
    return res.meta.changes ?? 0;
  }

  async deleteAllExcept(userId: string, keepHash: string): Promise<void> {
    await this.db.prepare("DELETE FROM sessions WHERE user_id = ?1 AND token_hash != ?2").bind(userId, keepHash).run();
  }
}
