import type { User, UserRepository } from "../domain/user";
import type { Subscription, SubscriptionRepository } from "../domain/subscription";
import type { PlanRepository } from "../domain/subscription";
import type { SettingsRepository } from "../domain/settings";
import { calendarDaysLeft } from "../lib/time";

export interface DiamondInfo {
  enabled: boolean;
  valid: boolean;
  // Trả cả camelCase (bản Worker cũ) và snake_case (bản Go / client cũ).
  expires_at: string | null;
  expiresAt: string | null;
  days_left: number;
  daysLeft: number;
}

export interface UserInfo {
  username: string;
  source: "user" | "default";
  diamond: DiamondInfo;
  plan: { id: string; code: string; name: string } | null;
  server_time: string;
  serverTime: string;
}



export async function getUserInfo(
  username: string,
  usersRepo: UserRepository,
  subsRepo: SubscriptionRepository,
  settingsRepo: SettingsRepository | null,
  defaultDays: number,
  plansRepo?: PlanRepository | null,
): Promise<UserInfo> {
  const now = Date.now();
  const user = await usersRepo.getByUsername(username);
  const source: "user" | "default" = user ? "user" : "default";

  let expires: number | null = null;
  let plan: UserInfo["plan"] = null;
  if (user) {
    const sub = await subsRepo.getActiveByUser(user.id, now);
    if (sub) {
      expires = sub.expiresAt;
      if (plansRepo) {
        const p = await plansRepo.getById(sub.planId);
        if (p) plan = { id: p.id, code: p.code, name: p.name };
      }
    }
  }
  if (expires === null) {
    // settings override default days
    let days = defaultDays;
    if (settingsRepo) {
      const v = await settingsRepo.get("user_info_default_days");
      if (v !== null) {
        const n = Number(v);
        if (Number.isFinite(n)) days = n;
      }
    }
    if (days > 0) expires = now + days * 24 * 60 * 60 * 1000;
  }

  const enabled = true;
  const valid = expires !== null && now < expires;
  const daysLeft = expires !== null && valid ? calendarDaysLeft(now, expires) : 0;

  const expiresIso = expires !== null ? new Date(expires).toISOString() : null;
  const serverTime = new Date(now).toISOString();
  return {
    username,
    source,
    diamond: {
      enabled,
      valid,
      expires_at: expiresIso,
      expiresAt: expiresIso,
      days_left: daysLeft,
      daysLeft,
    },
    plan,
    server_time: serverTime,
    serverTime,
  };
}
