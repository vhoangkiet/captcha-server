// Lưu trữ trong bộ nhớ (phù hợp Worker stateless / skeleton).
// Dữ liệu seed từ env (USERS_JSON, SUBSCRIPTIONS_JSON) mỗi request.
import type { User, UserRepository } from "../../domain/user";
import type { Subscription, SubscriptionRepository } from "../../domain/subscription";

export class InMemoryUserRepository implements UserRepository {
  private readonly users = new Map<string, User>();

  constructor(seed: User[] = []) {
    for (const u of seed) this.users.set(u.username, u);
  }

  async getByUsername(username: string): Promise<User | null> {
    return this.users.get(username) ?? null;
  }

  async save(user: User): Promise<void> {
    this.users.set(user.username, user);
  }

  async list(): Promise<User[]> {
    return [...this.users.values()];
  }
}

export class InMemorySubscriptionRepository implements SubscriptionRepository {
  private readonly subs: Subscription[] = [];

  constructor(seed: Subscription[] = []) {
    this.subs.push(...seed);
  }

  async getActiveByUser(userId: string, now: Date = new Date()): Promise<Subscription | null> {
    return this.subs.find((s) => s.userId === userId && s.status === "active" && new Date(s.expiresAt).getTime() > now.getTime()) ?? null;
  }

  async save(subscription: Subscription): Promise<void> {
    const idx = this.subs.findIndex((s) => s.id === subscription.id);
    if (idx >= 0) this.subs[idx] = subscription;
    else this.subs.push(subscription);
  }

  async listByUser(userId: string): Promise<Subscription[]> {
    return this.subs.filter((s) => s.userId === userId);
  }
}
