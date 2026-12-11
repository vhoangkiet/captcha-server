import type { Order } from "../domain/billing";
import type { Subscription } from "../domain/subscription";
import type { Plan } from "../domain/subscription";
import type { D1OrderRepository } from "../infrastructure/d1/orders";
import type { D1SubscriptionRepository } from "../infrastructure/d1/subscriptions";
import type { D1PlanRepository } from "../infrastructure/d1/plans";
import type { D1AuditRepository } from "../infrastructure/d1/audit";
import type { D1WebhookEventRepository } from "../infrastructure/d1/webhook-events";
import { AppError } from "./auth-service";
import { newId } from "../lib/ids";
import { toIso } from "../lib/time";

const GRACE_MS = 72 * 60 * 60 * 1000;

export interface ActivateParams {
  order: Order;
  paymentRef?: string | null;
  confirmedBy?: string | null;
  actorId?: string | null;
  ip?: string | null;
  webhookEvent?: { provider: string; eventId: string; receivedAt: number; detail: string } | null;
  action?: string;
  /** Admin có thể force kích hoạt đơn expired quá grace. */
  ignoreGrace?: boolean;
}

export class ActivationService {
  constructor(
    private readonly orders: D1OrderRepository,
    private readonly subs: D1SubscriptionRepository,
    private readonly plans: D1PlanRepository,
    private readonly audit: D1AuditRepository,
    private readonly webhookEvents: D1WebhookEventRepository,
    private readonly db: D1Database,
  ) {}

  async activateOrder(params: ActivateParams): Promise<{ order: Order; subscription: Subscription; idempotent: boolean }> {
    const now = Date.now();
    let order = await this.orders.getById(params.order.id);
    if (!order) throw new AppError("NOT_FOUND", "Không tìm thấy đơn", 404);

    if (order.status === "paid") {
      const sub = await this.subs.getByOrderId(order.id);
      if (sub) return { order, subscription: sub, idempotent: true };
    }

    if (order.status !== "pending" && order.status !== "expired") {
      throw new AppError("ORDER_NOT_ACTIVATABLE", "Đơn không thể kích hoạt", 409);
    }

    if (order.status === "expired" && !params.ignoreGrace) {
      if (now - order.expiresAt > GRACE_MS) {
        throw new AppError("ORDER_EXPIRED_GRACE", "Đơn hết hạn quá thời gian gia hạn", 409);
      }
    }

    const plan = await this.plans.getById(order.planId);
    // Đơn đã tạo trước khi admin deactivate gói vẫn phải kích hoạt được.
    if (!plan) throw new AppError("PLAN_INACTIVE", "Gói không khả dụng", 400);

    const activeSub = await this.subs.getActiveByUser(order.userId, now);
    let cancelSubId: string | null = null;
    let startsAt = now;
    if (activeSub) {
      if (activeSub.planId === plan.id) {
        startsAt = Math.max(now, activeSub.expiresAt);
      } else {
        cancelSubId = activeSub.id;
        startsAt = now;
      }
    }
    const expiresAt = startsAt + plan.durationDays * 24 * 60 * 60 * 1000;
    const isTrial = plan.code === "trial";

    const sub: Subscription = {
      id: newId("sub"),
      userId: order.userId,
      planId: plan.id,
      startsAt,
      expiresAt,
      status: "active",
      orderId: order.id,
      isTrial,
      createdAt: now,
    };

    const stmts: D1PreparedStatement[] = [];
    stmts.push(this.orders.prepareMarkPaid(order.id, now, params.paymentRef ?? null, params.confirmedBy ?? null));
    if (cancelSubId) stmts.push(this.subs.prepareCancelById(cancelSubId, now));
    const createIdx = stmts.length;
    stmts.push(this.subs.prepareCreatePaid(sub));
    stmts.push(
      this.audit.prepareAddForPaidOrder(
        {
          actorId: params.actorId ?? params.confirmedBy ?? null,
          action: params.action ?? "order_paid",
          targetType: "order",
          targetId: order.id,
          detail: `${order.code} ${plan.code}`,
          ip: params.ip ?? null,
          createdAt: now,
        },
        order.id,
      ),
    );
    if (params.webhookEvent) {
      stmts.push(
        this.webhookEvents.prepareInsertForPaidOrder(
          params.webhookEvent.provider,
          params.webhookEvent.eventId,
          params.webhookEvent.receivedAt,
          params.webhookEvent.detail,
          order.id,
        ),
      );
    }

    try {
      const results = await this.db.batch(stmts);
      if ((results[createIdx]?.meta.changes ?? 0) !== 1) {
        // Order không còn pending/expired (bị huỷ/refund xen giữa) → không tạo gói.
        const reloaded = await this.orders.getById(order.id);
        if (reloaded && reloaded.status === "paid") {
          const existingSub = await this.subs.getByOrderId(order.id);
          if (existingSub) return { order: reloaded, subscription: existingSub, idempotent: true };
        }
        throw new AppError("ORDER_NOT_ACTIVATABLE", "Đơn không còn ở trạng thái có thể kích hoạt", 409);
      }
    } catch (e) {
      if (e instanceof AppError) throw e;
      const reloaded = await this.orders.getById(order.id);
      const existingSub = await this.subs.getByOrderId(order.id);
      if (reloaded && reloaded.status === "paid" && existingSub) {
        return { order: reloaded, subscription: existingSub, idempotent: true };
      }
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("orders.payment_ref")) {
        throw new AppError("PAYMENT_REF_DUPLICATE", "Mã giao dịch đã dùng cho đơn khác", 409);
      }
      if (msg.includes("idx_one_trial_per_user") || msg.includes("subscriptions.user_id")) {
        throw new AppError("TRIAL_USED", "Bạn đã dùng trial", 409);
      }
      throw e;
    }

    const updatedOrder = await this.orders.getById(order.id);
    return { order: updatedOrder ?? { ...order, status: "paid", paidAt: now }, subscription: sub, idempotent: false };
  }

  async grantSubscription(params: {
    userId: string;
    planId: string;
    days?: number | null;
    actorId: string | null;
    ip?: string | null;
  }): Promise<Subscription> {
    const now = Date.now();
    const plan = await this.plans.getById(params.planId);
    if (!plan || !plan.active) throw new AppError("PLAN_INACTIVE", "Gói không khả dụng", 400);

    const activeSub = await this.subs.getActiveByUser(params.userId, now);
    let cancelSubId: string | null = null;
    let startsAt = now;
    if (activeSub) {
      if (activeSub.planId === plan.id) {
        startsAt = Math.max(now, activeSub.expiresAt);
      } else {
        cancelSubId = activeSub.id;
        startsAt = now;
      }
    }
    const durationDays = params.days && params.days > 0 ? params.days : plan.durationDays;
    const expiresAt = startsAt + durationDays * 24 * 60 * 60 * 1000;

    const sub: Subscription = {
      id: newId("sub"),
      userId: params.userId,
      planId: plan.id,
      startsAt,
      expiresAt,
      status: "active",
      orderId: null,
      isTrial: false,
      createdAt: now,
    };

    const stmts: D1PreparedStatement[] = [];
    if (cancelSubId) stmts.push(this.subs.prepareCancelById(cancelSubId, now));
    stmts.push(this.subs.prepareCreate(sub));
    stmts.push(
      this.audit.prepareAdd({
        actorId: params.actorId,
        action: "admin_grant",
        targetType: "user",
        targetId: params.userId,
        detail: `${plan.code} ${durationDays}d`,
        ip: params.ip ?? null,
        createdAt: now,
      }),
    );
    await this.db.batch(stmts);
    return sub;
  }
}
