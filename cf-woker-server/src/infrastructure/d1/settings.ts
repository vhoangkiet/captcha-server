import type { SettingsRepository } from "../../domain/settings";

interface SettingRow {
  key: string;
  value: string;
  updated_at: number;
}

export class D1SettingsRepository implements SettingsRepository {
  constructor(private readonly db: D1Database) {}

  async get(key: string): Promise<string | null> {
    const r = await this.db.prepare("SELECT value FROM settings WHERE key = ?1").bind(key).first<{ value: string }>();
    return r?.value ?? null;
  }

  async getAll(): Promise<Record<string, string>> {
    const res = await this.db.prepare("SELECT key, value FROM settings").all<SettingRow>();
    const out: Record<string, string> = {};
    for (const r of res.results ?? []) out[r.key] = r.value;
    return out;
  }

  async set(key: string, value: string, now: number): Promise<void> {
    await this.db
      .prepare("INSERT INTO settings (key, value, updated_at) VALUES (?1,?2,?3) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
      .bind(key, value, now)
      .run();
  }

  async setMany(entries: Record<string, string>, now: number): Promise<void> {
    const stmts = Object.entries(entries).map(([k, v]) =>
      this.db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?1,?2,?3) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at").bind(k, v, now),
    );
    if (stmts.length) await this.db.batch(stmts);
  }
}
