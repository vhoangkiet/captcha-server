import type { Subscription, SubscriptionRepository } from "../../domain/subscription";

interface SubRow {
  id: string;
  user_id: string;
  plan_id: string;
  starts_at: number;
  expires_at: number;
  status: string;
  order_id: string | null;
  is_trial: number;
  created_at: number;
}

function mapRow(r: SubRow): Subscription {
  return {
    id: r.id,
    userId: r.user_id,
    planId: r.plan_id,
    startsAt: r.starts_at,
    expiresAt: r.expires_at,
    status: r.status as Subscription["status"],
    orderId: r.order_id,
    isTrial: r.is_trial === 1,
    createdAt: r.created_at,
  };
}

export class D1SubscriptionRepository implements SubscriptionRepository {
  constructor(private readonly db: D1Database) {}

  async getActiveByUser(userId: string, now: number): Promise<Subscription | null> {
    const r = await this.db
      .prepare("SELECT * FROM subscriptions WHERE user_id = ?1 AND status = 'active' AND starts_at <= ?2 AND expires_at > ?2 ORDER BY expires_at DESC LIMIT 1")
      .bind(userId, now)
      .first<SubRow>();
    return r ? mapRow(r) : null;
  }

  async getById(id: string): Promise<Subscription | null> {
    const r = await this.db.prepare("SELECT * FROM subscriptions WHERE id = ?1").bind(id).first<SubRow>();
    return r ? mapRow(r) : null;
  }

  async getByOrderId(orderId: string): Promise<Subscription | null> {
    const r = await this.db.prepare("SELECT * FROM subscriptions WHERE order_id = ?1").bind(orderId).first<SubRow>();
    return r ? mapRow(r) : null;
  }

  async listByUser(userId: string): Promise<Subscription[]> {
    const res = await this.db.prepare("SELECT * FROM subscriptions WHERE user_id = ?1 ORDER BY created_at DESC").bind(userId).all<SubRow>();
    return (res.results ?? []).map(mapRow);
  }

  async hasTrial(userId: string): Promise<boolean> {
    const r = await this.db.prepare("SELECT COUNT(*) AS c FROM subscriptions WHERE user_id = ?1 AND is_trial = 1").bind(userId).first<{ c: number }>();
    return (r?.c ?? 0) > 0;
  }

  async create(sub: Subscription): Promise<void> {
    await this.db
      .prepare("INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at, status, order_id, is_trial, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)")
      .bind(sub.id, sub.userId, sub.planId, sub.startsAt, sub.expiresAt, sub.status, sub.orderId, sub.isTrial ? 1 : 0, sub.createdAt)
      .run();
  }

  prepareCreate(sub: import("../../domain/subscription").Subscription): D1PreparedStatement {
    return this.db
      .prepare("INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at, status, order_id, is_trial, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)")
      .bind(sub.id, sub.userId, sub.planId, sub.startsAt, sub.expiresAt, sub.status, sub.orderId, sub.isTrial ? 1 : 0, sub.createdAt);
  }

  /**
   * Chỉ tạo subscription nếu order tương ứng đã thực sự được chuyển sang 'paid'
   * trong cùng batch. Tránh race: user huỷ đơn xen giữa lúc activation đọc và ghi.
   */
  prepareCreatePaid(sub: import("../../domain/subscription").Subscription): D1PreparedStatement {
    return this.db
      .prepare(
        "INSERT INTO subscriptions (id, user_id, plan_id, starts_at, expires_at, status, order_id, is_trial, created_at) " +
          "SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9 WHERE EXISTS (SELECT 1 FROM orders WHERE id=?7 AND status='paid')",
      )
      .bind(sub.id, sub.userId, sub.planId, sub.startsAt, sub.expiresAt, sub.status, sub.orderId, sub.isTrial ? 1 : 0, sub.createdAt);
  }

  prepareCancelById(id: string, now: number): D1PreparedStatement {
    return this.db.prepare("UPDATE subscriptions SET status = 'cancelled', expires_at = ?1 WHERE id = ?2 AND status = 'active'").bind(now, id);
  }

  async expireDue(now: number): Promise<number> {
    const res = await this.db.prepare("UPDATE subscriptions SET status = 'expired' WHERE status = 'active' AND expires_at <= ?1").bind(now).run();
    return res.meta.changes ?? 0;
  }
}
