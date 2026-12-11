import type { Env } from "../../types";
import { readConfig } from "../../config";
import { buildServices } from "../middleware";
import { requireUser, csrfOk } from "../middleware";
import { jsonResponse, errorResponse, readBodyText } from "../../lib/http";
import { AppError } from "../../application/auth-service";
import { toIso, calendarDaysLeft } from "../../lib/time";

export async function meHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  const user = auth.user;
  const sub = await svc.subs.getActiveByUser(user.id, Date.now());
  const plan = sub ? await svc.plans.getById(sub.planId) : null;
  const keyCount = (await svc.apiKeysSvc.list(user.id)).filter((k) => k.revokedAt === null).length;
  const trialUsed = await svc.subs.hasTrial(user.id);

  let quota = null;
  if (plan) {
    quota = await svc.quota.getQuota(user.id, plan, Date.now());
  }

  const subscription = sub && plan
    ? {
        id: sub.id,
        plan_id: sub.planId,
        starts_at: toIso(sub.startsAt),
        expires_at: toIso(sub.expiresAt),
        status: sub.status,
        days_left: calendarDaysLeft(Date.now(), sub.expiresAt),
        plan: {
          id: plan.id,
          code: plan.code,
          name: plan.name,
          price_vnd: plan.priceVnd,
          duration_days: plan.durationDays,
          daily_quota: plan.dailyQuota,
          monthly_quota: plan.monthlyQuota,
          rate_limit_per_min: plan.rateLimitPerMin,
          max_api_keys: plan.maxApiKeys,
          features: plan.features,
          active: plan.active,
        },
      }
    : null;

  return jsonResponse(request, cfg, {
    user: {
      id: user.id,
      username: user.username,
      email: user.email ?? "",
      role: user.role,
      status: user.status,
      created_at: toIso(user.createdAt),
      last_login_at: user.lastLoginAt ? toIso(user.lastLoginAt) : null,
    },
    subscription,
    quota,
    api_key_count: keyCount,
    trial_used: trialUsed,
  });
}

export async function changePasswordHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With hoặc Origin không hợp lệ", 403);
  try {
    const text = await readBodyText(request, 64 * 1024);
    const body = text ? JSON.parse(text) : {};
    const current = String(body.current_password ?? "");
    const next = String(body.new_password ?? "");
    const token = getSessionToken(request);
    const tokenHash = token ? await (await import("../../lib/crypto")).hashToken(token) : "";
    await svc.auth.changePassword(auth.user.id, current, next, tokenHash);
    return jsonResponse(request, cfg, { ok: true });
  } catch (e) {
    if (e instanceof AppError) return errorResponse(request, cfg, e.code, e.message, e.status);
    return errorResponse(request, cfg, "SERVER_ERROR", "Lỗi server", 500);
  }
}

export async function usageHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  const url = new URL(request.url);
  const rawDays = Number(url.searchParams.get("days") ?? "30");
  const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(90, Math.trunc(rawDays))) : 30;
  const items = await svc.usage.listDaily(auth.user.id, days);
  return jsonResponse(request, cfg, {
    days,
    items: items.map((d) => ({
      day: d.day,
      requests: d.requests,
      solved: d.solved,
      skipped: d.skipped,
      failed: d.failed,
    })),
  });
}

function getSessionToken(request: Request): string | null {
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(/(?:^|;\s*)captcha_session=([^;]+)/);
  if (m) return decodeURIComponent(m[1]);
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return null;
}
