import { readConfig } from "./config";
import type { Env } from "./types";
import { Router } from "./http/router";
import { buildServices } from "./http/middleware";
import { preflight } from "./http/middleware";
import { handlePage } from "./http/pages";
import { jsonResponse, errorResponse } from "./lib/http";
import { healthz, readyz } from "./http/routes/health";
import { registerHandler, loginHandler, logoutHandler, bootstrapHandler } from "./http/routes/auth";
import { meHandler, changePasswordHandler, usageHandler } from "./http/routes/me";
import { listApiKeysHandler, createApiKeyHandler, revokeApiKeyHandler } from "./http/routes/api-keys";
import { listPlansHandler } from "./http/routes/plans";
import { userInfoHandler } from "./http/routes/user-info";
import { listOrdersHandler, getOrderHandler, createOrderHandler, cancelOrderHandler } from "./http/routes/orders";
import { sepayWebhookHandler } from "./http/routes/payments";
import {
  adminStatsHandler,
  adminUsersListHandler, adminUserDetailHandler, adminUserStatusHandler, adminUserGrantHandler, adminUserResetPasswordHandler, adminUserRoleHandler, adminUserRevokeKeysHandler,
  adminOrdersListHandler, adminOrderConfirmHandler, adminOrderCancelHandler, adminOrderRefundHandler,
  adminPlansListHandler, adminPlansCreateHandler, adminPlansUpdateHandler, adminPlansDeleteHandler,
  adminSettingsGetHandler, adminSettingsPutHandler, adminAuditHandler,
} from "./http/routes/admin";
import { captchaHandler } from "./http/routes/captcha";
import { getDefaultDataHandler, gameActionHandler } from "./http/routes/game";
import { D1SubscriptionRepository } from "./infrastructure/d1/subscriptions";
import { D1SessionRepository } from "./infrastructure/d1/sessions";
import { D1AuditRepository } from "./infrastructure/d1/audit";
import { D1SettingsRepository } from "./infrastructure/d1/settings";

const router = new Router();

router.add("GET", "/healthz", async (req, env) => healthz(req, env));
router.add("GET", "/readyz", async (req, env) => readyz(req, env));
router.add("GET", "/v1/plans", async (req, env) => listPlansHandler(req, env));
router.add("GET", "/v1/user/info", async (req, env) => userInfoHandler(req, env));

router.add("POST", "/v1/auth/register", async (req, env) => registerHandler(req, env));
router.add("POST", "/v1/auth/login", async (req, env) => loginHandler(req, env));
router.add("POST", "/v1/auth/logout", async (req, env) => logoutHandler(req, env));
router.add("POST", "/v1/admin/bootstrap", async (req, env) => bootstrapHandler(req, env));

router.add("GET", "/v1/me", async (req, env) => meHandler(req, env));
router.add("POST", "/v1/me/password", async (req, env) => changePasswordHandler(req, env));
router.add("GET", "/v1/me/usage", async (req, env) => usageHandler(req, env));
router.add("GET", "/v1/me/api-keys", async (req, env) => listApiKeysHandler(req, env));
router.add("POST", "/v1/me/api-keys", async (req, env) => createApiKeyHandler(req, env));
router.add("DELETE", "/v1/me/api-keys/:id", async (req, env, _ctx, params) => revokeApiKeyHandler(req, env, { id: params.id }));

// Orders
router.add("GET", "/v1/orders", async (req, env) => listOrdersHandler(req, env));
router.add("POST", "/v1/orders", async (req, env) => createOrderHandler(req, env));
router.add("GET", "/v1/orders/:id", async (req, env, _ctx, params) => getOrderHandler(req, env, { id: params.id }));
router.add("POST", "/v1/orders/:id/cancel", async (req, env, _ctx, params) => cancelOrderHandler(req, env, { id: params.id }));

// Payments
router.add("POST", "/v1/payments/sepay/webhook", async (req, env) => sepayWebhookHandler(req, env));

// Admin
router.add("GET", "/v1/admin/stats", async (req, env) => adminStatsHandler(req, env));
router.add("GET", "/v1/admin/users", async (req, env) => adminUsersListHandler(req, env));
router.add("GET", "/v1/admin/users/:id", async (req, env, _ctx, params) => adminUserDetailHandler(req, env, { id: params.id }));
router.add("POST", "/v1/admin/users/:id/status", async (req, env, _ctx, params) => adminUserStatusHandler(req, env, { id: params.id }));
router.add("POST", "/v1/admin/users/:id/grant", async (req, env, _ctx, params) => adminUserGrantHandler(req, env, { id: params.id }));
router.add("POST", "/v1/admin/users/:id/reset-password", async (req, env, _ctx, params) => adminUserResetPasswordHandler(req, env, { id: params.id }));
router.add("POST", "/v1/admin/users/:id/role", async (req, env, _ctx, params) => adminUserRoleHandler(req, env, { id: params.id }));
router.add("POST", "/v1/admin/users/:id/revoke-keys", async (req, env, _ctx, params) => adminUserRevokeKeysHandler(req, env, { id: params.id }));
router.add("GET", "/v1/admin/orders", async (req, env) => adminOrdersListHandler(req, env));
router.add("POST", "/v1/admin/orders/:id/confirm", async (req, env, _ctx, params) => adminOrderConfirmHandler(req, env, { id: params.id }));
router.add("POST", "/v1/admin/orders/:id/cancel", async (req, env, _ctx, params) => adminOrderCancelHandler(req, env, { id: params.id }));
router.add("POST", "/v1/admin/orders/:id/refund", async (req, env, _ctx, params) => adminOrderRefundHandler(req, env, { id: params.id }));
router.add("GET", "/v1/admin/plans", async (req, env) => adminPlansListHandler(req, env));
router.add("POST", "/v1/admin/plans", async (req, env) => adminPlansCreateHandler(req, env));
router.add("PUT", "/v1/admin/plans/:id", async (req, env, _ctx, params) => adminPlansUpdateHandler(req, env, { id: params.id }));
router.add("DELETE", "/v1/admin/plans/:id", async (req, env, _ctx, params) => adminPlansDeleteHandler(req, env, { id: params.id }));
router.add("GET", "/v1/admin/settings", async (req, env) => adminSettingsGetHandler(req, env));
router.add("PUT", "/v1/admin/settings", async (req, env) => adminSettingsPutHandler(req, env));
router.add("GET", "/v1/admin/audit", async (req, env) => adminAuditHandler(req, env));

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cfg = readConfig(env);
    const pf = preflight(request, env);
    if (pf) return pf;

    const url = new URL(request.url);

    // Static pages/assets (GET only)
    if (request.method === "GET") {
      const pageRes = await handlePage(request, env);
      if (pageRes) return pageRes;
    }

    // Captcha / game actions on POST / or /deCaptcha
    if (request.method === "POST" && (url.pathname === "/" || url.pathname === "/deCaptcha")) {
      const action = (request.headers.get("msgType") || "").trim().toLowerCase();
      if (action === "" || action === "decaptcha") {
        return captchaHandler(request, env, ctx);
      }
      if (action === "getdefaultdata") {
        return getDefaultDataHandler(request, env);
      }
      const derived = ["getperiodcaptcha", "getfishing", "getavdata", "saveavdata"];
      if (derived.includes(action)) {
        return gameActionHandler(action, request, env);
      }
      // fallback captcha
      return captchaHandler(request, env, ctx);
    }

    // Router
    const matched = router.match(request.method, url.pathname);
    if (matched) {
      return matched.handler(request, env, ctx, matched.params);
    }

    return errorResponse(request, cfg, "NOT_FOUND", "Không tìm thấy endpoint", 404);
  },

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    const now = Date.now();
    ctx.waitUntil((async () => {
      const subs = new D1SubscriptionRepository(env.DB);
      const sessions = new D1SessionRepository(env.DB);
      const audit = new D1AuditRepository(env.DB);
      const settings = new D1SettingsRepository(env.DB);
      await subs.expireDue(now);
      // expire orders
      await env.DB.prepare("UPDATE orders SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?1").bind(now).run();
      await sessions.deleteExpired(now);
      await audit.deleteOlderThan(now - 180 * 24 * 60 * 60 * 1000);
      // webhook events older 90 days
      await env.DB.prepare("DELETE FROM webhook_events WHERE received_at < ?1").bind(now - 90 * 24 * 60 * 60 * 1000).run();
    })());
  },
};
