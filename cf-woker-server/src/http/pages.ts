import type { Env } from "../types";
import { readConfig } from "../config";
import { securityHeaders } from "../lib/http";

export async function serveAsset(request: Request, env: Env, pathname: string): Promise<Response> {
  if (!env.ASSETS) {
    return new Response("Not Found", { status: 404 });
  }
  // Dùng clean path ("/", "/app", "/admin"), không dùng "/index.html" —
  // Assets auto-trailing-slash sẽ redirect .html -> clean path gây loop.
  const assetUrl = new URL(request.url);
  assetUrl.pathname = pathname;
  const init: RequestInit = { method: "GET", headers: request.headers };
  const res = await env.ASSETS.fetch(new Request(assetUrl.toString(), init));
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(securityHeaders(request))) headers.set(k, v);
  if (pathname === "/" || pathname === "/app" || pathname === "/admin" || pathname.endsWith(".html")) {
    headers.set("cache-control", "no-cache");
  } else if (pathname.startsWith("/assets/") || pathname.startsWith("/fonts/")) {
    // Vite asset names có hash; font tĩnh → cache dài.
    headers.set("cache-control", "public, max-age=31536000, immutable");
  } else if (!headers.has("cache-control")) {
    headers.set("cache-control", "public, max-age=300");
  }
  return new Response(res.body, { status: res.status, headers });
}

export async function handlePage(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const p = url.pathname;
  if (p === "/" || p === "/app" || p === "/admin") {
    return serveAsset(request, env, p);
  }
  if (p === "/favicon.svg" || p === "/robots.txt") {
    return serveAsset(request, env, p);
  }
  if (p.startsWith("/assets/") || p.startsWith("/fonts/")) {
    return serveAsset(request, env, p);
  }
  // Fallback cho file gốc khác do Vite copy từ public/ (icon, manifest, ...).
  if (!p.startsWith("/v1/") && p.lastIndexOf(".") > p.lastIndexOf("/")) {
    return serveAsset(request, env, p);
  }
  return null;
}
