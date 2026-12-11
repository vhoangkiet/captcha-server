# Kế hoạch: Captcha SaaS trên Cloudflare Worker (CF-first)

> Mục tiêu: biến `cf-woker-server` từ một Worker giải captcha “mở” thành một
> **sản phẩm bán được**: có tài khoản, gói dịch vụ, hạn mức, API key, đơn hàng,
> thanh toán chuyển khoản (SePay webhook), trang khách hàng và trang admin.
>
> Phạm vi giai đoạn này: **chỉ làm Cloudflare Worker**. Server Go giữ nguyên,
> không sửa, chỉ đồng bộ docs sau khi CF chạy ổn.

---

## 0. Quyết định thiết kế (chốt trước khi code)

| Hạng mục | Quyết định |
|---|---|
| Runtime | Cloudflare Workers, TypeScript, ES modules |
| Lưu trữ | **D1** (SQLite) cho toàn bộ dữ liệu nghiệp vụ |
| Giao diện | **React + Vite + Tailwind v4 + shadcn/ui**, build vào `web/dist`, serve bằng Workers Static Assets |
| Cron | Cloudflare Cron Trigger mỗi 10 phút: hết hạn đơn, dọn session |
| Auth khách hàng | Session cookie opaque, lưu hash trong D1 |
| Auth API captcha | **API key** nằm trong JSON đã mã hoá AES, fallback header `X-Api-Key` |
| Mật khẩu | PBKDF2-HMAC-SHA256, 210.000 vòng, salt 16 byte, hash 32 byte |
| Thanh toán | Chuyển khoản ngân hàng + VietQR; **SePay webhook** tự xác nhận; admin xác nhận tay |
| Tiền tệ | VND, lưu integer |
| Múi giờ | Asia/Ho_Chi_Minh cho hạn mức ngày/tháng |
| Giới hạn request | 1 câu UPSERT nguyên tử vào `usage_counters` (ngày + tháng + phút) |
| Kích hoạt gói | `DB.batch()` + UNIQUE `subscriptions.order_id` để chống cộng 2 lần |
| Trial | 1 lần/user, unique partial index |
| API key | `cap_` + 24 byte random base64url; chỉ lưu SHA-256, hiện plaintext 1 lần |
| Admin | Cùng bảng `users`, role `admin`; bootstrap bằng token một lần |
| Không làm trong MVP | Email verification, quên mật khẩu tự động, hoá đơn VAT, multi-tenant, affiliate, Discord bot |
| Không commit | Tuyệt đối không `git add/commit/push` trong suốt quá trình |

### 0.1. Cập nhật sau review (đã chốt)

- **PBKDF2 210.000 vòng đã test trên workerd**: chạy được, ~21 ms CPU. Giữ 210k.
- **D1 UPSERT quota đã test**: `meta.changes` trả `1,1,0` đúng như thiết kế khi vượt limit.
- **CORS**: bỏ hoàn toàn `Access-Control-Allow-Origin: *` hiện có. Mặc định không CORS;
  chỉ allowlist `CORS_ORIGINS` (origin cụ thể) + `Vary: Origin`.
- **Auth captcha phải chạy trước `reply_mode` skip/collect**; nếu không sẽ bypass auth/quota.
- **Bootstrap admin**: production chỉ cho tạo admin khi **chưa có admin active**; dev được phép
  nhiều admin để test. Luôn yêu cầu `X-Bootstrap-Token` (timing-safe).
- **Timestamp API**: D1 lưu Unix ms (INTEGER); JSON API trả **ISO 8601 UTC string**
  (`2026-12-11T01:30:00.000Z`) để frontend dễ đọc. Ghi rõ trong docs/API.
- **Refund**: mặc định huỷ subscription gắn với order (nếu còn active), có flag
  `cancel_subscription` để admin chọn.
- **Thanh toán muộn**: order `expired` vẫn được kích hoạt nếu tiền vào đủ và trong grace
  72 giờ; audit `payment_late`. Order `cancelled`/`refunded` thì không tự kích hoạt.
- **Memo mơ hồ**: nếu nội dung chuyển khoản chứa **nhiều order code khác nhau** → không
  kích hoạt, audit `payment_ambiguous`, admin xử lý tay.
- **Webhook idempotency**: insert `webhook_events` **cùng batch** với activation; nếu batch
  fail thì rollback cả hai, retry được.
- **Block/reset password phải xoá session** của user; block/demote **admin cuối** bị chặn.
- **Settings source of truth**: D1 `settings` override env defaults; secret (webhook secret)
  chỉ nằm ở env, không lưu D1.
- **`rate_limit_per_min = 0`** = không giới hạn (dùng số rất lớn trong SQL).
- **Bound username** so sánh lowercase hai phía.
- **Body limit** tính theo bytes, không phải độ dài ký tự.
- **Expiry boundary**: `expires_at <= now` là hết hạn, dùng thống nhất ở cron và auth.
- **Audit retention**: cron xoá audit cũ hơn 180 ngày; webhook events cũ hơn 90 ngày.
- **Client J2ME**: bắt buộc phát hành client gửi `apiKey` trong payload AES. Nếu chưa có
  client mới, production chưa bán được — đây là blocker bàn giao, không phải blocker code.
- **WAF**: phải tạo skip rule cho `POST /` (captcha) và `/v1/payments/sepay/webhook` để
  Bot Fight Mode không chặn J2ME/SePay. Ghi trong docs deploy.

---

## 1. Mục tiêu sản phẩm

1. Khách tự đăng ký tài khoản trên web.
2. Khách dùng thử 3 ngày (hoặc gói free cấu hình được).
3. Khách mua gói bằng chuyển khoản; hệ thống tự kích hoạt khi SePay báo tiền vào,
   hoặc admin xác nhận tay.
4. Khách tạo API key gắn với tên nhân vật game, dán key vào client.
5. Mỗi request captcha được kiểm tra: key hợp lệ → tài khoản active → gói còn hạn
   → đúng nhân vật → còn hạn mức ngày/tháng/phút → mới được giải.
6. Khách xem được hạn mức, lịch sử đơn, gia hạn, đổi key.
7. Admin quản lý user, gói, đơn, doanh thu, cấu hình bank/SePay, audit log.
8. Hết hạn mức/gói → trả lỗi rõ ràng cho client, không giải bừa.

### Definition of Done

- `npm run typecheck` pass.
- `npm test` pass (test cũ + test mới).
- `wrangler deploy --dry-run` pass.
- E2E local qua `wrangler dev` + D1 local: đăng ký → trial → tạo key → giải captcha
  → hết hạn mức → mua gói → admin xác nhận → key hoạt động lại.
- SePay webhook HMAC kích hoạt đơn đúng, chống trùng.
- Web landing + app + admin chạy được trên local, không lỗi console.
- Docs deploy tiếng Việt đầy đủ.
- Không có file secret thật trong repo.

---

## 2. Hiện trạng & khoảng trống

Hiện tại `cf-woker-server`:

- `src/index.ts` nhận `POST /` + `msgType`, giải captcha, trả AES.
- `GET /v1/user/info` dùng `InMemoryUserRepository` + `InMemorySubscriptionRepository`,
  seed từ env `USERS_JSON`/`SUBSCRIPTIONS_JSON`, mặc định 30 ngày.
- Không có auth cho captcha: ai biết AES key đều gọi được.
- Không có DB, không có đơn hàng, không có admin, không có web UI.
- Có sẵn: protocol AES, model CTC, game actions, MD5, test, benchmark.

Cần bổ sung toàn bộ tầng SaaS nhưng **không làm hỏng** các action game hiện có.

---

## 3. Kiến trúc

```
┌─────────────────────────────────────────────────────────────┐
│                    Cloudflare Worker                         │
│                                                              │
│  GET /            ──► Static Assets (landing)                │
│  GET /app         ──► Static Assets (app.html)               │
│  GET /admin       ──► Static Assets (admin.html)             │
│  GET /assets/*    ──► Static Assets                          │
│                                                              │
│  POST /           ─┬─ msgType=deCaptcha → auth/quota → OCR   │
│  POST /deCaptcha  ─┘                                         │
│  POST /           ─── msgType=getDefaultData|... → game      │
│                                                              │
│  /v1/auth/*       ──► Auth service                           │
│  /v1/me/*         ──► User dashboard APIs                    │
│  /v1/orders/*     ──► Order service                          │
│  /v1/payments/*   ──► SePay webhook                          │
│  /v1/admin/*      ──► Admin APIs                             │
│  /healthz /readyz ──► Health                                 │
│                                                              │
│  Cron */10 * * * * ──► expire orders/sessions                │
└──────────────┬──────────────────────────────────────────────┘
               │
       ┌───────▼────────┐     ┌──────────────────────┐
       │  D1 (SQLite)   │     │ Secrets / Vars       │
       │  users, plans, │     │ AES_KEY, SEPAY_*,    │
       │  subs, orders, │     │ BOOTSTRAP_TOKEN,...  │
       │  usage, audit  │     └──────────────────────┘
       └────────────────┘
```

### Vì sao D1?

- Quan hệ rõ ràng, transaction/batch đủ cho nghiệp vụ.
- Không cần thêm KV/DO cho MVP.
- Local dev qua `wrangler dev`, không cần tài khoản Cloudflare.
- Nếu sau này tải lớn: tách quota sang Durable Object, D1 vẫn là nguồn sự thật.

### Ràng buộc Cloudflare cần nhớ

- Worker không có `setInterval`; dùng Cron Trigger.
- Không có `fs`, `process.env`; đọc qua `env`.
- Không có `Buffer` trong runtime Worker (dùng `Uint8Array`, `TextEncoder`).
- D1 không có `BEGIN/COMMIT`; dùng `batch()` hoặc câu lệnh có `WHERE` guard.
- Static asset + Worker: dùng `[assets]` với `run_worker_first = true` để Worker
  gắn security header và route `/app`, `/admin`.
- Free plan CPU 10 ms không đủ cho model (~100 ms); sản phẩm cần **Workers Paid**.

---

## 4. Mô hình dữ liệu D1

File migration: `cf-woker-server/migrations/0001_init.sql`,
`0002_seed.sql`. Tất cả timestamp là **Unix milliseconds (INTEGER, UTC)**.
Tiền là VND integer.

### 4.1. users

```sql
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
```

- Username: 3–32 ký tự, `[a-zA-Z0-9_.-]`, không space. Không phân biệt hoa thường.
- Email optional; nếu rỗng phải lưu `NULL` (không lưu `''`) để unique cho phép nhiều user.
- `bound_username` rỗng cũng lưu `NULL`.
- `password_hash` dạng `pbkdf2_sha256$210000$<saltB64>$<hashB64>`.

### 4.2. sessions

```sql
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
```

- Cookie chứa token thô 32 byte base64url; DB chỉ lưu SHA-256 hex.
- TTL mặc định 30 ngày. Logout xoá đúng session.

### 4.3. api_keys

```sql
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
```

- Plaintext: `cap_<base64url(24 bytes)>`.
- DB lưu SHA-256 hex; `prefix` 12 ký tự đầu để hiển thị.
- `bound_username` nếu có: request captcha phải có `userName` khớp
  (case-insensitive), chống chia sẻ key.

### 4.4. plans

```sql
CREATE TABLE plans (
  id                 TEXT PRIMARY KEY,
  code               TEXT NOT NULL UNIQUE,
  name               TEXT NOT NULL,
  description        TEXT,
  price_vnd          INTEGER NOT NULL CHECK (price_vnd >= 0),
  duration_days      INTEGER NOT NULL CHECK (duration_days > 0),
  daily_quota        INTEGER NOT NULL DEFAULT 0 CHECK (daily_quota >= 0),   -- 0 = không giới hạn
  monthly_quota      INTEGER NOT NULL DEFAULT 0 CHECK (monthly_quota >= 0),
  rate_limit_per_min INTEGER NOT NULL DEFAULT 60 CHECK (rate_limit_per_min >= 0), -- 0 = không giới hạn
  max_api_keys       INTEGER NOT NULL DEFAULT 1 CHECK (max_api_keys >= 0),
  features           TEXT NOT NULL DEFAULT '[]',   -- JSON array string
  active             INTEGER NOT NULL DEFAULT 1,
  sort_order         INTEGER NOT NULL DEFAULT 0,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);
```

Seed 4 gói (giá có thể sửa trong admin, đây chỉ là mặc định bán):

| code | Tên | Giá | Ngày | /ngày | /tháng | /phút | Keys |
|---|---|---:|---:|---:|---:|---:|---:|
| `trial` | Dùng thử | 0 | 3 | 300 | 900 | 30 | 1 |
| `basic` | Cơ bản | 50.000 | 30 | 2.000 | 50.000 | 60 | 1 |
| `pro` | Pro | 100.000 | 30 | 10.000 | 250.000 | 120 | 2 |
| `vip` | VIP | 200.000 | 30 | 50.000 | 1.000.000 | 300 | 3 |

`max_api_keys=0` = không cho tạo API key nào (dùng khi tạm khoá bán).

### 4.5. subscriptions

```sql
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
```

Quy tắc:

- Gói đang dùng = subscription `status='active' AND starts_at <= now AND expires_at > now`
  order by `expires_at DESC`.
- Mua cùng gói khi còn hạn: tạo subscription mới `starts_at = max(now, expires_at cũ)`,
  `expires_at = starts_at + duration`. Gói cũ vẫn chạy đến hết hạn; gói mới nối tiếp.
- Mua gói khác khi còn hạn: huỷ gói cũ (`status='cancelled'`, `expires_at=now`) và
  tạo gói mới bắt đầu `now`. UI phải cảnh báo “đổi gói sẽ mất số ngày còn lại”.
- Trial: `is_trial=1`, unique partial index đảm bảo 1 lần/user.
- `order_id` unique đảm bảo 1 đơn chỉ kích hoạt 1 lần.
- `expires_at <= now` được coi là hết hạn (dùng thống nhất ở captcha auth và cron).
- `/v1/me` trả thêm `trial_used` (đã từng có subscription `is_trial=1`) để UI disable nút trial.
- Quota tính **theo user** (tổng mọi API key), không theo từng key. Ghi rõ trong API docs.

### 4.6. orders

```sql
CREATE TABLE orders (
  id               TEXT PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE,       -- CAP + 8 ký tự
  user_id          TEXT NOT NULL REFERENCES users(id),
  plan_id          TEXT NOT NULL REFERENCES plans(id),
  amount_vnd       INTEGER NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('pending','paid','expired','cancelled','refunded')),
  payment_method   TEXT NOT NULL DEFAULT 'bank_transfer',
  payment_ref      TEXT,
  payment_snapshot TEXT,                        -- JSON bank info lúc tạo đơn
  note             TEXT,
  created_at       INTEGER NOT NULL,
  expires_at       INTEGER NOT NULL,
  paid_at          INTEGER,
  confirmed_by     TEXT
);
CREATE INDEX idx_orders_user ON orders(user_id, created_at DESC);
CREATE INDEX idx_orders_status ON orders(status, created_at);
CREATE UNIQUE INDEX idx_orders_payment_ref ON orders(payment_ref) WHERE payment_ref IS NOT NULL;
```

- `code`: `CAP` + 8 ký tự từ alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`.
- `payment_snapshot`: `{"bank_id":"MB","account_no":"...","account_name":"...","template":"compact2"}`.
  Lưu lúc tạo để đơn cũ không đổi bank khi admin sửa settings.
- Đơn pending hết hạn sau `ORDER_TTL_MINUTES` (mặc định 1440 = 24h).
- Chuyển trạng thái hợp lệ: `pending → paid`, `pending → expired`, `pending → cancelled`,
  `paid → refunded`. Order `expired` vẫn có thể `→ paid` nếu thanh toán muộn trong grace
  72 giờ (audit `payment_late`). `cancelled`/`refunded` không tự kích hoạt.
- Refund mặc định huỷ subscription gắn `order_id` tương ứng nếu còn active
  (`cancel_subscription=true`); admin có thể chọn giữ quyền.

### 4.7. usage_counters (chống vượt hạn mức, 1 write/request)

```sql
CREATE TABLE usage_counters (
  user_id      TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  day          TEXT NOT NULL,          -- YYYY-MM-DD (Asia/Ho_Chi_Minh)
  day_count    INTEGER NOT NULL DEFAULT 0,
  month        TEXT NOT NULL,          -- YYYY-MM
  month_count  INTEGER NOT NULL DEFAULT 0,
  minute       TEXT NOT NULL,          -- YYYY-MM-DDTHH:MM
  minute_count INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL
);
```

Câu UPSERT nguyên tử (dùng `?6`, `?7`, `?8` là limit; limit 0 → truyền 2147483647):

```sql
INSERT INTO usage_counters
  (user_id, day, day_count, month, month_count, minute, minute_count, updated_at)
VALUES (?1, ?2, 1, ?3, 1, ?4, 1, ?5)
ON CONFLICT(user_id) DO UPDATE SET
  day = excluded.day,
  day_count = CASE WHEN usage_counters.day = excluded.day
                   THEN usage_counters.day_count + 1 ELSE 1 END,
  month = excluded.month,
  month_count = CASE WHEN usage_counters.month = excluded.month
                     THEN usage_counters.month_count + 1 ELSE 1 END,
  minute = excluded.minute,
  minute_count = CASE WHEN usage_counters.minute = excluded.minute
                      THEN usage_counters.minute_count + 1 ELSE 1 END,
  updated_at = excluded.updated_at
WHERE
  (CASE WHEN usage_counters.day = excluded.day
        THEN usage_counters.day_count ELSE 0 END) < ?6
  AND (CASE WHEN usage_counters.month = excluded.month
        THEN usage_counters.month_count ELSE 0 END) < ?7
  AND (CASE WHEN usage_counters.minute = excluded.minute
        THEN usage_counters.minute_count ELSE 0 END) < ?8;
```

- `meta.changes === 1` → được phép; `0` → bị chặn.
- **Đã verify trên workerd local**: 3 lần gọi với limit 2 trả `changes=1,1,0`; row dừng ở 2.
- Khi bị chặn: `SELECT` lại row để biết lý do (ngày/tháng/phút) và trả code phù hợp.
- Không dùng `SELECT` trước rồi `UPDATE` (TOCTOU).
- Limit `0` = không giới hạn → truyền `2147483647` vào câu SQL.
- Quota là **per user**, dùng chung cho mọi API key của user.

### 4.8. usage_daily (lịch sử cho dashboard)

```sql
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
```

- Ghi outcome bằng `ctx.waitUntil()` để không làm chậm response:
  `INSERT ... ON CONFLICT(user_id, day) DO UPDATE SET requests=requests+1, solved=solved+? ...`
- `usage_counters` là nguồn sự thật cho quota; `usage_daily` cho thống kê.

### 4.9. audit_logs

```sql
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
```

### 4.10. settings

```sql
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

Các key:

- `site_name`, `support_contact`, `announcement`
- `bank_id`, `bank_account_no`, `bank_account_name`, `bank_template`
- `registration_enabled`, `trial_enabled`, `orders_enabled`
- `order_ttl_minutes`
- `sepay_auth_mode` (`hmac` | `api_key`), `sepay_account_no`
- `user_info_default_days` (mặc định 0 khi SaaS; 30 khi dev)

Secret **không** lưu D1: `SEPAY_WEBHOOK_SECRET`, `SEPAY_API_KEY`,
`BOOTSTRAP_TOKEN`, `AES_KEY` (có thể var).

### 4.11. webhook_events

```sql
CREATE TABLE webhook_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  provider    TEXT NOT NULL,
  event_id    TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  detail      TEXT,
  UNIQUE(provider, event_id)
);
```

- Chống trùng theo `payload.id` của SePay.
- **Cách chốt**: đưa `INSERT INTO webhook_events` vào **cùng `DB.batch()`** với các câu
  activation. Nếu activation fail, cả batch rollback → lần retry sau vẫn xử lý được.
  Nếu event đã tồn tại, batch fail UNIQUE → kiểm tra order đã paid thì trả success.
- Lưu `detail` ngắn: order code, amount, trạng thái xử lý; không lưu full payload.

---

## 5. Mô hình kinh doanh & luồng gói

### 5.1. Gói & giá

- Giá mặc định như bảng seed; admin sửa được toàn bộ.
- `daily_quota/monthly_quota = 0` = không giới hạn (dùng số rất lớn trong SQL).
- `rate_limit_per_min` chặn theo phút, dùng chung row `usage_counters`.
- `max_api_keys` giới hạn số key chưa revoke; `0` = không cho tạo key.
- **Sửa quota/rate/max_keys của plan áp dụng realtime** cho user đang active, vì captcha auth
  đọc plan hiện tại mỗi request. Sửa giá chỉ ảnh hưởng đơn mới; đơn cũ giữ `amount_vnd`.
- Deactivate plan: user đang active vẫn dùng đến hết hạn; không bán mới.

### 5.2. Trial

- `POST /v1/orders {plan_id:"trial"}`:
  - Nếu `trial_enabled = false` hoặc plan trial inactive → 403.
  - Nếu user đã có subscription `is_trial=1` → `TRIAL_USED`.
  - Tạo order amount 0, status `paid`, kích hoạt ngay (không cần chuyển khoản).
  - Unique partial index là chốt chặn cuối cùng.
  - `orders_enabled=false` chỉ chặn đơn trả phí, không chặn trial (trừ khi trial_enabled=false).

### 5.3. Mua gói trả phí

1. User chọn gói → `POST /v1/orders`.
2. Server tạo order `pending`, snapshot bank info, trả payment instructions + QR.
   Nếu bank chưa cấu hình → `PAYMENT_NOT_CONFIGURED` (không tạo đơn).
3. User chuyển khoản với nội dung = `order.code`.
4. SePay webhook → verify → tìm order → kích hoạt.
   Hoặc admin bấm xác nhận tay.
5. Order `paid`; subscription được tạo/nối tiếp.
6. User thấy gói mới, tạo API key (nếu chưa có).

### 5.4. SePay webhook

- URL: `POST /v1/payments/sepay/webhook`.
- Auth:
  - HMAC-SHA256 (khuyến nghị): header `X-SePay-Signature: sha256=<hex>`,
    `X-SePay-Timestamp`; ký trên `timestamp + "." + rawBody`;
    tolerance 1 giờ (SePay retry tới ~33 phút).
  - API key: `Authorization: Apikey <SEPAY_API_KEY>`.
  - `none` chỉ cho phép khi `ENVIRONMENT=development`.
- Payload: `id`, `content`, `code`, `transferType`, `transferAmount`,
  `accountNumber`, `referenceCode`, ...
- Xử lý:
  1. `transferType !== "in"` → 200 success, bỏ qua.
  2. Verify signature/key sai → 401.
  3. `accountNumber` khác `sepay_account_no` (nếu cấu hình) → 200 + audit.
  4. Tìm order code trong `content`/`code` bằng regex `/CAP[A-Z0-9]{8}/i`
     (alphabet thực tế `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`).
  5. Không tìm thấy → 200 + audit `payment_unmatched` (admin xem trong tab Audit,
     filter `action=payment_unmatched`).
  6. Nếu tìm thấy **nhiều code khác nhau** trong cùng nội dung → 200 + audit
     `payment_ambiguous`, không kích hoạt.
  7. `transferAmount < order.amount_vnd` → 200 + audit `payment_underpaid`,
     không kích hoạt; admin xử lý tay. Trả thừa thì vẫn kích hoạt (audit `payment_overpaid`).
  8. Order `cancelled`/`refunded` → 200 + audit `payment_unmatched`, không kích hoạt.
  9. Order `expired` + thanh toán trong grace 72h kể từ `expires_at` → kích hoạt,
     audit `payment_late`. Quá grace → audit, admin xử lý tay.
  10. Order đã `paid` → 200 success (idempotent, audit `payment_duplicate` nếu event khác).
  11. Kích hoạt bằng batch gồm `webhook_events` + order update + subscription + audit.
- Luôn trả `{"success": true}` với 200 cho các trường hợp đã xử lý/không khớp
  để tránh retry vô ích; chỉ trả 5xx khi lỗi DB tạm thời.

### 5.5. Kích hoạt subscription (chống cộng trùng)

```text
1. Đọc order, plan, active subscription hiện tại.
2. Nếu order paid → trả subscription theo order_id (idempotent).
3. Chỉ kích hoạt order status 'pending' hoặc 'expired' (late payment trong grace).
   'cancelled'/'refunded' → từ chối, audit.
4. Tính startsAt/expiresAt:
   - không có active: startsAt = now
   - cùng plan: startsAt = max(now, active.expires_at)
   - khác plan: huỷ active cũ (status=cancelled, expires_at=now), startsAt = now
5. DB.batch([
     UPDATE orders SET status='paid', paid_at=?, payment_ref=?, confirmed_by=?
       WHERE id=? AND status IN ('pending','expired'),
     [UPDATE subscription cũ nếu đổi gói],
     INSERT INTO subscriptions (..., order_id UNIQUE),
     INSERT INTO audit_logs ...,
     [INSERT INTO webhook_events nếu là webhook]
   ])
```

- Nếu batch fail do UNIQUE `order_id`/`is_trial` → kiểm tra lại order và trả
  kết quả đã kích hoạt (coi như thành công).
- Không SELECT-rồi-INSERT tách rời cho quyết định cuối; UNIQUE là chốt chặn.

### 5.6. Admin xác nhận tay

`POST /v1/admin/orders/:id/confirm` → cùng hàm kích hoạt, `confirmed_by=admin_id`,
`payment_ref` tuỳ chọn. Audit log.

### 5.7. Hết hạn

- Cron mỗi 10 phút:
  - `UPDATE orders SET status='expired' WHERE status='pending' AND expires_at <= now`
  - `UPDATE subscriptions SET status='expired' WHERE status='active' AND expires_at <= now`
  - `DELETE FROM sessions WHERE expires_at <= now`
  - `DELETE FROM webhook_events WHERE received_at < now - 90 ngày`
  - `DELETE FROM audit_logs WHERE created_at < now - 180 ngày`
- Captcha auth coi `expires_at <= now` là hết hạn, không phụ thuộc cron.

---

## 6. API contract

### 6.1. Quy ước

- JSON API mới trả object trực tiếp; lỗi:
  `{"error":{"code":"...","message":"..."}}` + HTTP status.
- Captcha endpoint giữ AES: lỗi trả `{status:0,message,code}` đã mã hoá, HTTP 200.
- **Timestamp**: D1 lưu Unix ms; JSON API trả ISO 8601 UTC string
  (`2026-12-11T01:30:00.000Z`). Frontend dùng `Date.parse`/`toLocaleString("vi-VN")`.
- Cookie: `captcha_session`, HttpOnly, SameSite=Lax, Secure khi HTTPS,
  Path=/, Max-Age 30 ngày.
- Mutating request có cookie phải gửi `X-Requested-With: XMLHttpRequest`
  (CSRF guard); web UI tự gửi.
- **CORS mặc định tắt**. Chỉ khi `CORS_ORIGINS` được set mới trả
  `Access-Control-Allow-Origin` đúng origin + `Vary: Origin`; không bao giờ `*`.
- `Cache-Control: no-store` cho API.
- Phân trang: `?page=1&page_size=20` → `{items,total,page,page_size}`.

### 6.2. Public

| Method | Path | Mô tả |
|---|---|---|
| GET | `/healthz` | sống + DB ok |
| GET | `/readyz` | sẵn sàng (DB + model) |
| GET | `/v1/plans` | gói đang bán |
| GET | `/v1/user/info?username=` | tương thích client cũ, D1-based: diamond + plan summary (không trả usage) |
| POST | `/v1/auth/register` | `{username,password,email?}` |
| POST | `/v1/auth/login` | `{username,password}` |
| POST | `/v1/auth/logout` | xoá session |
| POST | `/v1/payments/sepay/webhook` | webhook |

### 6.3. User (cookie)

| Method | Path | Mô tả |
|---|---|---|
| GET | `/v1/me` | user + subscription + quota + key count + `trial_used` |
| POST | `/v1/me/password` | `{current_password,new_password}` |
| GET | `/v1/me/usage?days=30` | lịch sử ngày |
| GET | `/v1/me/api-keys` | danh sách key (prefix) |
| POST | `/v1/me/api-keys` | `{label,bound_username?}` → trả plaintext 1 lần |
| DELETE | `/v1/me/api-keys/:id` | revoke |
| GET | `/v1/orders` | đơn của user |
| POST | `/v1/orders` | `{plan_id,payment_method?}` |
| GET | `/v1/orders/:id` | chi tiết + payment instructions |
| POST | `/v1/orders/:id/cancel` | huỷ đơn pending |

### 6.4. Admin (cookie + role admin)

| Method | Path | Mô tả |
|---|---|---|
| POST | `/v1/admin/bootstrap` | tạo admin đầu tiên, header `X-Bootstrap-Token` |
| GET | `/v1/admin/stats` | doanh thu, user, đơn, usage |
| GET | `/v1/admin/users?q=&status=&page=` | danh sách user |
| GET | `/v1/admin/users/:id` | chi tiết |
| POST | `/v1/admin/users/:id/status` | `{status}` block/unblock |
| POST | `/v1/admin/users/:id/grant` | `{plan_id,days?}` tặng/gia hạn |
| POST | `/v1/admin/users/:id/reset-password` | trả temp password 1 lần |
| POST | `/v1/admin/users/:id/role` | `{role}` promote/demote, chặn demote admin cuối |
| GET | `/v1/admin/orders?status=&q=&page=` | đơn |
| POST | `/v1/admin/orders/:id/confirm` | xác nhận đã thanh toán |
| POST | `/v1/admin/orders/:id/cancel` | huỷ |
| POST | `/v1/admin/orders/:id/refund` | `{cancel_subscription?:true}`; mark refunded + huỷ gói nếu chọn |
| GET/POST | `/v1/admin/plans` | list/create |
| PUT | `/v1/admin/plans/:id` | sửa |
| DELETE | `/v1/admin/plans/:id` | soft-deactivate |
| GET/PUT | `/v1/admin/settings` | bank/site/trial/... |
| GET | `/v1/admin/audit?page=&action=` | audit log; filter `payment_unmatched`/`payment_underpaid` |

### 6.5. Response mẫu

`GET /v1/me`:

```json
{
  "user": {"id":"usr_...","username":"abc","email":"","role":"user","status":"active","created_at":"...","last_login_at":"..."},
  "subscription": {
    "id":"sub_...","plan_id":"plan_basic","starts_at":"...","expires_at":"...","status":"active","days_left":29,
    "plan": {"id":"plan_basic","code":"basic","name":"Cơ bản","price_vnd":50000,"duration_days":30,
             "daily_quota":2000,"monthly_quota":50000,"rate_limit_per_min":60,"max_api_keys":1,
             "features":["2.000 lượt/ngày","Hỗ trợ Zalo"],"active":true}
  },
  "quota": {
    "daily":{"limit":2000,"used":123,"remaining":1877},
    "monthly":{"limit":50000,"used":1234,"remaining":48766},
    "minute":{"limit":60,"used":3,"remaining":57}
  },
  "api_key_count": 1,
  "trial_used": true
}
```

`POST /v1/orders`:

```json
{
  "id":"ord_...","code":"CAP7K2M9Q4X","plan_id":"plan_basic","status":"pending",
  "amount_vnd":50000,"created_at":"...","expires_at":"...",
  "payment": {
    "bank_id":"MB","account_no":"0123456789","account_name":"NGUYEN VAN A",
    "amount_vnd":50000,"memo":"CAP7K2M9Q4X",
    "qr_url":"https://img.vietqr.io/image/MB-0123456789-compact2.png?amount=50000&addInfo=CAP7K2M9Q4X&accountName=NGUYEN%20VAN%20A"
  }
}
```

`POST /v1/me/api-keys`:

```json
{
  "key":"cap_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "api_key":{"id":"key_...","prefix":"cap_xxxx","label":"Main","bound_username":"gameacc","created_at":"..."}
}
```

### 6.5.1. Shape chốt cho các endpoint còn thiếu

`GET /healthz`:

```json
{
  "status":"ok",
  "service":"captcha-saas",
  "version":"1.0.0",
  "environment":"production",
  "auth_required":true,
  "model_loaded":true,
  "aes_key_valid":true,
  "db":"ok",
  "time":"2026-12-11T01:30:00.000Z"
}
```

`GET /readyz`: `{"status":"ready","db":"ok","model":"ctc"}`; lỗi DB/model → 503.

`GET /v1/me` khi chưa có gói:

```json
{
  "user": {"id":"usr_...","username":"abc","email":"","role":"user","status":"active",
           "created_at":"...","last_login_at":"..."},
  "subscription": null,
  "quota": null,
  "api_key_count": 0,
  "trial_used": false
}
```

`GET /v1/me/usage?days=30`:

```json
{
  "days": 30,
  "items": [
    {"day":"2026-12-11","requests":123,"solved":100,"skipped":20,"failed":3}
  ]
}
```

`GET /v1/admin/stats`:

```json
{
  "users": {"total":10,"active":8,"blocked":2,"new_today":1},
  "orders": {"pending":2,"paid_today":3,"revenue_today":150000,"revenue_month":450000},
  "usage": {"requests_today":1234,"solved_today":1100,"skipped_today":100,"failed_today":34},
  "subscriptions": {"active":8,"expiring_7d":2},
  "top_users": [{"user_id":"usr_...","username":"abc","requests_today":500}]
}
```

`GET /v1/admin/users` item:

```json
{
  "id":"usr_...","username":"abc","email":"","role":"user","status":"active",
  "created_at":"...","last_login_at":"...",
  "subscription": {"plan_code":"pro","plan_name":"Pro","expires_at":"...","days_left":12}
}
```

Phân trang chung: `{items,total,page,page_size}`.

### 6.6. Captcha encrypted error codes

| code | Ý nghĩa |
|---|---|
| `AUTH_REQUIRED` | thiếu API key |
| `INVALID_KEY` | key sai/không tồn tại |
| `KEY_REVOKED` | key đã thu hồi |
| `USER_BLOCKED` | tài khoản bị khoá |
| `NO_ACTIVE_PLAN` | chưa mua gói/chưa kích hoạt |
| `PLAN_EXPIRED` | gói hết hạn |
| `ACCOUNT_MISMATCH` | key gắn với nhân vật khác |
| `DAILY_LIMIT` | hết lượt ngày |
| `MONTHLY_LIMIT` | hết lượt tháng |
| `RATE_LIMITED` | quá nhanh theo phút |
| `SERVICE_UNAVAILABLE` | lỗi DB/tạm thời |
| `PAYMENT_NOT_CONFIGURED` | admin chưa cấu hình bank (dùng cho API order) |

Message tiếng Việt thân thiện, ví dụ:
“Gói đã hết hạn, vui lòng gia hạn tại trang quản lý.”
“Key này được gắn với nhân vật khác.”
“Đã hết lượt hôm nay (2.000/2.000).”

---

## 7. Luồng captcha (quan trọng nhất)

Trong `handleCaptcha` hiện tại, chèn sau khi decrypt + parse JSON, trước khi OCR:

```text
1. Nếu REQUIRE_AUTH=false → bỏ qua auth (dev/local), chạy như cũ.
2. Lấy key:
   - req.apiKey || req.key || req.licenseKey
   - header X-Api-Key
   - Authorization: Bearer <key>
3. Hash key, SELECT api_keys JOIN users.
4. Kiểm tra:
   - key tồn tại, chưa revoke
   - user.status = active
   - subscription active + plan (expires_at > now)
   - bound_username khớp req.userName (lowercase hai phía, nếu có)
5. Gọi usage.consume(user, plan, now) — 1 câu UPSERT.
   - 0 changes → SELECT counters → trả DAILY_LIMIT/MONTHLY_LIMIT/RATE_LIMITED.
6. **Sau auth + quota mới áp dụng `REPLY_MODE` skip/collect**; nếu không sẽ bypass.
7. OCR như cũ.
8. ctx.waitUntil(usage.recordOutcome(...)) + touch last_used_at
   (SQL throttle: chỉ update nếu NULL hoặc cũ hơn 5 phút).
9. Trả AES {status:1,captcha} hoặc {status:0,message,code}.
```

- Nếu auth fail, **không** gọi OCR, **không** trừ quota (trừ trường hợp key hợp lệ
  nhưng hết quota — đã bị chặn bởi UPSERT, không tăng).
- `userName` trong request có thể rỗng ở một số client; nếu key có
  `bound_username` mà request thiếu userName → `ACCOUNT_MISMATCH`.
- Giữ nguyên hành vi `REPLY_MODE` (`guess|skip|collect|disable`).
- Body limit 4 MB tính theo **bytes** (`new TextEncoder().encode(body).length`
  hoặc `arrayBuffer.byteLength`).
- Mọi nhánh lỗi captcha phải có `code` (bảng 6.6), kể cả lỗi cũ.
- Không thay đổi protocol AES, không thay đổi model.

---

## 8. Bảo mật

### 8.1. Mật khẩu & session

- PBKDF2-HMAC-SHA256 210k vòng; salt random 16 byte; so sánh constant-time.
  **Đã test workerd: ~21 ms CPU**, chấp nhận được với Workers Paid.
- Session token random 32 byte; DB lưu hash; cookie HttpOnly/Secure/SameSite=Lax.
- Login/register rate limit theo IP (in-memory per isolate + khuyến nghị WAF rule).
- Đăng nhập sai chung message “Sai tên đăng nhập hoặc mật khẩu”; nếu username không
  tồn tại vẫn verify với dummy hash để giảm timing leak.
- Đổi mật khẩu: verify current; xoá các session khác (giữ session hiện tại).
- **Block user** và **admin reset password** phải `DELETE FROM sessions WHERE user_id=?`.
- Chặn block/demote **admin cuối** (đếm admin active còn lại).

### 8.2. API key

- 24 byte random (192-bit), prefix `cap_`, chỉ hiện 1 lần.
- DB lưu SHA-256, không log plaintext.
- Bound username khuyến khích bật.
- Revoke ngay lập tức; auth kiểm tra `revoked_at IS NULL`.

### 8.3. CSRF / CORS

- Cookie auth + SameSite=Lax + header `X-Requested-With` cho mutation.
- Kiểm tra `Origin` nếu có, phải khớp `PUBLIC_BASE_URL`.
- **Bỏ `Access-Control-Allow-Origin: *` hiện tại**. Mặc định không CORS; nếu cần,
  cấu hình `CORS_ORIGINS` (origin cụ thể) + `Vary: Origin`.
- Webhook miễn CSRF, dùng HMAC/API key.

### 8.4. Webhook

- HMAC constant-time trên **raw bytes**; timestamp tolerance 1 giờ; idempotency
  `webhook_events`. SePay official headers: `X-SePay-Signature: sha256=<hex>`,
  `X-SePay-Timestamp` (Unix seconds), ký `timestamp + "." + rawBody`.
- Hỗ trợ API key mode `Authorization: Apikey <key>`.
- `SEPAY_AUTH_MODE=none` bị **reject ở production** (chỉ dev).
- Không log full payload nhạy cảm; log id/số tiền/order code.
- Amount/account check trước khi kích hoạt; underpaid không tự kích hoạt.

### 8.5. Headers & input

- CSP: `default-src 'self'; img-src 'self' data: https://img.vietqr.io; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `X-Frame-Options: DENY`, `Permissions-Policy`, HSTS khi HTTPS.
- Body limit: JSON 64 KB; AES 4 MB; `request.text()` + length check.
- Validate username/password/email/plan id; không nhận field lạ có hại.
- SQL luôn bind tham số.
- Không trả stack trace ra client.

### 8.6. Chống lạm dụng

- Trial 1 lần/user; có thể tắt trial.
- Quota ngày/tháng/phút.
- Bound username.
- Khuyến nghị bật Cloudflare WAF rate limit cho `/v1/auth/*` và `/v1/orders`.
- Có thể chặn đăng ký bằng setting `registration_enabled`.

---

## 9. UI (React + shadcn/ui)

Source: `cf-woker-server/web/`; build output: `cf-woker-server/web/dist/`
(Workers Assets trỏ vào `web/dist`).

```
web/
├── index.html / app.html / admin.html   # 3 entry Vite
├── src/entries/                          # bootstrap React
├── src/pages/{landing,app,admin}.tsx     # 3 trang
├── src/components/                       # brand, decode console, plan rail, ...
├── src/components/ui/                    # shadcn components
├── src/lib/{api,types,format}.ts
├── src/index.css                         # Tailwind v4 + token Signal Room
└── public/fonts/                         # Be Vietnam Pro + IBM Plex Mono self-host
```

Design system: `docs/DESIGN.md` (Signal Room). Không dùng CDN; font self-host.

### 9.1. Landing `/`

- Hero: “Giải captcha Avatar tự động — ổn định, nhanh, không gửi đáp án sai.”
- Số liệu: 98–100% text, ~100 ms/ảnh, gating an toàn.
- Tính năng: API key, hạn mức, gia hạn, thống kê.
- Bảng giá render từ `/v1/plans`.
- 3 bước: Đăng ký → Mua gói → Dán API key.
- FAQ + footer + link Terms/Privacy (nội dung ngắn trong modal hoặc section).
- CTA “Dùng thử miễn phí”.

### 9.2. App `/app`

- Nếu chưa login: form đăng nhập/đăng ký.
- Sau login:
  - Tổng quan: gói, hạn, progress bar ngày/tháng, key count.
  - Mua/gia hạn: card các gói, nút mua, modal QR + bank + memo + countdown,
    polling trạng thái đơn mỗi 5 giây.
  - API key: list prefix, bound username, last used; tạo key (hiện plaintext 1 lần,
    copy button); revoke.
  - Đơn hàng: bảng trạng thái.
  - Hướng dẫn: dán `apiKey` vào client; ví dụ JSON; endpoint.
  - Tài khoản: đổi mật khẩu, đăng xuất.
- Responsive mobile.

### 9.3. Admin `/admin`

- Login cùng `/v1/auth/login`; nếu role != admin → báo không có quyền.
- Stats cards: user, active sub, doanh thu hôm nay/tháng, request hôm nay, đơn chờ.
- Tabs: Users / Orders / Plans / Settings / Audit.
- Users: search, trạng thái, gói, hạn; actions block, grant, reset password, role.
- Orders: filter status; confirm/cancel/refund; xem chi tiết.
- Plans: bảng sửa giá/hạn mức/active; form tạo.
- Settings: bank, SePay mode/account, site name, support, registration/trial toggle.
- Audit: bảng phân trang.
- Không render HTML từ dữ liệu user; dùng `textContent`.

### 9.4. CSP & asset serving

- `wrangler.toml`:

```toml
[assets]
directory = "./web/dist"
binding = "ASSETS"
run_worker_first = true
```

- Worker route:
  - `/` → `ASSETS.fetch("/")` (index.html)
  - `/app` → `/app` (app.html)
  - `/admin` → `/admin` (admin.html)
  - `/assets/*`, `/fonts/*` → `ASSETS.fetch(request)`
  - Thêm security headers vào response.
- `Cache-Control`: HTML `no-cache`; assets/fonts `public,max-age=300`.
- CSP: `script-src 'self'`; `style-src 'self' 'unsafe-inline'` (Radix/shadcn
  positioning dùng inline style); `font-src 'self'`; không CDN.

### 9.5. Bàn giao client J2ME (blocker kinh doanh)

Không có client gửi `apiKey` thì production không bán được. Docs `CF_CLIENT_APIKEY.md`
phải hướng dẫn:

- Tìm chỗ client build JSON request captcha (thường `u3.java` / class gọi `deCaptcha`).
- Thêm `json.put("apiKey", "cap_...")` trước khi mã hoá AES.
- Hoặc gửi header `X-Api-Key` nếu HTTP layer của client cho phép.
- Key phải gắn `bound_username` = tên nhân vật game.
- Cảnh báo: client dùng HTTP thì API key có thể bị sniff; ưu tiên HTTPS nếu máy/emulator hỗ trợ.
- Cung cấp bản build jar/config mẫu để khách chỉ cần dán key.

---

## 10. Cấu hình, deploy, vận hành

### 10.1. wrangler.toml

Thêm:

```toml
[[d1_databases]]
binding = "DB"
database_name = "captcha-saas"
database_id = "00000000-0000-0000-0000-000000000000" # thay sau khi tạo

[assets]
directory = "./public"
binding = "ASSETS"
run_worker_first = true

[triggers]
crons = ["*/10 * * * *"]

[vars]
ENVIRONMENT = "production"
REQUIRE_AUTH = "true"
MIN_CONFIDENCE = "0.6"
REPLY_MODE = "guess"
PUBLIC_BASE_URL = "https://captcha.kietvh.io.vn"
USER_INFO_DEFAULT_DAYS = "0"
ORDER_TTL_MINUTES = "1440"
SESSION_TTL_DAYS = "30"
```

- Secrets (không ghi vào toml):
  `wrangler secret put AES_KEY`
  `wrangler secret put BOOTSTRAP_TOKEN`
  `wrangler secret put SEPAY_WEBHOOK_SECRET`
  `wrangler secret put SEPAY_API_KEY` (nếu dùng API key mode)
- `.dev.vars.example` cho local:
  `REQUIRE_AUTH=false`, `BOOTSTRAP_TOKEN=dev-bootstrap`, `SEPAY_WEBHOOK_SECRET=whsec_dev`,
  `ENVIRONMENT=development`, `USER_INFO_DEFAULT_DAYS=30`.

### 10.2. Env vars

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `ENVIRONMENT` | `production` | `development` cho phép bootstrap nhiều admin, webhook none |
| `REQUIRE_AUTH` | `true` | bắt buộc API key cho captcha |
| `AES_KEY` | key client | key AES 32 byte |
| `MIN_CONFIDENCE` | `0.6` | ngưỡng gating |
| `REPLY_MODE` | `guess` | như cũ |
| `PUBLIC_BASE_URL` | `http://localhost:8787` | dùng cho QR/CSRF/links |
| `USER_INFO_DEFAULT_DAYS` | `0` | số ngày mặc định cho user chưa có gói (dev=30) |
| `ORDER_TTL_MINUTES` | `1440` | hạn thanh toán |
| `SESSION_TTL_DAYS` | `30` | hạn session |
| `SEPAY_AUTH_MODE` | `hmac` | `hmac`/`api_key`/`none` |
| `SEPAY_ACCOUNT_NO` | rỗng | kiểm tra tài khoản nhận |
| `BANK_ID` | `MB` | mã BIN/ngân hàng cho VietQR |
| `BANK_ACCOUNT_NO` | rỗng | số tài khoản |
| `BANK_ACCOUNT_NAME` | rỗng | tên chủ tài khoản |
| `BANK_TEMPLATE` | `compact2` | template VietQR |
| `TRIAL_ENABLED` | `true` | bật trial |
| `REGISTRATION_ENABLED` | `true` | bật đăng ký |
| `CORS_ORIGINS` | rỗng | danh sách origin cho phép, phân tách bằng dấu phẩy; rỗng = không CORS |

### 10.3. Migrations & bootstrap

```bash
cd cf-woker-server
npm install
npx wrangler d1 create captcha-saas
# copy database_id vào wrangler.toml
npm run db:migrate:local     # local
npm run dev                  # http://localhost:8787
# tạo admin:
curl -X POST http://localhost:8787/v1/admin/bootstrap \
  -H 'content-type: application/json' \
  -H 'X-Bootstrap-Token: dev-bootstrap' \
  -d '{"username":"admin","password":"matkhau-manh"}'
```

Production:

```bash
npm run db:migrate:remote
npm run deploy
# bootstrap admin với token secret, sau đó xoá BOOTSTRAP_TOKEN
```

### 10.4. SePay

1. Tạo webhook trỏ `https://<domain>/v1/payments/sepay/webhook`.
2. Chọn “Tiền vào”, tài khoản ngân hàng.
3. Bảo mật HMAC-SHA256; lưu secret vào `SEPAY_WEBHOOK_SECRET`.
4. Lọc tiền tố mã thanh toán `CAP` (khuyến nghị).
5. Test bằng “Gửi thử” + chuyển khoản 10.000đ.
6. Kiểm tra admin thấy đơn paid.

### 10.5. Backup & chi phí

- Backup: `wrangler d1 export captcha-saas --remote --output backup-YYYYMMDD.sql`
  (định kỳ; lưu ngoài repo).
- Chi phí tối thiểu: Workers Paid ~$5/tháng + D1 theo usage.
- Theo dõi: Workers Logs, D1 metrics, health check bên ngoài.

### 10.6. WAF, client & lưu ý production

- **WAF skip rule** cho `POST /` (captcha) và `POST /v1/payments/sepay/webhook`:
  Bot Fight Mode / Browser Integrity Check có thể chặn J2ME (không User-Agent) và SePay.
  Tạo rule “Skip → All security features” cho 2 path này; bảo vệ bằng API key/quota/HMAC.
- **Client J2ME**: phát hành bản có `apiKey` trong payload; nếu không, không bán được.
- **HTTP vs HTTPS**: nếu client buộc HTTP, API key có thể bị sniff. Bound username + quota
  + rotate key giảm thiểu; khuyến nghị HTTPS nếu thiết bị hỗ trợ.
- **D1 read consistency**: sau khi ghi (mua gói/admin sửa), dashboard có thể chậm vài giây
  nếu D1 dùng read replica. Chấp nhận MVP; nếu cần, dùng `withSession("first-primary")`
  cho các đọc quan trọng (`/v1/me` ngay sau khi kích hoạt, admin vừa sửa plan).
- **SePay HMAC**: test thực tế ở dev bằng “Gửi thử” trước khi bật production; nếu header
  thực tế khác docs, fallback `SEPAY_AUTH_MODE=api_key` vẫn an toàn.
- **Secrets**: đặt bằng `wrangler secret put`; sau bootstrap xoá `BOOTSTRAP_TOKEN`.
- **Kiểm tra trước khi mở bán**: healthz, auth_required=true, bank info, SePay test,
  một đơn thật 10k, một key thật, một captcha thật.

---

## 11. Testing & acceptance

### 11.1. Unit test (Node/tsx)

- `lib/crypto`: hash/verify password, SHA-256, HMAC verify, constant-time compare.
- `lib/time`: day/month/minute theo Asia/Ho_Chi_Minh; format tiền/ngày.
- `lib/ids`: order code đúng alphabet/độ dài; API key format.
- `billing/memo`: trích order code từ nội dung chuyển khoản.
- `billing/sepay`: verify chữ ký đúng/sai, timestamp cũ, payload thiếu.
- `lib/validate`: username/password/email.
- Giữ nguyên `test-actions.ts` (AES, MD5, game payload).

### 11.2. E2E local (`test-saas-e2e.ts`)

Chạy với `wrangler dev` + D1 local:

1. `GET /healthz` OK.
2. Bootstrap admin (unique username mỗi lần) → login admin.
3. `GET /v1/plans` có 4 gói.
4. Register user → login → `GET /v1/me`.
5. Mua trial → `GET /v1/me` có subscription, hạn ~3 ngày.
6. Tạo API key bound `nhanvat1`.
7. Gửi captcha AES kèm `apiKey` + `userName=nhanvat1`:
   - fixture tin cậy → `status=1`, đáp án đúng.
8. Gửi thiếu key → `AUTH_REQUIRED`.
9. Gửi key sai → `INVALID_KEY`.
10. Gửi sai userName → `ACCOUNT_MISMATCH`.
11. Admin sửa trial daily_quota = 1 → request thứ 2 → `DAILY_LIMIT`.
12. Tạo order basic (pending), admin confirm → `GET /v1/me` plan basic.
13. Tạo order pro, gửi SePay webhook HMAC đúng → order paid, plan pro.
14. Gửi lại cùng webhook → không cộng thêm ngày.
15. Block user → captcha trả `USER_BLOCKED`; session cũ bị đá ra (401).
16. Admin stats trả số liệu.
17. Quota: gọi vượt limit 1 → lần 2 trả `DAILY_LIMIT`/`MONTHLY_LIMIT`/`RATE_LIMITED`;
    kiểm tra row `usage_counters` dừng đúng limit.
18. SePay webhook lặp cùng `id` → không cộng ngày lần 2.
19. Order hết hạn nhưng thanh toán trong grace → vẫn kích hoạt (`payment_late`).
20. Nội dung chuyển khoản có 2 mã CAP khác nhau → không kích hoạt (`payment_ambiguous`).
21. Admin refund có `cancel_subscription=true` → gói bị huỷ.
22. Bootstrap lần 2 khi đã có admin (production mode) → 403; dev mode cho phép.

### 11.3. Lệnh kiểm tra

```bash
cd cf-woker-server
npm run typecheck
npm test
npx wrangler deploy --dry-run
npm run db:migrate:local
npm run dev          # terminal 1
npm run test:saas    # terminal 2
npm run bench        # không hồi quy model
```

### 11.4. Manual checklist

- Landing hiển thị giá từ API.
- Đăng ký/đăng nhập/đăng xuất.
- Mua trial → key → hướng dẫn dán vào client.
- Mua gói → QR đúng số tiền/nội dung → polling paid.
- Admin confirm tay.
- Admin đổi giá → landing cập nhật.
- Mobile 390px không vỡ layout.
- Không có lỗi console/CSP.

---

## 12. Phân công sub-agent & review chéo

### 12.1. Worktree

- `wt-core`: Agent A + B làm backend (B làm tiếp sau A).
- `wt-web`: Agent C làm UI + docs song song.
- Plan này được copy vào cả 2 worktree.
- **Không commit**. Cuối cùng copy file từ worktree về workspace chính.

### 12.2. Agent A — Backend core (model free `opencode-go`)

Phụ trách:

- `migrations/0001_init.sql`, `0002_seed.sql`
- `src/config.ts`, `src/types.ts`
- `src/lib/{crypto,time,ids,http,validate,log}.ts`
- `src/infrastructure/d1/{db,users,sessions,api-keys,plans,subscriptions,usage,settings,audit}.ts`
- `src/application/{auth-service,api-key-service,quota-service,license-service,settings-service}.ts`
- `src/http/{router,middleware,pages}.ts`
- `src/http/routes/{health,auth,me,api-keys,plans,user-info,captcha,game}.ts`
- Sửa `src/index.ts` để wire core + giữ game actions.
- `wrangler.toml`, `package.json` scripts, `.dev.vars.example`.
- Unit test core.
- Có thể để stub `/v1/orders`, `/v1/admin/*` trả 501 cho B.

Lưu ý bắt buộc cho A:

- Bỏ `CORS_HEADERS` kiểu `*`; implement `CORS_ORIGINS` allowlist.
- Auth + quota chạy **trước** `REPLY_MODE` skip/collect.
- Bootstrap admin: production chỉ khi chưa có admin; dev cho phép nhiều.
- `usage.consume` trả `meta.changes`; thêm test chứng minh 0 khi vượt limit.
- Body limit theo bytes; mọi lỗi captcha có `code`.
- `last_used_at` update có điều kiện throttle 5 phút.
- Block user/reset password xoá session (phần admin B làm, nhưng auth middleware phải
  kiểm tra `users.status='active'` mỗi request).

Không được sửa: `src/model.ts`, `src/md5.ts`, `src/protocol.ts` (trừ khi cần export),
`src/game.ts` (giữ hành vi), `web/` (của C), `docs/` (của C).

### 12.3. Agent B — Billing + admin (model free `opencode-go`)

Làm sau khi A xong, trong cùng `wt-core`. Phụ trách:

- `src/application/{order-service,activation-service,sepay-service,plan-service,admin-service,stats-service}.ts`
- `src/infrastructure/d1/{orders,webhook-events}.ts` + bổ sung method cần thiết
- `src/http/routes/{orders,payments,admin}.ts`
- Wire routes vào `src/index.ts` (thay stub của A).
- Test: activation idempotency, SePay HMAC, memo extraction, order lifecycle.
- Không sửa core auth/quota trừ khi review phát hiện bug (báo A hoặc sửa nhỏ có ghi chú).

Lưu ý bắt buộc cho B:

- Refund mặc định huỷ subscription gắn order (`cancel_subscription=true`).
- Thanh toán muộn trong grace 72h của order `expired` → vẫn kích hoạt, audit `payment_late`.
- Memo có nhiều code CAP khác nhau → `payment_ambiguous`, không kích hoạt.
- Webhook: insert `webhook_events` cùng batch activation; duplicate event → success.
- Admin audit filter `action=payment_unmatched` để xử lý tiền chưa khớp.
- Block/reset password xoá session; chặn block/demote admin cuối.

### 12.4. Agent C — UI + docs (model free `opencode-go`)

Làm song song trong `wt-web`. Phụ trách:

- `cf-woker-server/web/src/pages/{landing,app,admin}.tsx`
- `cf-woker-server/web/src/components/**`, `web/src/index.css`
- `cf-woker-server/.dev.vars.example` (phối hợp A; nếu A đã tạo thì bổ sung)
- `docs/CF_SAAS_DEPLOY.md`, `docs/CF_SAAS_API.md`, `docs/CF_CLIENT_APIKEY.md`,
  `docs/CF_SELLING.md`
- Cập nhật `cf-woker-server/README.md` mục SaaS.
- Không sửa `src/`.

### 12.5. Review chéo

| Người review | Nội dung |
|---|---|
| A review B | SQL activation/idempotency, webhook security, admin permission, edge cases |
| B review A | Auth/session/API key/quota, D1 atomic SQL, CSRF, error codes |
| C review A+B | API contract vs UI fetch, response shape, error handling, UX |
| A+B review C | XSS (textContent), CSP, fetch paths, API mismatch, responsive |

Quy trình:

1. Reviewer ghi findings vào `docs/CF_REVIEW_A.md` / `B.md` / `C.md`
   (trong worktree tương ứng) theo mức `blocker/major/minor`.
2. Owner sửa trong worktree của mình.
3. Reviewer xác nhận lại (không cần file mới, ghi “resolved”).
4. Không commit.

### 12.6. Tích hợp

1. Copy toàn bộ `cf-woker-server/` từ `wt-core` sang workspace chính
   (trừ `.wrangler`, `node_modules`, `.dev.vars`).
2. Copy `web/`, `docs/CF_*`, README từ `wt-web` sang.
3. Chạy typecheck/test/e2e/dry-run trong workspace chính.
4. Nếu lỗi: nhờ đúng owner sửa trong worktree rồi copy lại.
5. Kiểm tra `git status` — không có commit.

---

## 13. Rủi ro & giảm thiểu

| Rủi ro | Giảm thiểu |
|---|---|
| D1 writes/request quá tải | 1 UPSERT/request; outcome qua `waitUntil`; theo dõi D1 metrics; scale bằng DO sau |
| Race kích hoạt 2 đơn cùng lúc | UNIQUE `order_id`; chấp nhận hiếm; admin tránh confirm trùng |
| SePay webhook giả | HMAC + timestamp + amount/account + idempotency |
| User chia sẻ key | Bound username; revoke; quota |
| Trial abuse | 1 trial/user; tắt trial; WAF rate limit |
| PBKDF2 CPU | 210k vòng, chỉ login/register; Workers Paid |
| Model CPU | Workers Paid; giữ gating; bench trước deploy |
| Mất D1 | Export định kỳ; lưu ngoài repo |
| Admin quên bật auth | `REQUIRE_AUTH=true` mặc định production; healthz hiển thị auth_required |
| Lộ secret | `wrangler secret`, không log, không commit `.dev.vars` |
| D1 local khác production | Dùng migration + e2e local trước khi deploy; dry-run |
| CORS `*` cũ gây CSRF/leak | Bỏ `*`, allowlist origin cụ thể, `Vary: Origin` |
| Client J2ME chưa gửi key | Phát hành client mới + docs; test trước khi mở bán |
| Cloudflare WAF chặn J2ME/SePay | Skip rule cho 2 path captcha/webhook |
| PBKDF2 quá CPU | Đã test 210k ~21ms workerd; nếu production cap thì hạ 100k |
| D1 read replica trễ | Chấp nhận vài giây; dùng first-primary cho đọc quan trọng nếu cần |
| Refund vẫn còn quyền | Refund mặc định huỷ subscription gắn order |
| Thanh toán muộn mất tiền | Grace 72h + audit `payment_late` |

---

## 14. Thứ tự thực hiện

1. **Review plan** (2 sub-agent free) → chốt.
2. **Agent A**: scaffold + D1 + auth + key + quota + captcha auth + tests.
3. **Agent B**: orders + payment + activation + admin + tests (sau A).
4. **Agent C**: UI + docs (song song từ đầu).
5. **Cross-review** A↔B, C↔A/B; sửa blocker/major.
6. **Tích hợp** vào workspace chính; chạy full test + e2e.
7. **Dry-run deploy**; sửa config nếu cần.
8. **Bàn giao**: docs deploy, checklist bán hàng, hướng dẫn client.

---

## 15. Ghi chú cho sub-agent

- Đọc kỹ plan này trước khi code.
- Không commit/git add/push.
- Không sửa file ngoài phạm vi được giao nếu không cần; nếu cần, ghi rõ.
- Ưu tiên code rõ ràng, ít abstraction thừa, dễ đọc.
- Mọi SQL dùng prepared statement.
- Mọi response lỗi dùng đúng format trong plan.
- Chạy `npm run typecheck` sau mỗi cụm thay đổi.
- Với D1: dùng `batch()` cho multi-write; dùng `WHERE` guard cho atomic update.
- Với UI: không dùng `innerHTML` cho dữ liệu từ server; dùng `textContent`.
- Nếu gặp giới hạn Cloudflare, ghi lại và đề xuất phương án, không tự ý đổi kiến trúc lớn.

---

## 16. Trạng thái triển khai (đã hoàn tất trong workspace)

Đã code + test local:

- D1 migrations + seed 4 gói, settings.
- Auth/session/API key/quota (atomic UPSERT), captcha auth + bound username.
- Orders/trial/VietQR/SePay HMAC + idempotency/grace/refund/cancel guard;
  chặn trial khi đang có gói trả phí; admin force-confirm/revoke keys.
- Admin users/orders/plans/settings/stats/audit.
- Frontend **React + Vite + Tailwind v4 + shadcn/ui**, font Be Vietnam Pro,
  landing `/`, app `/app`, admin `/admin`; Lighthouse landing 100/100/100.
- Docs deploy/API/client/selling + README; `docs/DESIGN.md` (Signal Room).
- BA/SA/Senior code review chéo; các blocker/major đã sửa (AES fail-fast,
  asset source, orphan audit/webhook, last-admin CAS, trial paid-plan...).
- `npm run typecheck`, `npm test` (23 test), `npm run test:saas` (47 check E2E),
  `npm run web:build`, `wrangler deploy --dry-run` đều pass.

Còn lại khi deploy thật (không phải code):

1. Tạo D1, thay `database_id` trong `wrangler.toml`.
2. Đặt secrets `AES_KEY`, `BOOTSTRAP_TOKEN`, `SEPAY_WEBHOOK_SECRET` (và `SEPAY_API_KEY`
   nếu dùng API key mode).
3. Bootstrap admin, xoá `BOOTSTRAP_TOKEN`.
4. Cấu hình bank + giá/gói trong admin.
5. Tạo SePay webhook + WAF skip rule cho `POST /` và webhook.
6. Phát hành client J2ME gửi `apiKey` trong payload AES.
7. Chạy checklist trước mở bán trong `CF_SAAS_DEPLOY.md`.
