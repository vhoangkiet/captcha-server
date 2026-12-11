import type { Env } from "../../types";
import { readConfig } from "../../config";
import { buildServices } from "../middleware";
import { requireUser } from "../middleware";
import { csrfOk } from "../middleware";
import { jsonResponse, errorResponse, readBodyText } from "../../lib/http";
import { AppError } from "../../application/auth-service";
import { toIso } from "../../lib/time";

async function parseJson(request: Request): Promise<Record<string, unknown>> {
  const text = await readBodyText(request, 64 * 1024);
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    throw new AppError("INVALID_JSON", "JSON không hợp lệ", 400);
  }
}

export async function listOrdersHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  const url = new URL(request.url);
  const page = Number(url.searchParams.get("page") ?? "1");
  const pageSize = Number(url.searchParams.get("page_size") ?? "20");
  const res = await svc.ordersSvc.listByUser(auth.user.id, Number.isFinite(page) ? page : 1, Number.isFinite(pageSize) ? pageSize : 20);
  return jsonResponse(request, cfg, {
    items: res.items.map((o) => ({
      id: o.id,
      code: o.code,
      plan_id: o.planId,
      amount_vnd: o.amountVnd,
      status: o.status,
      created_at: toIso(o.createdAt),
      expires_at: toIso(o.expiresAt),
      paid_at: o.paidAt ? toIso(o.paidAt) : null,
    })),
    total: res.total,
    page: Number.isFinite(page) ? page : 1,
    page_size: Number.isFinite(pageSize) ? pageSize : 20,
  });
}

export async function getOrderHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  const o = await svc.ordersSvc.getById(params.id, auth.user.id);
  if (!o) return errorResponse(request, cfg, "NOT_FOUND", "Không tìm thấy đơn", 404);
  let snapshot = null;
  if (o.paymentSnapshot) {
    try { snapshot = JSON.parse(o.paymentSnapshot); } catch { snapshot = null; }
  }
  // payment instructions from snapshot
  let payment = null;
  if (snapshot && o.status === "pending") {
    const qrUrl = `https://img.vietqr.io/image/${snapshot.bank_id}-${snapshot.account_no}-${snapshot.template}.png?amount=${o.amountVnd}&addInfo=${o.code}&accountName=${encodeURIComponent(snapshot.account_name)}`;
    payment = {
      bank_id: snapshot.bank_id,
      account_no: snapshot.account_no,
      account_name: snapshot.account_name,
      amount_vnd: o.amountVnd,
      memo: o.code,
      qr_url: qrUrl,
    };
  }
  return jsonResponse(request, cfg, {
    id: o.id,
    code: o.code,
    plan_id: o.planId,
    amount_vnd: o.amountVnd,
    status: o.status,
    payment_method: o.paymentMethod,
    payment_ref: o.paymentRef,
    payment_snapshot: snapshot,
    payment,
    created_at: toIso(o.createdAt),
    expires_at: toIso(o.expiresAt),
    paid_at: o.paidAt ? toIso(o.paidAt) : null,
    confirmed_by: o.confirmedBy,
  });
}

export async function createOrderHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const body = await parseJson(request);
    const planId = String(body.plan_id ?? body.planId ?? "").trim();
    if (!planId) throw new AppError("INVALID_INPUT", "plan_id bắt buộc", 400);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    const res = await svc.ordersSvc.createOrder(auth.user.id, planId, ip);
    const o = res.order;
    const payload: any = {
      id: o.id,
      code: o.code,
      plan_id: o.planId,
      status: o.status,
      amount_vnd: o.amountVnd,
      created_at: toIso(o.createdAt),
      expires_at: toIso(o.expiresAt),
    };
    if (res.payment) payload.payment = res.payment;
    return jsonResponse(request, cfg, payload, 201);
  } catch (e) {
    if (e instanceof AppError) return errorResponse(request, cfg, e.code, e.message, e.status);
    console.log("order create error:", e instanceof Error ? e.stack : e);
    return errorResponse(request, cfg, "SERVER_ERROR", "Lỗi server", 500);
  }
}

export async function cancelOrderHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const o = await svc.ordersSvc.cancelByUser(params.id, auth.user.id, request.headers.get("cf-connecting-ip"));
    return jsonResponse(request, cfg, { id: o.id, status: o.status });
  } catch (e) {
    if (e instanceof AppError) return errorResponse(request, cfg, e.code, e.message, e.status);
    return errorResponse(request, cfg, "SERVER_ERROR", "Lỗi server", 500);
  }
}
