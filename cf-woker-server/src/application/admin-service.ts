import type { User, UserRepository } from "../domain/user";
import type { Subscription } from "../domain/subscription";
import type { Plan } from "../domain/subscription";
import type { Order } from "../domain/billing";
import type { D1UserRepository } from "../infrastructure/d1/users";
import type { D1SessionRepository } from "../infrastructure/d1/sessions";
import type { D1SubscriptionRepository } from "../infrastructure/d1/subscriptions";
import type { D1PlanRepository } from "../infrastructure/d1/plans";
import type { D1OrderRepository } from "../infrastructure/d1/orders";
import type { D1ApiKeyRepository } from "../infrastructure/d1/api-keys";
import type { D1AuditRepository } from "../infrastructure/d1/audit";
import { SettingsService } from "./settings-service";
import { ActivationService } from "./activation-service";
import { AppError } from "./auth-service";
import { hashPassword } from "../lib/crypto";
import { randomBytes } from "../lib/crypto";
import { newId } from "../lib/ids";
import type { AppConfig } from "../config";
import { calendarDaysLeft } from "../lib/time";

const ALLOWED_SETTINGS = [
  "site_name","support_contact","announcement",
  "bank_id","bank_account_no","bank_account_name","bank_template",
  "registration_enabled","trial_enabled","orders_enabled",
  "order_ttl_minutes",
  "sepay_auth_mode","sepay_account_no",
  "user_info_default_days",
];

function tempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const b = randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i++) out += chars[b[i] % chars.length];
  return out;
}

export class AdminService {
  constructor(
    private readonly users: D1UserRepository,
    private readonly sessions: D1SessionRepository,
    private readonly subs: D1SubscriptionRepository,
    private readonly plans: D1PlanRepository,
    private readonly orders: D1OrderRepository,
    private readonly apiKeys: D1ApiKeyRepository,
    private readonly audit: D1AuditRepository,
    private readonly settings: SettingsService,
    private readonly activation: ActivationService,
    private readonly cfg: AppConfig,
    private readonly db: D1Database,
  ) {}

  async listUsers(q?: string, status?: string, page?: number, pageSize?: number) {
    const res = await this.users.list({ q, status: status as any, page, pageSize });
    const now = Date.now();
    const ids = res.items.map((u) => u.id);
    const subMap = new Map<string, { plan_code: string; plan_name: string; expires_at: number }>();
    if (ids.length) {
      // Một query JOIN thay vì N+1 (sub + plan cho từng user).
      const placeholders = ids.map((_, i) => `?${i + 1}`).join(",");
      const rows = await this.db
        .prepare(
          `SELECT s.user_id, s.expires_at, p.code AS plan_code, p.name AS plan_name
           FROM subscriptions s JOIN plans p ON p.id = s.plan_id
           WHERE s.user_id IN (${placeholders})
             AND s.status='active' AND s.starts_at <= ?${ids.length + 1} AND s.expires_at > ?${ids.length + 2}
           ORDER BY s.expires_at DESC`,
        )
        .bind(...ids, now, now)
        .all<{ user_id: string; expires_at: number; plan_code: string; plan_name: string }>();
      for (const row of rows.results ?? []) {
        if (!subMap.has(row.user_id)) subMap.set(row.user_id, row);
      }
    }
    const items = res.items.map((u) => {
      const sub = subMap.get(u.id) ?? null;
      return {
        id: u.id,
        username: u.username,
        email: u.email ?? "",
        role: u.role,
        status: u.status,
        created_at: new Date(u.createdAt).toISOString(),
        last_login_at: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
        subscription: sub
          ? {
              plan_code: sub.plan_code,
              plan_name: sub.plan_name,
              expires_at: new Date(sub.expires_at).toISOString(),
              days_left: calendarDaysLeft(now, sub.expires_at),
            }
          : null,
      };
    });
    return { items, total: res.total, page: page ?? 1, page_size: pageSize ?? 20 };
  }

  async getUserDetail(id: string) {
    const user = await this.users.getById(id);
    if (!user) throw new AppError("NOT_FOUND", "Không tìm thấy user", 404);
    const sub = await this.subs.getActiveByUser(user.id, Date.now());
    const plan = sub ? await this.plans.getById(sub.planId) : null;
    const orders = await this.orders.listByUser(user.id, 1, 50);
    const keys = await this.apiKeys.listByUser(user.id);
    const usage = await this.db.prepare("SELECT * FROM usage_daily WHERE user_id = ?1 ORDER BY day DESC LIMIT 30").bind(user.id).all<any>();
    return {
      user: {
        id: user.id,
        username: user.username,
        email: user.email ?? "",
        role: user.role,
        status: user.status,
        created_at: new Date(user.createdAt).toISOString(),
        updated_at: new Date(user.updatedAt).toISOString(),
        last_login_at: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
      },
      subscription: sub && plan
        ? { id: sub.id, plan_id: sub.planId, plan_code: plan.code, plan_name: plan.name, starts_at: new Date(sub.startsAt).toISOString(), expires_at: new Date(sub.expiresAt).toISOString(), status: sub.status, is_trial: sub.isTrial }
        : null,
      orders: orders.items.map((o) => ({
        id: o.id, code: o.code, plan_id: o.planId, amount_vnd: o.amountVnd, status: o.status, created_at: new Date(o.createdAt).toISOString(), expires_at: new Date(o.expiresAt).toISOString(), paid_at: o.paidAt ? new Date(o.paidAt).toISOString() : null,
      })),
      api_keys: keys.map((k) => ({ id: k.id, prefix: k.prefix, label: k.label, bound_username: k.boundUsername, created_at: new Date(k.createdAt).toISOString(), revoked_at: k.revokedAt ? new Date(k.revokedAt).toISOString() : null })),
      usage: (usage.results ?? []).map((r: any) => ({ day: r.day, requests: r.requests, solved: r.solved, skipped: r.skipped, failed: r.failed })),
    };
  }

  async setUserStatus(userId: string, status: "active" | "blocked", actorId: string, ip?: string | null) {
    const user = await this.users.getById(userId);
    if (!user) throw new AppError("NOT_FOUND", "Không tìm thấy user", 404);
    const now = Date.now();
    const lastAdminGuard = status === "blocked" && user.role === "admin" && user.status === "active";
    const stmts: D1PreparedStatement[] = [];
    if (lastAdminGuard) {
      // CAS: chỉ block nếu còn >1 admin active tại thời điểm ghi.
      stmts.push(
        this.db
          .prepare("UPDATE users SET status='blocked', updated_at=?1 WHERE id=?2 AND (SELECT COUNT(*) FROM users WHERE role='admin' AND status='active') > 1")
          .bind(now, userId),
      );
    } else {
      stmts.push(this.db.prepare("UPDATE users SET status=?1, updated_at=?2 WHERE id=?3").bind(status, now, userId));
    }
    if (status === "blocked") {
      // Chỉ xoá session nếu user thực sự đã bị block trong batch này.
      stmts.push(
        this.db
          .prepare("DELETE FROM sessions WHERE user_id=?1 AND EXISTS (SELECT 1 FROM users WHERE id=?1 AND status='blocked')")
          .bind(userId),
      );
    }
    stmts.push(
      this.audit.prepareAddForUserStatus(
        { actorId, action: "user_status", targetType: "user", targetId: userId, detail: status, ip: ip ?? null, createdAt: now },
        userId,
        status,
      ),
    );
    const results = await this.db.batch(stmts);
    if (lastAdminGuard && (results[0]?.meta.changes ?? 0) !== 1) {
      throw new AppError("LAST_ADMIN", "Không thể khoá admin cuối", 409);
    }
  }

  async grant(userId: string, planId: string, days: number | null | undefined, actorId: string, ip?: string | null) {
    const user = await this.users.getById(userId);
    if (!user) throw new AppError("NOT_FOUND", "Không tìm thấy user", 404);
    const plan = await this.plans.getById(planId) || await this.plans.getByCode(planId);
    if (!plan) throw new AppError("PLAN_NOT_FOUND", "Gói không tồn tại", 404);
    const sub = await this.activation.grantSubscription({ userId, planId: plan.id, days: days ?? null, actorId, ip });
    return sub;
  }

  async revokeUserKeys(userId: string, actorId: string, ip?: string | null): Promise<number> {
    const user = await this.users.getById(userId);
    if (!user) throw new AppError("NOT_FOUND", "Không tìm thấy user", 404);
    const keys = await this.apiKeys.listByUser(userId);
    const active = keys.filter((k) => k.revokedAt === null).length;
    const now = Date.now();
    await this.db.batch([
      this.db.prepare("UPDATE api_keys SET revoked_at=?1 WHERE user_id=?2 AND revoked_at IS NULL").bind(now, userId),
      this.audit.prepareAdd({
        actorId,
        action: "keys_revoked",
        targetType: "user",
        targetId: userId,
        detail: `${active} key`,
        ip: ip ?? null,
        createdAt: now,
      }),
    ]);
    return active;
  }

  async resetPassword(userId: string, actorId: string, ip?: string | null): Promise<string> {
    const user = await this.users.getById(userId);
    if (!user) throw new AppError("NOT_FOUND", "Không tìm thấy user", 404);
    const temp = tempPassword();
    const hash = await hashPassword(temp);
    const now = Date.now();
    await this.db.batch([
      this.db.prepare("UPDATE users SET password_hash=?1, updated_at=?2 WHERE id=?3").bind(hash, now, userId),
      this.db.prepare("DELETE FROM sessions WHERE user_id=?1").bind(userId),
      this.audit.prepareAdd({ actorId, action: "password_reset", targetType: "user", targetId: userId, detail: "reset", ip: ip ?? null, createdAt: now }),
    ]);
    return temp;
  }

  async setRole(userId: string, role: "user" | "admin", actorId: string, ip?: string | null) {
    const user = await this.users.getById(userId);
    if (!user) throw new AppError("NOT_FOUND", "Không tìm thấy user", 404);
    const now = Date.now();
    const lastAdminGuard = user.role === "admin" && role !== "admin" && user.status === "active";
    const stmts: D1PreparedStatement[] = [];
    if (lastAdminGuard) {
      stmts.push(
        this.db
          .prepare("UPDATE users SET role='user', updated_at=?1 WHERE id=?2 AND (SELECT COUNT(*) FROM users WHERE role='admin' AND status='active') > 1")
          .bind(now, userId),
      );
    } else {
      stmts.push(this.db.prepare("UPDATE users SET role=?1, updated_at=?2 WHERE id=?3").bind(role, now, userId));
    }
    stmts.push(
      this.audit.prepareAddForUserRole(
        { actorId, action: "user_role", targetType: "user", targetId: userId, detail: role, ip: ip ?? null, createdAt: now },
        userId,
        role,
      ),
    );
    const results = await this.db.batch(stmts);
    if (lastAdminGuard && (results[0]?.meta.changes ?? 0) !== 1) {
      throw new AppError("LAST_ADMIN", "Không thể hạ quyền admin cuối", 409);
    }
  }

  async listOrders(status?: string, q?: string, page?: number, pageSize?: number) {
    const res = await this.orders.list({ status, q, page, pageSize });
    return { items: res.items.map((o) => this.mapOrder(o)), total: res.total, page: page ?? 1, page_size: pageSize ?? 20 };
  }

  async confirmOrder(orderId: string, paymentRef: string | null | undefined, actorId: string, ip?: string | null) {
    const order = await this.orders.getById(orderId);
    if (!order) throw new AppError("NOT_FOUND", "Không tìm thấy đơn", 404);
    const res = await this.activation.activateOrder({
      order,
      paymentRef: paymentRef ?? order.paymentRef,
      confirmedBy: actorId,
      actorId,
      ip: ip ?? null,
      action: "order_confirmed",
      // Admin xác nhận tay được force kể cả đơn expired quá grace.
      ignoreGrace: true,
    });
    return res;
  }

  async cancelOrder(orderId: string, actorId: string, ip?: string | null) {
    const order = await this.orders.getById(orderId);
    if (!order) throw new AppError("NOT_FOUND", "Không tìm thấy đơn", 404);
    const now = Date.now();
    const results = await this.db.batch([
      this.orders.prepareCancel(orderId, now),
      this.audit.prepareAddForOrderStatus(
        { actorId, action: "order_cancelled", targetType: "order", targetId: order.id, detail: order.code, ip: ip ?? null, createdAt: now },
        order.id,
        "cancelled",
      ),
    ]);
    if ((results[0]?.meta.changes ?? 0) !== 1) {
      throw new AppError("INVALID_STATE", "Chỉ huỷ đơn đang chờ", 409);
    }
    order.status = "cancelled";
    return order;
  }

  async refundOrder(orderId: string, cancelSubscription: boolean, actorId: string, ip?: string | null) {
    const order = await this.orders.getById(orderId);
    if (!order) throw new AppError("NOT_FOUND", "Không tìm thấy đơn", 404);
    const now = Date.now();
    const stmts: D1PreparedStatement[] = [this.orders.prepareRefund(orderId)];
    if (cancelSubscription) {
      const sub = await this.subs.getByOrderId(order.id);
      if (sub && sub.status === "active") {
        // Chỉ huỷ sub nếu order thực sự đã refunded trong cùng batch.
        stmts.push(
          this.db
            .prepare(
              "UPDATE subscriptions SET status='cancelled', expires_at=?1 WHERE id=?2 AND status='active' " +
                "AND EXISTS (SELECT 1 FROM orders WHERE id=?3 AND status='refunded')",
            )
            .bind(now, sub.id, order.id),
        );
      }
    }
    stmts.push(
      this.audit.prepareAddForOrderStatus(
        {
          actorId,
          action: "order_refunded",
          targetType: "order",
          targetId: order.id,
          detail: `${order.code} cancel_sub=${cancelSubscription}`,
          ip: ip ?? null,
          createdAt: now,
        },
        order.id,
        "refunded",
      ),
    );
    const results = await this.db.batch(stmts);
    if ((results[0]?.meta.changes ?? 0) !== 1) {
      throw new AppError("INVALID_STATE", "Chỉ refund đơn đã thanh toán", 409);
    }
    order.status = "refunded";
    return order;
  }

  async getSettings() {
    const repoAll = await this.settings.getAll();
    const g = (key: string, fallback: any) => (repoAll[key] !== undefined ? repoAll[key] : fallback);
    const gNonEmpty = (key: string, fallback: string) => {
      const v = repoAll[key];
      return v && v.trim() !== "" ? v : fallback;
    };
    const toBool = (v: any, fallback: boolean) => (v === undefined ? fallback : v === "true" || v === "1");
    const toNum = (v: any, fallback: number) => {
      if (v === undefined) return fallback;
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    };
    return {
      site_name: g("site_name", "Captcha SaaS"),
      support_contact: g("support_contact", ""),
      announcement: g("announcement", ""),
      bank_id: gNonEmpty("bank_id", this.cfg.bankId),
      bank_account_no: gNonEmpty("bank_account_no", this.cfg.bankAccountNo),
      bank_account_name: gNonEmpty("bank_account_name", this.cfg.bankAccountName),
      bank_template: gNonEmpty("bank_template", this.cfg.bankTemplate),
      registration_enabled: toBool(g("registration_enabled", undefined), this.cfg.registrationEnabled),
      trial_enabled: toBool(g("trial_enabled", undefined), this.cfg.trialEnabled),
      orders_enabled: toBool(g("orders_enabled", undefined), true),
      order_ttl_minutes: toNum(g("order_ttl_minutes", undefined), this.cfg.orderTtlMinutes),
      sepay_auth_mode: g("sepay_auth_mode", this.cfg.sepayAuthMode),
      sepay_account_no: gNonEmpty("sepay_account_no", this.cfg.sepayAccountNo),
      user_info_default_days: toNum(g("user_info_default_days", undefined), this.cfg.userInfoDefaultDays),
    };
  }

  async updateSettings(entries: Record<string, any>, actorId: string, ip?: string | null) {
    const toStore: Record<string, string> = {};
    for (const key of ALLOWED_SETTINGS) {
      if (entries[key] !== undefined) {
        const v = entries[key];
        if (key === "sepay_auth_mode" && !["hmac", "api_key", "none"].includes(String(v))) {
          throw new AppError("INVALID_INPUT", "sepay_auth_mode phải là hmac/api_key/none", 400);
        }
        if (key === "sepay_auth_mode" && String(v) === "none" && this.cfg.environment !== "development") {
          throw new AppError("INVALID_INPUT", "sepay_auth_mode=none chỉ dùng ở development", 400);
        }
        if (key === "order_ttl_minutes") {
          const n = Number(v);
          if (!Number.isFinite(n) || n < 1 || n > 10080) {
            throw new AppError("INVALID_INPUT", "order_ttl_minutes phải trong 1..10080", 400);
          }
        }
        if (key === "user_info_default_days") {
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0 || n > 3650) {
            throw new AppError("INVALID_INPUT", "user_info_default_days phải trong 0..3650", 400);
          }
        }
        if (typeof v === "boolean") toStore[key] = v ? "true" : "false";
        else toStore[key] = String(v);
      }
    }
    if (Object.keys(toStore).length) {
      await this.settings.setMany(toStore);
    }
    await this.audit.add({ actorId, action: "settings_update", targetType: "settings", targetId: null, detail: Object.keys(toStore).join(","), ip: ip ?? null, createdAt: Date.now() });
  }

  async getAudit(action?: string, page?: number, pageSize?: number) {
    return this.audit.list({ action, page, pageSize });
  }

  private mapOrder(o: Order) {
    return {
      id: o.id,
      code: o.code,
      user_id: o.userId,
      plan_id: o.planId,
      amount_vnd: o.amountVnd,
      status: o.status,
      payment_method: o.paymentMethod,
      payment_ref: o.paymentRef,
      created_at: new Date(o.createdAt).toISOString(),
      expires_at: new Date(o.expiresAt).toISOString(),
      paid_at: o.paidAt ? new Date(o.paidAt).toISOString() : null,
      confirmed_by: o.confirmedBy,
    };
  }
}
