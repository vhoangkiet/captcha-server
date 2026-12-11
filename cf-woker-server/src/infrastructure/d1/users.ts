import type { User, UserRepository, UserRole, UserStatus } from "../../domain/user";
import { all, first } from "./db";

interface UserRow {
  id: string;
  username: string;
  email: string | null;
  password_hash: string;
  role: string;
  status: string;
  created_at: number;
  updated_at: number;
  last_login_at: number | null;
}

function mapRow(r: UserRow): User {
  return {
    id: r.id,
    username: r.username,
    email: r.email,
    passwordHash: r.password_hash,
    role: r.role as UserRole,
    status: r.status as UserStatus,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastLoginAt: r.last_login_at,
  };
}

export class D1UserRepository implements UserRepository {
  constructor(private readonly db: D1Database) {}

  async getById(id: string): Promise<User | null> {
    const r = await first<UserRow>(this.db.prepare("SELECT * FROM users WHERE id = ?1").bind(id));
    return r ? mapRow(r) : null;
  }

  async getByUsername(username: string): Promise<User | null> {
    const r = await first<UserRow>(this.db.prepare("SELECT * FROM users WHERE username = ?1 COLLATE NOCASE").bind(username));
    return r ? mapRow(r) : null;
  }

  async getByEmail(email: string): Promise<User | null> {
    const r = await first<UserRow>(this.db.prepare("SELECT * FROM users WHERE email = ?1").bind(email));
    return r ? mapRow(r) : null;
  }

  async create(user: User): Promise<void> {
    await this.db
      .prepare(
        "INSERT INTO users (id, username, email, password_hash, role, status, created_at, updated_at, last_login_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
      )
      .bind(user.id, user.username, user.email, user.passwordHash, user.role, user.status, user.createdAt, user.updatedAt, user.lastLoginAt)
      .run();
  }

  async updateStatus(id: string, status: UserStatus, now: number): Promise<void> {
    await this.db.prepare("UPDATE users SET status = ?1, updated_at = ?2 WHERE id = ?3").bind(status, now, id).run();
  }

  async updateRole(id: string, role: UserRole, now: number): Promise<void> {
    await this.db.prepare("UPDATE users SET role = ?1, updated_at = ?2 WHERE id = ?3").bind(role, now, id).run();
  }

  async updatePassword(id: string, passwordHash: string, now: number): Promise<void> {
    await this.db.prepare("UPDATE users SET password_hash = ?1, updated_at = ?2 WHERE id = ?3").bind(passwordHash, now, id).run();
  }

  async updateLastLogin(id: string, now: number): Promise<void> {
    await this.db.prepare("UPDATE users SET last_login_at = ?1, updated_at = ?2 WHERE id = ?3").bind(now, now, id).run();
  }

  async countActiveAdmins(): Promise<number> {
    const r = await first<{ c: number }>(this.db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND status = 'active'"));
    return r?.c ?? 0;
  }

  async list(opts?: { q?: string; status?: UserStatus; page?: number; pageSize?: number }): Promise<{ items: User[]; total: number }> {
    const page = Math.max(1, opts?.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, opts?.pageSize ?? 20));
    const offset = (page - 1) * pageSize;
    const conds: string[] = [];
    const binds: unknown[] = [];
    let i = 1;
    if (opts?.q) {
      conds.push(`(username LIKE ?${i} OR email LIKE ?${i})`);
      binds.push(`%${opts.q}%`);
      i++;
    }
    if (opts?.status) {
      conds.push(`status = ?${i}`);
      binds.push(opts.status);
      i++;
    }
    const where = conds.length ? "WHERE " + conds.join(" AND ") : "";
    const totalRow = await first<{ c: number }>(this.db.prepare(`SELECT COUNT(*) AS c FROM users ${where}`).bind(...binds));
    const total = totalRow?.c ?? 0;
    const rows = await all<UserRow>(this.db.prepare(`SELECT * FROM users ${where} ORDER BY created_at DESC LIMIT ?${i} OFFSET ?${i + 1}`).bind(...binds, pageSize, offset));
    return { items: rows.map(mapRow), total };
  }
}
