import type { UsageCounters, UsageDaily, UsageRepository } from "../../domain/usage";

interface CounterRow {
  user_id: string;
  day: string;
  day_count: number;
  month: string;
  month_count: number;
  minute: string;
  minute_count: number;
  updated_at: number;
}

interface DailyRow {
  user_id: string;
  day: string;
  requests: number;
  solved: number;
  skipped: number;
  failed: number;
}

function mapCounter(r: CounterRow): UsageCounters {
  return {
    userId: r.user_id,
    day: r.day,
    dayCount: r.day_count,
    month: r.month,
    monthCount: r.month_count,
    minute: r.minute,
    minuteCount: r.minute_count,
    updatedAt: r.updated_at,
  };
}

const UPSERT_SQL = `INSERT INTO usage_counters
  (user_id, day, day_count, month, month_count, minute, minute_count, updated_at)
VALUES (?1, ?2, 1, ?3, 1, ?4, 1, ?5)
ON CONFLICT(user_id) DO UPDATE SET
  day = excluded.day,
  day_count = CASE WHEN usage_counters.day = excluded.day THEN usage_counters.day_count + 1 ELSE 1 END,
  month = excluded.month,
  month_count = CASE WHEN usage_counters.month = excluded.month THEN usage_counters.month_count + 1 ELSE 1 END,
  minute = excluded.minute,
  minute_count = CASE WHEN usage_counters.minute = excluded.minute THEN usage_counters.minute_count + 1 ELSE 1 END,
  updated_at = excluded.updated_at
WHERE
  (CASE WHEN usage_counters.day = excluded.day THEN usage_counters.day_count ELSE 0 END) < ?6
  AND (CASE WHEN usage_counters.month = excluded.month THEN usage_counters.month_count ELSE 0 END) < ?7
  AND (CASE WHEN usage_counters.minute = excluded.minute THEN usage_counters.minute_count ELSE 0 END) < ?8;`;

export class D1UsageRepository implements UsageRepository {
  constructor(private readonly db: D1Database) {}

  async consume(params: {
    userId: string;
    day: string;
    month: string;
    minute: string;
    now: number;
    dailyLimit: number;
    monthlyLimit: number;
    minuteLimit: number;
  }): Promise<{ allowed: boolean; counters: UsageCounters | null }> {
    const dl = params.dailyLimit === 0 ? 2147483647 : params.dailyLimit;
    const ml = params.monthlyLimit === 0 ? 2147483647 : params.monthlyLimit;
    const rl = params.minuteLimit === 0 ? 2147483647 : params.minuteLimit;
    const res = await this.db
      .prepare(UPSERT_SQL)
      .bind(params.userId, params.day, params.month, params.minute, params.now, dl, ml, rl)
      .run();
    const allowed = (res.meta.changes ?? 0) === 1;
    const row = await this.db.prepare("SELECT * FROM usage_counters WHERE user_id = ?1").bind(params.userId).first<CounterRow>();
    return { allowed, counters: row ? mapCounter(row) : null };
  }

  async getCounters(userId: string): Promise<UsageCounters | null> {
    const r = await this.db.prepare("SELECT * FROM usage_counters WHERE user_id = ?1").bind(userId).first<CounterRow>();
    return r ? mapCounter(r) : null;
  }

  async recordOutcome(userId: string, day: string, outcome: "solved" | "skipped" | "failed"): Promise<void> {
    const solved = outcome === "solved" ? 1 : 0;
    const skipped = outcome === "skipped" ? 1 : 0;
    const failed = outcome === "failed" ? 1 : 0;
    await this.db
      .prepare(
        "INSERT INTO usage_daily (user_id, day, requests, solved, skipped, failed) VALUES (?1,?2,1,?3,?4,?5) ON CONFLICT(user_id, day) DO UPDATE SET requests=requests+1, solved=solved+?3, skipped=skipped+?4, failed=failed+?5",
      )
      .bind(userId, day, solved, skipped, failed)
      .run();
  }

  async listDaily(userId: string, days: number): Promise<UsageDaily[]> {
    const limit = Math.max(1, Math.min(365, days));
    const res = await this.db
      .prepare("SELECT * FROM usage_daily WHERE user_id = ?1 ORDER BY day DESC LIMIT ?2")
      .bind(userId, limit)
      .all<DailyRow>();
    return (res.results ?? []).map((r) => ({
      userId: r.user_id,
      day: r.day,
      requests: r.requests,
      solved: r.solved,
      skipped: r.skipped,
      failed: r.failed,
    }));
  }
}
