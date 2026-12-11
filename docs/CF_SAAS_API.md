# API Captcha SaaS (Cloudflare Worker)

Tài liệu tham chiếu API cho frontend web, admin và client. Base URL production:
`https://captcha.kietvh.io.vn`. Local dev: `http://localhost:8787`.

> Nguồn sự thật: `docs/CF_SAAS_PLAN.md` mục 6. Tài liệu này phản ánh plan đã chốt;
> nếu code khác, sửa code theo tài liệu và cập nhật lại docs.

---

## 1. Quy ước chung

- **Content-Type**: `application/json; charset=utf-8` cho JSON API.
- **Timestamp**: D1 lưu Unix ms; JSON API trả **ISO 8601 UTC string**
  (`2026-12-11T01:30:00.000Z`). Frontend parse bằng `Date.parse`.
- **Tiền**: VND, số nguyên (integer). Không có số lẻ.
- **Phân trang**: query `?page=1&page_size=20` → response `{items,total,page,page_size}`.
- **Lỗi JSON API**:
  ```json
  {"error":{"code":"...","message":"..."}}
  ```
  kèm HTTP status phù hợp.
- **Captcha endpoint** giữ giao thức AES: lỗi trả `{status:0,message,code}` **đã mã hoá**,
  HTTP 200.
- **Cookie**: `captcha_session`, HttpOnly, SameSite=Lax, Secure khi HTTPS, Path=/,
  Max-Age 30 ngày (SESSION_TTL_DAYS).
- **CSRF**: mutating request có cookie phải gửi header
  `X-Requested-With: XMLHttpRequest`. Web UI tự gửi. Webhook miễn CSRF.
- **CORS**: mặc định tắt. Chỉ khi `CORS_ORIGINS` set mới trả
  `Access-Control-Allow-Origin` đúng origin + `Vary: Origin`; không bao giờ `*`.
- **Cache**: `Cache-Control: no-store` cho API.
- **Origin check**: nếu có header `Origin`, phải khớp `PUBLIC_BASE_URL`.

### 1.1. Auth cookie / API key

- **Cookie session** (`captcha_session`): dùng cho web `/app`, `/admin` và các `/v1/me`,
  `/v1/orders`, `/v1/admin/*`.
- **API key** (`cap_...`): dùng cho captcha (`POST /`), không dùng cho JSON API quản trị.
  Key nằm **trong payload AES** của captcha (field `apiKey`/`key`/`licenseKey`), fallback
  header `X-Api-Key`, `Authorization: Bearer <key>`. Xem mục 5.
- Quota tính **theo user** (tổng mọi API key), không theo từng key.

### 1.2. CSRF header

```http
X-Requested-With: XMLHttpRequest
```

Bắt buộc cho POST/PUT/DELETE có cookie. Thiếu → 403.

---

## 2. Public endpoints

| Method | Path | Mô tả |
|---|---|---|
| GET | `/healthz` | Sống + DB ok |
| GET | `/readyz` | Sẵn sàng (DB; model CTC tĩnh) |
| GET | `/v1/plans` | Gói đang bán (active) |
| GET | `/v1/user/info?username=` | Tương thích client cũ, D1-based: diamond + plan summary (không usage) |
| POST | `/v1/auth/register` | Đăng ký |
| POST | `/v1/auth/login` | Đăng nhập |
| POST | `/v1/auth/logout` | Đăng xuất |
| POST | `/v1/payments/sepay/webhook` | Webhook SePay |

### 2.1. `GET /healthz`

Response 200:

```json
{
  "status":"ok",
  "service":"captcha-saas",
  "version":"1.0.0",
  "runtime":"cloudflare-worker",
  "environment":"production",
  "auth_required":true,
  "model":"ctc",
  "model_loaded":true,
  "aes_key_valid":true,
  "min_confidence":0.6,
  "reply_mode":"guess",
  "db":"ok",
  "time":"2026-12-11T01:30:00.000Z"
}
```

`GET /readyz` → `{"status":"ready","db":"ok","model":"ctc"}`; lỗi DB → 503. Model CTC
được load tĩnh cùng Worker nên không query lại.

### 2.2. `GET /v1/plans`

Response 200:

```json
[
  {"id":"plan_trial","code":"trial","name":"Dùng thử","price_vnd":0,"duration_days":3,
   "daily_quota":300,"monthly_quota":900,"rate_limit_per_min":30,"max_api_keys":1,
   "features":["300 lượt/ngày"],"active":true,"sort_order":0}
]
```

Chỉ trả gói `active=1`. Plan seed mặc định: trial/basic/pro/vip (xem `CF_SELLING.md`).

### 2.3. Auth

**Register** `POST /v1/auth/register`

Request:
```json
{"username":"abc","password":"matkhau-manh","email":"a@b.com"}
```
- `username`: 3–32 ký tự `[a-zA-Z0-9_.-]`, không space, case-insensitive unique.
- `email`: optional; rỗng → lưu NULL.
- Rate limit theo IP (in-memory + WAF).

Response 201:
```json
{"user":{"id":"usr_...","username":"abc","email":"a@b.com","role":"user","status":"active"}}
```

**Login** `POST /v1/auth/login`

Request:
```json
{"username":"abc","password":"matkhau-manh"}
```

Response 200 + set cookie `captcha_session`:
```json
{"user":{"id":"usr_...","username":"abc","role":"user","status":"active"}}
```

Sai thông tin → 401 `{"error":{"code":"INVALID_CREDENTIALS","message":"Sai tên đăng nhập hoặc mật khẩu"}}`.
Các lỗi đăng ký thường gặp: `USERNAME_TAKEN` (409), `EMAIL_TAKEN` (409), `INVALID_INPUT` (400),
`REGISTRATION_DISABLED` (403).

**Logout** `POST /v1/auth/logout` (cookie + CSRF) → 200 `{"ok":true}`, xoá session.

---

## 3. User endpoints (cookie)

| Method | Path | Mô tả |
|---|---|---|
| GET | `/v1/me` | user + subscription + quota + key count + trial_used |
| POST | `/v1/me/password` | đổi mật khẩu |
| GET | `/v1/me/usage?days=30` | lịch sử ngày |
| GET | `/v1/me/api-keys` | danh sách key (prefix) |
| POST | `/v1/me/api-keys` | tạo key (plaintext 1 lần) |
| DELETE | `/v1/me/api-keys/:id` | revoke |
| GET | `/v1/orders` | đơn của user |
| POST | `/v1/orders` | tạo đơn |
| GET | `/v1/orders/:id` | chi tiết + payment instructions |
| POST | `/v1/orders/:id/cancel` | huỷ đơn pending |

### 3.1. `GET /v1/me`

Response 200 (mẫu):

```json
{
  "user": {"id":"usr_...","username":"abc","email":"","role":"user","status":"active","created_at":"2026-12-11T01:30:00.000Z","last_login_at":"2026-12-11T01:30:00.000Z"},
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

Nếu chưa có gói: `subscription: null`, `quota: null`, `api_key_count: 0`, `trial_used` theo
thực tế. Frontend hiển thị “Chưa có gói” và nút mua/trial.

### 3.2. `POST /v1/me/password`

Request:
```json
{"current_password":"old","new_password":"new-strong"}
```

Response 200 `{"ok":true}`. Xoá các session khác (giữ session hiện tại). Rate limit.

### 3.3. `GET /v1/me/usage?days=30`

Response 200:
```json
{
  "days": 30,
  "items": [
    {"day":"2026-12-11","requests":123,"solved":120,"skipped":2,"failed":1}
  ]
}
```

`days` tối đa 90; mặc định 30.

### 3.4. API keys

`GET /v1/me/api-keys` → 200:
```json
{"items":[{"id":"key_...","prefix":"cap_xxxx","label":"Main","bound_username":"gameacc","created_at":"...","last_used_at":"...","revoked_at":null}]}
```

`POST /v1/me/api-keys` request:
```json
{"label":"Main","bound_username":"gameacc"}
```
Response 201:
```json
{
  "key":"cap_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "api_key":{"id":"key_...","prefix":"cap_xxxx","label":"Main","bound_username":"gameacc","created_at":"..."}
}
```
Plaintext chỉ hiện 1 lần. `max_api_keys` theo gói; vượt → 403.

`DELETE /v1/me/api-keys/:id` → 200 `{"ok":true}` (revoke, kiểm tra ownership).

### 3.5. Orders (user)

`GET /v1/orders` → `{items,total,page,page_size}`.

`POST /v1/orders` request:
```json
{"plan_id":"plan_basic","payment_method":"bank_transfer"}
```
- `payment_method` hiện được bỏ qua; backend luôn dùng `bank_transfer` cho MVP.
- Trial: `plan_id` trỏ gói trial → tạo order amount 0 status `paid`, kích hoạt ngay (nếu trial_enabled).
- Trả phí: cần bank configured, không thì `PAYMENT_NOT_CONFIGURED`.
Response 201 (mẫu paid/pending):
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

`GET /v1/orders/:id` → chi tiết + payment instructions (như trên).

`POST /v1/orders/:id/cancel` → huỷ đơn `pending` → 200 `{"id":"...","status":"cancelled"}`.
Đơn đã paid/refunded không huỷ (409).

---

## 4. Admin endpoints (cookie + role admin)

| Method | Path | Mô tả |
|---|---|---|
| POST | `/v1/admin/bootstrap` | Tạo admin đầu tiên, header `X-Bootstrap-Token` |
| GET | `/v1/admin/stats` | Doanh thu, user, đơn, usage |
| GET | `/v1/admin/users?q=&status=&page=` | Danh sách user |
| GET | `/v1/admin/users/:id` | Chi tiết |
| POST | `/v1/admin/users/:id/status` | `{status}` block/unblock |
| POST | `/v1/admin/users/:id/grant` | `{plan_id,days?}` tặng/gia hạn |
| POST | `/v1/admin/users/:id/reset-password` | Trả temp password 1 lần |
| POST | `/v1/admin/users/:id/role` | `{role}` promote/demote, chặn demote admin cuối |
| POST | `/v1/admin/users/:id/revoke-keys` | Thu hồi toàn bộ API key đang active của user |
| GET | `/v1/admin/orders?status=&q=&page=` | Đơn |
| POST | `/v1/admin/orders/:id/confirm` | Xác nhận đã thanh toán |
| POST | `/v1/admin/orders/:id/cancel` | Huỷ |
| POST | `/v1/admin/orders/:id/refund` | `{cancel_subscription?:true}` |
| GET/POST | `/v1/admin/plans` | list/create |
| PUT | `/v1/admin/plans/:id` | Sửa |
| DELETE | `/v1/admin/plans/:id` | Soft-deactivate |
| GET/PUT | `/v1/admin/settings` | bank/site/trial/... |
| GET | `/v1/admin/audit?page=&action=` | Audit log; filter `payment_unmatched`/`payment_underpaid` |

### 4.1. Bootstrap

`POST /v1/admin/bootstrap` header `X-Bootstrap-Token`.

Request:
```json
{"username":"admin","password":"matkhau-manh"}
```

Response 201:
```json
{"user":{"id":"usr_...","username":"admin","role":"admin","status":"active"}}
```

Production: chỉ khi chưa có admin. Dev: cho phép nhiều. Luôn cần token. Sau bootstrap xoá secret.

### 4.2. Stats

`GET /v1/admin/stats`:
```json
{
  "users": {"total":100,"active":82,"blocked":18,"new_today":3},
  "orders": {"pending":2,"paid_today":3,"revenue_today":150000,"revenue_month":450000},
  "usage": {"requests_today":12345,"solved_today":11000,"skipped_today":1000,"failed_today":345},
  "subscriptions": {"active":42,"expiring_7d":5},
  "top_users": [{"user_id":"usr_...","username":"abc","requests_today":500}]
}
```

### 4.3. Users

`GET /v1/admin/users?q=&status=&page=&page_size=` → `{items,total,page,page_size}`.

`POST /v1/admin/users/:id/status` request `{"status":"blocked"|"active"}` → 200 `{"ok":true}`.
Block xoá session.

`POST /v1/admin/users/:id/grant` request `{"plan_id":"plan_basic","days":30}` (days optional) → tạo/nối subscription. Audit log.

`POST /v1/admin/users/:id/reset-password` → response `{ "temp_password":"..." }` (1 lần). Xoá session.

`POST /v1/admin/users/:id/role` request `{"role":"admin"|"user"}` → 200 `{"ok":true}`.
Chặn demote admin cuối.

`POST /v1/admin/users/:id/revoke-keys` → 200 `{"ok":true,"revoked":N}`. Thu hồi mọi key
đang active của user, ghi audit `keys_revoked`.

### 4.4. Orders admin

`POST /v1/admin/orders/:id/confirm` request `{"payment_ref":"..."}` (optional) → kích hoạt subscription. Audit.

`POST /v1/admin/orders/:id/cancel` → huỷ pending → 200 `{"id":"...","status":"cancelled"}`.

`POST /v1/admin/orders/:id/refund` request `{"cancel_subscription":true}` → mark refunded; huỷ subscription gắn order nếu chọn (mặc định true).

### 4.5. Plans

`GET/POST /v1/admin/plans`, `PUT /v1/admin/plans/:id`, `DELETE /v1/admin/plans/:id` (soft-deactivate).

Plan fields: `code,name,description,price_vnd,duration_days,daily_quota,monthly_quota,rate_limit_per_min,max_api_keys,features (JSON array),active,sort_order`.

`daily_quota/monthly_quota/rate_limit_per_min = 0` = không giới hạn (SQL dùng 2147483647).

### 4.6. Settings

`GET/PUT /v1/admin/settings` body object các key:
`site_name,support_contact,announcement,bank_id,bank_account_no,bank_account_name,bank_template,registration_enabled,trial_enabled,orders_enabled,order_ttl_minutes,sepay_auth_mode,sepay_account_no,user_info_default_days`.

Secret (`SEPAY_WEBHOOK_SECRET`...) không lưu D1.

### 4.7. Audit

`GET /v1/admin/audit?page=&page_size=&action=` → `{items,total,page,page_size}`.
Item: `{id,actor_id,action,target_type,target_id,detail,ip,created_at (ISO)}`.
Filter ví dụ: `payment_unmatched`, `payment_underpaid`, `payment_ambiguous`, `payment_late`,
`payment_overpaid`, `payment_duplicate`, `payment_account_mismatch`, `payment_cancelled_order`,
`payment_refunded_order`, `payment_expired_grace`.

---

## 5. Captcha AES (POST /)

Giữ nguyên protocol AES-256-CBC + base64. Endpoint `POST /` hoặc `POST /deCaptcha`.

Request body: base64 AES. Header `msgType: deCaptcha` (hoặc để trống cho `deCaptcha`).
Sau decrypt → JSON. Các field thường gặp:
```json
{
  "apiKey": "cap_...",
  "userName": "nhanvat1",
  "captchaText": "chuỗi bitmap 0/1..."
}
```

Auth captcha chạy **trước** `reply_mode` skip/collect. Luồng:
1. `REQUIRE_AUTH=false` → bỏ qua auth (dev).
2. Lấy key từ `req.apiKey || req.key || req.licenseKey`, header `X-Api-Key`, `Authorization: Bearer`.
3. Hash key → lookup api_keys JOIN users.
4. Kiểm tra key tồn tại/chưa revoke, user active, subscription active + plan (expires_at > now), bound_username khớp userName (lowercase hai phía).
5. `usage.consume` (1 câu UPSERT). 0 changes → blocked.
6. Sau auth+quota mới áp dụng `REPLY_MODE`.
7. OCR.
8. `ctx.waitUntil` ghi usage_daily + touch last_used_at.

### 5.1. `apiKey` nằm trong payload AES

- **Không bắt buộc header** `X-Api-Key`. Header là fallback.
- Client J2ME nên thêm `json.put("apiKey", "cap_...")` trước khi mã hoá AES.
- Xem `CF_CLIENT_APIKEY.md`.

### 5.2. Response

Thành công:
```json
{"status":1,"captcha":"abcd"}
```

Thất bại (đã mã hoá, HTTP 200):
```json
{"status":0,"message":"Gói đã hết hạn, vui lòng gia hạn tại trang quản lý.","code":"PLAN_EXPIRED"}
```

### 5.3. Error codes (captcha)

| code | Ý nghĩa |
|---|---|
| `INVALID_INPUT` | body/AES/JSON/captchaText không hợp lệ |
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
| `LOW_CONFIDENCE` | captcha không đủ rõ (khi `REPLY_MODE=disable`) |
| `SERVICE_UNAVAILABLE` | lỗi DB/tạm thời |
| `PAYMENT_NOT_CONFIGURED` | admin chưa cấu hình bank (dùng cho API order, không phải captcha) |

Message tiếng Việt thân thiện.

---

## 6. SePay webhook

`POST /v1/payments/sepay/webhook`

- Auth: HMAC-SHA256 (`X-SePay-Signature: sha256=<hex>`, `X-SePay-Timestamp`, ký `timestamp + "." + rawBody`, tolerance 1h) hoặc `Authorization: Apikey <key>`, hoặc `none` (dev).
- Luôn trả `{"success":true}` 200 cho đã xử lý/không khớp; 5xx khi lỗi DB tạm thời.
- Idempotent theo `payload.id` + `webhook_events`.

Xử lý chi tiết: plan mục 5.4.

---

## 7. Ví dụ curl

### 7.1. Register + login

```bash
curl -X POST http://localhost:8787/v1/auth/register \
  -H 'content-type: application/json' \
  -d '{"username":"alice","password":"matkhau-manh"}'

curl -c cookies.txt -X POST http://localhost:8787/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"username":"alice","password":"matkhau-manh"}'
```

### 7.2. Me / plans

```bash
curl -b cookies.txt http://localhost:8787/v1/me
curl http://localhost:8787/v1/plans
```

### 7.3. Tạo key

```bash
curl -b cookies.txt -X POST http://localhost:8787/v1/me/api-keys \
  -H 'content-type: application/json' \
  -H 'X-Requested-With: XMLHttpRequest' \
  -d '{"label":"Main","bound_username":"nhanvat1"}'
```

### 7.4. Mua trial

```bash
curl -b cookies.txt -X POST http://localhost:8787/v1/orders \
  -H 'content-type: application/json' \
  -H 'X-Requested-With: XMLHttpRequest' \
  -d '{"plan_id":"plan_trial"}'
```

### 7.5. Mua gói trả phí

```bash
curl -b cookies.txt -X POST http://localhost:8787/v1/orders \
  -H 'content-type: application/json' \
  -H 'X-Requested-With: XMLHttpRequest' \
  -d '{"plan_id":"plan_basic"}'
# → pending + payment instructions + qr_url
```

### 7.6. Admin bootstrap + stats

```bash
curl -X POST https://captcha.kietvh.io.vn/v1/admin/bootstrap \
  -H 'content-type: application/json' \
  -H 'X-Bootstrap-Token: <TOKEN>' \
  -d '{"username":"admin","password":"matkhau-manh"}'

curl -b admin_cookies.txt https://captcha.kietvh.io.vn/v1/admin/stats
```

---

## 8. Ghi chú

- `/v1/user/info?username=` tương thích client cũ, trả diamond + plan summary, **không** trả usage.
- Quota per user, dùng chung mọi key.
- Timestamp ISO UTC; tiền VND integer.
- Pagination `{items,total,page,page_size}`.
- Sửa quota/rate/max_keys của plan áp dụng **realtime** cho user đang active; sửa giá chỉ
  ảnh hưởng đơn mới.