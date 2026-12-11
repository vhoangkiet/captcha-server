import type { UserRepository } from "../domain/user";
import type { ApiKey } from "../domain/apikey";
import type { ApiKeyRepository } from "../domain/apikey";
import type { SubscriptionRepository } from "../domain/subscription";
import type { PlanRepository } from "../domain/subscription";
import { generateApiKey, sha256Hex } from "../lib/crypto";
import { newId } from "../lib/ids";
import { AppError } from "./auth-service";

export class ApiKeyService {
  constructor(
    private readonly apiKeys: ApiKeyRepository,
    private readonly users: UserRepository,
    private readonly subs: SubscriptionRepository,
    private readonly plans: PlanRepository,
  ) {}

  async create(userId: string, label?: string | null, boundUsername?: string | null): Promise<{ plaintext: string; apiKey: ApiKey }> {
    const user = await this.users.getById(userId);
    if (!user) throw new AppError("NOT_FOUND", "Không tìm thấy user", 404);
    const sub = await this.subs.getActiveByUser(userId, Date.now());
    if (!sub) throw new AppError("NO_ACTIVE_PLAN", "Chưa có gói active", 403);
    const plan = await this.plans.getById(sub.planId);
    if (!plan) throw new AppError("NO_ACTIVE_PLAN", "Gói không tồn tại", 403);
    if (plan.maxApiKeys <= 0) throw new AppError("KEY_LIMIT", "Gói không cho phép tạo API key", 403);
    const count = await this.apiKeys.countActiveByUser(userId);
    if (count >= plan.maxApiKeys) throw new AppError("KEY_LIMIT", "Đã đạt số lượng key tối đa", 403);
    // Chốt chặn atomic ở repo (create với maxKeys) vẫn kiểm tra lại khi ghi.

    const now = Date.now();
    const gen = generateApiKey();
    const hash = await gen.hash;
    const key: ApiKey = {
      id: newId("key"),
      userId,
      prefix: gen.prefix,
      keyHash: hash,
      label: label ? label.trim() : null,
      boundUsername: boundUsername ? boundUsername.trim().toLowerCase() : null,
      createdAt: now,
      lastUsedAt: null,
      revokedAt: null,
    };
    const created = await this.apiKeys.create(key, plan.maxApiKeys);
    if (!created) throw new AppError("KEY_LIMIT", "Đã đạt số lượng key tối đa", 403);
    return { plaintext: gen.plaintext, apiKey: key };
  }

  async list(userId: string): Promise<ApiKey[]> {
    return this.apiKeys.listByUser(userId);
  }

  async revoke(userId: string, keyId: string): Promise<void> {
    const key = await this.apiKeys.getById(keyId);
    if (!key || key.userId !== userId) throw new AppError("NOT_FOUND", "Không tìm thấy key", 404);
    await this.apiKeys.revoke(keyId, Date.now());
  }

}
