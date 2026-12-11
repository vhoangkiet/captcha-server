export interface AuditLog {
  id: number;
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  detail: string | null;
  ip: string | null;
  createdAt: number;
}

export interface AuditRepository {
  add(log: Omit<AuditLog, "id">): Promise<void>;
  list(opts?: { action?: string; page?: number; pageSize?: number }): Promise<{ items: AuditLog[]; total: number }>;
  deleteOlderThan(ms: number): Promise<number>;
}
