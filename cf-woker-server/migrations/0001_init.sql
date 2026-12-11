-- 0001_init.sql: schema SaaS cho captcha Worker.
-- Timestamps: Unix ms (INTEGER, UTC). Tiền: VND integer.

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  username      TEXT NOT NULL COLLATE NOCASE UNIQUE,
  email         TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  last_login_at INTEGER
);
CREATE INDEX idx_users_role_status ON users(role, status);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip         TEXT,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE api_keys (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prefix        TEXT NOT NULL,
  key_hash      TEXT NOT NULL UNIQUE,
  label         TEXT,
  bound_username TEXT,
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER,
  revoked_at    INTEGER
);
CREATE INDEX idx_api_keys_user ON api_keys(user_id, revoked_at);

CREATE TABLE plans (
  id                 TEXT PRIMARY KEY,
  code               TEXT NOT NULL UNIQUE,
  name               TEXT NOT NULL,
  description        TEXT,
  price_vnd          INTEGER NOT NULL CHECK (price_vnd >= 0),
  duration_days      INTEGER NOT NULL CHECK (duration_days > 0),
  daily_quota        INTEGER NOT NULL DEFAULT 0 CHECK (daily_quota >= 0),
  monthly_quota      INTEGER NOT NULL DEFAULT 0 CHECK (monthly_quota >= 0),
  rate_limit_per_min INTEGER NOT NULL DEFAULT 60 CHECK (rate_limit_per_min >= 0),
  max_api_keys       INTEGER NOT NULL DEFAULT 1 CHECK (max_api_keys >= 0),
  features           TEXT NOT NULL DEFAULT '[]',
  active             INTEGER NOT NULL DEFAULT 1,
  sort_order         INTEGER NOT NULL DEFAULT 0,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);

CREATE TABLE subscriptions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id    TEXT NOT NULL REFERENCES plans(id),
  starts_at  INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('active','cancelled','expired')),
  order_id   TEXT UNIQUE,
  is_trial   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_subs_user_expiry ON subscriptions(user_id, status, expires_at);
CREATE UNIQUE INDEX idx_one_trial_per_user ON subscriptions(user_id) WHERE is_trial = 1;

CREATE TABLE orders (
  id               TEXT PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE,
  user_id          TEXT NOT NULL REFERENCES users(id),
  plan_id          TEXT NOT NULL REFERENCES plans(id),
  amount_vnd       INTEGER NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('pending','paid','expired','cancelled','refunded')),
  payment_method   TEXT NOT NULL DEFAULT 'bank_transfer',
  payment_ref      TEXT,
  payment_snapshot TEXT,
  note             TEXT,
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL,
  paid_at          INTEGER,
  confirmed_by     TEXT
);
CREATE INDEX idx_orders_user ON orders(user_id, created_at DESC);
CREATE INDEX idx_orders_status ON orders(status, created_at);
CREATE UNIQUE INDEX idx_orders_payment_ref ON orders(payment_ref) WHERE payment_ref IS NOT NULL;

CREATE TABLE usage_counters (
  user_id      TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  day          TEXT NOT NULL,
  day_count    INTEGER NOT NULL DEFAULT 0,
  month        TEXT NOT NULL,
  month_count  INTEGER NOT NULL DEFAULT 0,
  minute       TEXT NOT NULL,
  minute_count INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE usage_daily (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day      TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  solved   INTEGER NOT NULL DEFAULT 0,
  skipped  INTEGER NOT NULL DEFAULT 0,
  failed   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX idx_usage_daily_day ON usage_daily(day);

CREATE TABLE audit_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id    TEXT,
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  detail      TEXT,
  ip          TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs(created_at DESC);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE webhook_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  provider    TEXT NOT NULL,
  event_id    TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  detail      TEXT,
  UNIQUE(provider, event_id)
);
