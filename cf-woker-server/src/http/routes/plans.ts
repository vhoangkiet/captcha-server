import type { Env } from "../../types";
import { readConfig } from "../../config";
import { buildServices } from "../middleware";
import { jsonResponse } from "../../lib/http";
import { toIso } from "../../lib/time";

export async function listPlansHandler(request: Request, env: Env): Promise<Response> {
  const cfg = readConfig(env);
  const svc = buildServices(env);
  const plans = await svc.plans.listActive();
  const trialEnabled = await svc.settings.getBool("trial_enabled", cfg.trialEnabled);
  const visible = trialEnabled ? plans : plans.filter((p) => p.code !== "trial");
  return jsonResponse(request, cfg, visible.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    description: p.description,
    price_vnd: p.priceVnd,
    duration_days: p.durationDays,
    daily_quota: p.dailyQuota,
    monthly_quota: p.monthlyQuota,
    rate_limit_per_min: p.rateLimitPerMin,
    max_api_keys: p.maxApiKeys,
    features: p.features,
    active: p.active,
    sort_order: p.sortOrder,
    created_at: toIso(p.createdAt),
    updated_at: toIso(p.updatedAt),
  })));
}
