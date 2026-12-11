import type { AuditLog, AuditRepository } from "../../domain/audit";

interface AuditRow {
  id: number;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  detail: string | null;
  ip: string | null;
  created_at: number;
}

function mapRow(r: AuditRow): AuditLog {
  return {
    id: r.id,
    actorId: r.actor_id,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    detail: r.detail,
    ip: r.ip,
    createdAt: r.created_at,
  };
}

export class D1AuditRepository implements AuditRepository {
  constructor(private readonly db: D1Database) {}

  async add(log: Omit<AuditLog, "id">): Promise<void> {
    await this.db
      .prepare("INSERT INTO audit_logs (actor_id, action, target_type, target_id, detail, ip, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)")
      .bind(log.actorId, log.action, log.targetType, log.targetId, log.detail, log.ip, log.createdAt)
      .run();
  }

  async list(opts?: { action?: string; page?: number; pageSize?: number }): Promise<{ items: AuditLog[]; total: number }> {
    const page = Math.max(1, opts?.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, opts?.pageSize ?? 20));
    const offset = (page - 1) * pageSize;
    const conds: string[] = [];
    const binds: unknown[] = [];
    if (opts?.action) {
      conds.push("action = ?1");
      binds.push(opts.action);
    }
    const where = conds.length ? "WHERE " + conds.join(" AND ") : "";
    const totalRow = await this.db.prepare(`SELECT COUNT(*) AS c FROM audit_logs ${where}`).bind(...binds).first<{ c: number }>();
    const total = totalRow?.c ?? 0;
    const idx = binds.length + 1;
    const rows = await this.db
      .prepare(`SELECT * FROM audit_logs ${where} ORDER BY created_at DESC LIMIT ?${idx} OFFSET ?${idx + 1}`)
      .bind(...binds, pageSize, offset)
      .all<AuditRow>();
    return { items: (rows.results ?? []).map(mapRow), total };
  }

  /** Audit chỉ được ghi nếu order đạt đúng status trong cùng batch. */
  prepareAddForOrderStatus(log: Omit<import("../../domain/audit").AuditLog, "id">, orderId: string, status: string): D1PreparedStatement {
    return this.db
      .prepare(
        "INSERT INTO audit_logs (actor_id, action, target_type, target_id, detail, ip, created_at) " +
          "SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE EXISTS (SELECT 1 FROM orders WHERE id=?8 AND status=?9)",
      )
      .bind(log.actorId, log.action, log.targetType, log.targetId, log.detail, log.ip, log.createdAt, orderId, status);
  }

  prepareAddForPaidOrder(log: Omit<import("../../domain/audit").AuditLog, "id">, orderId: string): D1PreparedStatement {
    return this.prepareAddForOrderStatus(log, orderId, "paid");
  }

  /** Audit chỉ được ghi nếu user đạt đúng status trong cùng batch. */
  prepareAddForUserStatus(log: Omit<import("../../domain/audit").AuditLog, "id">, userId: string, status: string): D1PreparedStatement {
    return this.db
      .prepare(
        "INSERT INTO audit_logs (actor_id, action, target_type, target_id, detail, ip, created_at) " +
          "SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE EXISTS (SELECT 1 FROM users WHERE id=?8 AND status=?9)",
      )
      .bind(log.actorId, log.action, log.targetType, log.targetId, log.detail, log.ip, log.createdAt, userId, status);
  }

  /** Audit chỉ được ghi nếu user đạt đúng role trong cùng batch. */
  prepareAddForUserRole(log: Omit<import("../../domain/audit").AuditLog, "id">, userId: string, role: string): D1PreparedStatement {
    return this.db
      .prepare(
        "INSERT INTO audit_logs (actor_id, action, target_type, target_id, detail, ip, created_at) " +
          "SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE EXISTS (SELECT 1 FROM users WHERE id=?8 AND role=?9)",
      )
      .bind(log.actorId, log.action, log.targetType, log.targetId, log.detail, log.ip, log.createdAt, userId, role);
  }

  prepareAdd(log: Omit<import("../../domain/audit").AuditLog, "id">): D1PreparedStatement {
    return this.db
      .prepare("INSERT INTO audit_logs (actor_id, action, target_type, target_id, detail, ip, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)")
      .bind(log.actorId, log.action, log.targetType, log.targetId, log.detail, log.ip, log.createdAt);
  }

  async deleteOlderThan(ms: number): Promise<number> {
    const res = await this.db.prepare("DELETE FROM audit_logs WHERE created_at < ?1").bind(ms).run();
    return res.meta.changes ?? 0;
  }
}
