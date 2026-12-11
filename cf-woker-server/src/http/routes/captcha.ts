import type { Env } from "../../types";
import { readConfig } from "../../config";
import { buildServices } from "../middleware";
import { model } from "../../model-instance";
import { solve } from "../../model";
import { decryptText, encryptJson } from "../../protocol";
import { readBodyText } from "../../lib/http";
import { dayKey } from "../../lib/time";

const MAX_BODY_BYTES = 4 * 1024 * 1024;

function asRec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

async function encryptedReply(obj: unknown, key: string): Promise<Response> {
  return new Response(await encryptJson(obj, key), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function emptyReply(status: number): Response {
  return new Response(null, { status });
}

function lower(v: unknown): string {
  return String(v ?? "").trim().toLowerCase();
}

export async function captchaHandler(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const now = Date.now();

  let bodyText: string;
  try {
    bodyText = await readBodyText(request, MAX_BODY_BYTES);
  } catch {
    return encryptedReply({ status: 0, message: "dữ liệu không hợp lệ", code: "INVALID_INPUT" }, cfg.aesKey);
  }
  if (bodyText.length === 0) {
    return encryptedReply({ status: 0, message: "dữ liệu không hợp lệ", code: "INVALID_INPUT" }, cfg.aesKey);
  }

  let req: Record<string, unknown>;
  try {
    req = asRec(JSON.parse(await decryptText(bodyText, cfg.aesKey)));
  } catch {
    return encryptedReply({ status: 0, message: "dữ liệu không hợp lệ", code: "INVALID_INPUT" }, cfg.aesKey);
  }

  const bitmap = req.captchaText;
  if (typeof bitmap !== "string" || bitmap === "") {
    return encryptedReply({ status: 0, message: "thiếu captchaText", code: "INVALID_INPUT" }, cfg.aesKey);
  }

  // Auth + quota before reply_mode
  let userId: string | null = null;
  let apiKeyId: string | null = null;
  let plan: import("../../domain/subscription").Plan | null = null;

  if (cfg.requireAuth) {
    // extract key
    let key: string | null = null;
    const fromBody = req.apiKey || req.key || req.licenseKey;
    if (typeof fromBody === "string" && fromBody.trim() !== "") key = fromBody.trim();
    if (!key) {
      const h = request.headers.get("x-api-key");
      if (h) key = h.trim();
    }
    if (!key) {
      const auth = request.headers.get("authorization") || "";
      if (auth.toLowerCase().startsWith("bearer ")) key = auth.slice(7).trim();
    }

    if (!key) {
      return encryptedReply({ status: 0, message: "Thiếu API key", code: "AUTH_REQUIRED" }, cfg.aesKey);
    }

    const { sha256Hex } = await import("../../lib/crypto");
    const hash = await sha256Hex(key);
    const apiKey = await svc.apiKeys.getByHash(hash);
    if (!apiKey) {
      return encryptedReply({ status: 0, message: "API key không hợp lệ", code: "INVALID_KEY" }, cfg.aesKey);
    }
    if (apiKey.revokedAt !== null) {
      return encryptedReply({ status: 0, message: "API key đã bị thu hồi", code: "KEY_REVOKED" }, cfg.aesKey);
    }
    const user = await svc.users.getById(apiKey.userId);
    if (!user || user.status !== "active") {
      return encryptedReply({ status: 0, message: "Tài khoản bị khoá", code: "USER_BLOCKED" }, cfg.aesKey);
    }

    const sub = await svc.subs.getActiveByUser(user.id, now);
    if (!sub) {
      // distinguish expired
      const subs = await svc.subs.listByUser(user.id);
      const expired = subs.some((s) => s.expiresAt <= now && (s.status === "active" || s.status === "expired"));
      return encryptedReply(
        { status: 0, message: expired ? "Gói đã hết hạn, vui lòng gia hạn" : "Chưa có gói active", code: expired ? "PLAN_EXPIRED" : "NO_ACTIVE_PLAN" },
        cfg.aesKey,
      );
    }
    const p = await svc.plans.getById(sub.planId);
    if (!p) {
      return encryptedReply({ status: 0, message: "Gói không tồn tại", code: "NO_ACTIVE_PLAN" }, cfg.aesKey);
    }
    if (sub.expiresAt <= now) {
      return encryptedReply({ status: 0, message: "Gói đã hết hạn, vui lòng gia hạn", code: "PLAN_EXPIRED" }, cfg.aesKey);
    }

    // bound username (lowercase hai phía)
    const bound = apiKey.boundUsername ? apiKey.boundUsername.trim().toLowerCase() : "";
    if (bound) {
      const reqUser = lower(req.userName);
      if (reqUser === "" || reqUser !== bound) {
        return encryptedReply({ status: 0, message: "Key này được gắn với nhân vật khác", code: "ACCOUNT_MISMATCH" }, cfg.aesKey);
      }
    }

    // quota
    const q = await svc.quota.consume(user.id, p, now);
    if (!q.allowed) {
      return encryptedReply({ status: 0, message: q.message ?? "Hết hạn mức", code: q.code ?? "DAILY_LIMIT" }, cfg.aesKey);
    }

    userId = user.id;
    apiKeyId = apiKey.id;
    plan = p;
  }

  // reply mode skip/collect after auth
  if (cfg.replyMode === "skip" || cfg.replyMode === "collect") {
    if (userId && apiKeyId) {
      const uid = userId;
      const kid = apiKeyId;
      ctx.waitUntil((async () => {
        await svc.usage.recordOutcome(uid, dayKey(Date.now()), "skipped");
        await svc.apiKeys.touchLastUsed(kid, Date.now(), 5 * 60 * 1000);
      })());
    }
    return emptyReply(503);
  }

  const t0 = performance.now();
  const res = solve(model, bitmap, cfg.minConfidence);
  const ms = (performance.now() - t0).toFixed(1);

  if (res.error) {
    if (userId) {
      const uid = userId;
      const kid = apiKeyId;
      ctx.waitUntil((async () => {
        await svc.usage.recordOutcome(uid, dayKey(Date.now()), "failed");
        if (kid) await svc.apiKeys.touchLastUsed(kid, Date.now(), 5 * 60 * 1000);
      })());
    }
    if (cfg.replyMode === "disable") {
      return encryptedReply({ status: 0, message: "captcha không đủ rõ", code: "LOW_CONFIDENCE" }, cfg.aesKey);
    }
    return emptyReply(503);
  }

  if (userId && apiKeyId) {
    ctx.waitUntil(
      (async () => {
        await svc.usage.recordOutcome(userId!, dayKey(Date.now()), "solved");
        await svc.apiKeys.touchLastUsed(apiKeyId!, Date.now(), 5 * 60 * 1000);
      })(),
    );
  }

  console.log(`captcha user=${String(req.userName || "")} solved in ${ms}ms`);
  return encryptedReply({ status: 1, captcha: res.answer }, cfg.aesKey);
}
