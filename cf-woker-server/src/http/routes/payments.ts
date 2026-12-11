import type { Env } from "../../types";
import { readConfig } from "../../config";
import { buildServices } from "../middleware";
import { jsonResponse, errorResponse } from "../../lib/http";
import { AppError } from "../../application/auth-service";
import { hmacSha256Verify, timingSafeEqual } from "../../lib/crypto";

export async function sepayWebhookHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  if (request.method !== "POST") return errorResponse(request, cfg, "METHOD_NOT_ALLOWED", "Method not allowed", 405);

  const buf = await request.arrayBuffer();
  if (buf.byteLength > 64 * 1024) return errorResponse(request, cfg, "BODY_TOO_LARGE", "Body quá lớn", 413);
  const rawBytes = new Uint8Array(buf);
  const rawText = new TextDecoder().decode(rawBytes);

  let payload: any = {};
  try {
    payload = rawText ? JSON.parse(rawText) : {};
  } catch {
    return errorResponse(request, cfg, "INVALID_JSON", "JSON không hợp lệ", 400);
  }
  if (payload.id === undefined || payload.id === null || String(payload.id).trim() === "") {
    return errorResponse(request, cfg, "INVALID_PAYLOAD", "Thiếu transaction id", 400);
  }

  const mode = (await svc.settings.get("sepay_auth_mode")) ?? cfg.sepayAuthMode;

  // auth
  if (mode === "none") {
    if (cfg.environment !== "development") {
      return errorResponse(request, cfg, "UNAUTHORIZED", "Webhook auth disabled", 401);
    }
  } else if (mode === "api_key") {
    const auth = request.headers.get("authorization") || "";
    const prefix = "apikey ";
    if (!auth.toLowerCase().startsWith(prefix)) return errorResponse(request, cfg, "UNAUTHORIZED", "Sai API key", 401);
    const token = auth.slice(prefix.length).trim();
    if (!env.SEPAY_API_KEY || !token || !timingSafeEqual(token, env.SEPAY_API_KEY)) {
      return errorResponse(request, cfg, "UNAUTHORIZED", "Sai API key", 401);
    }
  } else {
    const sigHeader = request.headers.get("x-sepay-signature") || "";
    const tsHeader = request.headers.get("x-sepay-timestamp") || "";
    if (!sigHeader.startsWith("sha256=")) return errorResponse(request, cfg, "UNAUTHORIZED", "Thiếu chữ ký", 401);
    const ts = Number(tsHeader);
    if (!Number.isFinite(ts)) return errorResponse(request, cfg, "UNAUTHORIZED", "Timestamp không hợp lệ", 401);
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - ts) > 3600) return errorResponse(request, cfg, "UNAUTHORIZED", "Timestamp cũ", 401);
    const secret = env.SEPAY_WEBHOOK_SECRET;
    if (!secret) return errorResponse(request, cfg, "SERVER_ERROR", "Chưa cấu hình secret", 500);
    const tsBytes = new TextEncoder().encode(tsHeader);
    const data = new Uint8Array(tsBytes.length + 1 + rawBytes.length);
    data.set(tsBytes, 0);
    data.set(new Uint8Array([46]), tsBytes.length);
    data.set(rawBytes, tsBytes.length + 1);
    const sig = sigHeader.slice("sha256=".length);
    const ok = await hmacSha256Verify(secret, data, sig);
    if (!ok) return errorResponse(request, cfg, "UNAUTHORIZED", "Chữ ký sai", 401);
  }

  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for");
  try {
    const result = await svc.sepay.process(payload, ip);
    return jsonResponse(request, cfg, result.body, result.status);
  } catch (e) {
    if (e instanceof AppError) return errorResponse(request, cfg, e.code, e.message, e.status);
    console.log("sepay error:", e instanceof Error ? e.stack : e);
    return errorResponse(request, cfg, "SERVER_ERROR", "Lỗi server", 500);
  }
}
