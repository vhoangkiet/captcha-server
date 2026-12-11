import { CircleAlert, KeyRound, ShieldCheck, Zap } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { CopyButton, SectionHeading } from "./helpers"

const PAYLOAD_SNIPPET = `{
  "apiKey": "cap_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "userName": "ten_nhan_vat",
  "captchaText": "...chuoi bitmap 0/1..."
}`

const STEPS = [
  {
    num: "01",
    icon: KeyRound,
    title: "Kích hoạt gói và tạo API key",
    body: "Mua gói (hoặc dùng trial 3 ngày), rồi tạo API key gắn đúng tên nhân vật sẽ chạy client. Sao chép key đầy đủ ngay khi hệ thống hiện — key chỉ hiện một lần.",
  },
  {
    num: "02",
    icon: Zap,
    title: "Dán key vào client",
    body: "Thêm trường apiKey vào payload captcha trước khi mã hoá gửi lên máy chủ. Tên nhân vật trong userName phải khớp tên đã gắn với key (không phân biệt hoa thường).",
  },
  {
    num: "03",
    icon: ShieldCheck,
    title: "Theo dõi quota trên dashboard",
    body: "Quota ngày, tháng và số key hiển thị ở Tổng quan. Hết lượt ngày/tháng, gia hạn gói để client chạy tiếp — không cần tạo key mới.",
  },
] as const

export function GuideView({ onGoKeys, onGoPlans }: { onGoKeys: () => void; onGoPlans: () => void }) {
  return (
    <section aria-label="Hướng dẫn dán API key">
      <SectionHeading
        title="Hướng dẫn"
        description="Dán API key vào client J2ME chỉ gồm ba bước: tạo key, gắn vào payload, chạy và theo dõi quota."
      />

      <Alert className="mb-5 border-chart-5/40 bg-chart-5/10 px-4 py-3.5">
        <CircleAlert aria-hidden="true" className="text-chart-5" />
        <AlertTitle>Key chỉ hiện đầy đủ một lần</AlertTitle>
        <AlertDescription className="mt-1">
          Khi tạo key, hãy sao chép và lưu ở nơi an toàn ngay. Dashboard chỉ hiện tiền tố (ví dụ{" "}
          <span className="font-mono text-foreground">cap_ab12…</span>) nên không xem lại được key đã
          tạo. Mất key thì thu hồi và tạo key mới.
        </AlertDescription>
      </Alert>

      <ol className="grid gap-8 md:grid-cols-3 md:gap-6 lg:gap-10">
        {STEPS.map((step) => {
          const Icon = step.icon
          return (
            <li key={step.num} className="flex items-start gap-4 border-t border-border pt-5">
              <span
                aria-hidden="true"
                className="data-num shrink-0 font-mono text-[28px] leading-none font-semibold text-primary"
              >
                {step.num}
              </span>
              <div className="min-w-0">
                <h3 className="font-heading flex items-center gap-2 text-base font-semibold tracking-[-0.01em] text-foreground">
                  <Icon aria-hidden="true" className="size-4 shrink-0 text-accent-foreground" />
                  {step.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
              </div>
            </li>
          )
        })}
      </ol>

      <Card className="mt-8 gap-4 rounded-xl border border-border py-5 ring-0">
        <CardContent className="px-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-heading text-base font-semibold text-foreground">
              Payload gửi cho captcha
            </h3>
            <CopyButton
              text={PAYLOAD_SNIPPET}
              label="Sao chép mẫu payload"
              successMessage="Đã chép mẫu payload."
              className="min-h-9 px-3"
            />
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Thay <span className="font-mono text-foreground">apiKey</span> bằng key thật đã tạo,{" "}
            <span className="font-mono text-foreground">userName</span> bằng tên nhân vật đã gắn với
            key. Nếu không gắn được vào payload, có thể gửi kèm header{" "}
            <span className="font-mono text-foreground">X-Api-Key: cap_…</span>.
          </p>
          <pre className="mt-4 overflow-x-auto rounded-lg border border-border bg-secondary p-4 font-mono text-[13px] leading-relaxed text-foreground">
            {PAYLOAD_SNIPPET}
          </pre>

          <ul className="mt-4 space-y-1.5 text-sm leading-relaxed text-muted-foreground">
            <li>
              — Key gửi cho nhân vật khác sẽ bị từ chối (<span className="font-mono">ACCOUNT_MISMATCH</span>).
            </li>
            <li>
              — Hết lượt ngày/tháng thì client nhận lỗi rõ ràng; gia hạn ở mục Mua gói là chạy tiếp được.
            </li>
            <li>— Thu hồi key ở mục API key sẽ cắt quyền dùng của key đó ngay lập tức.</li>
          </ul>

          <div className="mt-5 flex flex-wrap gap-2.5 border-t border-border pt-5">
            <Button type="button" onClick={onGoKeys} className="min-h-10 px-4">
              <KeyRound aria-hidden="true" />
              Tạo API key
            </Button>
            <Button type="button" variant="outline" onClick={onGoPlans} className="min-h-10 px-4">
              Mua gói / dùng thử
            </Button>
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
