# Triển khai Captcha SaaS trên Cloudflare Workers

Tài liệu này hướng dẫn đưa `cf-woker-server` (bản SaaS) từ máy local lên production
`captcha.kietvh.io.vn`, bao gồm D1, secrets, bootstrap admin, SePay webhook, WAF,
backup và kiểm tra trước mở bán.

> Quy ước: mọi lệnh chạy trong thư mục `cf-woker-server/` trừ khi ghi rõ khác.
> Không commit secret thật vào repo. Dùng placeholder trong docs, giá trị thật đặt qua
> `wrangler secret`.

---

## 1. Yêu cầu

- Tài khoản Cloudflare (có quyền Workers + D1).
- **Workers Paid plan** (model OCR ~100 ms CPU/ảnh; Free plan chỉ 10 ms CPU → lỗi 1102).
- Node.js 20+ (khuyến nghị LTS) và npm.
- Wrangler v4: `npx wrangler --version` (hoặc cài global `npm i -g wrangler`).
- Git không bắt buộc cho deploy, nhưng repo đang dùng git (không commit secret).

Kiểm tra nhanh:

```bash
node --version
npx wrangler --version
```

---

## 2. Cài đặt local (smoke)

```bash
cd cf-woker-server
npm install
npm run db:migrate:local     # áp migration vào D1 local
npm run dev                  # build web + chạy Worker tại http://localhost:8787
```

UI dev nhanh với Vite (hot reload), terminal khác vẫn chạy Worker:

```bash
npm run dev:web              # http://localhost:5173, proxy /v1 -> 8787
```

Nếu script `db:migrate:local` chưa có trong `package.json`, dùng trực tiếp:

```bash
npx wrangler d1 migrations apply captcha-saas --local
```

Kiểm tra:

```bash
curl http://localhost:8787/healthz
```

Gửi request AES thật (tuỳ chọn):

```bash
npm run smoke
# nếu REQUIRE_AUTH=true: SMOKE_API_KEY=cap_... npm run smoke
```

E2E SaaS đầy đủ (terminal khác, cần `REQUIRE_AUTH=true`):

```bash
npm run test:saas
```

> Local mặc định `REQUIRE_AUTH=false` (xem `.dev.vars.example`) để smoke test không cần key.
> Production phải `REQUIRE_AUTH=true`.

---

## 3. Tạo D1 và cấu hình `wrangler.toml`

Tạo database:

```bash
npx wrangler d1 create captcha-saas
```

Lệnh trả về `database_id`. Copy vào `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "captcha-saas"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"   # thay bằng id thật

[assets]
directory = "./web/dist"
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
SEPAY_AUTH_MODE = "hmac"
BANK_ID = "MB"
BANK_TEMPLATE = "compact2"
TRIAL_ENABLED = "true"
REGISTRATION_ENABLED = "true"
# CORS_ORIGINS = "https://your-frontend.example"  # chỉ bật nếu cần cross-origin
```

Bank account number/name có thể đặt trong admin Settings (D1) hoặc env
`BANK_ACCOUNT_NO` / `BANK_ACCOUNT_NAME`.

> **Tên biến auth chốt là `REQUIRE_AUTH`** (không phải `REQUIRES_AUTH`). Backend đọc đúng
> biến này; production phải `"true"`. `GET /healthz` trả `auth_required` để kiểm tra.

Migrations nằm trong `cf-woker-server/migrations/` (`0001_init.sql`, `0002_seed.sql`).
Không sửa tay schema production; luôn đi qua migration.

---

## 4. Secrets

Đặt các secret bằng Wrangler (không ghi vào `wrangler.toml`):

```bash
wrangler secret put AES_KEY
wrangler secret put BOOTSTRAP_TOKEN
wrangler secret put SEPAY_WEBHOOK_SECRET
wrangler secret put SEPAY_API_KEY          # chỉ nếu dùng mode api_key
```

Nhập giá trị khi được hỏi. Gợi ý:

- `AES_KEY`: key AES 16/24/32 byte dùng chung client (đúng key client J2ME).
  **Bắt buộc ở production**; thiếu/sai độ dài Worker sẽ fail-fast (không fallback key công khai).
- `PUBLIC_BASE_URL`: bắt buộc ở production (dùng cho CSRF/links).
- `BOOTSTRAP_TOKEN`: chuỗi ngẫu nhiên dài (≥32 ký tự). Dùng 1 lần rồi xoá.
- `SEPAY_WEBHOOK_SECRET`: secret HMAC SePay (nếu dùng HMAC).
- `SEPAY_API_KEY`: API key SePay (nếu dùng mode api_key).

Biến env không nhạy cảm (bank/site) có thể đặt trong `[vars]` hoặc admin settings (D1).
Secret webhook **không** lưu trong D1.

File `.dev.vars.example` cho local (không commit `.dev.vars`):

```env
ENVIRONMENT=development
REQUIRE_AUTH=false          # đặt true để test luồng auth/quota đầy đủ
BOOTSTRAP_TOKEN=dev-bootstrap
SEPAY_WEBHOOK_SECRET=whsec_dev
SEPAY_AUTH_MODE=hmac        # dùng hmac để test webhook; none chỉ khi test nhanh
USER_INFO_DEFAULT_DAYS=30
```

---

## 5. Bootstrap admin (chỉ lần đầu)

Local:

```bash
curl -X POST http://localhost:8787/v1/admin/bootstrap \
  -H 'content-type: application/json' \
  -H 'X-Bootstrap-Token: dev-bootstrap' \
  -d '{"username":"admin","password":"matkhau-manh"}'
```

Production (sau deploy):

```bash
curl -X POST https://captcha.kietvh.io.vn/v1/admin/bootstrap \
  -H 'content-type: application/json' \
  -H 'X-Bootstrap-Token: <BOOTSTRAP_TOKEN_THẬT>' \
  -d '{"username":"admin","password":"<matkhau-manh>"}'
```

Quy tắc:

- Production: chỉ tạo admin khi **chưa có admin nào**. Bootstrap lần 2 → 403.
- Dev: cho phép nhiều admin để test.
- Luôn yêu cầu `X-Bootstrap-Token` khớp secret.
- Sau khi bootstrap xong, **xoá token**:

```bash
wrangler secret delete BOOTSTRAP_TOKEN
```

(Không xoá biến env `BOOTSTRAP_TOKEN` nếu đặt trong toml; khuyến nghị đặt secret.)

Đổi mật khẩu admin ngay sau khi đăng nhập web `/admin`.

---

## 6. Migrate remote + deploy

```bash
npm run db:migrate:remote    # áp migration lên D1 production
npm run deploy               # build web/ rồi deploy Worker + assets
```

Fallback nếu script chưa có:

```bash
npx wrangler d1 migrations apply captcha-saas --remote
npx wrangler deploy
```

Kiểm tra:

```bash
curl https://captcha.kietvh.io.vn/healthz
```

Dry-run (không deploy) để kiểm tra bundle:

```bash
npx wrangler deploy --dry-run
```

---

## 7. Custom domain `captcha.kietvh.io.vn`

`wrangler.toml` đã có:

```toml
routes = [
  { pattern = "captcha.kietvh.io.vn", custom_domain = true }
]
```

Trên Cloudflare Dashboard:

1. **DNS**: tạo record cho `captcha.kietvh.io.vn` trỏ về Worker (custom domain tự tạo
   record khi deploy; kiểm tra DNS → Proxied).
2. **SSL/TLS**: mode Full (strict) nếu có origin cert; mặc định Cloudflare cấp cert edge.
3. Kiểm tra cả HTTP và HTTPS:
   ```bash
   curl -I http://captcha.kietvh.io.vn/healthz
   curl -I https://captcha.kietvh.io.vn/healthz
   ```
4. Nếu client J2ME buộc dùng HTTP (không TLS): **tắt "Always Use HTTPS"** trong
   SSL/TLS → Edge Certificates, để port 80 trả 200. (Rủi ro sniff; xem `CF_CLIENT_APIKEY.md`.)
5. Route Worker phải match host; nếu 404, kiểm tra `routes` và zone.

---

## 8. SePay webhook

1. Đăng nhập SePay → Webhooks → tạo mới.
2. URL: `https://captcha.kietvh.io.vn/v1/payments/sepay/webhook`.
3. Loại: **Tiền vào** (in), tài khoản ngân hàng nhận.
4. Bảo mật: **HMAC-SHA256** (khuyến nghị) — lưu secret vào `SEPAY_WEBHOOK_SECRET`.
   - Header SePay gửi: `X-SePay-Signature: sha256=<hex>`, `X-SePay-Timestamp` (Unix giây).
   - Ký trên `timestamp + "." + rawBody`; tolerance 1 giờ.
   - Hoặc mode API key: `Authorization: Apikey <SEPAY_API_KEY>`.
   - `none` chỉ cho `ENVIRONMENT=development`.
5. Lọc tiền tố mã thanh toán: `CAP` (khuyến nghị).
6. Test bằng nút **Gửi thử** trong SePay → kiểm tra Worker trả 200 `{"success":true}`.
7. Chuyển khoản thật 10.000đ với nội dung = mã đơn (ví dụ `CAP7K2M9Q4X`).
8. Kiểm tra admin tab Orders thấy đơn `paid` và user có gói.

Cấu hình trong admin Settings (hoặc env):
- `sepay_auth_mode`: `hmac` / `api_key` / `none` (dev).
- `sepay_account_no`: số tài khoản nhận (nếu set, webhook kiểm tra `accountNumber`).
- Bank info cho VietQR: `bank_id`, `bank_account_no`, `bank_account_name`, `bank_template`.

---

## 9. WAF / Security

Tạo **WAF skip rule** (Cloudflare Dashboard → Security → WAF → Custom rules) cho:

- `POST /` (captcha) — path exact hoặc starts with `/`.
- `POST /v1/payments/sepay/webhook`.

Action: **Skip → All security features** (hoặc ít nhất Bot Fight Mode / Browser Integrity Check).

Lý do: Bot Fight Mode chặn request J2ME (không `User-Agent`) và SePay. Bảo vệ vẫn có qua
API key/quota/HMAC.

Thêm khuyến nghị:
- Bật rate limit cho `/v1/auth/*` và `/v1/orders` (Cloudflare WAF Rate Limiting Rules).
- Giữ CSP/headers do Worker gắn (xem plan mục 8.5).
- HSTS khi HTTPS.

---

## 10. Backup

Định kỳ (hàng ngày/tuần):

```bash
wrangler d1 export captcha-saas --remote --output backup-$(date +%Y%m%d).sql
```

Lưu file ngoài repo (không commit). Khôi phục: import SQL vào D1 mới hoặc `wrangler d1 execute`.

Kiểm tra metrics: Workers Logs, D1 metrics, health check bên ngoài (uptime monitor).

---

## 11. Chi phí ước tính

- Workers Paid: ~$5/tháng (10 triệu request/tháng, CPU limit 30 giây/invocation —
  đủ cho model ~100 ms; Free chỉ 10 ms nên không chạy được).
- D1: theo usage (đọc/ghi/storage); traffic nhỏ thường vài cent đến vài đô/tháng.
- Cloudflare domain/DNS: tuỳ gói (thường đã có).
- Tổng MVP: ~$5–$10/tháng cho traffic nhỏ. Theo dõi billing dashboard.

---

## 12. Checklist trước mở bán

- [ ] `GET /healthz` trả 200 (HTTP + HTTPS), `auth_required=true`.
- [ ] `REQUIRE_AUTH=true` trong production vars; kiểm tra `/v1/me` không cookie → 401.
- [ ] Bank info đầy đủ trong admin Settings (bank_id, account_no, account_name).
- [ ] Plans seed (trial/basic/pro/vip) active, giá đúng.
- [ ] SePay webhook test “Gửi thử” → 200; chuyển khoản 10k thật → đơn paid.
- [ ] Tạo API key thật, dán vào client, giải 1 captcha thật thành công.
- [ ] WAF skip rule đã tạo cho 2 path.
- [ ] `BOOTSTRAP_TOKEN` đã xoá sau bootstrap.
- [ ] Backup thử 1 lần thành công.
- [ ] Mobile 390px không vỡ layout (landing/app/admin).
- [ ] Không có lỗi console/CSP.

---

## 13. Troubleshooting

| Triệu chứng | Nguyên nhân & xử lý |
|---|---|
| **1102 — Worker exceeded resource limits** (CPU) | Free plan 10 ms CPU < model 100 ms. Nâng Workers Paid, deploy lại. Không cần sửa code. |
| **403 từ Cloudflare** (không phải Worker) | Bot Fight Mode / Browser Integrity Check chặn J2ME hoặc SePay. Tạo WAF skip rule cho `POST /` và webhook; gửi `User-Agent`. Xem Security → Events (Ray ID). |
| **Cookie không set / session mất** | `Secure` chỉ khi HTTPS. Local dùng HTTP → cookie không Secure (đúng). Production phải HTTPS. Kiểm tra `PUBLIC_BASE_URL` khớp domain; `SameSite=Lax`. Xoá cookie cũ thử lại. |
| **D1: no such table / migration chưa áp** | Chạy `npm run db:migrate:local` (dev) hoặc `npm run db:migrate:remote` (prod). Kiểm tra `migrations/` có file. Không sửa schema tay. |
| **Webhook 401** | Sai chữ ký: kiểm tra `SEPAY_WEBHOOK_SECRET`, raw body không bị parse lại, timestamp trong tolerance 1h, header `X-SePay-Signature: sha256=...`. Mode `none` bị reject production. |
| **PBKDF2 chậm / login timeout** | 210k vòng ~21 ms CPU; cần Workers Paid. Free plan không đủ. Giữ 210k (đã test workerd). |
| **Bootstrap lần 2 bị 403** (production) | Đúng hành vi: chỉ tạo admin đầu tiên. Dev mode cho phép nhiều. Dùng admin hiện có hoặc reset DB (chỉ dev). |
| **Đơn không tự paid** | Kiểm tra webhook URL, HMAC, account number, nội dung memo có mã `CAP...`. Xem admin Audit filter `payment_unmatched`/`payment_underpaid`/`payment_ambiguous`. |
| **Quota không tăng / bị chặn sai** | `rate_limit_per_min=0` = không giới hạn (truyền 2147483647). Kiểm tra timezone Asia/Ho_Chi_Minh. Cron expire sessions. |
| **CSP chặn asset** | Kiểm tra `img-src` cho VietQR (`https://img.vietqr.io`), script-src self. Không inline script lạ. |
| **Deploy dry-run fail** | Chạy `npm run typecheck`, kiểm tra `wrangler.toml` syntax, migrations. |