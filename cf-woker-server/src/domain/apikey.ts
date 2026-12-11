export interface ApiKey {
  id: string;
  userId: string;
  prefix: string;
  keyHash: string;
  label: string | null;
  boundUsername: string | null;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

export interface ApiKeyRepository {
  getById(id: string): Promise<ApiKey | null>;
  getByHash(hash: string): Promise<ApiKey | null>;
  listByUser(userId: string): Promise<ApiKey[]>;
  countActiveByUser(userId: string): Promise<number>;
  /** Trả false nếu vượt maxKeys (atomic, chống race). */
  create(key: ApiKey, maxKeys?: number): Promise<boolean>;
  revoke(id: string, now: number): Promise<void>;
  touchLastUsed(id: string, now: number, throttleMs: number): Promise<void>;
}
