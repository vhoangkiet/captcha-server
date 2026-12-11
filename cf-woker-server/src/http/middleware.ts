import type { Env } from "../types";
import type { AppConfig } from "../config";
import { readConfig } from "../config";
import { D1UserRepository } from "../infrastructure/d1/users";
import { D1SessionRepository } from "../infrastructure/d1/sessions";
import { D1ApiKeyRepository } from "../infrastructure/d1/api-keys";
import { D1PlanRepository } from "../infrastructure/d1/plans";
import { D1SubscriptionRepository } from "../infrastructure/d1/subscriptions";
import { D1UsageRepository } from "../infrastructure/d1/usage";
import { D1SettingsRepository } from "../infrastructure/d1/settings";
import { D1AuditRepository } from "../infrastructure/d1/audit";
import { D1OrderRepository } from "../infrastructure/d1/orders";
import { D1WebhookEventRepository } from "../infrastructure/d1/webhook-events";
import { AuthService, getSessionTokenFromRequest } from "../application/auth-service";
import { ApiKeyService } from "../application/api-key-service";
import { QuotaService } from "../application/quota-service";
import { SettingsService } from "../application/settings-service";
import { ActivationService } from "../application/activation-service";
import { OrderService } from "../application/order-service";
import { SePayService } from "../application/sepay-service";
import { PlanService } from "../application/plan-service";
import { AdminService } from "../application/admin-service";
import { StatsService } from "../application/stats-service";
import { jsonResponse, errorResponse } from "../lib/http";

export interface Services {
  db: D1Database;
  cfg: AppConfig;
  users: D1UserRepository;
  sessions: D1SessionRepository;
  apiKeys: D1ApiKeyRepository;
  plans: D1PlanRepository;
  subs: D1SubscriptionRepository;
  usage: D1UsageRepository;
  settingsRepo: D1SettingsRepository;
  audit: D1AuditRepository;
  orders: D1OrderRepository;
  webhookEvents: D1WebhookEventRepository;
  auth: AuthService;
  apiKeysSvc: ApiKeyService;
  quota: QuotaService;
  settings: SettingsService;
  activation: ActivationService;
  ordersSvc: OrderService;
  sepay: SePayService;
  planSvc: PlanService;
  admin: AdminService;
  stats: StatsService;
}

export function buildServices(env: Env): Services {
  const cfg = readConfig(env);
  const db = env.DB;
  const users = new D1UserRepository(db);
  const sessions = new D1SessionRepository(db);
  const apiKeys = new D1ApiKeyRepository(db);
  const plans = new D1PlanRepository(db);
  const subs = new D1SubscriptionRepository(db);
  const usage = new D1UsageRepository(db);
  const settingsRepo = new D1SettingsRepository(db);
  const audit = new D1AuditRepository(db);
  const orders = new D1OrderRepository(db);
  const webhookEvents = new D1WebhookEventRepository(db);

  const auth = new AuthService(users, sessions, settingsRepo);
  const apiKeysSvc = new ApiKeyService(apiKeys, users, subs, plans);
  const quota = new QuotaService(usage);
  const settings = new SettingsService(settingsRepo);

  const activation = new ActivationService(orders, subs, plans, audit, webhookEvents, db);
  const ordersSvc = new OrderService(orders, plans, subs, users, audit, settings, activation, cfg, db);
  const sepay = new SePayService(orders, activation, audit, settings, cfg, db);
  const planSvc = new PlanService(plans, audit);
  const admin = new AdminService(users, sessions, subs, plans, orders, apiKeys, audit, settings, activation, cfg, db);
  const stats = new StatsService(users, orders, usage, subs, db);

  return { db, cfg, users, sessions, apiKeys, plans, subs, usage, settingsRepo, audit, orders, webhookEvents, auth, apiKeysSvc, quota, settings, activation, ordersSvc, sepay, planSvc, admin, stats };
}

export function cfg(env: Env): AppConfig {
  return readConfig(env);
}

export async function requireUser(request: Request, env: Env, svc: Services): Promise<{ user: import("../domain/user").User; session: import("../infrastructure/d1/sessions").Session } | Response> {
  const token = getSessionTokenFromRequest(request);
  if (!token) return errorResponse(request, svc.cfg, "UNAUTHORIZED", "Chưa đăng nhập", 401);
  const res = await svc.auth.getSession(token);
  if (!res) return errorResponse(request, svc.cfg, "UNAUTHORIZED", "Session không hợp lệ", 401);
  return res;
}

export async function requireAdmin(request: Request, env: Env, svc: Services): Promise<{ user: import("../domain/user").User; session: import("../infrastructure/d1/sessions").Session } | Response> {
  const r = await requireUser(request, env, svc);
  if (r instanceof Response) return r;
  if (r.user.role !== "admin") return errorResponse(request, svc.cfg, "FORBIDDEN", "Không có quyền admin", 403);
  return r;
}

export function csrfOk(request: Request, cfg: AppConfig): boolean {
  const m = request.method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return true;
  const xrw = request.headers.get("x-requested-with");
  if (xrw !== "XMLHttpRequest") return false;

  const origin = request.headers.get("origin");
  if (!origin) return true;
  // Dev: wrangler có thể rewrite Origin thành custom domain (routes), bỏ qua
  // origin check để UI local chạy; vẫn yêu cầu X-Requested-With.
  if (cfg.environment === "development") return true;
  try {
    return new URL(origin).origin === new URL(cfg.publicBaseUrl).origin;
  } catch {
    return false;
  }
}

export function preflight(request: Request, env: Env): Response | null {
  if (request.method !== "OPTIONS") return null;
  const c = readConfig(env);
  const origin = request.headers.get("origin");
  const headers: Record<string, string> = { "vary": "Origin" };
  if (origin && c.corsOrigins.includes(origin)) {
    headers["access-control-allow-origin"] = origin;
    headers["access-control-allow-credentials"] = "true";
    headers["access-control-allow-methods"] = "GET,POST,PUT,DELETE,OPTIONS";
    headers["access-control-allow-headers"] = "content-type,authorization,x-api-key,x-requested-with,x-bootstrap-token";
  }
  return new Response(null, { status: 204, headers });
}
