import type { Env } from "../../types";
import { readConfig } from "../../config";
import { buildServices, csrfOk } from "../middleware";
import { jsonResponse, errorResponse, readBodyText } from "../../lib/http";
import { AppError } from "../../application/auth-service";
import { newId } from "../../lib/ids";
import { hashPassword, timingSafeEqual } from "../../lib/crypto";
import { allow } from "../../lib/rate-limit";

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

export async function registerHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "unknown";
  if (!allow(`register:${ip}`, 5, 60_000)) {
    return errorResponse(request, cfg, "RATE_LIMITED", "Quá nhiều lần đăng ký, thử lại sau.", 429);
  }
  try {
    const body = await parseJson(request);
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    const email = body.email === undefined || body.email === null ? null : String(body.email).trim();
    const user = await svc.auth.register(username, password, email);
    return jsonResponse(request, cfg, { user: publicUser(user) }, 201);
  } catch (e) {
    return handleError(request, cfg, e);
  }
}

export async function loginHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "unknown";
  if (!allow(`login:${ip}`, 15, 60_000)) {
    return errorResponse(request, cfg, "RATE_LIMITED", "Quá nhiều lần đăng nhập, thử lại sau.", 429);
  }
  try {
    const body = await parseJson(request);
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    const ua = request.headers.get("user-agent");
    const res = await svc.auth.login(username, password, ip, ua, cfg.sessionTtlDays);
    const secure = new URL(request.url).protocol === "https:";
    const headers = { "set-cookie": `captcha_session=${encodeURIComponent(res.token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${cfg.sessionTtlDays * 86400}${secure ? "; Secure" : ""}` };
    return jsonResponse(request, cfg, { user: publicUser(res.user) }, 200, headers);
  } catch (e) {
    return handleError(request, cfg, e);
  }
}

export async function logoutHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  if (!csrfOk(request, cfg)) {
    return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With hoặc Origin không hợp lệ", 403);
  }
  const token = getSessionToken(request);
  if (token) await svc.auth.logout(token).catch(() => undefined);
  const secure = new URL(request.url).protocol === "https:";
  const headers = { "set-cookie": `captcha_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}` };
  return jsonResponse(request, cfg, { ok: true }, 200, headers);
}

export async function bootstrapHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const provided = request.headers.get("x-bootstrap-token") || "";
  const expected = env.BOOTSTRAP_TOKEN || "";
  if (!expected || !provided || !timingSafeEqual(provided, expected)) {
    return errorResponse(request, cfg, "FORBIDDEN", "Bootstrap token không hợp lệ", 403);
  }
  const isDev = cfg.environment === "development";
  if (!isDev) {
    const count = await svc.users.countActiveAdmins();
    if (count > 0) {
      return errorResponse(request, cfg, "FORBIDDEN", "Đã có admin active, không thể bootstrap", 403);
    }
  }
  try {
    const body = await parseJson(request);
    const username = String(body.username ?? "").trim();
    const password = String(body.password ?? "");
    // validate
    const uErr = (await import("../../lib/validate")).validateUsername(username);
    if (uErr) throw new AppError("INVALID_INPUT", uErr, 400);
    const pErr = (await import("../../lib/validate")).validatePassword(password);
    if (pErr) throw new AppError("INVALID_INPUT", pErr, 400);

    const existing = await svc.users.getByUsername(username);
    if (existing) throw new AppError("USERNAME_TAKEN", "Tên đăng nhập đã tồn tại", 409);

    const now = Date.now();
    const user = {
      id: newId("usr"),
      username,
      email: null,
      passwordHash: await hashPassword(password),
      role: "admin" as const,
      status: "active" as const,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
    };
    await svc.users.create(user);
    return jsonResponse(request, cfg, { user: publicUser(user) }, 201);
  } catch (e) {
    return handleError(request, cfg, e);
  }
}

function publicUser(u: { id: string; username: string; email: string | null; role: string; status: string; createdAt: number; updatedAt: number; lastLoginAt: number | null }) {
  return {
    id: u.id,
    username: u.username,
    email: u.email ?? "",
    role: u.role,
    status: u.status,
    created_at: new Date(u.createdAt).toISOString(),
    updated_at: new Date(u.updatedAt).toISOString(),
    last_login_at: u.lastLoginAt ? new Date(u.lastLoginAt).toISOString() : null,
  };
}

function getSessionToken(request: Request): string | null {
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(/(?:^|;\s*)captcha_session=([^;]+)/);
  if (m) return decodeURIComponent(m[1]);
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return null;
}

function handleError(request: Request, cfg: ReturnType<typeof readConfig>, e: unknown): Response {
  if (e instanceof AppError) {
    return errorResponse(request, cfg, e.code, e.message, e.status);
  }
  console.log("auth error:", e instanceof Error ? e.stack : e);
  return errorResponse(request, cfg, "SERVER_ERROR", "Lỗi server", 500);
}
