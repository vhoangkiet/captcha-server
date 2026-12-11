import type { Env } from "../types";
import type { AppConfig } from "../config";
import type { User } from "../domain/user";
import type { UserRepository } from "../domain/user";
import type { D1SessionRepository, Session } from "../infrastructure/d1/sessions";
import type { SettingsRepository } from "../domain/settings";
import { hashPassword, verifyPassword, generateSessionToken, hashToken } from "../lib/crypto";
import { newId } from "../lib/ids";
import { toIso } from "../lib/time";
import { validateUsername, validatePassword, validateEmail } from "../lib/validate";

export class AppError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface AuthResult {
  token: string;
  user: User;
}

export class AuthService {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: D1SessionRepository,
    private readonly settings: SettingsRepository,
  ) {}

  async register(username: string, password: string, email?: string | null): Promise<User> {
    const uErr = validateUsername(username);
    if (uErr) throw new AppError("INVALID_INPUT", uErr, 400);
    const pErr = validatePassword(password);
    if (pErr) throw new AppError("INVALID_INPUT", pErr, 400);
    const eErr = validateEmail(email);
    if (eErr) throw new AppError("INVALID_INPUT", eErr, 400);

    const regEnabled = await this.settings.get("registration_enabled");
    if (regEnabled === "false") throw new AppError("REGISTRATION_DISABLED", "Đăng ký đang tắt", 403);

    const existing = await this.users.getByUsername(username);
    if (existing) throw new AppError("USERNAME_TAKEN", "Tên đăng nhập đã tồn tại", 409);
    if (email) {
      const existingEmail = await this.users.getByEmail(email);
      if (existingEmail) throw new AppError("EMAIL_TAKEN", "Email đã được sử dụng", 409);
    }

    const now = Date.now();
    const user: User = {
      id: newId("usr"),
      username,
      email: email ? email : null,
      passwordHash: await hashPassword(password),
      role: "user",
      status: "active",
      createdAt: now,
      updatedAt: now,
      lastLoginAt: null,
    };
    try {
      await this.users.create(user);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("users.username")) throw new AppError("USERNAME_TAKEN", "Tên đăng nhập đã tồn tại", 409);
      if (msg.includes("users.email")) throw new AppError("EMAIL_TAKEN", "Email đã được sử dụng", 409);
      throw e;
    }
    return user;
  }

  async login(username: string, password: string, ip: string | null, userAgent: string | null, sessionTtlDays: number): Promise<AuthResult> {
    const user = await this.users.getByUsername(username);
    // dummy verify to reduce timing leak
    const dummyHash = "pbkdf2_sha256$210000$Z8EgJ+0/jQ3kxOyqYjJ3ug==$bdw73GaoZ9x0MAtCiY56raLio9Vpsu1PCroTnBxIocM=";
    const hashToCheck = user ? user.passwordHash : dummyHash;
    const ok = await verifyPassword(password, hashToCheck);
    if (!user || !ok) throw new AppError("INVALID_CREDENTIALS", "Sai tên đăng nhập hoặc mật khẩu", 401);
    if (user.status !== "active") throw new AppError("USER_BLOCKED", "Tài khoản bị khoá", 403);

    const now = Date.now();
    const token = generateSessionToken();
    const tokenHash = await hashToken(token);
    const session: Session = {
      tokenHash,
      userId: user.id,
      createdAt: now,
      expiresAt: now + sessionTtlDays * 24 * 60 * 60 * 1000,
      ip,
      userAgent,
    };
    await this.sessions.create(session);
    await this.users.updateLastLogin(user.id, now);
    return { token, user: { ...user, lastLoginAt: now, updatedAt: now } };
  }

  async logout(token: string): Promise<void> {
    const hash = await hashToken(token);
    await this.sessions.deleteByTokenHash(hash);
  }

  async getSession(token: string): Promise<{ user: User; session: Session } | null> {
    const hash = await hashToken(token);
    const session = await this.sessions.getByTokenHash(hash);
    if (!session) return null;
    const now = Date.now();
    if (session.expiresAt <= now) {
      await this.sessions.deleteByTokenHash(hash);
      return null;
    }
    const user = await this.users.getById(session.userId);
    if (!user) return null;
    if (user.status !== "active") return null;
    return { user, session };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string, currentSessionHash: string): Promise<void> {
    const pErr = validatePassword(newPassword);
    if (pErr) throw new AppError("INVALID_INPUT", pErr, 400);
    const user = await this.users.getById(userId);
    if (!user) throw new AppError("NOT_FOUND", "Không tìm thấy user", 404);
    const ok = await verifyPassword(currentPassword, user.passwordHash);
    if (!ok) throw new AppError("INVALID_CREDENTIALS", "Mật khẩu hiện tại không đúng", 401);
    const now = Date.now();
    await this.users.updatePassword(userId, await hashPassword(newPassword), now);
    if (currentSessionHash) {
      await this.sessions.deleteAllExcept(userId, currentSessionHash);
    } else {
      // Không xác định được session hiện tại → đăng xuất toàn bộ để an toàn.
      await this.sessions.deleteByUser(userId);
    }
  }
}

export function getSessionTokenFromRequest(request: Request): string | null {
  // cookie
  const cookie = request.headers.get("cookie") || "";
  const m = cookie.match(/(?:^|;\s*)captcha_session=([^;]+)/);
  if (m) return decodeURIComponent(m[1]);
  // bearer
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return null;
}
