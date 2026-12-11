# DESIGN.md — Captcha SaaS “Signal Room”

Nguồn tham khảo (đã đọc):
- Anthropic `frontend-design` skill: <https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md>
- Vercel Web Interface Guidelines: <https://vercel.com/design/guidelines>
- web.dev “Build agent-friendly websites”: <https://web.dev/articles/ai-agent-site-ux>

Mục tiêu: giao diện bán captcha **không giống template SaaS mặc định**. Sản phẩm là
một “phòng tín hiệu” giải mã captcha cho game Avatar; người dùng là gamer/auto user
và admin vận hành. Ưu tiên: hiểu ngay tốc độ + độ tin cậy + cách mua + cách dán key.

---

## 1. Hướng thẩm mỹ

**Signal Room / radar console**: nền blueprint navy, lưới tín hiệu mảnh, dữ liệu mono,
một điểm nhấn cam “signal” cho hành động, cyan cho dữ liệu sống. Không dùng tím, không
dùng gradient wash trang trí, không dùng acid-green đơn sắc, không dùng 4 card giống hệt nhau.

Từ ngữ hình ảnh: bảng decode, ô bitmap, scanline, số liệu, nhãn trạng thái, đường kẻ kỹ thuật.
Sản phẩm không phải “AI startup”, không phải “crypto dashboard”, không phải “game UI”.

---

## 2. Token

### Màu

| Token | Hex | Dùng cho |
|---|---|---|
| `--bg` | `#070b13` | nền trang |
| `--bg-alt` | `#0a111d` | band/section xen kẽ |
| `--surface` | `#0d1624` | panel/card |
| `--surface-2` | `#111e30` | input, header bảng, hover |
| `--line` | `#1c2b42` | viền 1px |
| `--line-strong` | `#2b4264` | viền focus/active |
| `--text` | `#eef5ff` | chữ chính |
| `--muted` | `#93a7c4` | chữ phụ |
| `--dim` | `#64748b` | metadata |
| `--signal` | `#ffb454` | CTA chính, điểm nhấn |
| `--signal-ink` | `#1b1205` | chữ trên CTA |
| `--cyan` | `#6ee7f9` | dữ liệu sống, link, focus |
| `--success` | `#3ee6a8` | solved/active |
| `--danger` | `#ff6b6b` | lỗi/nguy hiểm |
| `--warning` | `#ffd166` | cảnh báo |

Không dùng màu chỉ để báo trạng thái: luôn kèm text/icon.

### Typography

- Display/heading: **Be Vietnam Pro** (600/700), letter-spacing -0.03em, line-height 1.02–1.12.
- Body: **Be Vietnam Pro** (400/500), 15–17px, line-height 1.55; line length < 75ch.
- Data/label/mono: **IBM Plex Mono** (400/500/600), `font-variant-numeric: tabular-nums`.
- Font self-host tại `web/public/fonts/` (Be Vietnam Pro + IBM Plex Mono); `src/index.css` khai báo `@font-face`.
- Scale: 12, 13, 15, 17, 20, 24, 32, 44, clamp(44→64), clamp(64→88).

Không dùng all-caps cho label dài; chỉ dùng mono uppercase cho nhãn kỹ thuật ngắn
(ví dụ `DECODE`, `LIVE`, `QUOTA`) và không lặp ở mọi section.

### Spacing / shape

- Base 4px: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 96.
- Radius: chip 4, button/input 8, panel 12, hero console 16, pill 999.
- Viền 1px `--line`; shadow chỉ cho modal/backdrop. Không shadow mềm dưới mọi card.
- Container: 1180px; landing dùng lưới 12 cột, lệch có chủ đích.

### Motion

- 180ms cho hover/active, 320ms cho mở panel; easing `cubic-bezier(.2,.8,.2,1)`.
- Chỉ animate `transform`/`opacity`. Không `transition: all`.
- Một khoảnh khắc có chủ đích: scanline chạy qua decode console ở hero (6s loop).
- `prefers-reduced-motion: reduce` tắt scanline và mọi entrance.

---

## 3. Layout

### Landing `/`

```
┌────────────────────────────────────────────────────────────┐
│ header: brand + nav + CTA                                   │
├───────────────────────────────┬────────────────────────────┤
│ headline (7 cột)              │ DECODE CONSOLE (5 cột)      │
│ “Captcha xong trước khi       │ bitmap 10x20 + scanline     │
│  bạn kịp bấm.”                │ 8988  conf 0.982  112ms     │
│ subcopy + CTA + 3 số liệu     │ quota bar + trạng thái      │
├───────────────────────────────┴────────────────────────────┤
│ dải “tín hiệu” 3 mục, kẻ ngang, không card giống nhau       │
├────────────────────────────────────────────────────────────┤
│ bảng giá dạng rate rail: 1 gói featured, các gói còn lại    │
│ là hàng dữ liệu có quota/giá/CTA rõ                          │
├────────────────────────────────────────────────────────────┤
│ 3 bước (là sequence thật) + FAQ + CTA cuối + footer         │
└────────────────────────────────────────────────────────────┘
```

- Hero mở bằng **decode console**, không phải “big number + gradient”.
- Giá không dùng 4 card giống hệt; dùng một “rate rail”/bảng so sánh, gói Pro
  được đánh dấu bằng đường viền cam và nhãn `PHỔ BIẾN`.
- Không numbered eyebrow ở mọi section; chỉ 3 bước mới đánh số 01/02/03.
- Mobile 390px: hero stack, console lên trên hoặc dưới headline, bảng giá thành list.

### App `/app`

- Rail trái 230px: brand, trạng thái gói, nav; mobile chuyển thành tab ngang sticky.
- Main: header “Xin chào, {user}” + chip gói; 3 số liệu lớn (hạn ngày/tháng/key)
  dùng mono; progress bar mảnh; panel API key dạng bảng; panel đơn hàng.
- Trạng thái rỗng: “Chưa có gói. Bắt đầu bằng trial 3 ngày.” + CTA, không hiện
  progress `0 / Không giới hạn`.
- Trial/đơn 0đ: toast + refresh dashboard, không mở modal QR rỗng.

### Admin `/admin`

- “Control desk”: header stats 6 ô mảnh, tabs segmented, bảng dữ liệu dense.
- Bảng: header sticky, số mono, status chip có text, action buttons nhỏ.
- Settings chia 2 cột (Site/Bank, Features/SePay); cảnh báo bank chưa cấu hình
  là một dải cam, không phải toast biến mất.

---

## 4. Component rules

- `button`: 1 primary action/screen. Primary = cam, chữ tối. Secondary = viền.
- Focus: `:focus-visible` ring 2px cyan + offset 2px; không bỏ outline.
- Hit target ≥ 44px mobile, ≥ 24px desktop.
- `input`: label trên field, font ≥16px mobile, `autocomplete`, `name`.
- `table`: số dùng mono/tabular; hover row nhẹ; empty state có hướng dẫn.
- `progress`: track `--surface-2`, fill gradient cam→cyan; luôn có text `used / limit`.
- `modal`: backdrop tối, focus trap, Esc đóng, trả focus.
- `toast`: `aria-live="polite"`, success/error có text.
- `chip`: success/active, warning, danger, neutral; không chỉ màu.
- `skip link` + semantic landmarks + heading hierarchy.

---

## 5. Copy

- Tiếng Việt, câu ngắn, active voice.
- CTA nói đúng việc xảy ra: “Dùng thử 3 ngày”, “Tạo API key”, “Xác nhận đã thanh toán”.
- Không dùng: “Giải pháp tối ưu”, “Nâng tầm”, “Đột phá”, “Trải nghiệm tuyệt vời”.
- Giải thích kỹ thuật bằng việc người dùng làm được: “Dán key vào client”, “Key gắn tên nhân vật”.
- Empty/error: nói chuyện gì xảy ra + bước tiếp theo.

---

## 6. Quality floor (bắt buộc)

- Responsive 360 / 390 / 768 / 1440; không scroll ngang ngoài bảng có wrapper.
- Keyboard đi hết flow; focus visible; modal focus trap; Esc đóng.
- `prefers-reduced-motion` được tôn trọng.
- Contrast text ≥ 4.5:1; không truyền tải trạng thái chỉ bằng màu.
- Không inline `<script>`/`style=`; CSP `style-src 'self'`, `script-src 'self'`.
- Không CDN/font ngoài; font self-host.
- Không dùng `innerHTML` với dữ liệu server.
- Mọi async action có loading/disabled; lỗi hiển thị gần action.

---

## 7. Không được phá vỡ

- Giữ nguyên ID/class mà JS đang dùng, hoặc cập nhật JS tương ứng.
- Giữ endpoint/response shape hiện tại.
- Không đổi logic auth/quota/order/payment.
- Không thêm dependency/CDN.
