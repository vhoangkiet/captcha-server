import type { Order } from "../domain/billing";
import type { D1OrderRepository } from "../infrastructure/d1/orders";
import type { D1AuditRepository } from "../infrastructure/d1/audit";
import { SettingsService } from "./settings-service";
import { ActivationService } from "./activation-service";
import { AppError } from "./auth-service";
import type { AppConfig } from "../config";

const GRACE_MS = 72 * 60 * 60 * 1000;
const CODE_REGEX = /\bCAP[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}\b/gi;

export interface SePayPayload {
  id?: number | string;
  content?: string;
  code?: string;
  transferType?: string;
  transferAmount?: number;
  accountNumber?: string;
  referenceCode?: string;
}

export class SePayService {
  constructor(
    private readonly orders: D1OrderRepository,
    private readonly activation: ActivationService,
    private readonly audit: D1AuditRepository,
    private readonly settings: SettingsService,
    private readonly cfg: AppConfig,
    private readonly db: D1Database,
  ) {}

  async process(payload: SePayPayload, ip?: string | null): Promise<{ status: number; body: any }> {
    const now = Date.now();
    const eventId = String(payload.id ?? "");
    if (eventId) {
      const seen = await this.db
        .prepare("SELECT 1 AS x FROM webhook_events WHERE provider = 'sepay' AND event_id = ?1")
        .bind(eventId)
        .first<{ x: number }>();
      if (seen) return { status: 200, body: { success: true } };
    }
    const transferType = String(payload.transferType ?? "").toLowerCase();
    if (transferType && transferType !== "in") {
      return { status: 200, body: { success: true } };
    }

    const settingAccount = await this.settings.get("sepay_account_no");
    const sepayAccountNo = settingAccount && settingAccount.trim() !== "" ? settingAccount : this.cfg.sepayAccountNo;
    if (sepayAccountNo && payload.accountNumber && String(payload.accountNumber) !== sepayAccountNo) {
      await this.audit.add({
        actorId: null,
        action: "payment_account_mismatch",
        targetType: "webhook",
        targetId: String(payload.id ?? ""),
        detail: `account=${payload.accountNumber}`,
        ip: ip ?? null,
        createdAt: now,
      });
      return { status: 200, body: { success: true } };
    }

    const text = `${payload.content ?? ""} ${payload.code ?? ""}`;
    const matches = text.match(CODE_REGEX) || [];
    const codes = Array.from(new Set(matches.map((c) => c.toUpperCase())));
    if (codes.length === 0) {
      await this.audit.add({
        actorId: null,
        action: "payment_unmatched",
        targetType: "webhook",
        targetId: String(payload.id ?? ""),
        detail: `amount=${payload.transferAmount}`,
        ip: ip ?? null,
        createdAt: now,
      });
      return { status: 200, body: { success: true } };
    }
    if (codes.length > 1) {
      await this.audit.add({
        actorId: null,
        action: "payment_ambiguous",
        targetType: "webhook",
        targetId: String(payload.id ?? ""),
        detail: codes.join(","),
        ip: ip ?? null,
        createdAt: now,
      });
      return { status: 200, body: { success: true } };
    }

    const code = codes[0];
    const order = await this.orders.getByCode(code);
    if (!order) {
      await this.audit.add({
        actorId: null,
        action: "payment_unmatched",
        targetType: "webhook",
        targetId: String(payload.id ?? ""),
        detail: `code=${code}`,
        ip: ip ?? null,
        createdAt: now,
      });
      return { status: 200, body: { success: true } };
    }

    const amount = Number(payload.transferAmount ?? 0);

    // Trạng thái đơn được kiểm tra trước amount để duplicate/cancelled/refunded
    // không bị báo nhầm là underpaid.
    if (order.status === "cancelled" || order.status === "refunded") {
      await this.audit.add({
        actorId: null,
        action: order.status === "cancelled" ? "payment_cancelled_order" : "payment_refunded_order",
        targetType: "order",
        targetId: order.id,
        detail: code,
        ip: ip ?? null,
        createdAt: now,
      });
      return { status: 200, body: { success: true } };
    }

    if (order.status === "paid") {
      await this.audit.add({
        actorId: null,
        action: "payment_duplicate",
        targetType: "order",
        targetId: order.id,
        detail: String(payload.id ?? ""),
        ip: ip ?? null,
        createdAt: now,
      });
      return { status: 200, body: { success: true } };
    }

    if (amount < order.amountVnd) {
      await this.audit.add({
        actorId: null,
        action: "payment_underpaid",
        targetType: "order",
        targetId: order.id,
        detail: `${amount}/${order.amountVnd}`,
        ip: ip ?? null,
        createdAt: now,
      });
      return { status: 200, body: { success: true } };
    }

    const overpaid = amount > order.amountVnd;

    // expired grace
    let action = overpaid ? "payment_overpaid" : "order_paid";
    if (order.status === "expired") {
      if (now - order.expiresAt <= GRACE_MS) {
        action = "payment_late";
      } else {
        await this.audit.add({
          actorId: null,
          action: "payment_expired_grace",
          targetType: "order",
          targetId: order.id,
          detail: code,
          ip: ip ?? null,
          createdAt: now,
        });
        return { status: 200, body: { success: true } };
      }
    }

    try {
      await this.activation.activateOrder({
        order,
        paymentRef: payload.referenceCode ?? String(payload.id ?? ""),
        confirmedBy: "sepay",
        actorId: null,
        ip: ip ?? null,
        webhookEvent: {
          provider: "sepay",
          eventId: String(payload.id ?? ""),
          receivedAt: now,
          detail: `${code}:${amount}`,
        },
        action,
      });
    } catch (e: any) {
      // duplicate webhook event -> check paid
      const reloaded = await this.orders.getById(order.id);
      if (reloaded && reloaded.status === "paid") {
        return { status: 200, body: { success: true } };
      }
      // Order bị huỷ/refund xen giữa hoặc quá grace: không retry vô ích.
      if (e instanceof AppError && (e.code === "ORDER_NOT_ACTIVATABLE" || e.code === "ORDER_EXPIRED_GRACE")) {
        return { status: 200, body: { success: true } };
      }
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("UNIQUE")) {
        return { status: 200, body: { success: true } };
      }
      throw e;
    }

    return { status: 200, body: { success: true } };
  }
}
