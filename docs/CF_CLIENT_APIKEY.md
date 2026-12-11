# Hướng dẫn sửa client J2ME để gửi API key

Client J2ME hiện tại gửi request captcha qua AES nhưng chưa gửi `apiKey`. Bản SaaS yêu cầu
mỗi request captcha phải có key hợp lệ. Tài liệu này hướng dẫn sửa client để gửi key.

> Đây là **blocker kinh doanh**: không có client gửi `apiKey` thì production không bán được.
> Code backend không bị chặn; chỉ cần phát hành client mới.

---

## 1. Cách thêm `apiKey` vào payload AES

Tìm class build JSON request captcha (thường `u3.java` hoặc class gọi `deCaptcha`).
Trước khi mã hoá AES, thêm field `apiKey`:

```java
// ví dụ minh hoạ (tên class/biến có thể khác)
JSONObject json = new JSONObject();
json.put("msgType", "deCaptcha");
json.put("userName", username);        // tên nhân vật game
json.put("apiKey", "cap_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx");  // <-- thêm
// ... các field khác (image base64, ...)
String plain = json.toString();
String encrypted = aesEncrypt(plain, aesKey);
// gửi encrypted lên server
```

Nếu HTTP layer của client cho phép header, có thể gửi fallback:

```http
X-Api-Key: cap_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Nhưng cách khuyến nghị là đặt trong payload AES (đồng bộ với protocol hiện tại).

---

## 2. Key phải gắn `bound_username`

Khi tạo key trên web (`POST /v1/me/api-keys`), đặt `bound_username` = tên nhân vật game
(ví dụ `nhanvat1`). Server so sánh lowercase hai phía với `userName` trong request.
Nếu không khớp → `ACCOUNT_MISMATCH`.

Lý do: chống chia sẻ key giữa nhiều nhân vật/tài khoản.

Nếu client không gửi `userName`, mà key có `bound_username` → `ACCOUNT_MISMATCH`.

---

## 3. Quy trình khách (end-to-end)

1. Đăng ký tài khoản trên web (`/app`).
2. Mua gói hoặc dùng thử (trial 3 ngày).
3. Tạo API key, đặt `bound_username` = tên nhân vật game.
4. Copy key (chỉ hiện 1 lần) → dán vào client (config/file/jar).
5. Test 1 captcha: gửi request, nhận đáp án đúng.
6. Nếu OK → sử dụng bình thường; theo dõi quota trên web.

Khuyến nghị phát hành bản build jar/config mẫu để khách chỉ cần dán key.

---

## 4. Xử lý lỗi trả về

Captcha lỗi trả `{status:0,message,code}` (đã mã hoá AES). Client nên đọc `code` và hiển thị
`message` cho user.

| code | Ý nghĩa | Hành động client |
|---|---|---|
| `REQUIRE_AUTH` | thiếu API key | Báo user dán key; không retry spam |
| `INVALID_KEY` | key sai/không tồn tại | Kiểm tra key; có thể key bị xoá |
| `KEY_REVOKED` | key đã thu hồi | Tạo key mới trên web |
| `USER_BLOCKED` | tài khoản bị khoá | Liên hệ hỗ trợ |
| `NO_ACTIVE_PLAN` | chưa mua gói | Mua gói trên web |
| `PLAN_EXPIRED` | gói hết hạn | Gia hạn trên web |
| `ACCOUNT_MISMATCH` | key gắn nhân vật khác | Dùng đúng nhân vật hoặc tạo key mới |
| `DAILY_LIMIT` | hết lượt ngày | Chờ ngày mới hoặc nâng gói |
| `MONTHLY_LIMIT` | hết lượt tháng | Chờ tháng mới hoặc nâng gói |
| `RATE_LIMITED` | quá nhanh | Giảm tần suất request |
| `SERVICE_UNAVAILABLE` | lỗi tạm thời | Retry sau vài giây |

Client nên **không** retry vô hạn khi `REQUIRE_AUTH`/`INVALID_KEY`/`KEY_REVOKED`.

---

## 5. Cảnh báo bảo mật

- Nếu client dùng **HTTP** (không TLS), API key có thể bị sniff trên mạng. Ưu tiên HTTPS nếu
  máy/emulator hỗ trợ TLS.
- Nếu buộc HTTP (custom domain port 80): bound username + quota + rotate key giảm thiểu rủi ro.
- Không hardcode key dùng chung cho nhiều user; mỗi user tự tạo key.
- Key chỉ lưu SHA-256 trên server; plaintext chỉ hiện 1 lần khi tạo. Mất key → tạo mới
  (revoke key cũ).
- Rotate key định kỳ (ví dụ mỗi 30–90 ngày) hoặc khi nghi ngờ lộ.
- Không log key ra console/file.

---

## 6. Ghi chú kỹ thuật

- Protocol AES giữ nguyên: key AES 16/24/32 byte, base64. Không thay đổi model.
- Field tên có thể là `apiKey`, `key`, `licenseKey` — server chấp nhận cả ba (ưu tiên `apiKey`).
- Header `X-Api-Key` là fallback nếu payload không có.
- `userName` so sánh case-insensitive.
- Nếu `REQUIRE_AUTH=false` (dev) thì không cần key; production `true`.

---

## 7. Checklist test client

- [ ] Thêm `apiKey` vào JSON trước mã hoá AES.
- [ ] Gửi `userName` đúng tên nhân vật.
- [ ] Build jar/config mẫu.
- [ ] Test 1 captcha thật → `status=1`, đáp án đúng.
- [ ] Test thiếu key → `REQUIRE_AUTH`.
- [ ] Test sai userName → `ACCOUNT_MISMATCH`.