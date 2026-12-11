import type { Plan } from "../domain/subscription";
import type { UsageRepository } from "../domain/usage";
import { dayKey, monthKey, minuteKey } from "../lib/time";

export interface QuotaResult {
  allowed: boolean;
  code?: string;
  message?: string;
  counters: {
    daily: { limit: number; used: number; remaining: number };
    monthly: { limit: number; used: number; remaining: number };
    minute: { limit: number; used: number; remaining: number };
  } | null;
}

export class QuotaService {
  constructor(private readonly usage: UsageRepository) {}

  async consume(userId: string, plan: Plan, now: number): Promise<QuotaResult> {
    const day = dayKey(now);
    const month = monthKey(now);
    const minute = minuteKey(now);
    const dailyLimit = plan.dailyQuota;
    const monthlyLimit = plan.monthlyQuota;
    const minuteLimit = plan.rateLimitPerMin;

    const { allowed, counters } = await this.usage.consume({
      userId,
      day,
      month,
      minute,
      now,
      dailyLimit,
      monthlyLimit,
      minuteLimit,
    });

    const c = counters;
    const quotaCounters = c
      ? {
          daily: { limit: dailyLimit, used: c.day === day ? c.dayCount : 0, remaining: 0 },
          monthly: { limit: monthlyLimit, used: c.month === month ? c.monthCount : 0, remaining: 0 },
          minute: { limit: minuteLimit, used: c.minute === minute ? c.minuteCount : 0, remaining: 0 },
        }
      : null;

    if (quotaCounters) {
      // limit = 0 nghĩa là không giới hạn; remaining = 0 để JSON không chứa Infinity.
      quotaCounters.daily.remaining = dailyLimit === 0 ? 0 : Math.max(0, dailyLimit - quotaCounters.daily.used);
      quotaCounters.monthly.remaining = monthlyLimit === 0 ? 0 : Math.max(0, monthlyLimit - quotaCounters.monthly.used);
      quotaCounters.minute.remaining = minuteLimit === 0 ? 0 : Math.max(0, minuteLimit - quotaCounters.minute.used);
    }

    if (allowed) {
      return { allowed: true, counters: quotaCounters };
    }

    // determine reason
    let code = "DAILY_LIMIT";
    let message = "Đã hết lượt hôm nay.";
    if (c) {
      const minuteUsed = c.minute === minute ? c.minuteCount : 0;
      const dailyUsed = c.day === day ? c.dayCount : 0;
      const monthlyUsed = c.month === month ? c.monthCount : 0;
      if (minuteLimit > 0 && minuteUsed >= minuteLimit) {
        code = "RATE_LIMITED";
        message = "Quá nhanh, vui lòng thử lại sau.";
      } else if (monthlyLimit > 0 && monthlyUsed >= monthlyLimit) {
        code = "MONTHLY_LIMIT";
        message = `Đã hết lượt tháng (${monthlyUsed}/${monthlyLimit}).`;
      } else if (dailyLimit > 0 && dailyUsed >= dailyLimit) {
        code = "DAILY_LIMIT";
        message = `Đã hết lượt hôm nay (${dailyUsed}/${dailyLimit}).`;
      }
    }
    return { allowed: false, code, message, counters: quotaCounters };
  }

  async getQuota(userId: string, plan: Plan, now: number): Promise<QuotaResult["counters"]> {
    const c = await this.usage.getCounters(userId);
    const day = dayKey(now);
    const month = monthKey(now);
    const minute = minuteKey(now);
    const dailyUsed = c && c.day === day ? c.dayCount : 0;
    const monthlyUsed = c && c.month === month ? c.monthCount : 0;
    const minuteUsed = c && c.minute === minute ? c.minuteCount : 0;
    const remaining = (limit: number, used: number) => limit === 0 ? 0 : Math.max(0, limit - used);
    return {
      daily: { limit: plan.dailyQuota, used: dailyUsed, remaining: remaining(plan.dailyQuota, dailyUsed) },
      monthly: { limit: plan.monthlyQuota, used: monthlyUsed, remaining: remaining(plan.monthlyQuota, monthlyUsed) },
      minute: { limit: plan.rateLimitPerMin, used: minuteUsed, remaining: remaining(plan.rateLimitPerMin, minuteUsed) },
    };
  }
}
