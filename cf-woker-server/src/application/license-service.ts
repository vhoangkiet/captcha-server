// Service tính trạng thái kim cương / quyền lợi cho user.
import type { User, UserRepository } from "../domain/user";
import type { Subscription, SubscriptionRepository } from "../domain/subscription";

export interface DiamondInfo {
  enabled: boolean;
  valid: boolean;
  expiresAt?: string;
  daysLeft: number;
}

export interface UserInfo {
  username: string;
  source: "user" | "default";
  diamond: DiamondInfo;
  serverTime: string;
}

function parseSeed<T>(value: string | undefined): T[] {
  if (!value || value.trim() === "") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export { parseSeed };

export async function getUserInfo(
  username: string,
  usersRepo: UserRepository,
  subsRepo: SubscriptionRepository,
): Promise<UserInfo> {
  const now = new Date();
  const user = await usersRepo.getByUsername(username);
  const source: "user" | "default" = user ? "user" : "default";

  const sub = user ? await subsRepo.getActiveByUser(user.id, now) : null;

  const enabled = true;
  let expires: Date;
  if (sub) {
    expires = new Date(sub.expiresAt);
  } else {
    // Mặc định: còn 30 ngày (giống Go license.Manager rolling).
    expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  }

  const valid = enabled && now.getTime() < expires.getTime();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const expDay = Date.UTC(expires.getUTCFullYear(), expires.getUTCMonth(), expires.getUTCDate());
  let daysLeft = Math.floor((expDay - today) / (24 * 60 * 60 * 1000));
  if (daysLeft < 0) daysLeft = 0;
  if (!valid) daysLeft = 0;

  return {
    username,
    source,
    diamond: {
      enabled,
      valid,
      expiresAt: expires.toISOString(),
      daysLeft,
    },
    serverTime: now.toISOString(),
  };
}
