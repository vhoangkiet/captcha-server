import type { AppConfig } from "../config";

const encoder = new TextEncoder();

export function securityHeaders(request?: Request): Record<string, string> {
  const headers: Record<string, string> = {
    "content-security-policy": "default-src 'self'; img-src 'self' data: https://img.vietqr.io; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-frame-options": "DENY",
    "permissions-policy": "geolocation=(), microphone=(), camera=()",
  };
  if (request && new URL(request.url).protocol === "https:") {
    headers["strict-transport-security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}

export function corsHeaders(request: Request, cfg: AppConfig): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin) return {};
  if (cfg.corsOrigins.includes(origin)) {
    return {
      "access-control-allow-origin": origin,
      "vary": "Origin",
      "access-control-allow-credentials": "true",
      "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
      "access-control-allow-headers": "content-type,authorization,x-api-key,x-requested-with,x-bootstrap-token",
    };
  }
  return { vary: "Origin" };
}

export function jsonHeaders(request: Request, cfg: AppConfig, extra: Record<string, string> = {}): Record<string, string> {
  return {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...securityHeaders(request),
    ...corsHeaders(request, cfg),
    ...extra,
  };
}

export function jsonResponse(request: Request, cfg: AppConfig, obj: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: jsonHeaders(request, cfg, extra),
  });
}

export function errorResponse(request: Request, cfg: AppConfig, code: string, message: string, status = 400): Response {
  return jsonResponse(request, cfg, { error: { code, message } }, status);
}

export async function readBodyText(request: Request, maxBytes: number): Promise<string> {
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new Error("body_too_large");
  return new TextDecoder().decode(buf);
}

export function getCookie(request: Request, name: string): string | null {
  const cookie = request.headers.get("cookie") || "";
  const parts = cookie.split(";");
  for (const p of parts) {
    const [k, ...rest] = p.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function setCookieHeader(name: string, value: string, opts: { maxAge?: number; secure?: boolean; path?: string } = {}): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${opts.path || "/"}`, "HttpOnly", "SameSite=Lax"];
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookieHeader(name: string, secure = false): string {
  const parts = [`${name}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}
