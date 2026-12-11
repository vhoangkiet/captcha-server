import type { Plan } from "../domain/subscription";
import type { D1PlanRepository } from "../infrastructure/d1/plans";
import type { D1AuditRepository } from "../infrastructure/d1/audit";
import { AppError } from "./auth-service";
import { newId } from "../lib/ids";

function validatePlanInput(p: any, partial = false) {
  if (!partial || p.name !== undefined) {
    if (typeof p.name !== "string" || p.name.trim() === "") throw new AppError("INVALID_INPUT", "Tên gói bắt buộc", 400);
  }
  if (p.price_vnd !== undefined || !partial) {
    const v = Number(p.price_vnd ?? p.priceVnd);
    if (!Number.isFinite(v) || v < 0) throw new AppError("INVALID_INPUT", "price_vnd >= 0", 400);
  }
  // duration
  const dur = p.duration_days ?? p.durationDays;
  if (dur !== undefined) {
    const v = Number(dur);
    if (!Number.isFinite(v) || v <= 0) throw new AppError("INVALID_INPUT", "duration_days > 0", 400);
  }
  for (const [k, field] of [["daily_quota","dailyQuota"],["monthly_quota","monthlyQuota"],["rate_limit_per_min","rateLimitPerMin"],["max_api_keys","maxApiKeys"]] as const) {
    const v = p[k] ?? p[field];
    if (v !== undefined) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) throw new AppError("INVALID_INPUT", `${k} >= 0`, 400);
    }
  }
}

function fromInput(p: any, existing?: Plan): Plan {
  const now = Date.now();
  const code = existing ? existing.code : String(p.code ?? "").trim();
  if (!existing) {
    if (!code) throw new AppError("INVALID_INPUT", "code bắt buộc", 400);
  }
  const priceVnd = p.price_vnd !== undefined ? Number(p.price_vnd) : (p.priceVnd !== undefined ? Number(p.priceVnd) : (existing?.priceVnd ?? 0));
  const durationDays = p.duration_days !== undefined ? Number(p.duration_days) : (p.durationDays !== undefined ? Number(p.durationDays) : (existing?.durationDays ?? 30));
  const dailyQuota = p.daily_quota !== undefined ? Number(p.daily_quota) : (p.dailyQuota !== undefined ? Number(p.dailyQuota) : (existing?.dailyQuota ?? 0));
  const monthlyQuota = p.monthly_quota !== undefined ? Number(p.monthly_quota) : (p.monthlyQuota !== undefined ? Number(p.monthlyQuota) : (existing?.monthlyQuota ?? 0));
  const rateLimit = p.rate_limit_per_min !== undefined ? Number(p.rate_limit_per_min) : (p.rateLimitPerMin !== undefined ? Number(p.rateLimitPerMin) : (existing?.rateLimitPerMin ?? 60));
  const maxKeys = p.max_api_keys !== undefined ? Number(p.max_api_keys) : (p.maxApiKeys !== undefined ? Number(p.maxApiKeys) : (existing?.maxApiKeys ?? 1));
  let features: string[] = existing?.features ?? [];
  if (p.features !== undefined) {
    if (Array.isArray(p.features)) features = p.features.map(String);
    else if (typeof p.features === "string") {
      try { const arr = JSON.parse(p.features); if (Array.isArray(arr)) features = arr.map(String); } catch { features = [p.features]; }
    }
  }
  const active = p.active !== undefined ? (p.active === true || p.active === 1 || p.active === "true") : (existing?.active ?? true);
  const sortOrder = p.sort_order !== undefined ? Number(p.sort_order) : (p.sortOrder !== undefined ? Number(p.sortOrder) : (existing?.sortOrder ?? 0));
  const name = p.name !== undefined ? String(p.name).trim() : (existing?.name ?? "");
  const description = p.description !== undefined ? (p.description === null ? null : String(p.description)) : (existing?.description ?? null);

  return {
    id: existing?.id ?? newId("plan"),
    code,
    name,
    description,
    priceVnd,
    durationDays,
    dailyQuota,
    monthlyQuota,
    rateLimitPerMin: rateLimit,
    maxApiKeys: maxKeys,
    features,
    active,
    sortOrder,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export class PlanService {
  constructor(private readonly plans: D1PlanRepository, private readonly audit: D1AuditRepository) {}

  async listActive() { return this.plans.listActive(); }
  async listAll() { return this.plans.listAll(); }
  async get(idOrCode: string) {
    let p = await this.plans.getById(idOrCode);
    if (!p) p = await this.plans.getByCode(idOrCode);
    return p;
  }

  async create(input: any, actorId: string | null, ip?: string | null): Promise<Plan> {
    validatePlanInput(input, false);
    if (!input.code) throw new AppError("INVALID_INPUT", "code bắt buộc", 400);
    const plan = fromInput(input);
    // check code unique
    const existing = await this.plans.getByCode(plan.code);
    if (existing) throw new AppError("CODE_TAKEN", "Code đã tồn tại", 409);
    try {
      await this.plans.create(plan);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("plans.code")) throw new AppError("CODE_TAKEN", "Code đã tồn tại", 409);
      throw e;
    }
    await this.audit.add({ actorId, action: "plan_create", targetType: "plan", targetId: plan.id, detail: plan.code, ip: ip ?? null, createdAt: Date.now() });
    return plan;
  }

  async update(id: string, input: any, actorId: string | null, ip?: string | null): Promise<Plan> {
    validatePlanInput(input, true);
    const existing = await this.plans.getById(id);
    if (!existing) throw new AppError("NOT_FOUND", "Không tìm thấy gói", 404);
    // code immutable: ignore if provided different
    if (input.code !== undefined && String(input.code).trim() !== existing.code) {
      throw new AppError("IMMUTABLE", "Code không thể thay đổi", 400);
    }
    const plan = fromInput(input, existing);
    await this.plans.update(plan);
    await this.audit.add({ actorId, action: "plan_update", targetType: "plan", targetId: plan.id, detail: plan.code, ip: ip ?? null, createdAt: Date.now() });
    return plan;
  }

  async deactivate(id: string, actorId: string | null, ip?: string | null): Promise<void> {
    const existing = await this.plans.getById(id);
    if (!existing) throw new AppError("NOT_FOUND", "Không tìm thấy gói", 404);
    await this.plans.deactivate(id, Date.now());
    await this.audit.add({ actorId, action: "plan_deactivate", targetType: "plan", targetId: id, detail: existing.code, ip: ip ?? null, createdAt: Date.now() });
  }
}
