import type { SettingsRepository } from "../domain/settings";

export class SettingsService {
  constructor(private readonly repo: SettingsRepository) {}

  async get(key: string): Promise<string | null> {
    return this.repo.get(key);
  }

  async getAll(): Promise<Record<string, string>> {
    return this.repo.getAll();
  }

  async set(key: string, value: string): Promise<void> {
    await this.repo.set(key, value, Date.now());
  }

  async setMany(entries: Record<string, string>): Promise<void> {
    await this.repo.setMany(entries, Date.now());
  }

  async getBool(key: string, fallback: boolean): Promise<boolean> {
    const v = await this.repo.get(key);
    if (v === null) return fallback;
    return v === "true" || v === "1";
  }

  async getNumber(key: string, fallback: number): Promise<number> {
    const v = await this.repo.get(key);
    if (v === null) return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }
}
