import type { Env } from "../../types";
import { readConfig } from "../../config";
import { buildServices } from "../middleware";
import { requireAdmin } from "../middleware";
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

function handleError(request: Request, cfg: any, e: unknown): Response {
  if (e instanceof AppError) return errorResponse(request, cfg, e.code, e.message, e.status);
  console.log("admin error:", e instanceof Error ? e.stack : e);
  return errorResponse(request, cfg, "SERVER_ERROR", "Lỗi server", 500);
}

export async function adminStatsHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  const stats = await svc.stats.getStats();
  return jsonResponse(request, cfg, stats);
}

export async function adminUsersListHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? undefined;
  const status = url.searchParams.get("status") ?? undefined;
  const page = Number(url.searchParams.get("page") ?? "1");
  const pageSize = Number(url.searchParams.get("page_size") ?? "20");
  const res = await svc.admin.listUsers(q, status, Number.isFinite(page) ? page : 1, Number.isFinite(pageSize) ? pageSize : 20);
  return jsonResponse(request, cfg, res);
}

export async function adminUserDetailHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  try {
    const detail = await svc.admin.getUserDetail(params.id);
    return jsonResponse(request, cfg, detail);
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminUserStatusHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const body = await parseJson(request);
    const status = String(body.status ?? "");
    if (status !== "active" && status !== "blocked") throw new AppError("INVALID_INPUT", "status không hợp lệ", 400);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    await svc.admin.setUserStatus(params.id, status as any, auth.user.id, ip);
    return jsonResponse(request, cfg, { ok: true });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminUserGrantHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const body = await parseJson(request);
    const planId = String(body.plan_id ?? body.planId ?? "").trim();
    if (!planId) throw new AppError("INVALID_INPUT", "plan_id bắt buộc", 400);
    const days = body.days !== undefined ? Number(body.days) : null;
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    const sub = await svc.admin.grant(params.id, planId, days, auth.user.id, ip);
    return jsonResponse(request, cfg, { subscription: { id: sub.id, plan_id: sub.planId, starts_at: toIso(sub.startsAt), expires_at: toIso(sub.expiresAt), status: sub.status } });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminUserResetPasswordHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    const temp = await svc.admin.resetPassword(params.id, auth.user.id, ip);
    return jsonResponse(request, cfg, { temp_password: temp });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminUserRoleHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const body = await parseJson(request);
    const role = String(body.role ?? "");
    if (role !== "user" && role !== "admin") throw new AppError("INVALID_INPUT", "role không hợp lệ", 400);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    await svc.admin.setRole(params.id, role as any, auth.user.id, ip);
    return jsonResponse(request, cfg, { ok: true });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminUserRevokeKeysHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    const count = await svc.admin.revokeUserKeys(params.id, auth.user.id, ip);
    return jsonResponse(request, cfg, { ok: true, revoked: count });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminOrdersListHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? undefined;
  const q = url.searchParams.get("q") ?? undefined;
  const page = Number(url.searchParams.get("page") ?? "1");
  const pageSize = Number(url.searchParams.get("page_size") ?? "20");
  const res = await svc.admin.listOrders(status, q, Number.isFinite(page) ? page : 1, Number.isFinite(pageSize) ? pageSize : 20);
  return jsonResponse(request, cfg, res);
}

export async function adminOrderConfirmHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const body = await parseJson(request);
    const paymentRef = body.payment_ref !== undefined ? String(body.payment_ref) : (body.paymentRef !== undefined ? String(body.paymentRef) : undefined);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    const res = await svc.admin.confirmOrder(params.id, paymentRef ?? null, auth.user.id, ip);
    return jsonResponse(request, cfg, { id: res.order.id, status: res.order.status, idempotent: res.idempotent });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminOrderCancelHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    const o = await svc.admin.cancelOrder(params.id, auth.user.id, ip);
    return jsonResponse(request, cfg, { id: o.id, status: o.status });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminOrderRefundHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const body = await parseJson(request);
    const cancelSubscription = body.cancel_subscription !== undefined ? Boolean(body.cancel_subscription) : (body.cancelSubscription !== undefined ? Boolean(body.cancelSubscription) : true);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    const o = await svc.admin.refundOrder(params.id, cancelSubscription, auth.user.id, ip);
    return jsonResponse(request, cfg, { id: o.id, status: o.status });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminPlansListHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  const plans = await svc.planSvc.listAll();
  return jsonResponse(request, cfg, {
    items: plans.map((p) => ({
      id: p.id, code: p.code, name: p.name, description: p.description, price_vnd: p.priceVnd,
      duration_days: p.durationDays, daily_quota: p.dailyQuota, monthly_quota: p.monthlyQuota,
      rate_limit_per_min: p.rateLimitPerMin, max_api_keys: p.maxApiKeys, features: p.features,
      active: p.active, sort_order: p.sortOrder, created_at: toIso(p.createdAt), updated_at: toIso(p.updatedAt),
    })),
  });
}

export async function adminPlansCreateHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const body = await parseJson(request);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    const plan = await svc.planSvc.create(body, auth.user.id, ip);
    return jsonResponse(request, cfg, { id: plan.id, code: plan.code }, 201);
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminPlansUpdateHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const body = await parseJson(request);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    const plan = await svc.planSvc.update(params.id, body, auth.user.id, ip);
    return jsonResponse(request, cfg, { id: plan.id, code: plan.code });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminPlansDeleteHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    await svc.planSvc.deactivate(params.id, auth.user.id, ip);
    return jsonResponse(request, cfg, { ok: true });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminSettingsGetHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  const settings = await svc.admin.getSettings();
  return jsonResponse(request, cfg, settings);
}

export async function adminSettingsPutHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With", 403);
  try {
    const body = await parseJson(request);
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
    await svc.admin.updateSettings(body, auth.user.id, ip);
    return jsonResponse(request, cfg, { ok: true });
  } catch (e) { return handleError(request, cfg, e); }
}

export async function adminAuditHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireAdmin(request, env, svc);
  if (auth instanceof Response) return auth;
  const url = new URL(request.url);
  const action = (url.searchParams.get("action") ?? "").trim() || undefined;
  const page = Number(url.searchParams.get("page") ?? "1");
  const pageSize = Number(url.searchParams.get("page_size") ?? "20");
  const res = await svc.admin.getAudit(action, Number.isFinite(page) ? page : 1, Number.isFinite(pageSize) ? pageSize : 20);
  return jsonResponse(request, cfg, {
    items: res.items.map((a) => ({
      id: a.id,
      actor_id: a.actorId,
      action: a.action,
      target_type: a.targetType,
      target_id: a.targetId,
      detail: a.detail,
      ip: a.ip,
      created_at: toIso(a.createdAt),
    })),
    total: res.total,
    page: Number.isFinite(page) ? page : 1,
    page_size: Number.isFinite(pageSize) ? pageSize : 20,
  });
}

export async function adminPlansGetHandler(request: Request, env: Env): Promise<Response> {
  return adminPlansListHandler(request, env);
}
