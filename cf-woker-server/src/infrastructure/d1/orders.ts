import type { Order, OrderRepository, OrderStatus } from "../../domain/billing";
import { all, first } from "./db";

interface OrderRow {
  id: string;
  code: string;
  user_id: string;
  plan_id: string;
  amount_vnd: number;
  status: string;
  payment_method: string;
  payment_ref: string | null;
  payment_snapshot: string | null;
  note: string | null;
  created_at: number;
  expires_at: number;
  paid_at: number | null;
  confirmed_by: string | null;
}

function mapRow(r: OrderRow): Order {
  return {
    id: r.id,
    code: r.code,
    userId: r.user_id,
    planId: r.plan_id,
    amountVnd: r.amount_vnd,
    status: r.status as OrderStatus,
    paymentMethod: r.payment_method,
    paymentRef: r.payment_ref,
    paymentSnapshot: r.payment_snapshot,
    note: r.note,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    paidAt: r.paid_at,
    confirmedBy: r.confirmed_by,
  };
}

export class D1OrderRepository implements OrderRepository {
  constructor(private readonly db: D1Database) {}

  async getById(id: string): Promise<Order | null> {
    const r = await first<OrderRow>(this.db.prepare("SELECT * FROM orders WHERE id = ?1").bind(id));
    return r ? mapRow(r) : null;
  }

  async getByCode(code: string): Promise<Order | null> {
    const r = await first<OrderRow>(this.db.prepare("SELECT * FROM orders WHERE code = ?1").bind(code));
    return r ? mapRow(r) : null;
  }

  async listByUser(userId: string, page = 1, pageSize = 20): Promise<{ items: Order[]; total: number }> {
    const p = Math.max(1, page);
    const ps = Math.min(100, Math.max(1, pageSize));
    const offset = (p - 1) * ps;
    const totalRow = await first<{ c: number }>(this.db.prepare("SELECT COUNT(*) AS c FROM orders WHERE user_id = ?1").bind(userId));
    const total = totalRow?.c ?? 0;
    const rows = await all<OrderRow>(this.db.prepare("SELECT * FROM orders WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2 OFFSET ?3").bind(userId, ps, offset));
    return { items: rows.map(mapRow), total };
  }

  async list(opts: { status?: string; q?: string; page?: number; pageSize?: number }): Promise<{ items: Order[]; total: number }> {
    const page = Math.max(1, opts.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 20));
    const offset = (page - 1) * pageSize;
    const conds: string[] = [];
    const binds: unknown[] = [];
    let i = 1;
    if (opts.status) {
      conds.push(`status = ?${i}`);
      binds.push(opts.status);
      i++;
    }
    if (opts.q) {
      conds.push(`(code LIKE ?${i} OR user_id LIKE ?${i})`);
      binds.push(`%${opts.q}%`);
      i++;
    }
    const where = conds.length ? "WHERE " + conds.join(" AND ") : "";
    const totalRow = await first<{ c: number }>(this.db.prepare(`SELECT COUNT(*) AS c FROM orders ${where}`).bind(...binds));
    const total = totalRow?.c ?? 0;
    const rows = await all<OrderRow>(this.db.prepare(`SELECT * FROM orders ${where} ORDER BY created_at DESC LIMIT ?${i} OFFSET ?${i + 1}`).bind(...binds, pageSize, offset));
    return { items: rows.map(mapRow), total };
  }

  async create(order: Order): Promise<void> {
    await this.db
      .prepare(
        "INSERT INTO orders (id, code, user_id, plan_id, amount_vnd, status, payment_method, payment_ref, payment_snapshot, note, created_at, expires_at, paid_at, confirmed_by) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
      )
      .bind(
        order.id,
        order.code,
        order.userId,
        order.planId,
        order.amountVnd,
        order.status,
        order.paymentMethod,
        order.paymentRef,
        order.paymentSnapshot,
        order.note,
        order.createdAt,
        order.expiresAt,
        order.paidAt,
        order.confirmedBy,
      )
      .run();
  }

  async update(order: Order): Promise<void> {
    await this.db
      .prepare(
        "UPDATE orders SET status=?1, payment_ref=?2, payment_snapshot=?3, note=?4, expires_at=?5, paid_at=?6, confirmed_by=?7 WHERE id=?8",
      )
      .bind(order.status, order.paymentRef, order.paymentSnapshot, order.note, order.expiresAt, order.paidAt, order.confirmedBy, order.id)
      .run();
  }

  // prepared statements for batch activation
  prepareMarkPaid(id: string, paidAt: number, paymentRef: string | null, confirmedBy: string | null): D1PreparedStatement {
    return this.db
      .prepare("UPDATE orders SET status='paid', paid_at=?1, payment_ref=?2, confirmed_by=?3 WHERE id=?4 AND status IN ('pending','expired')")
      .bind(paidAt, paymentRef, confirmedBy, id);
  }

  prepareCancel(id: string, now: number): D1PreparedStatement {
    return this.db.prepare("UPDATE orders SET status='cancelled' WHERE id=?1 AND status='pending'").bind(id);
    // now unused but keep signature
    void now;
  }

  prepareRefund(id: string): D1PreparedStatement {
    return this.db.prepare("UPDATE orders SET status='refunded' WHERE id=?1 AND status='paid'").bind(id);
  }
}
