import {
  ArrowRight,
  ChevronDown,
  KeyRound,
  ShieldCheck,
  Zap,
} from "lucide-react"
import { Brand } from "@/components/brand"
import { DecodeConsole } from "@/components/decode-console"
import { PlanRail } from "@/components/plan-rail"
import { SiteHeader } from "@/components/site-header"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"

const CONTAINER = "mx-auto w-full max-w-[1180px] px-4 sm:px-5"

const FOCUS_RING =
  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"

const HERO_METRICS = [
  { value: "99%", label: "độ chính xác holdout" },
  { value: "112 ms", label: "độ trễ trung vị" },
  { value: "300", label: "lượt/ngày gói thử" },
] as const

const SIGNAL_ITEMS = [
  {
    key: "ĐỘ TRỄ",
    icon: Zap,
    title: "Giải trước khi bạn kịp bấm",
    body: "Trung vị 112 ms trên fixture holdout. Client không phải chờ thêm một lượt nhập mã.",
  },
  {
    key: "AN TOÀN",
    icon: ShieldCheck,
    title: "Không gửi đáp án sai",
    body: "Khi confidence thấp, hệ thống skip thay vì gửi sai cho nhân vật. Trạng thái skip hiện rõ trên dashboard.",
  },
  {
    key: "QUOTA",
    icon: KeyRound,
    title: "Key gắn tên nhân vật",
    body: "Mỗi key bound một username, quota ngày/tháng/phút hiển thị trực tiếp. Dán key vào client là chạy.",
  },
] as const

const STEPS = [
  {
    num: "01",
    title: "Đăng ký và dùng thử",
    body: "Tạo tài khoản, kích hoạt gói dùng thử 3 ngày, 300 lượt/ngày. Chưa cần thanh toán.",
  },
  {
    num: "02",
    title: "Mua gói phù hợp",
    body: "Chọn gói, chuyển khoản theo VietQR. Hệ thống tự kích hoạt khi tiền vào, không chờ duyệt tay.",
  },
  {
    num: "03",
    title: "Tạo key và dán vào client",
    body: (
      <>
        Tạo API key gắn tên nhân vật, copy key{" "}
        <code className="font-mono text-sm text-foreground">cap_…</code> và dán
        vào client J2ME.
      </>
    ),
  },
] as const

const FAQS = [
  {
    q: "Dùng thử có mất phí không?",
    a: "Không. Gói dùng thử 3 ngày miễn phí, 300 lượt/ngày. Mỗi tài khoản dùng thử một lần.",
  },
  {
    q: "Làm sao để thanh toán?",
    a: "Chuyển khoản ngân hàng theo QR VietQR, nội dung chuyển khoản là mã đơn (CAP…). Hệ thống tự kích hoạt khi tiền vào.",
  },
  {
    q: "API key dùng cho mấy nhân vật?",
    a: "Mỗi key gắn với một tên nhân vật (bound username). Có thể tạo nhiều key tuỳ gói — số key tối đa nằm trong bảng giá.",
  },
  {
    q: "Hết hạn mức thì sao?",
    a: "Client nhận lỗi rõ ràng (hết lượt ngày/tháng). Gia hạn hoặc nâng gói để tiếp tục chạy.",
  },
  {
    q: "Skip có tính vào quota không?",
    a: "Request skip vẫn được ghi nhận. Quota tính theo request đã xử lý, xem chi tiết trên dashboard.",
  },
] as const

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main"
        className={`sr-only z-[60] rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 ${FOCUS_RING}`}
      >
        Bỏ qua đến nội dung
      </a>

      <SiteHeader />

      <main id="main">
        {/* Hero bất đối xứng: chữ bên trái, decode console bên phải */}
        <section className="pt-10 pb-12 sm:pt-16 lg:pb-16">
          <div
            className={`${CONTAINER} grid items-start gap-10 lg:grid-cols-[7fr_5fr] xl:gap-12`}
          >
            <div>
              <p className="mb-4 font-mono text-xs tracking-[0.12em] text-muted-foreground">
                SIGNAL ROOM · DECODE CONSOLE
              </p>
              <h1 className="font-heading text-[clamp(34px,7vw,88px)] leading-[1.02] font-bold tracking-[-0.03em] text-balance">
                Captcha xong trước khi bạn kịp bấm.
              </h1>
              <p className="mt-5 max-w-[60ch] text-base leading-relaxed text-muted-foreground sm:text-lg">
                Dịch vụ giải captcha Avatar qua API key riêng cho từng nhân
                vật. Độ trễ thấp, không gửi đáp án sai khi confidence thấp,
                quota ngày/tháng/phút hiển thị trực tiếp trên dashboard.
              </p>

              <div className="mt-7 flex flex-wrap gap-3">
                <Button
                  asChild
                  size="lg"
                  className="h-11 px-5 text-[15px] sm:h-12 sm:px-6 sm:text-base"
                >
                  <a href="/app">
                    Dùng thử 3 ngày
                    <ArrowRight aria-hidden="true" />
                  </a>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="lg"
                  className="h-11 px-5 text-[15px] sm:h-12 sm:px-6 sm:text-base"
                >
                  <a href="#pricing">Xem bảng giá</a>
                </Button>
              </div>

              <Separator className="mt-8 max-w-[520px]" />

              <dl className="mt-5 grid max-w-[520px] grid-cols-3 gap-4 pt-1">
                {HERO_METRICS.map((metric) => (
                  <div key={metric.label} className="min-w-0">
                    <dd className="data-num font-mono text-xl font-semibold tracking-[-0.02em] text-foreground sm:text-2xl">
                      {metric.value}
                    </dd>
                    <dt className="mt-1 text-[11px] leading-snug text-muted-foreground sm:text-xs">
                      {metric.label}
                    </dt>
                  </div>
                ))}
              </dl>
            </div>

            <DecodeConsole />
          </div>
        </section>

        {/* Dải tín hiệu: một panel kẻ dọc, không chia card giống nhau */}
        <section id="signal" className="scroll-mt-28 py-6 sm:py-10 lg:scroll-mt-24">
          <div className={CONTAINER}>
            <h2 className="sr-only">Tín hiệu dịch vụ</h2>
            <div className="grid overflow-hidden rounded-xl border border-border bg-card md:grid-cols-3">
              {SIGNAL_ITEMS.map((item, index) => {
                const Icon = item.icon
                return (
                  <div
                    key={item.key}
                    className={
                      index < SIGNAL_ITEMS.length - 1
                        ? "border-b border-border px-5 py-6 sm:p-6 md:border-r md:border-b-0"
                        : "px-5 py-6 sm:p-6"
                    }
                  >
                    <p className="mb-2 flex items-center gap-1.5 font-mono text-[11px] tracking-[0.1em] text-primary">
                      <Icon aria-hidden="true" className="size-3.5" />
                      {item.key}
                    </p>
                    <h3 className="font-heading text-lg font-semibold tracking-[-0.01em]">
                      {item.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                      {item.body}
                    </p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* Bảng giá: rate rail trên desktop, danh sách trên mobile */}
        <section id="pricing" className="scroll-mt-28 py-12 sm:py-16 lg:scroll-mt-24">
          <div className={CONTAINER}>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
              <div className="max-w-[62ch]">
                <h2 className="font-heading text-[28px] leading-tight font-bold tracking-[-0.02em] sm:text-3xl">
                  Bảng giá
                </h2>
                <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                  Giá và hạn mức lấy trực tiếp từ hệ thống lúc bạn mở trang.
                  Thanh toán chuyển khoản VietQR, gói tự kích hoạt khi tiền
                  vào.
                </p>
              </div>
              <Button
                asChild
                variant="outline"
                className="min-h-11 px-4 sm:min-h-10"
              >
                <a href="/app">Tạo tài khoản</a>
              </Button>
            </div>

            <PlanRail />

            <p className="mt-4 font-mono text-xs leading-relaxed text-muted-foreground">
              Giá bằng VND. Gói trial = 0 ₫, kích hoạt ngay sau khi đăng ký —
              xem hạn mức từng gói trong bảng trên.
            </p>
          </div>
        </section>

        {/* 3 bước */}
        <section id="steps" className="scroll-mt-28 py-12 sm:py-16 lg:scroll-mt-24">
          <div className={CONTAINER}>
            <h2 className="font-heading text-[28px] leading-tight font-bold tracking-[-0.02em] sm:text-3xl">
              Cách bắt đầu
            </h2>
            <p className="mt-2 text-base text-muted-foreground">
              Từ đăng ký đến dán key vào client J2ME chỉ vài phút.
            </p>

            <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-6 lg:gap-10">
              {STEPS.map((step) => (
                <li
                  key={step.num}
                  className="flex items-start gap-4 border-t border-border pt-5"
                >
                  <span
                    aria-hidden="true"
                    className="data-num shrink-0 font-mono text-[28px] leading-none font-semibold text-primary"
                  >
                    {step.num}
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-heading text-base font-semibold tracking-[-0.01em]">
                      {step.title}
                    </h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                      {step.body}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-28 py-12 sm:py-16 lg:scroll-mt-24">
          <div className={CONTAINER}>
            <h2 className="font-heading text-[28px] leading-tight font-bold tracking-[-0.02em] sm:text-3xl">
              Câu hỏi thường gặp
            </h2>

            <div className="mt-8 flex max-w-[820px] flex-col gap-2.5">
              {FAQS.map((faq) => (
                <details
                  key={faq.q}
                  className="group rounded-xl border border-border bg-card px-5 py-4 transition-colors open:border-primary/40"
                >
                  <summary
                    className={`flex cursor-pointer list-none items-center justify-between gap-4 rounded-md text-[15px] font-semibold text-foreground [&::-webkit-details-marker]:hidden ${FOCUS_RING}`}
                  >
                    <span>{faq.q}</span>
                    <ChevronDown
                      aria-hidden="true"
                      className="size-4 shrink-0 text-primary transition-transform duration-200 group-open:rotate-180"
                    />
                  </summary>
                  <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                    {faq.a}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA cuối */}
        <section id="cta" className="pb-16 sm:pb-20">
          <div className={CONTAINER}>
            <Card className="scanline gap-0 rounded-2xl border border-border py-0 ring-0">
              <CardContent className="px-6 py-12 text-center sm:px-10 sm:py-14">
                <h2 className="font-heading mx-auto max-w-[24ch] text-[clamp(28px,4vw,40px)] leading-[1.08] font-bold tracking-[-0.02em] text-balance">
                  Sẵn sàng giải captcha tự động?
                </h2>
                <p className="mx-auto mt-3 max-w-[52ch] text-base leading-relaxed text-muted-foreground">
                  Tạo tài khoản, dùng thử 3 ngày miễn phí. Không cần thẻ —
                  chỉ cần một tên nhân vật cho key đầu tiên.
                </p>
                <div className="mt-7 flex justify-center">
                  <Button
                    asChild
                    size="lg"
                    className="h-12 px-6 text-base"
                  >
                    <a href="/app">
                      Tạo tài khoản
                      <ArrowRight aria-hidden="true" />
                    </a>
                  </Button>
                </div>
                <p className="data-num mt-4 font-mono text-xs text-muted-foreground">
                  300 lượt/ngày · 3 ngày · 1 API key
                </p>
              </CardContent>
            </Card>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div
          className={`${CONTAINER} flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-8 text-[13px] text-muted-foreground`}
        >
          <Brand />
          <nav aria-label="Điều hướng cuối trang" className="flex flex-wrap gap-x-5 gap-y-1">
            <a
              href="#signal"
              className={`rounded-md py-1 transition-colors hover:text-foreground ${FOCUS_RING}`}
            >
              Tín hiệu
            </a>
            <a
              href="#pricing"
              className={`rounded-md py-1 transition-colors hover:text-foreground ${FOCUS_RING}`}
            >
              Bảng giá
            </a>
            <a
              href="#faq"
              className={`rounded-md py-1 transition-colors hover:text-foreground ${FOCUS_RING}`}
            >
              FAQ
            </a>
          </nav>
          <p>© 2026 Captcha SaaS. Điều khoản &amp; Chính sách bảo mật.</p>
        </div>
      </footer>
    </div>
  )
}
