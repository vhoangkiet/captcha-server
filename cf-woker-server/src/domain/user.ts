export type UserRole = "user" | "admin";
export type UserStatus = "active" | "blocked";

export interface User {
  id: string;
  username: string;
  email: string | null;
  passwordHash: string;
  role: UserRole;
  status: UserStatus;
  createdAt: number;
  updatedAt: number;
  lastLoginAt: number | null;
}

export interface UserRepository {
  getById(id: string): Promise<User | null>;
  getByUsername(username: string): Promise<User | null>;
  getByEmail(email: string): Promise<User | null>;
  create(user: User): Promise<void>;
  updateStatus(id: string, status: UserStatus, now: number): Promise<void>;
  updateRole(id: string, role: UserRole, now: number): Promise<void>;
  updatePassword(id: string, passwordHash: string, now: number): Promise<void>;
  updateLastLogin(id: string, now: number): Promise<void>;
  countActiveAdmins(): Promise<number>;
  list(opts?: { q?: string; status?: UserStatus; page?: number; pageSize?: number }): Promise<{ items: User[]; total: number }>;
}
