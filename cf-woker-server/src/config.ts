import type { Env, ReplyMode } from "./types";
import { makeGameConfig, type GameConfig } from "./game";

const DEFAULT_KEY = "k5NZbgYM1FCYJfFzBqkWiuRIpKQ2rWgb";
const DEFAULT_MIN_CONFIDENCE = 0.6;

export interface AppConfig {
  aesKey: string;
  minConfidence: number;
  replyMode: ReplyMode;
  game: GameConfig;
  environment: string;
  requireAuth: boolean;
  publicBaseUrl: string;
  userInfoDefaultDays: number;
  orderTtlMinutes: number;
  sessionTtlDays: number;
  sepayAuthMode: string;
  sepayAccountNo: string;
  bankId: string;
  bankAccountNo: string;
  bankAccountName: string;
  bankTemplate: string;
  trialEnabled: boolean;
  registrationEnabled: boolean;
  corsOrigins: string[];
}

const cache = new WeakMap<object, AppConfig>();

function toBool(v: string | undefined, def: boolean): boolean {
  if (v === undefined) return def;
  const s = v.trim().toLowerCase();
  if (s === "true" || s === "1" || s === "yes") return true;
  if (s === "false" || s === "0" || s === "no") return false;
  return def;
}

function toNum(v: string | undefined, def: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

export function readConfig(env: Env | undefined): AppConfig {
  if (env && typeof env === "object" && cache.has(env)) return cache.get(env)!;
  const source: Env = env && typeof env === "object" ? env : ({} as Env);
  const environment = (source.ENVIRONMENT || "production").trim();
  const encoder = new TextEncoder();
  let aesKey = typeof source.AES_KEY === "string" ? source.AES_KEY.trim() : "";
  const keyLen = encoder.encode(aesKey).length;
  if (keyLen !== 16 && keyLen !== 24 && keyLen !== 32) {
    // Production phải fail-fast nếu thiếu/sai AES_KEY; không fallback key công khai.
    if (environment !== "development") {
      throw new Error("AES_KEY phải dài 16/24/32 byte (đặt bằng wrangler secret)");
    }
    aesKey = DEFAULT_KEY;
  }

  let minConfidence = Number.parseFloat(source.MIN_CONFIDENCE ?? "");
  if (!Number.isFinite(minConfidence) || minConfidence <= 0 || minConfidence >= 1) {
    minConfidence = DEFAULT_MIN_CONFIDENCE;
  }

  let replyMode = String(source.REPLY_MODE || "guess").trim().toLowerCase();
  if (!["guess", "skip", "collect", "disable"].includes(replyMode)) replyMode = "guess";

  let gameOverrides: unknown = {};
  if (typeof source.GAME_CONFIG === "string" && source.GAME_CONFIG.trim() !== "") {
    try {
      gameOverrides = JSON.parse(source.GAME_CONFIG);
    } catch {
      // ignore
    }
  }

  const corsRaw = (source.CORS_ORIGINS || "").trim();
  const corsOrigins = corsRaw === "" ? [] : corsRaw.split(",").map((s) => s.trim()).filter(Boolean);
  const publicBaseUrl = (source.PUBLIC_BASE_URL || (environment === "development" ? "http://localhost:8787" : "")).trim();
  if (!publicBaseUrl) throw new Error("PUBLIC_BASE_URL bắt buộc ở production");

  const cfg: AppConfig = {
    aesKey,
    minConfidence,
    replyMode: replyMode as ReplyMode,
    game: makeGameConfig(gameOverrides),
    environment,
    requireAuth: toBool(source.REQUIRE_AUTH, true),
    publicBaseUrl,
    userInfoDefaultDays: toNum(source.USER_INFO_DEFAULT_DAYS, 0),
    orderTtlMinutes: toNum(source.ORDER_TTL_MINUTES, 1440),
    sessionTtlDays: toNum(source.SESSION_TTL_DAYS, 30),
    sepayAuthMode: (source.SEPAY_AUTH_MODE || "hmac").trim(),
    sepayAccountNo: (source.SEPAY_ACCOUNT_NO || "").trim(),
    bankId: (source.BANK_ID || "MB").trim(),
    bankAccountNo: (source.BANK_ACCOUNT_NO || "").trim(),
    bankAccountName: (source.BANK_ACCOUNT_NAME || "").trim(),
    bankTemplate: (source.BANK_TEMPLATE || "compact2").trim(),
    trialEnabled: toBool(source.TRIAL_ENABLED, true),
    registrationEnabled: toBool(source.REGISTRATION_ENABLED, true),
    corsOrigins,
  };
  if (env && typeof env === "object") cache.set(env, cfg);
  return cfg;
}

export function isDev(env: Env | undefined): boolean {
  return readConfig(env).environment === "development";
}
