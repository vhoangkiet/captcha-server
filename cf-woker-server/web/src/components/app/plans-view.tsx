import { useEffect, useState } from "react"
import { Check, LoaderCircle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { apiGet, apiPost } from "@/lib/api"
import { formatNumber, formatVND } from "@/lib/format"
import type { Me, Order, Plan } from "@/lib/types"
import { cn } from "@/lib/utils"
import { ErrorAlert, errorMessage, SectionHeading } from "./helpers"

function isFeatured(plan: Plan): boolean {
  const code = String(plan.code ?? "").toLowerCase()
  return code === "pro" || code === "popular"
}

function isTrialPlan(plan: Plan): boolean {
  return String(plan.code ?? "").toLowerCase() === "trial" || Number(plan.price_vnd ?? 0) === 0
}

function quotaLabel(value: number | null | undefined): string {
  const n = Number(value ?? 0)
  return n > 0 && n < 2147483647 ? `${formatNumber(n)} lượt` : "Không giới hạn"
}

function rateLabel(value: number | null | undefined): string {
  const n = Number(value ?? 0)
  return n === 0 || n >= 2147483647 ? "Không giới hạn" : `${formatNumber(n)} lượt`
}

function normalizePlans(data: unknown): Plan[] {
  if (Array.isArray(data)) return data as Plan[]
  if (
    data &&
    typeof data === "object" &&
    "items" in data &&
    Array.isArray((data as { items: unknown }).items)
  ) {
    return (data as { items: Plan[] }).items
  }
  return []
}

const ROWS: { label: string; render: (plan: Plan) => string; className?: string }[] = [
  {
    label: "Giá",
    render: (plan) => formatVND(plan.price_vnd ?? 0),
    className: "font-mono text-lg font-semibold whitespace-nowrap text-primary tabular-nums",
  },
  { label: "Thời hạn", render: (plan) => `${formatNumber(plan.duration_days ?? 0)} ngày` },
  { label: "Lượt / ngày", render: (plan) => quotaLabel(plan.daily_quota) },
  { label: "Lượt / tháng", render: (plan) => quotaLabel(plan.monthly_quota) },
  { label: "Rate / phút", render: (plan) => rateLabel(plan.rate_limit_per_min) },
  { label: "API key", render: (plan) => `${formatNumber(plan.max_api_keys ?? 0)} key` },
]

function PlanFeatures({ plan }: { plan: Plan }) {
  const features = Array.isArray(plan.features) ? plan.features : []
  if (!features.length) return null
  return (
    <ul className="space-y-1.5">
      {features.map((feature, index) => (
        <li key={`${feature}-${index}`} className="flex items-start gap-1.5 text-sm text-muted-foreground">
          <Check aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-chart-3" />
          <span>{feature}</span>
        </li>
      ))}
    </ul>
  )
}

function MobileStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="data-num mt-0.5 font-mono text-sm text-foreground">{value}</dd>
    </div>
  )
}

export function PlansView({
  me,
  onPayOrder,
  onOrderActivated,
}: {
  me: Me
  onPayOrder: (order: Order) => void
  onOrderActivated: () => void
}) {
  const [plans, setPlans] = useState<Plan[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [creatingId, setCreatingId] = useState<string | null>(null)
  const [buyError, setBuyError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    apiGet<unknown>("/v1/plans")
      .then((data) => {
        if (cancelled) return
        const list = normalizePlans(data)
        setPlans([...list].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)))
        setError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(errorMessage(err, "Không tải được danh sách gói từ máy chủ."))
        setPlans([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  async function handleBuy(plan: Plan) {
    const planId = plan.id || plan.code
    if (!planId || creatingId) return
    const active = me.subscription
    const switching = active && active.plan.id !== plan.id && active.plan.code !== plan.code
    if (switching && !window.confirm("Đổi gói sẽ huỷ số ngày còn lại của gói hiện tại. Tiếp tục?")) {
      return
    }
    setCreatingId(planId)
    setBuyError(null)
    try {
      const order = await apiPost<Order>("/v1/orders", { plan_id: planId })
      // Đơn 0đ (trial) / đã paid kích hoạt ngay — không mở dialog QR rỗng.
      if (order.status === "paid" || Number(order.amount_vnd ?? 0) === 0) {
        onOrderActivated()
        return
      }
      if (order.status === "pending") {
        onPayOrder({ ...order, plan_name: plan.name, plan_code: plan.code })
        return
      }
      setBuyError(`Đơn được tạo với trạng thái “${order.status}”. Kiểm tra mục Đơn hàng.`)
    } catch (err) {
      setBuyError(errorMessage(err, "Không tạo được đơn hàng. Thử lại sau vài giây."))
    } finally {
      setCreatingId(null)
    }
  }

  function buyButton(plan: Plan, className?: string) {
    const trial = isTrialPlan(plan)
    const creating = creatingId === (plan.id || plan.code)
    const trialUsed = trial && me.trial_used
    const isCurrent = me.subscription?.plan.id === plan.id || me.subscription?.plan.code === plan.code
    const label = trialUsed
      ? "Đã dùng trial"
      : creating
        ? "Đang tạo đơn…"
        : trial
          ? "Dùng thử 3 ngày"
          : isCurrent
            ? "Gia hạn gói này"
            : "Mua gói"
    return (
      <Button
        type="button"
        variant={isFeatured(plan) && !trialUsed ? "default" : "outline"}
        disabled={creating || trialUsed || !plan.id}
        onClick={() => void handleBuy(plan)}
        className={cn("h-11 w-full px-3 whitespace-normal", creatingId && !creating && "opacity-60", className)}
        aria-label={`${label} — gói ${plan.name || plan.code || ""}`}
      >
        {creating ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
        {label}
      </Button>
    )
  }

  return (
    <section aria-labelledby="plans-heading">
      <SectionHeading
        title="Mua gói / Gia hạn"
        description="Giá và hạn mức lấy trực tiếp từ hệ thống. Thanh toán chuyển khoản VietQR — gói tự kích hoạt khi tiền vào."
      />

      {buyError ? (
        <div className="mb-4">
          <ErrorAlert title="Chưa tạo được đơn" message={buyError} />
        </div>
      ) : null}

      {loading ? (
        <div aria-busy="true" className="space-y-3">
          <p className="font-mono text-xs text-muted-foreground">Đang tải danh sách gói…</p>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : error ? (
        <ErrorAlert
          title="Không tải được danh sách gói"
          message={error}
          onRetry={() => setReloadKey((k) => k + 1)}
          retryLabel="Tải lại danh sách gói"
        />
      ) : !plans.length ? (
        <ErrorAlert
          title="Chưa có gói nào đang bán"
          message="Hệ thống chưa kích hoạt gói nào. Quay lại sau hoặc liên hệ hỗ trợ."
          onRetry={() => setReloadKey((k) => k + 1)}
          retryLabel="Tải lại"
        />
      ) : (
        <>
          {/* Rate rail trên desktop */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow className="border-border bg-secondary hover:bg-secondary">
                  <TableHead className="w-[150px] border border-border px-4 uppercase">Thuộc tính</TableHead>
                  {plans.map((plan, index) => {
                    const featured = isFeatured(plan)
                    return (
                      <TableHead
                        key={plan.id || plan.code || index}
                        className={cn(
                          "border border-border px-4 py-3 align-top whitespace-normal",
                          featured && "border-primary bg-primary/[0.06]"
                        )}
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-sans text-[15px] font-bold tracking-normal text-foreground normal-case">
                            {plan.name || plan.code || "—"}
                          </span>
                          {featured ? (
                            <Badge className="rounded font-mono text-[10px] tracking-[0.08em]">PHỔ BIẾN</Badge>
                          ) : null}
                          {me.subscription?.plan.code === plan.code ? (
                            <Badge variant="outline" className="rounded border-chart-3/40 bg-chart-3/10 font-mono text-[10px] text-chart-3">
                              ĐANG DÙNG
                            </Badge>
                          ) : null}
                        </span>
                        {plan.description ? (
                          <span className="mt-1 block font-sans text-xs font-normal tracking-normal whitespace-normal text-muted-foreground normal-case">
                            {plan.description}
                          </span>
                        ) : null}
                      </TableHead>
                    )
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ROWS.map((row) => (
                  <TableRow key={row.label} className="border-border hover:bg-foreground/[0.02]">
                    <TableCell className="border border-border px-4 py-3.5 text-[13px] whitespace-normal text-muted-foreground">
                      {row.label}
                    </TableCell>
                    {plans.map((plan, index) => {
                      const featured = isFeatured(plan)
                      return (
                        <TableCell
                          key={plan.id || plan.code || index}
                          className={cn(
                            "border border-border px-4 py-3.5 whitespace-normal",
                            featured && "border-primary bg-primary/[0.06]"
                          )}
                        >
                          <span className={cn("data-num font-mono text-sm text-foreground", row.className)}>
                            {row.render(plan)}
                          </span>
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
                {plans.some((p) => Array.isArray(p.features) && p.features.length > 0) ? (
                  <TableRow key="features" className="border-border hover:bg-foreground/[0.02]">
                    <TableCell className="border border-border px-4 py-3.5 text-[13px] whitespace-normal text-muted-foreground">
                      Tính năng
                    </TableCell>
                    {plans.map((plan, index) => (
                      <TableCell
                        key={plan.id || plan.code || index}
                        className={cn(
                          "border border-border px-4 py-3.5 whitespace-normal",
                          isFeatured(plan) && "border-primary bg-primary/[0.06]"
                        )}
                      >
                        <PlanFeatures plan={plan} />
                      </TableCell>
                    ))}
                  </TableRow>
                ) : null}
                <TableRow key="cta" className="border-border hover:bg-foreground/[0.02]">
                  <TableCell className="border border-border px-4 py-3.5 text-[13px] whitespace-normal text-muted-foreground">
                    Bắt đầu
                  </TableCell>
                  {plans.map((plan, index) => (
                    <TableCell
                      key={plan.id || plan.code || index}
                      className={cn(
                        "border border-border px-4 py-3.5 whitespace-normal",
                        isFeatured(plan) && "border-primary bg-primary/[0.06]"
                      )}
                    >
                      {buyButton(plan, "h-10")}
                    </TableCell>
                  ))}
                </TableRow>
              </TableBody>
            </Table>
          </div>

          {/* Mobile: danh sách gói xếp dọc */}
          <div className="space-y-3 md:hidden">
            {plans.map((plan, index) => {
              const featured = isFeatured(plan)
              return (
                <Card
                  key={plan.id || plan.code || index}
                  className={cn(
                    "gap-4 rounded-xl border border-border py-5 ring-0",
                    featured && "border-primary bg-primary/[0.05]"
                  )}
                >
                  <CardHeader className="px-5">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base font-bold">{plan.name || plan.code || "—"}</CardTitle>
                      {featured ? (
                        <Badge className="rounded font-mono text-[10px] tracking-[0.08em]">PHỔ BIẾN</Badge>
                      ) : null}
                      {me.subscription?.plan.code === plan.code ? (
                        <Badge variant="outline" className="rounded border-chart-3/40 bg-chart-3/10 font-mono text-[10px] text-chart-3">
                          ĐANG DÙNG
                        </Badge>
                      ) : null}
                    </div>
                    {plan.description ? (
                      <p className="text-sm text-muted-foreground">{plan.description}</p>
                    ) : null}
                  </CardHeader>
                  <CardContent className="space-y-4 px-5">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="data-num font-mono text-2xl font-semibold text-primary">
                        {formatVND(plan.price_vnd ?? 0)}
                      </span>
                      <span className="text-sm text-muted-foreground">
                        / {formatNumber(plan.duration_days ?? 0)} ngày
                      </span>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-4">
                      <MobileStat label="Lượt / ngày" value={quotaLabel(plan.daily_quota)} />
                      <MobileStat label="Lượt / tháng" value={quotaLabel(plan.monthly_quota)} />
                      <MobileStat label="Rate / phút" value={rateLabel(plan.rate_limit_per_min)} />
                      <MobileStat label="API key" value={`${formatNumber(plan.max_api_keys ?? 0)} key`} />
                    </dl>
                    <PlanFeatures plan={plan} />
                    {buyButton(plan)}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </>
      )}

      <p className="mt-4 font-mono text-xs leading-relaxed text-muted-foreground">
        Giá bằng VND. Gói trial = 0 ₫, kích hoạt ngay — không mở màn hình thanh toán.
      </p>
      <span id="plans-heading" className="sr-only">
        Danh sách gói
      </span>
    </section>
  )
}
