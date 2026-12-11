import type { Env } from "../../types";
import { readConfig } from "../../config";
import { jsonResponse } from "../../lib/http";

export async function healthz(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  let dbOk = true;
  try {
    await env.DB.prepare("SELECT 1").first();
  } catch {
    dbOk = false;
  }
  const keyLen = new TextEncoder().encode(cfg.aesKey).length;
  return jsonResponse(request, cfg, {
    status: dbOk ? "ok" : "degraded",
    service: "captcha-saas",
    version: "1.0.0",
    runtime: "cloudflare-worker",
    environment: cfg.environment,
    auth_required: cfg.requireAuth,
    model: "ctc",
    model_loaded: true,
    aes_key_valid: keyLen === 16 || keyLen === 24 || keyLen === 32,
    min_confidence: cfg.minConfidence,
    reply_mode: cfg.replyMode,
    db: dbOk ? "ok" : "error",
    time: new Date().toISOString(),
  }, dbOk ? 200 : 503);
}

export async function readyz(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  let dbOk = true;
  try {
    await env.DB.prepare("SELECT 1").first();
  } catch {
    dbOk = false;
  }
  return jsonResponse(request, cfg, {
    status: dbOk ? "ready" : "not_ready",
    db: dbOk ? "ok" : "error",
    model: "ctc",
  }, dbOk ? 200 : 503);
}
