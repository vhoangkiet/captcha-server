import type { D1UserRepository } from "../infrastructure/d1/users";
import type { D1OrderRepository } from "../infrastructure/d1/orders";
import type { D1UsageRepository } from "../infrastructure/d1/usage";
import type { D1SubscriptionRepository } from "../infrastructure/d1/subscriptions";
import { dayKey, monthKey } from "../lib/time";

export class StatsService {
  constructor(
    private readonly users: D1UserRepository,
    private readonly orders: D1OrderRepository,
    private readonly usage: D1UsageRepository,
    private readonly subs: D1SubscriptionRepository,
    private readonly db: D1Database,
  ) {}

  async getStats() {
    const now = Date.now();
    const today = dayKey(now);
    const month = monthKey(now);
    const startDay = Date.parse(today + "T00:00:00+07:00");
    const startMonth = Date.parse(month + "-01T00:00:00+07:00");

    const totalUsers = await this.db.prepare("SELECT COUNT(*) AS c FROM users").first<{ c: number }>();
    const activeUsers = await this.db.prepare("SELECT COUNT(*) AS c FROM users WHERE status='active'").first<{ c: number }>();
    const blockedUsers = await this.db.prepare("SELECT COUNT(*) AS c FROM users WHERE status='blocked'").first<{ c: number }>();
    const newToday = await this.db.prepare("SELECT COUNT(*) AS c FROM users WHERE created_at >= ?1").bind(startDay).first<{ c: number }>();

    const pendingOrders = await this.db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status='pending'").first<{ c: number }>();
    const paidTodayRow = await this.db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(amount_vnd),0) AS s FROM orders WHERE status='paid' AND paid_at >= ?1").bind(startDay).first<{ c: number; s: number }>();
    const revenueMonthRow = await this.db.prepare("SELECT COALESCE(SUM(amount_vnd),0) AS s FROM orders WHERE status='paid' AND paid_at >= ?1").bind(startMonth).first<{ s: number }>();

    const usageToday = await this.db.prepare("SELECT COALESCE(SUM(requests),0) AS r, COALESCE(SUM(solved),0) AS s, COALESCE(SUM(skipped),0) AS k, COALESCE(SUM(failed),0) AS f FROM usage_daily WHERE day = ?1").bind(today).first<{ r: number; s: number; k: number; f: number }>();

    const activeSubs = await this.db.prepare("SELECT COUNT(*) AS c FROM subscriptions WHERE status='active' AND expires_at > ?1").bind(now).first<{ c: number }>();
    const expiring7d = await this.db.prepare("SELECT COUNT(*) AS c FROM subscriptions WHERE status='active' AND expires_at > ?1 AND expires_at <= ?2").bind(now, now + 7*24*60*60*1000).first<{ c: number }>();

    const topRows = await this.db.prepare("SELECT ud.user_id, u.username, ud.requests AS requests_today FROM usage_daily ud JOIN users u ON u.id = ud.user_id WHERE ud.day = ?1 ORDER BY ud.requests DESC LIMIT 10").bind(today).all<{ user_id: string; username: string; requests_today: number }>();

    return {
      users: {
        total: totalUsers?.c ?? 0,
        active: activeUsers?.c ?? 0,
        blocked: blockedUsers?.c ?? 0,
        new_today: newToday?.c ?? 0,
      },
      orders: {
        pending: pendingOrders?.c ?? 0,
        paid_today: paidTodayRow?.c ?? 0,
        revenue_today: paidTodayRow?.s ?? 0,
        revenue_month: revenueMonthRow?.s ?? 0,
      },
      usage: {
        requests_today: usageToday?.r ?? 0,
        solved_today: usageToday?.s ?? 0,
        skipped_today: usageToday?.k ?? 0,
        failed_today: usageToday?.f ?? 0,
      },
      subscriptions: {
        active: activeSubs?.c ?? 0,
        expiring_7d: expiring7d?.c ?? 0,
      },
      top_users: (topRows.results ?? []).map((r) => ({ user_id: r.user_id, username: r.username, requests_today: r.requests_today })),
    };
  }
}
