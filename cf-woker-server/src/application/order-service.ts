import type { Order } from "../domain/billing";
import type { Plan } from "../domain/subscription";
import type { User } from "../domain/user";
import type { D1OrderRepository } from "../infrastructure/d1/orders";
import type { D1PlanRepository } from "../infrastructure/d1/plans";
import type { D1SubscriptionRepository } from "../infrastructure/d1/subscriptions";
import type { D1UserRepository } from "../infrastructure/d1/users";
import type { D1AuditRepository } from "../infrastructure/d1/audit";
import { SettingsService } from "./settings-service";
import { ActivationService } from "./activation-service";
import { AppError } from "./auth-service";
import { newId, newOrderCode } from "../lib/ids";
import { readConfig } from "../config";
import type { AppConfig } from "../config";

export class OrderService {
  constructor(
    private readonly orders: D1OrderRepository,
    private readonly plans: D1PlanRepository,
    private readonly subs: D1SubscriptionRepository,
    private readonly users: D1UserRepository,
    private readonly audit: D1AuditRepository,
    private readonly settings: SettingsService,
    private readonly activation: ActivationService,
    private readonly cfg: AppConfig,
    private readonly db: D1Database,
  ) {}

  private async resolvePlan(planId: string): Promise<Plan | null> {
    let plan = await this.plans.getById(planId);
    if (!plan) plan = await this.plans.getByCode(planId);
    return plan;
  }

  private async settingOr(key: string, fallback: string): Promise<string> {
    const value = await this.settings.get(key);
    return value && value.trim() !== "" ? value : fallback;
  }

  private async bankSnapshot(): Promise<{ bank_id: string; account_no: string; account_name: string; template: string } | null> {
    const bankId = await this.settingOr("bank_id", this.cfg.bankId);
    const accountNo = await this.settingOr("bank_account_no", this.cfg.bankAccountNo);
    const accountName = await this.settingOr("bank_account_name", this.cfg.bankAccountName);
    const template = await this.settingOr("bank_template", this.cfg.bankTemplate);
    if (!accountNo.trim()) return null;
    return { bank_id: bankId, account_no: accountNo.trim(), account_name: accountName, template };
  }

  async createOrder(userId: string, planId: string, ip?: string | null): Promise<{ order: Order; payment: any }> {
    const user = await this.users.getById(userId);
    if (!user) throw new AppError("NOT_FOUND", "Không tìm thấy user", 404);

    const plan = await this.resolvePlan(planId);
    if (!plan || !plan.active) throw new AppError("PLAN_NOT_FOUND", "Gói không khả dụng", 404);

    const now = Date.now();
    const isTrial = plan.code === "trial";

    // trial handling
    if (isTrial) {
      const trialEnabled = await this.settings.getBool("trial_enabled", this.cfg.trialEnabled);
      if (!trialEnabled) throw new AppError("TRIAL_DISABLED", "Trial đang tắt", 403);
      const used = await this.subs.hasTrial(userId);
      if (used) throw new AppError("TRIAL_USED", "Bạn đã dùng trial", 409);
      // Không cho trial chen ngang gói trả phí đang hoạt động (tránh huỷ gói đã mua).
      const active = await this.subs.getActiveByUser(userId, now);
      if (active) {
        const activePlan = await this.plans.getById(active.planId);
        if (activePlan && activePlan.code !== "trial") {
          throw new AppError("TRIAL_NOT_AVAILABLE", "Bạn đang có gói trả phí đang hoạt động", 409);
        }
      }
    } else {
      const ordersEnabled = await this.settings.getBool("orders_enabled", true);
      if (!ordersEnabled) throw new AppError("ORDERS_DISABLED", "Đặt hàng đang tắt", 403);
    }

    // bank config for paid
    let snapshot: any = null;
    if (!isTrial) {
      const snap = await this.bankSnapshot();
      if (!snap) throw new AppError("PAYMENT_NOT_CONFIGURED", "Chưa cấu hình thanh toán", 503);
      snapshot = snap;
    }

    const ttlMinutes = await this.settings.getNumber("order_ttl_minutes", this.cfg.orderTtlMinutes);
    const expiresAt = now + ttlMinutes * 60 * 1000;

    let order: Order = {
      id: newId("ord"),
      code: newOrderCode(),
      userId,
      planId: plan.id,
      amountVnd: isTrial ? 0 : plan.priceVnd,
      status: "pending",
      paymentMethod: "bank_transfer",
      paymentRef: null,
      paymentSnapshot: snapshot ? JSON.stringify(snapshot) : null,
      note: null,
      createdAt: now,
      expiresAt,
      paidAt: null,
      confirmedBy: null,
    };

    let created = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      order.code = newOrderCode();
      try {
        await this.orders.create(order);
        created = true;
        break;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!msg.includes("orders.code")) throw e;
      }
    }
    if (!created) throw new AppError("ORDER_CODE_COLLISION", "Không tạo được mã đơn, thử lại", 500);

    // trial activates immediately
    if (isTrial) {
      try {
        await this.activation.activateOrder({
          order,
          confirmedBy: "system",
          actorId: null,
          ip: ip ?? null,
          action: "trial_activated",
        });
      } catch (e) {
        // Activation fail (race/unique) → không để lại đơn pending rác.
        order.status = "cancelled";
        await this.orders.update(order).catch(() => undefined);
        throw e;
      }
      const refreshed = await this.orders.getById(order.id);
      if (refreshed) order = refreshed;
    }

    // build payment instructions
    let payment: any = null;
    if (!isTrial && snapshot) {
      const qrUrl = `https://img.vietqr.io/image/${snapshot.bank_id}-${snapshot.account_no}-${snapshot.template}.png?amount=${order.amountVnd}&addInfo=${order.code}&accountName=${encodeURIComponent(snapshot.account_name)}`;
      payment = {
        bank_id: snapshot.bank_id,
        account_no: snapshot.account_no,
        account_name: snapshot.account_name,
        amount_vnd: order.amountVnd,
        memo: order.code,
        qr_url: qrUrl,
      };
    }

    return { order, payment };
  }

  async listByUser(userId: string, page: number, pageSize: number) {
    return this.orders.listByUser(userId, page, pageSize);
  }

  async getById(id: string, userId?: string): Promise<Order | null> {
    const o = await this.orders.getById(id);
    if (!o) return null;
    if (userId && o.userId !== userId) return null;
    return o;
  }

  async cancelByUser(orderId: string, userId: string, ip?: string | null): Promise<Order> {
    const order = await this.orders.getById(orderId);
    if (!order || order.userId !== userId) throw new AppError("NOT_FOUND", "Không tìm thấy đơn", 404);
    // Guard nguyên tử: chỉ pending -> cancelled, tránh race với webhook/admin confirm.
    const res = await this.orders.prepareCancel(orderId, Date.now()).run();
    if ((res.meta.changes ?? 0) !== 1) {
      throw new AppError("INVALID_STATE", "Chỉ huỷ đơn đang chờ", 409);
    }
    order.status = "cancelled";
    await this.audit.add({
      actorId: userId,
      action: "order_cancelled",
      targetType: "order",
      targetId: order.id,
      detail: order.code,
      ip: ip ?? null,
      createdAt: Date.now(),
    });
    return order;
  }
}
