export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceVnd: number;
  durationDays: number;
  dailyQuota: number;
  monthlyQuota: number;
  rateLimitPerMin: number;
  maxApiKeys: number;
  features: string[];
  active: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface Subscription {
  id: string;
  userId: string;
  planId: string;
  startsAt: number;
  expiresAt: number;
  status: "active" | "cancelled" | "expired";
  orderId: string | null;
  isTrial: boolean;
  createdAt: number;
}

export function isSubscriptionActive(sub: Subscription, now: number): boolean {
  return sub.status === "active" && sub.startsAt <= now && sub.expiresAt > now;
}

export interface PlanRepository {
  getById(id: string): Promise<Plan | null>;
  getByCode(code: string): Promise<Plan | null>;
  listActive(): Promise<Plan[]>;
  listAll(): Promise<Plan[]>;
  create(plan: Plan): Promise<void>;
  update(plan: Plan): Promise<void>;
  deactivate(id: string, now: number): Promise<void>;
}

export interface SubscriptionRepository {
  getActiveByUser(userId: string, now: number): Promise<Subscription | null>;
  getById(id: string): Promise<Subscription | null>;
  getByOrderId(orderId: string): Promise<Subscription | null>;
  listByUser(userId: string): Promise<Subscription[]>;
  hasTrial(userId: string): Promise<boolean>;
  create(sub: Subscription): Promise<void>;
  expireDue(now: number): Promise<number>;
}
