export interface Setting {
  key: string;
  value: string;
  updatedAt: number;
}

export interface SettingsRepository {
  get(key: string): Promise<string | null>;
  getAll(): Promise<Record<string, string>>;
  set(key: string, value: string, now: number): Promise<void>;
  setMany(entries: Record<string, string>, now: number): Promise<void>;
}
