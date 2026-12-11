import { ArrowRight, CalendarDays, Check, Gauge, KeyRound, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { formatDate, formatNumber } from "@/lib/format"
import type { Me, QuotaBucket } from "@/lib/types"
import { cn } from "@/lib/utils"
import { isUnlimited, quotaPercent, StatusBadge } from "./helpers"

const PROGRESS_GRADIENT =
  "[&_[data-slot=progress-indicator]]:bg-[linear-gradient(90deg,var(--chart-1),var(--chart-2))]"

function QuotaMetric({
  label,
  bucket,
  hint,
}: {
  label: string
  bucket: QuotaBucket
  hint: string
}) {
  const unlimited = isUnlimited(bucket.limit)
  const percent = quotaPercent(bucket.used, bucket.limit)
  const exhausted = !unlimited && bucket.used >= bucket.limit
  return (
    <Card className="gap-3 rounded-xl border border-border py-5 ring-0">
      <CardHeader className="px-5">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="font-mono text-[11px] tracking-[0.1em] text-muted-foreground uppercase">
            {label}
          </CardTitle>
          <Gauge aria-hidden="true" className="size-4 shrink-0 text-primary" />
        </div>
      </CardHeader>
      <CardContent className="px-5">
        <p className="data-num font-mono text-[28px] leading-none font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
          {formatNumber(bucket.used)}
          <span className="text-base font-normal text-muted-foreground sm:text-lg">
            {" "}
            / {unlimited ? "Không giới hạn" : formatNumber(bucket.limit)}
          </span>
        </p>
        {unlimited ? (
          <p className="mt-3 text-sm text-muted-foreground">Không giới hạn lượt trong kỳ này.</p>
        ) : (
          <>
            <Progress
              value={percent}
              aria-label={`${label}: đã dùng ${formatNumber(bucket.used)} trên ${formatNumber(bucket.limit)} lượt, còn lại ${formatNumber(bucket.remaining)}`}
              className={cn("mt-3.5 h-2", PROGRESS_GRADIENT)}
            />
            <p className="mt-2.5 text-sm">
              {exhausted ? (
                <span className="font-medium text-destructive">Đã hết lượt — gia hạn để tiếp tục.</span>
              ) : (
                <span className="text-muted-foreground">
                  Còn lại{" "}
                  <span className="data-num font-mono font-medium text-chart-3">
                    {formatNumber(bucket.remaining)}
                  </span>{" "}
                  lượt
                </span>
              )}
            </p>
          </>
        )}
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  )
}

function ApiKeyMetric({ me }: { me: Me }) {
  const max = Number(me.subscription?.plan.max_api_keys ?? 0)
  const unlimited = !(max > 0)
  const percent = max > 0 ? Math.min(100, Math.round((me.api_key_count / max) * 100)) : 0
  const full = max > 0 && me.api_key_count >= max
  return (
    <Card className="gap-3 rounded-xl border border-border py-5 ring-0">
      <CardHeader className="px-5">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="font-mono text-[11px] tracking-[0.1em] text-muted-foreground uppercase">
            API key
          </CardTitle>
          <KeyRound aria-hidden="true" className="size-4 shrink-0 text-primary" />
        </div>
      </CardHeader>
      <CardContent className="px-5">
        <p className="data-num font-mono text-[28px] leading-none font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
          {formatNumber(me.api_key_count)}
          <span className="text-base font-normal text-muted-foreground sm:text-lg">
            {" "}
            / {unlimited ? "Không giới hạn" : formatNumber(max)}
          </span>
        </p>
        {unlimited ? (
          <p className="mt-3 text-sm text-muted-foreground">Gói hiện tại không đặt giới hạn số key.</p>
        ) : (
          <>
            <Progress
              value={percent}
              aria-label={`API key: đang dùng ${me.api_key_count} trên tối đa ${max} key`}
              className={cn("mt-3.5 h-2", PROGRESS_GRADIENT)}
            />
            <p className="mt-2.5 text-sm">
              {full ? (
                <span className="font-medium text-chart-5">Đã đạt số key tối đa của gói.</span>
              ) : (
                <span className="text-muted-foreground">
                  Còn tạo được{" "}
                  <span className="data-num font-mono font-medium text-chart-3">
                    {formatNumber(max - me.api_key_count)}
                  </span>{" "}
                  key
                </span>
              )}
            </p>
          </>
        )}
        <p className="mt-1 text-xs text-muted-foreground">Key đã thu hồi không tính vào hạn mức.</p>
      </CardContent>
    </Card>
  )
}

export function Overview({
  me,
  onGoPlans,
  onGoKeys,
  onGoGuide,
  onGoUsage,
}: {
  me: Me
  onGoPlans: () => void
  onGoKeys: () => void
  onGoGuide: () => void
  onGoUsage: () => void
}) {
  const sub = me.subscription
  const quota = me.quota

  if (!sub || !quota) {
    return (
      <Card className="scanline rounded-2xl border border-border py-0 ring-0">
        <CardContent className="px-5 py-10 sm:px-8 sm:py-12">
          <span
            aria-hidden="true"
            className="grid size-12 place-items-center rounded-lg bg-primary text-primary-foreground"
          >
            <Zap className="size-6" />
          </span>
          <h2 className="font-heading mt-5 max-w-[28ch] text-2xl leading-tight font-bold tracking-[-0.02em] text-balance sm:text-[28px]">
            Chưa có gói. Bắt đầu bằng trial 3 ngày.
          </h2>
          <p className="mt-3 max-w-[56ch] text-[15px] leading-relaxed text-muted-foreground">
            {me.trial_used
              ? "Tài khoản này đã dùng gói dùng thử. Chọn một gói trả phí bên dưới để kích hoạt quota và tạo API key gắn tên nhân vật."
              : "Kích hoạt gói dùng thử miễn phí 3 ngày để nhận quota và tạo API key đầu tiên. Chưa cần chuyển khoản."}
          </p>
          {me.api_key_count > 0 ? (
            <p className="data-num mt-3 font-mono text-xs text-muted-foreground">
              Đang có {formatNumber(me.api_key_count)} API key (cần gói active để dùng tiếp).
            </p>
          ) : null}
          <div className="mt-6 flex flex-wrap gap-2.5">
            <Button type="button" size="lg" className="min-h-11 px-5" onClick={onGoPlans}>
              {me.trial_used ? "Xem các gói" : "Dùng thử 3 ngày"}
              <ArrowRight aria-hidden="true" />
            </Button>
            <Button type="button" variant="outline" size="lg" className="min-h-11 px-5" onClick={onGoGuide}>
              Đọc hướng dẫn dán key
            </Button>
          </div>
          <p className="data-num mt-5 font-mono text-xs text-muted-foreground">
            300 lượt/ngày · 3 ngày · 1 API key — gói trial
          </p>
        </CardContent>
      </Card>
    )
  }

  const features = Array.isArray(sub.plan.features) ? sub.plan.features : []
  const minute = quota.minute

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <QuotaMetric label="Quota ngày" bucket={quota.daily} hint="Đặt lại theo ngày (Asia/Ho_Chi_Minh)." />
        <QuotaMetric label="Quota tháng" bucket={quota.monthly} hint="Tổng lượt trong tháng của gói." />
        <ApiKeyMetric me={me} />
      </div>

      <Card className="gap-0 rounded-xl border border-border py-0 ring-0">
        <CardHeader className="border-b border-border px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base font-bold">Gói hiện tại: {sub.plan.name}</CardTitle>
            <StatusBadge tone="success">Đang hoạt động</StatusBadge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-5 px-5 py-5 md:grid-cols-[1fr_auto]">
          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
            <div className="min-w-0">
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <CalendarDays aria-hidden="true" className="size-3.5" /> Ngày còn lại
              </dt>
              <dd className="data-num mt-1 font-mono text-xl font-semibold text-foreground">
                {formatNumber(sub.days_left)}
                <span className="text-sm font-normal text-muted-foreground"> ngày</span>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Hết hạn</dt>
              <dd className="mt-1 text-sm leading-snug font-medium break-words text-foreground">
                {formatDate(sub.expires_at)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Giới hạn mỗi phút</dt>
              <dd className="data-num mt-1 font-mono text-sm text-foreground">
                {formatNumber(minute.used)} /{" "}
                {isUnlimited(minute.limit) ? "Không giới hạn" : formatNumber(minute.limit)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Bắt đầu</dt>
              <dd className="mt-1 text-sm leading-snug font-medium break-words text-foreground">
                {formatDate(sub.starts_at)}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-start gap-2 md:justify-end">
            <Button type="button" variant="outline" className="min-h-10 px-4" onClick={onGoKeys}>
              <KeyRound aria-hidden="true" />
              API key
            </Button>
            <Button type="button" variant="outline" className="min-h-10 px-4" onClick={onGoUsage}>
              Xem sử dụng
            </Button>
            <Button type="button" className="min-h-10 px-4" onClick={onGoPlans}>
              Gia hạn / đổi gói
            </Button>
          </div>

          {features.length ? (
            <ul className="grid gap-1.5 border-t border-border pt-4 sm:grid-cols-2 md:col-span-2">
              {features.map((feature, index) => (
                <li key={`${feature}-${index}`} className="flex items-start gap-1.5 text-sm text-muted-foreground">
                  <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-chart-3" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
