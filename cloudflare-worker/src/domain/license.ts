// Domain model + repository contract cho quyền lợi (kim cương, tính năng).
export interface Entitlement {
  userId: string;
  feature: string;
  enabled: boolean;
  expiresAt?: string;
}

export interface LicenseRepository {
  get(userId: string, feature: string): Promise<Entitlement | null>;
  save(entitlement: Entitlement): Promise<void>;
}
