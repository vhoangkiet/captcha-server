import type { Env } from "../../types";
import { readConfig } from "../../config";
import { buildServices } from "../middleware";
import { jsonResponse, errorResponse } from "../../lib/http";
import { getUserInfo } from "../../application/license-service";

export async function userInfoHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const url = new URL(request.url);
  const username = (url.searchParams.get("username") || url.searchParams.get("user") || "").trim();
  if (!username) return errorResponse(request, cfg, "INVALID_INPUT", "thiếu tham số username", 400);
  const info = await getUserInfo(username, svc.users, svc.subs, svc.settingsRepo, cfg.userInfoDefaultDays, svc.plans);
  return jsonResponse(request, cfg, info);
}
