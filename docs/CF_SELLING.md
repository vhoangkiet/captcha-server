# Vận hành & bán hàng Captcha SaaS

Tài liệu cho người vận hành (admin/owner): cấu hình gói/giá, bank/VietQR, SePay, xử lý đơn,
chăm sóc khách, chính sách giá và checklist vận hành.

---

## 1. Cấu hình gói & giá (admin)

Vào `/admin` → tab **Plans**. Có thể tạo/sửa/deactivate gói. Các trường:
`code,name,description,price_vnd,duration_days,daily_quota,monthly_quota,rate_limit_per_min,max_api_keys,features (JSON array),active,sort_order`.

Quy tắc:
- `daily_quota/monthly_quota/rate_limit_per_min = 0` = không giới hạn (SQL dùng 2147483647).
- `max_api_keys` giới hạn số key chưa revoke; `0` = không cho tạo key.
- Quota trừ **mỗi request đã qua auth**, kể cả request bị skip/low-confidence (server vẫn xử lý);
  không trừ khi auth/quota bị chặn.
- Deactivate (DELETE) là soft: gói cũ của user vẫn chạy đến hết hạn; user mới không mua được.
- Đổi giá chỉ ảnh hưởng đơn mới; đơn cũ giữ `amount_vnd` + `payment_snapshot` lúc tạo.
- **Đổi quota/rate/max_keys áp dụng realtime** cho user đang active, vì mỗi request captcha
  đọc plan hiện tại. Cân nhắc thông báo trước khi giảm mạnh.
- Deactivate gói chỉ ngừng bán mới; user đang active vẫn dùng đến hết hạn.

### 1.1. Bảng seed mặc định (có thể sửa)

| code | Tên | Giá (VND) | Ngày | /ngày | /tháng | /phút | Keys |
|---|---|---:|---:|---:|---:|---:|---:|
| `trial` | Dùng thử | 0 | 3 | 300 | 900 | 30 | 1 |
| `basic` | Cơ bản | 50.000 | 30 | 2.000 | 50.000 | 60 | 1 |
| `pro` | Pro | 100.000 | 30 | 10.000 | 250.000 | 120 | 2 |
| `vip` | VIP | 200.000 | 30 | 50.000 | 1.000.000 | 300 | 3 |

Trial mặc định 3 ngày, 300 lượt/ngày. Có thể tắt trial qua settings `trial_enabled=false`.
Mỗi user chỉ trial một lần; **không cho trial khi đang có gói trả phí active** (tránh huỷ
gói đã mua). Khi trial tắt, gói trial cũng bị ẩn khỏi `/v1/plans`.

---

## 2. Cấu hình bank / VietQR

Admin → Settings:
- `bank_id`: mã ngân hàng (ví dụ `MB`, `VCB`, `TCB`).
- `bank_account_no`: số tài khoản.
- `bank_account_name`: tên chủ tài khoản (không dấu? VietQR chấp nhận; khuyến nghị không dấu).
- `bank_template`: template VietQR (mặc định `compact2`).

Kiểm tra QR:
1. Tạo đơn test (hoặc dùng admin).
2. Mở `qr_url` trả về → ảnh QR đúng số tiền/nội dung.
3. Quét bằng app ngân hàng → số tài khoản/tên/số tiền khớp.
4. Nếu QR sai: kiểm tra `bank_id` đúng mã BIN/ngân hàng theo VietQR, account name không ký tự lạ.

Bank info cũng có thể đặt qua env `BANK_ID/BANK_ACCOUNT_NO/...` (fallback), nhưng settings D1 là source of truth.

---

## 3. Cấu hình SePay hoặc xác nhận tay

### 3.1. SePay tự động
Xem `CF_SAAS_DEPLOY.md` mục 8. Tóm tắt:
- Webhook URL `https://<domain>/v1/payments/sepay/webhook`.
- Chọn “Tiền vào”, tài khoản nhận.
- Bảo mật HMAC-SHA256 (khuyến nghị) hoặc API key.
- Lọc tiền tố `CAP`.
- Test “Gửi thử” + chuyển khoản 10k.

Admin Settings:
- `sepay_auth_mode`: `hmac` / `api_key` / `none` (dev).
- `sepay_account_no`: số tài khoản nhận (nếu set, webhook kiểm tra `accountNumber`).

### 3.2. Xác nhận tay (không SePay)
Admin → Orders → bấm **Confirm** trên đơn pending. Nhập `payment_ref` (tuỳ chọn, ví dụ mã giao dịch).
Hệ thống kích hoạt subscription như webhook. Dùng khi SePay chưa cấu hình hoặc webhook lỗi.

---

## 4. Quy trình xử lý đơn

Trạng thái: `pending → paid → (refunded)`, `pending → expired`, `pending → cancelled`.

- **pending**: chờ thanh toán, hết hạn sau `ORDER_TTL_MINUTES` (mặc định 1440 = 24h).
- **paid**: đã kích hoạt subscription.
- **expired**: hết hạn thanh toán (cron). Vẫn có thể kích hoạt nếu thanh toán muộn trong grace 72h (audit `payment_late`).
- **cancelled**: admin huỷ; không tự kích hoạt.
- **refunded**: đã hoàn tiền.

### 4.1. Xác nhận tay
`POST /v1/admin/orders/:id/confirm` → `{payment_ref?}`. Kích hoạt subscription, `confirmed_by=admin`.
Admin được force-confirm cả đơn `expired` quá grace 72h (audit `order_confirmed`).

### 4.2. Huỷ đơn
`POST /v1/admin/orders/:id/cancel` → chỉ pending → cancelled. Không kích hoạt.

### 4.3. Refund
`POST /v1/admin/orders/:id/refund` body `{"cancel_subscription":true}` (mặc định true).
- Mark order `refunded`.
- Nếu `cancel_subscription=true`: huỷ subscription gắn `order_id` nếu còn active.
- Nếu false: giữ quyền user (dùng cho goodwill).

### 4.4. Thanh toán chưa khớp / thiếu / thừa / muộn

SePay webhook xử lý:
- Không tìm thấy order code trong nội dung → audit `payment_unmatched`, admin xử lý tay.
- Nhiều code CAP khác nhau trong cùng nội dung → audit `payment_ambiguous`, không kích hoạt.
- `transferAmount < amount_vnd` → audit `payment_underpaid`, không kích hoạt.
- Trả thừa → vẫn kích hoạt, audit `payment_overpaid`.
- Order `cancelled`/`refunded` → audit `payment_cancelled_order` / `payment_refunded_order`,
  không kích hoạt.
- Order `expired` + thanh toán trong grace 72h → kích hoạt, audit `payment_late`; quá grace
  → audit `payment_expired_grace`.
- Order đã `paid` → idempotent, audit `payment_duplicate` nếu event khác.
- Tài khoản nhận không khớp → audit `payment_account_mismatch`.

Admin xử lý:
- Tab Audit filter `action=payment_unmatched` / `payment_underpaid` / `payment_ambiguous` /
  `payment_late` / `payment_overpaid` / `payment_duplicate` / `payment_account_mismatch` /
  `payment_cancelled_order` / `payment_refunded_order` / `payment_expired_grace`.
- Đối chiếu giao dịch ngân hàng → confirm tay hoặc liên hệ khách.

---

## 5. Chăm sóc khách

- **Reset password**: admin → user → reset-password → trả temp password 1 lần; xoá session.
- **Gia hạn/tặng gói**: admin → user → grant `{plan_id,days}`.
- **Block user**: status blocked; xoá session; captcha trả `USER_BLOCKED`.
- **Unblock**: status active.
- **Promote/demote admin**: role; chặn demote admin cuối.
- **Revoke key**: admin → Users → **Thu hồi key** (thu hồi toàn bộ key active của user,
  audit `keys_revoked`). User cũng tự revoke trên `/app`.
- **Hỗ trợ**: kiểm tra `/v1/me` quota, orders, audit. Dùng support_contact trong settings.

---

## 6. Chính sách giá gợi ý & ảnh hưởng thay đổi giá

Gợi ý:
- Trial: 0đ / 3 ngày (giới hạn 300/ngày) để khách thử.
- Basic: 50k/30 ngày cho user nhỏ.
- Pro: 100k cho user trung bình.
- VIP: 200k cho power user.

Thay đổi giá/quota:
- Sửa giá → chỉ đơn mới dùng giá mới; đơn cũ giữ `amount_vnd` lúc tạo.
- Sửa quota/rate/max_keys → **áp dụng realtime** cho user đang active. Thông báo trước khi
  giảm mạnh để tránh khách bị chặn giữa chừng.
- Không xoá gói đang dùng; chỉ deactivate để ngừng bán mới.

---

## 7. Checklist vận hành

### Hàng ngày
- [ ] Kiểm tra `GET /healthz` (uptime monitor).
- [ ] Tab Orders: xử lý đơn pending/unmatched.
- [ ] Tab Audit: filter `payment_unmatched`, `payment_underpaid`, `payment_ambiguous`, `payment_late`.
- [ ] Kiểm tra Workers Logs / D1 metrics bất thường.

### Hàng tuần
- [ ] Backup D1: `wrangler d1 export captcha-saas --remote --output backup-YYYYMMDD.sql`.
- [ ] Review user bị block / support tickets.
- [ ] Review doanh thu stats.
- [ ] Kiểm tra WAF/security events.

### Trước mở bán / sau thay đổi
- [ ] Healthz, auth_required=true, bank info, plans, SePay test, key thật, captcha thật.
- [ ] Mobile 390px, không lỗi console/CSP.