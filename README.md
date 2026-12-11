# Captcha Server

> **SaaS bán captcha (Cloudflare Worker) — ưu tiên hiện tại**
>
> Bản `cf-woker-server/` đã được nâng cấp thành server trả phí: D1, tài khoản, gói,
> API key, quota ngày/tháng/phút, đơn hàng, VietQR, SePay webhook, admin dashboard,
> landing + user dashboard. Frontend React + Vite + Tailwind v4 + shadcn/ui,
> font Be Vietnam Pro. Xem:
> [`docs/CF_SAAS_PLAN.md`](docs/CF_SAAS_PLAN.md),
> [`docs/CF_SAAS_DEPLOY.md`](docs/CF_SAAS_DEPLOY.md),
> [`docs/CF_SAAS_API.md`](docs/CF_SAAS_API.md),
> [`docs/CF_CLIENT_APIKEY.md`](docs/CF_CLIENT_APIKEY.md),
> [`docs/CF_SELLING.md`](docs/CF_SELLING.md).
>
> Go server bên dưới vẫn giữ nguyên cho nhu cầu chạy local/offline.

Server captcha offline chạy localhost, thay cho `http://upxu.net` ở endpoint `deCaptcha`.
Nhận đúng protocol mã hoá của client J2ME (AES-256-CBC + base64), giải captcha bằng
template matching từ `captcha.bin`, trả kết quả về cho game.

- **1 binary duy nhất**, double-click là chạy, không cần cài runtime.
- Model nhúng trong binary, không cần file kèm (vẫn có thể thay `captcha.bin` cạnh exe).
- **Đang mở xác thực**: nhận mọi request, chỉ quan tâm `captchaText` — để test captcha trước.

## Build

Cần Go 1.22+ trên máy build (máy chạy thì không cần gì).

```bash
./build.sh
```

Kết quả trong `dist/`:

| File | Nền tảng |
|---|---|
| `captcha-server` | Linux x86-64 |
| `captcha-server.exe` | Windows x86-64 |
| `captcha-server-macos-arm64` | macOS Apple Silicon |

Build tay:

```bash
CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o dist/captcha-server .
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o dist/captcha-server.exe .
```

## Chạy

**Cách nhanh nhất:** double-click `menu.sh` (chọn *Run in Terminal*) hoặc:

```bash
./menu.sh
```

Menu cho chọn:

1. Chạy server (giải captcha)
2. Chạy chế độ **thu mẫu** (không gửi đáp án)
3. Đổi `min_confidence`
4. Đổi `reply_mode`
5. Đổi cổng
6. Xem log
7. Thống kê captcha đã thu
8. Dừng server

Hoặc chạy trực tiếp:

```bash
./run.sh                      # 127.0.0.1:80
./run.sh --collect            # chỉ thu mẫu captcha
./run.sh 127.0.0.1:8686       # đổi cổng
./run.sh --collect 127.0.0.1:8686
```

Double-click `captcha-server.exe` (Windows) hoặc:

```bash
./captcha-server
# đổi cổng:
./captcha-server -addr 127.0.0.1:8686
# mở trang trạng thái:
./captcha-server -open
```

## Tự bind `upxu.net` → localhost

Không cần sửa `/etc/hosts` tay.

**Linux:**

```bash
./run.sh --bind              # bind khi chạy, tự unbind khi Ctrl+C
./run.sh --bind --collect    # bind + chế độ thu mẫu
```

Hoặc trong `./menu.sh` chọn **9) Bind** / **10) Unbind** / **11) Kiểm tra**.

**Windows:**

- Chuột phải `run.bat` → **Run as administrator** (tự bind hosts → chạy port 80 → unbind khi thoát).
- `collect.bat` cũng phải **Run as administrator**.
- Hoặc chạy tay bằng Administrator:

```bat
dist\captcha-server.exe -hosts-bind
dist\captcha-server.exe -addr 127.0.0.1:80
dist\captcha-server.exe -hosts-unbind
```

Các lệnh liên quan:

```bash
captcha-server -hosts-bind     # thêm 127.0.0.1 upxu.net (cần root/admin)
captcha-server -hosts-unbind   # xoá dòng do tool thêm
captcha-server -hosts-status   # kiểm tra đã bind chưa
captcha-server -bind           # tự bind khi chạy + unbind khi thoát
```

- File hosts được backup lần đầu thành `hosts.captcha-backup`.
- Tool chỉ thêm/xoá dòng có marker `# captcha-server`, không đụng dòng khác.
- Cần quyền root (Linux) / Administrator (Windows).

Lần đầu chạy sẽ tự tạo `config.json` cạnh file chạy:

```
Captcha Server v0.1.0
--------------------------------------------------------
  Địa chỉ : http://127.0.0.1:8686
  Model   : embedded (8x12 chữ số, 22x12 chữ)
  Config  : .../config.json
  Log     : .../logs
  Samples : .../samples (save_samples=true)
  Xác thực: đang MỞ (nhận mọi request)
--------------------------------------------------------
```

## Cấu hình (`config.json`)

| Field | Mặc định | Ý nghĩa |
|---|---|---|
| `host` | `127.0.0.1` | Chỉ máy này truy cập được. Đổi `0.0.0.0` nếu muốn thiết bị khác trong LAN gọi vào (Windows sẽ hỏi firewall). |
| `port` | `8686` | Cổng lắng nghe. |
| `aes_key` | key của client | Phải khớp `dh`/`u3` phía client. |
| `log_dir` | `logs` | Log theo ngày: `logs/server-YYYY-MM-DD.log`. |
| `samples_dir` | `samples` | Nơi lưu cặp `(bitmap, kết quả)` để train lại. |
| `model_path` | `captcha.bin` | File model; nếu không có sẽ dùng bản nhúng. |
| `licenses_path` | `licenses.json` | File trạng thái chức năng (kim cương) cho API user-info. |
| `save_samples` | `true` | Lưu sample mỗi lần giải thành công. |
| `reply_mode` | `guess` | `guess`: gửi đáp án; `collect`/`skip`: **chỉ lưu mẫu, không gửi đáp án** (trả 503, auto vẫn bật); `disable`: lỗi thì trả `status: 0` để client chuyển nhập tay. |
| `solver` | `ctc` | `ctc`: CNN-CTC mới nhất (khuyến nghị); `mlp`: MLP cũ; `cnn`: CNN 4 slot; `nst`: template cũ. |
| `mlp_model_path` | `mlp_model.bin` | File model MLP (nếu không có sẽ dùng bản nhúng trong binary). |
| `cnn_model_path` | `cnn_model.bin` | File model CNN 4 slot (nếu không có sẽ dùng bản nhúng). |
| `ctc_model_path` | `ctc_model.bin` | File model CNN-CTC (nếu không có sẽ dùng bản nhúng trong binary). |
| `min_confidence` | `0.6` | Ngưỡng tin cậy. Dưới ngưỡng → trả 503 (bỏ qua), không gửi đáp án sai. Dùng `mlp` thì đặt lại **0.95**. |
| `rate_limit_per_minute` | `600` | Giới hạn request/phút/IP. `-1` hoặc `0` = tắt. |
| `bitmap.height` | `0` | `0` = tự dò chiều cao từ độ dài chuỗi (khuyên dùng). |
| `bitmap.ink_char` | `"0"` | Ký tự đại diện pixel mực. Client LAPRO đánh dấu pixel đậm là `'0'`. |
| `bitmap.robust` | `false` | Bật dò lệch vị trí (chậm hơn, dùng khi captcha bị lệch khung). |
| `bitmap.min_score` | `null` | Nếu đặt, điểm thấp hơn ngưỡng sẽ trả `status: 0` thay vì đoán bừa. |

## Protocol

Client gửi `POST /` (hoặc `POST /deCaptcha`):

```
body   = base64( AES-256-CBC( JSON ) )
key    = k5NZbgYM1FCYJfFzBqkWiuRIpKQ2rWgb   (32 byte ASCII)
IV     = 16 byte 0
padding= PKCS#7
```

JSON request:

```json
{
  "captchaText": "010110...",
  "userName": "ten_tk",
  "memory": 12345,
  "providerAndClientType": "provider:client:type",
  "platform": "nokia"
}
```

Response (cũng mã hoá y hệt):

```json
{"status":1,"captcha":"1234"}
```

hoặc khi lỗi:

```json
{"status":0,"message":"không giải được captcha"}
```

`captchaText` là **chuỗi bitmap** (mỗi ký tự = 1 pixel), không phải ảnh. Server tự dò
`height` là ước số của độ dài chuỗi rồi dựng lại lưới pixel.

Captcha hiện tại có dạng **3 chữ số + 1 tên số tiếng Việt** (ví dụ `247 bảy` → `2477`).

## API trạng thái user (kim cương)

`GET /v1/user/info?username=ten_tk`

```json
{
  "username": "ten_tk",
  "source": "user",
  "diamond": {
    "enabled": true,
    "valid": true,
    "expires_at": "2027-01-01T23:59:59+07:00",
    "days_left": 29
  },
  "server_time": "2026-12-02T22:30:00+07:00"
}
```

File `licenses.json` (tự tạo cạnh exe lần đầu chạy):

```json
{
  "default": { "diamond": true, "days": 30 },
  "users": {
    "ten_tk": { "diamond": true, "expires_at": "2027-01-01" },
    "bi_khoa": { "diamond": false }
  }
}
```

- User không có trong `users` → dùng `default`.
- `days`: rolling — luôn báo còn đúng N ngày (tiện test).
- `expires_at`: `"2027-01-01"` (hết hạn cuối ngày) hoặc RFC3339 (`"2027-01-01T23:59:59+07:00"`).
- Sửa file **không cần restart**: server tự reload khi mtime đổi.
- `valid` = đang bật **và** chưa hết hạn; `days_left` tự làm tròn lên, hết hạn = 0.

## Giả lập backend upxu.net

Server định tuyến theo header `msgType` (POST `/`):

| `msgType` | Key AES | Request | Response |
|---|---|---|---|
| `deCaptcha` | key thô | JSON (AES) | `{status, captcha/message}` |
| `getDefaultData` | key thô | plain `"get"` | cấu hình auto (xem dưới) |
| `getPeriodCaptcha` | `md5hex("_getPeriodCaptcha")` | `{time,...}` | `{time, message}` |
| `getFishing` | `md5hex("_getFishing")` | `{time,...}` | `{time, status, color2, message}` |
| `getAvData` | `md5hex("_getAvData")` | `{time,...}` | `{time, english[], vietnam[]}` |
| `saveAvData` | `md5hex("_saveAvData")` | `{time, question, answer, type}` | `{status}` |

Quy tắc:

- `getFishing` / `getPeriodCaptcha` / `getAvData` **bắt buộc echo lại `time`** đúng ms client gửi.
- `getAvData`: `question`/`answer` server tự base64 từ config.
- `getDefaultData`: `version` phải khớp `Mod-Version` của client (`Avatar26118`); `isEventSupport=true` thì client mới đọc phần còn lại.
- `getPeriodCaptcha`/`getFishing`/`getAvData` dùng key = `md5hex("_tênAction")`, không phải key thô.

Cấu hình trong `config.json` (mục `game`):

```json
"game": {
  "version": "Avatar26118",
  "main_noti": "Chúc bạn cày cuốc vui vẻ! Nhớ giữ nick cẩn thận nhé!",
  "is_event_support": true,
  "list_map": "0",
  "list_menu": "Auto-0",
  "fishing_status": 1,
  "fishing_color2": [0, 0, 0],
  "fishing_message": "Auto câu cá đã bật",
  "period_captcha_message": "Captcha: không giới hạn",
  "farm_code_data": {
    "boss-farm-id": 43,
    "quick-care": [27, 0, 0],
    "quick-buy-products": [43, 1, 2],
    "daily-report": [43, 2, 0]
  },
  "event_matching_noti": [],
  "av_english": [],
  "av_vietnam": []
}
```

> `list_map` phải là danh sách số (mặc định `"0"`), `list_menu` phải đúng dạng `"Tên-số"` — nếu để rỗng client sẽ lỗi parse.
>
> `farm_code_data` **phải có** `quick-care` và `quick-buy-products` (lấy từ
> `getDefaultData` của upxu.net). Nếu để `{}`, client sẽ báo thiếu cấu hình
> `quick-buy-products`/`quick-care` và chức năng **Chăm farm** vào nông trại
> nhưng không làm gì.

## Model MLP

- File `mlp_model.bin` (~4 MB) chứa MLP train trên ~400 captcha thật + pseudo-label.
- Preprocess: lọc noise, canh vị trí theo reference, cắt 3 slot số + 1 slot từ.
- **Gating**: nếu một trong 4 ký tự có độ tin cậy < `min_confidence`, server trả **HTTP 503** (client báo lỗi, auto vẫn bật, không gửi pin sai). Chỉ gửi khi cả 4 ký tự đều chắc.
- Trên tập holdout 40 ảnh mới: raw **82.5%**, gating 0.98 → giải **62.5%** với **96% đúng**.
- Muốn tăng cover: thu thêm mẫu, gán nhãn, train lại MLP.

## Model CTC (mới nhất, khuyến nghị)

- File `ctc_model.bin` (~1,17 MB), 293.407 tham số: 4 lớp conv + MatMul + CTC.
  Model gốc `tools/crnn_custom.onnx` lấy từ gói Rust OCR; xác nhận quyền sử dụng
  trước khi phát hành ra ngoài.
- Input bitmap 100×20 → resize 160×32 → đọc thành chuỗi ký tự (`730bốn`) → map về 4 số.
- Không cần Python/PyTorch lúc chạy; inference thuần Go, nhúng trong binary.
- Trên 876 ảnh test: text đúng **98,29%**; map mờ + sửa 3 nhãn sai → **876/876 = 100%**.
- Gating (đã sửa 3 nhãn, map mờ):
  - `min_confidence = 0.6` → cover **89,6%**, precision **100%**
  - `min_confidence = 0.5` → cover **99,2%**, precision **99,8%**
- Tốc độ: ~**33–38 ms/ảnh** trên CPU 8 nhân (1 nhân ~100 ms). Đây là Go thuần;
  ONNX Runtime C++ nhanh hơn (~1,2 ms) nhưng cần CGO/thư viện ngoài.
- Cấu hình:

  ```json
  "solver": "ctc",
  "ctc_model_path": "ctc_model.bin",
  "min_confidence": 0.6
  ```

- Xuất lại model từ ONNX (cần `pip install onnx`):

  ```bash
  python3 tools/export_ctc.py \
      --model tools/crnn_custom.onnx \
      --dict tools/crnn_dict.txt \
      --out ctc_model.bin
  ```

- Nếu đổi `solver` sang `ctc` mà quên hạ `min_confidence`, cover sẽ thấp
  (0.95 chỉ còn ~49% ảnh được trả lời).

## Thu mẫu & train lại

```bash
# 1. Thu mẫu (không gửi đáp án)
./run.sh --collect

# 2. Tạo contact sheet để gán nhãn
python3 tools/make_sheets.py --count 400 --start 11

# 3. Gộp nhãn
python3 tools/merge_labels.py

# 4. Train
python3 tools/train_mlp.py --epochs 110 --out tools/model.npz

# 5. Xuất model
python3 tools/export_model.py --model tools/model.npz --out mlp_model.bin

# 6. Build lại
./build.sh
```

Chi tiết đầy đủ: [`docs/TRAINING.md`](docs/TRAINING.md).

## Kiểm thử

```bash
go test ./...          # protocol, OCR fixtures, end-to-end HTTP
./build.sh             # vet + test + build 3 nền tảng
```

Test end-to-end dùng fixture trong `internal/ocr/testdata/` và chạy qua đúng
pipeline AES → OCR → AES.

## Nối vào client

Sửa URL trong `avatar-la-pro/src/avatar/u3.java`:

```java
"http://upxu.net"  ->  "http://127.0.0.1:8686"
```

Nếu muốn thay cả backend khác (`getDefaultData`, `_getFishing`, ...) thì sửa thêm
trong `s6.java` / `vu.java` / các class tương ứng — nhưng hiện server này **chỉ** xử lý
captcha, các action khác nên để nguyên `upxu.net`.

## Bản Cloudflare Worker

Có bản chạy hoàn toàn trên Cloudflare Workers bằng TypeScript (không cần Go/Python),
cùng protocol AES và đã port đủ action: `deCaptcha`, `getDefaultData`,
`getPeriodCaptcha`, `getFishing`, `getAvData`, `saveAvData`.
Xem [`cf-woker-server/README.md`](cf-woker-server/README.md).

Lưu ý: model chạy ~100 ms CPU/ảnh nên cần **Workers Paid**; gói Free chỉ có
10 ms CPU/request và sẽ bị lỗi 1102 khi gửi dồn.

## Lưu ý

- **Windows SmartScreen**: exe không ký số → *More info → Run anyway*. AV có thể báo nhầm.
- Build Windows bằng `-H=windowsgui` nếu muốn ẩn console; khi đó nên xem log trong `logs/`.
- Muốn giữ server chạy nền: dùng `start /b captcha-server.exe` hoặc Task Scheduler.
- Captcha lạ/đổi font: kiểm tra `samples/` rồi train lại model; `captcha.bin` đặt cạnh exe
  sẽ được ưu tiên hơn bản nhúng, không cần build lại.
- Khi cần bật xác thực: thêm middleware kiểm tra `X-Api-Key` / `userName` trong
  `internal/api` — code đã tách sẵn chỗ này.

## Cấu trúc

```
captcha-server/
├── main.go              # khởi động, cờ dòng lệnh, banner
├── config.go            # đọc/tạo config.json
├── log.go               # log xoay theo ngày
├── embed.go             # nhúng captcha.bin, mlp_model.bin, ctc_model.bin
├── captcha.bin          # model template 4.652 byte
├── mlp_model.bin        # model MLP 4 MB
├── ctc_model.bin        # model CNN-CTC 1,17 MB
├── internal/protocol/   # AES-256-CBC + PKCS#7 + base64
├── internal/ocr/        # port app.fo: template matching
├── internal/ctc/        # CNN-CTC + decode + map từ -> số
├── internal/api/        # HTTP handler, rate limit, lưu samples
├── build.sh
└── dist/                # binary sau khi build
```
