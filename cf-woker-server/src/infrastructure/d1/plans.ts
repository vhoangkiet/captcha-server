import type { Plan, PlanRepository } from "../../domain/subscription";

interface PlanRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_vnd: number;
  duration_days: number;
  daily_quota: number;
  monthly_quota: number;
  rate_limit_per_min: number;
  max_api_keys: number;
  features: string;
  active: number;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

function mapRow(r: PlanRow): Plan {
  let features: string[] = [];
  try {
    const parsed = JSON.parse(r.features);
    if (Array.isArray(parsed)) features = parsed.map(String);
  } catch {
    features = [];
  }
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    priceVnd: r.price_vnd,
    durationDays: r.duration_days,
    dailyQuota: r.daily_quota,
    monthlyQuota: r.monthly_quota,
    rateLimitPerMin: r.rate_limit_per_min,
    maxApiKeys: r.max_api_keys,
    features,
    active: r.active === 1,
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export class D1PlanRepository implements PlanRepository {
  constructor(private readonly db: D1Database) {}

  async getById(id: string): Promise<Plan | null> {
    const r = await this.db.prepare("SELECT * FROM plans WHERE id = ?1").bind(id).first<PlanRow>();
    return r ? mapRow(r) : null;
  }

  async getByCode(code: string): Promise<Plan | null> {
    const r = await this.db.prepare("SELECT * FROM plans WHERE code = ?1").bind(code).first<PlanRow>();
    return r ? mapRow(r) : null;
  }

  async listActive(): Promise<Plan[]> {
    const res = await this.db.prepare("SELECT * FROM plans WHERE active = 1 ORDER BY sort_order ASC, created_at ASC").all<PlanRow>();
    return (res.results ?? []).map(mapRow);
  }

  async listAll(): Promise<Plan[]> {
    const res = await this.db.prepare("SELECT * FROM plans ORDER BY sort_order ASC, created_at ASC").all<PlanRow>();
    return (res.results ?? []).map(mapRow);
  }

  async create(plan: Plan): Promise<void> {
    await this.db
      .prepare(
        "INSERT INTO plans (id, code, name, description, price_vnd, duration_days, daily_quota, monthly_quota, rate_limit_per_min, max_api_keys, features, active, sort_order, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
      )
      .bind(
        plan.id,
        plan.code,
        plan.name,
        plan.description,
        plan.priceVnd,
        plan.durationDays,
        plan.dailyQuota,
        plan.monthlyQuota,
        plan.rateLimitPerMin,
        plan.maxApiKeys,
        JSON.stringify(plan.features),
        plan.active ? 1 : 0,
        plan.sortOrder,
        plan.createdAt,
        plan.updatedAt,
      )
      .run();
  }

  async update(plan: Plan): Promise<void> {
    await this.db
      .prepare(
        "UPDATE plans SET code=?1,name=?2,description=?3,price_vnd=?4,duration_days=?5,daily_quota=?6,monthly_quota=?7,rate_limit_per_min=?8,max_api_keys=?9,features=?10,active=?11,sort_order=?12,updated_at=?13 WHERE id=?14",
      )
      .bind(
        plan.code,
        plan.name,
        plan.description,
        plan.priceVnd,
        plan.durationDays,
        plan.dailyQuota,
        plan.monthlyQuota,
        plan.rateLimitPerMin,
        plan.maxApiKeys,
        JSON.stringify(plan.features),
        plan.active ? 1 : 0,
        plan.sortOrder,
        plan.updatedAt,
        plan.id,
      )
      .run();
  }

  async deactivate(id: string, now: number): Promise<void> {
    await this.db.prepare("UPDATE plans SET active = 0, updated_at = ?1 WHERE id = ?2").bind(now, id).run();
  }
}
