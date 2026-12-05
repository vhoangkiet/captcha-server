// Domain model + repository contract cho gói dịch vụ và đăng ký.
export interface Plan {
  id: string;
  name: string;
  durationDays: number;
  features?: string[];
}

export interface Subscription {
  id: string;
  userId: string;
  planId: string;
  startsAt: string;
  expiresAt: string;
  status: "active" | "expired" | "cancelled";
}

export function isSubscriptionActive(sub: Subscription, now: Date = new Date()): boolean {
  return sub.status === "active" && new Date(sub.expiresAt).getTime() > now.getTime();
}

export interface SubscriptionRepository {
  getActiveByUser(userId: string, now?: Date): Promise<Subscription | null>;
  save(subscription: Subscription): Promise<void>;
  listByUser(userId: string): Promise<Subscription[]>;
}
