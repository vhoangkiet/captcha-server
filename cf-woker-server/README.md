# Cloudflare Worker PoC — Captcha J2ME

Worker chạy **toàn bộ OCR bằng TypeScript** (không cần Python/Go), cùng protocol
AES-256-CBC + base64 với `captcha-server`.

## Kết quả đo

Chạy `npm run bench` trên 100 fixture holdout:

```
answer: 100/100 = 100.00%
latency: avg 98.6 ms | min 97.7 ms | max 108.0 ms
conf>=0.6: cover 90.0% | precision 100.00%
```

Chạy qua `wrangler dev` (workerd, cùng V8), gửi 100 request AES thật:

```
total 100 | ok 90 | skip 10 | wrong 0 | avg 112.5 ms/request
```

- Không sai ảnh nào trong số trả lời.
- 10 ảnh bị skip vì confidence < 0.6 (đúng như thiết kế gating).
- Bundle upload: **1.16 MiB** (gzip ~1.07 MiB).

## Quan trọng: cần Workers Paid

Model chạy ~100 ms CPU/ảnh. **Workers Free chỉ có 10 ms CPU/request**, nên sẽ bị
kill. Phải dùng **Workers Paid** (~$5/tháng, 30 giây CPU/request). Với traffic nhỏ,
$5/tháng là quá đủ.

### Đã deploy thử production

Custom domain: **`captcha.kietvh.io.vn`** (DNS + HTTP + HTTPS đều OK).

- `GET /healthz` trả 200 qua cả `http://` và `https://`.
- Một request `deCaptcha` đơn lẻ chạy đúng (`8988`).
- Gửi 50 request liên tiếp: `ok=7`, `skip=4`, `fail=39` với lỗi Cloudflare
  **1102 — Worker exceeded resource limits** (CPU limit).
- Kết luận: plan hiện tại đang giới hạn CPU ~10ms/request; model ~100ms. Cần
  **nâng lên Workers Paid** rồi deploy lại, không cần sửa code.

## Chạy local

```bash
cd cf-woker-server
npm install
npm run web:install  # cài React/Vite/shadcn
npm run dev          # build web + chạy http://localhost:8787
```

Test nhanh:

```bash
curl http://localhost:8787/healthz
```

Gửi request AES thật:

```bash
npm run smoke
```

## Deploy

```bash
cd cf-woker-server
npx wrangler login
npm run deploy
```

Sau khi deploy, Worker có URL `https://captcha-worker.<account>.workers.dev`
và custom domain `https://captcha.kietvh.io.vn` (HTTP cũng chạy).
Endpoint:

- `GET /healthz`
- `POST /` (hoặc `/deCaptcha`) — body base64 AES, JSON `{captchaText,...}`
- `POST /` với header `msgType: getDefaultData` — trả config tối thiểu, có
  `farmCodeData` (quick-care/quick-buy-products).

## Vấn đề HTTP của client J2ME

`*.workers.dev` **chỉ HTTPS**, trong khi client J2ME đang gọi `http://upxu.net`.
Có 2 cách:

1. **Sửa client sang HTTPS** rồi build lại jar — chỉ làm được nếu máy/emulator hỗ
   trợ TLS.
2. **Gắn custom domain** đã trỏ về Cloudflare, bật route cho Worker, tắt
   "Always Use HTTPS" để phục vụ HTTP port 80, rồi sửa URL client sang domain đó.

Không sửa client thì Worker không nhận được request, dù đã deploy.

## Test không sửa client: forward `upxu.net` sang Worker

`/etc/hosts` chỉ đổi hostname -> IP, **không đổi Host header / không forward
sang domain khác**. Muốn `http://upxu.net` đi vào Worker mà không sửa client,
dùng proxy local:

```bash
# /etc/hosts đã có: 127.0.0.1 upxu.net
sudo npx tsx forward-upxu-to-worker.ts
```

Proxy nhận request `Host: upxu.net`, đổi thành `captcha.kietvh.io.vn`, rồi
forward sang Worker.

Kết quả test free plan:

- 10 request cách nhau 1 giây: **7 đúng, 3 skip confidence thấp, 0 lỗi 1102**.
- 50 request dồn liên tục: **39 lỗi 1102** (Worker exceeded resource limits).

=> Free plan dùng được cho captcha lẻ tẻ, nhưng không chịu được burst. Muốn ổn
định thì Workers Paid.

Dừng proxy, quay lại Go local:

```bash
sudo fuser -k 80/tcp
cd ..
./run.sh 127.0.0.1:80
```

### Bản Windows không cần cài gì

`forward-proxy` được viết lại bằng Go (static), không cần Node/Python:

```bash
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" \
  -o dist/forward-proxy.exe ./go-server/forward-proxy
```

- File chạy: `forward-proxy.exe` (~5 MB, không dependency).
- Kèm `forward-proxy.bat` để tự xin quyền Administrator.
- Đóng gói sẵn: `dist/forward-proxy-windows.zip` (exe + bat + README).
- Trên Windows: sửa hosts `127.0.0.1 upxu.net`, chạy `forward-proxy.bat`
  bằng Run as administrator.
- CI cũng build exe này trong artifact `forward-proxy-windows` và file
  `forward-proxy-windows.zip` khi tạo release.

### Nếu proxy trả 403

403 là từ **Cloudflare**, không phải Worker (Worker trả 200/503). Các nguyên nhân
thường gặp:

- Bot Fight Mode / Browser Integrity Check chặn request J2ME (client không gửi
  `User-Agent`).
- WAF rule / Security Level / IP bị đánh dấu.
- Request không khớp Host/route (proxy đã đổi Host đúng).

Bản proxy mới:

- Luôn gửi `User-Agent` giống trình duyệt.
- Log thêm body lỗi khi upstream trả >= 400, ví dụ:
  `upstream 403 (client UA="..."): ...error code...`
- Thêm `Accept: */*` nếu thiếu.

Nếu vẫn 403, vào Cloudflare Dashboard → Security → Events, lọc host
`captcha.kietvh.io.vn`, xem Ray ID; tạm tắt Bot Fight Mode / Browser Integrity
Check hoặc tạo WAF skip rule cho host đó.

## Action đã port

Worker giờ xử lý đủ backend phụ của `captcha-server` (Go):

| `msgType` | Key AES | Request | Response |
|---|---|---|---|
| `deCaptcha` | key thô | JSON (AES) | `{status, captcha/message}` |
| `getDefaultData` | key thô | plain `"get"` | cấu hình auto |
| `getPeriodCaptcha` | `md5hex("_getPeriodCaptcha")` | `{time,...}` | `{time, message}` |
| `getFishing` | `md5hex("_getFishing")` | `{time,...}` | `{time, status, color2, message}` |
| `getAvData` | `md5hex("_getAvData")` | `{time,...}` | `{time, english[], vietnam[]}` |
| `saveAvData` | `md5hex("_saveAvData")` | `{time, question, answer, type}` | `{status:1}` |

- `getPeriodCaptcha` / `getFishing` / `getAvData` echo đúng `time` (ms) client gửi.
- `getAvData` base64 hoá `question`/`answer` bằng UTF-8 giống Go.
- Web Crypto không có MD5 nên Worker dùng MD5 thuần TypeScript (`src/md5.ts`) để tạo key.
- `deCaptcha` hỗ trợ `reply_mode` giống Go: `guess` (mặc định), `skip`/`collect`
  (503, không gửi đáp án), `disable` (lỗi trả `status:0`). Worker không lưu được
  sample ra đĩa; muốn thu mẫu thì chạy bản Go hoặc gắn R2/KV.

## Cấu hình bằng biến môi trường

Khai báo trong `wrangler.toml` mục `[vars]`, hoặc `npx wrangler secret put`
cho giá trị nhạy cảm:

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `AES_KEY` | key của client | Key 16/24/32 byte; sai độ dài sẽ fallback key mặc định. |
| `MIN_CONFIDENCE` | `0.6` | Ngưỡng gating CTC; thấp hơn → 503 (không gửi đáp án sai). |
| `REPLY_MODE` | `guess` | `guess`, `skip`, `collect`, `disable`. |
| `GAME_CONFIG` | — | JSON (camelCase) merge đè `getDefaultData` mặc định. |

Ví dụ `GAME_CONFIG`:

```json
{"mainNoti":"Chúc bạn cày cuốc vui vẻ!","farmCodeData":{"quick-care":[27,0,0],"quick-buy-products":[43,1,2]}}
```

`GET /healthz` trả thêm `reply_mode`, `uptime_seconds`, `requests`, `solved`,
`failed` và danh sách action.

## Test

```bash
npm run typecheck  # tsc --noEmit cho toàn bộ Worker + script
npm test           # MD5/AES/payload + SaaS unit/billing (không cần wrangler)
npm run dev        # cửa sổ 1
npm run smoke      # cửa sổ 2: gửi AES thật qua mọi action
npm run bench      # benchmark model CTC trên 100 fixture
```

`npm run smoke` kiểm tra `getDefaultData`, 4 action phụ (echo `time`, status,
giải mã base64) và một captcha thật. Có thể trỏ vào Worker đã deploy:

```bash
WORKER_URL=https://captcha.kietvh.io.vn SMOKE_API_KEY=cap_... npm run smoke
```

Khi `REQUIRE_AUTH=true`, đặt `SMOKE_API_KEY` để test captcha có auth; nếu không,
captcha sẽ trả `AUTH_REQUIRED` (các action game vẫn chạy).


## Cấu trúc

```
cf-woker-server/
├── ctc_model.bin       # copy từ ../ctc_model.bin
├── migrations/         # D1 schema + seed (0001_init, 0002_seed)
├── web/                # React + Vite + Tailwind v4 + shadcn/ui
│   ├── src/pages/      # landing, app, admin
│   ├── src/components/ # shadcn + custom components
│   └── public/fonts/   # Be Vietnam Pro + IBM Plex Mono (self-host)
├── web/dist/           # build output, Workers Assets serve thư mục này
├── src/model.ts        # parse CTC1 + conv/pool/matmul + CTC decode + map từ→số
├── src/index.ts        # Worker entry: routing, captcha, API, cron
├── src/config.ts       # đọc env, validate
├── src/lib/            # crypto, time, ids, http, validate, log
├── src/domain/         # user, apikey, subscription, billing, usage, audit, settings
├── src/application/    # auth, api-key, quota, order, activation, sepay, admin, stats
├── src/infrastructure/d1/ # repository D1
├── src/http/           # router, middleware, routes
├── src/md5.ts          # MD5 thuần TypeScript để derive key action phụ
├── src/protocol.ts     # AES-256-CBC + base64 + deriveKey
├── src/game.ts         # config + payload getDefaultData/getPeriodCaptcha/...
├── src/types.d.ts      # khai báo module *.bin
├── bench.ts            # benchmark Node (cùng V8)
├── test-actions.ts     # test MD5/AES/payload
├── test-saas-unit.ts   # test crypto/time/validate
├── test-saas-billing.ts# test order code/memo/HMAC
├── test-local.ts       # gửi request AES tới wrangler dev
├── forward-upxu-to-worker.ts
├── .dev.vars.example
├── tsconfig.json
├── wrangler.toml
└── package.json
```

Tài liệu SaaS: `../docs/CF_SAAS_PLAN.md`, `../docs/CF_SAAS_DEPLOY.md`,
`../docs/CF_SAAS_API.md`, `../docs/CF_CLIENT_APIKEY.md`, `../docs/CF_SELLING.md`.

Khi model thay đổi, copy lại:

```bash
cp ../ctc_model.bin ./ctc_model.bin
```

## SaaS mode (tài khoản, gói, thanh toán)

Bản `cf-woker-server` hiện hỗ trợ chế độ SaaS đầy đủ trên Cloudflare Workers:

- **D1 (SQLite)**: users, sessions, api_keys, plans, subscriptions, orders, usage_counters,
  usage_daily, audit_logs, settings, webhook_events.
- **Auth**: session cookie opaque (hash trong D1), PBKDF2 210k vòng.
- **API key**: `cap_` + 24 byte random, chỉ lưu SHA-256, plaintext hiện 1 lần, gắn `bound_username`.
- **Admin**: cùng bảng `users` (role admin), bootstrap bằng token một lần; trang `/admin`.
- **Web UI**: React + Vite + Tailwind v4 + shadcn/ui, font Be Vietnam Pro; landing `/`,
  dashboard khách `/app`, admin `/admin` (Workers Static Assets từ `web/dist`).
- **Thanh toán**: chuyển khoản + VietQR; SePay webhook tự xác nhận; admin xác nhận tay.
- **Cron**: mỗi 10 phút hết hạn đơn/session, dọn audit/webhook events.

Biến môi trường quan trọng:

- `REQUIRE_AUTH=false` cho local/smoke test (không bắt buộc key).
- `REQUIRE_AUTH=true` cho production (bắt buộc API key cho captcha).

Tài liệu chi tiết:

- Deploy: `docs/CF_SAAS_DEPLOY.md`
- API: `docs/CF_SAAS_API.md`
- Client J2ME gửi apiKey: `docs/CF_CLIENT_APIKEY.md`
- Vận hành/bán hàng: `docs/CF_SELLING.md`
- Plan gốc: `docs/CF_SAAS_PLAN.md`

Lệnh nhanh (local):

```bash
cd cf-woker-server
npm install
npm run web:install
npm run db:migrate:local
npm run dev          # build web + http://localhost:8787
npm run test:saas    # terminal khác, sau khi dev + REQUIRE_AUTH=true
```

Production:

```bash
npm run db:migrate:remote
npm run deploy
```
