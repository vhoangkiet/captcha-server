// Shared types cho SaaS layer.
export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  AES_KEY?: string;
  MIN_CONFIDENCE?: string;
  REPLY_MODE?: string;
  GAME_CONFIG?: string;
  ENVIRONMENT?: string;
  REQUIRE_AUTH?: string;
  PUBLIC_BASE_URL?: string;
  USER_INFO_DEFAULT_DAYS?: string;
  ORDER_TTL_MINUTES?: string;
  SESSION_TTL_DAYS?: string;
  SEPAY_AUTH_MODE?: string;
  SEPAY_ACCOUNT_NO?: string;
  BANK_ID?: string;
  BANK_ACCOUNT_NO?: string;
  BANK_ACCOUNT_NAME?: string;
  BANK_TEMPLATE?: string;
  TRIAL_ENABLED?: string;
  REGISTRATION_ENABLED?: string;
  CORS_ORIGINS?: string;
  BOOTSTRAP_TOKEN?: string;
  SEPAY_WEBHOOK_SECRET?: string;
  SEPAY_API_KEY?: string;
  USERS_JSON?: string;
  SUBSCRIPTIONS_JSON?: string;
}

export type ReplyMode = "guess" | "skip" | "collect" | "disable";

export interface ApiError {
  error: { code: string; message: string };
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}
