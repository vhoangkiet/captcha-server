import type { Env } from "../../types";
import { readConfig } from "../../config";
import { buildServices } from "../middleware";
import { requireUser, csrfOk } from "../middleware";
import { jsonResponse, errorResponse, readBodyText } from "../../lib/http";
import { AppError } from "../../application/auth-service";
import { toIso } from "../../lib/time";

export async function listApiKeysHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  const keys = await svc.apiKeysSvc.list(auth.user.id);
  return jsonResponse(request, cfg, {
    items: keys.map((k) => ({
      id: k.id,
      prefix: k.prefix,
      label: k.label,
      bound_username: k.boundUsername,
      created_at: toIso(k.createdAt),
      last_used_at: k.lastUsedAt ? toIso(k.lastUsedAt) : null,
      revoked_at: k.revokedAt ? toIso(k.revokedAt) : null,
    })),
  });
}

export async function createApiKeyHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) {
    return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With hoặc Origin không hợp lệ", 403);
  }
  try {
    const text = await readBodyText(request, 64 * 1024);
    const body = text ? JSON.parse(text) : {};
    const label = body.label === undefined ? null : String(body.label);
    const bound = body.bound_username === undefined ? null : String(body.bound_username);
    const res = await svc.apiKeysSvc.create(auth.user.id, label, bound);
    return jsonResponse(request, cfg, {
      key: res.plaintext,
      api_key: {
        id: res.apiKey.id,
        prefix: res.apiKey.prefix,
        label: res.apiKey.label,
        bound_username: res.apiKey.boundUsername,
        created_at: toIso(res.apiKey.createdAt),
      },
    }, 201);
  } catch (e) {
    if (e instanceof AppError) return errorResponse(request, cfg, e.code, e.message, e.status);
    return errorResponse(request, cfg, "SERVER_ERROR", "Lỗi server", 500);
  }
}

export async function revokeApiKeyHandler(request: Request, env: Env, params: { id: string }): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const auth = await requireUser(request, env, svc);
  if (auth instanceof Response) return auth;
  if (!csrfOk(request, cfg)) {
    return errorResponse(request, cfg, "CSRF", "Thiếu X-Requested-With hoặc Origin không hợp lệ", 403);
  }
  try {
    await svc.apiKeysSvc.revoke(auth.user.id, params.id);
    return jsonResponse(request, cfg, { ok: true });
  } catch (e) {
    if (e instanceof AppError) return errorResponse(request, cfg, e.code, e.message, e.status);
    return errorResponse(request, cfg, "SERVER_ERROR", "Lỗi server", 500);
  }
}
