export interface UsageCounters {
  userId: string;
  day: string;
  dayCount: number;
  month: string;
  monthCount: number;
  minute: string;
  minuteCount: number;
  updatedAt: number;
}

export interface UsageDaily {
  userId: string;
  day: string;
  requests: number;
  solved: number;
  skipped: number;
  failed: number;
}

export interface UsageRepository {
  consume(params: {
    userId: string;
    day: string;
    month: string;
    minute: string;
    now: number;
    dailyLimit: number;
    monthlyLimit: number;
    minuteLimit: number;
  }): Promise<{ allowed: boolean; counters: UsageCounters | null }>;
  getCounters(userId: string): Promise<UsageCounters | null>;
  recordOutcome(userId: string, day: string, outcome: "solved" | "skipped" | "failed"): Promise<void>;
  listDaily(userId: string, days: number): Promise<UsageDaily[]>;
}
