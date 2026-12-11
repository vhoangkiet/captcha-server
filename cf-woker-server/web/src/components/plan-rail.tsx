import { useEffect, useState } from "react"
import { Check } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { apiGet } from "@/lib/api"
import { formatNumber, formatVND } from "@/lib/format"
import type { Plan } from "@/lib/types"
import { cn } from "@/lib/utils"

type PlansResponse = Plan[] | { items: Plan[] }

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

function isFeatured(plan: Plan): boolean {
  const code = String(plan.code ?? "").toLowerCase()
  const name = String(plan.name ?? "").toLowerCase()
  return code === "pro" || name === "pro"
}

function isTrial(plan: Plan): boolean {
  return (
    String(plan.code ?? "").toLowerCase() === "trial" ||
    Number(plan.price_vnd ?? 0) === 0
  )
}

function quotaLabel(value: number | null | undefined): string {
  const n = Number(value ?? 0)
  return n > 0 ? `${formatNumber(n)} lượt` : "Không giới hạn"
}

function rateLabel(value: number | null | undefined): string {
  const n = Number(value ?? 0)
  return n === 0 ? "Không giới hạn" : `${formatNumber(n)} lượt`
}

function planKey(plan: Plan, index: number): string {
  return plan.id || plan.code || `plan-${index}`
}

const ROWS: {
  label: string
  render: (plan: Plan) => string
  cellClassName?: string
}[] = [
  {
    label: "Giá",
    render: (plan) => formatVND(plan.price_vnd ?? 0),
    cellClassName:
      "font-mono text-lg font-semibold whitespace-nowrap text-primary tabular-nums",
  },
  {
    label: "Thời hạn",
    render: (plan) => `${formatNumber(plan.duration_days ?? 0)} ngày`,
  },
  {
    label: "Lượt / ngày",
    render: (plan) => quotaLabel(plan.daily_quota),
  },
  {
    label: "Lượt / tháng",
    render: (plan) => quotaLabel(plan.monthly_quota),
  },
  {
    label: "Rate / phút",
    render: (plan) => rateLabel(plan.rate_limit_per_min),
  },
  {
    label: "API key",
    render: (plan) => `${formatNumber(plan.max_api_keys ?? 0)} key`,
  },
]

function MobileStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="data-num mt-0.5 font-mono text-sm text-foreground">
        {value}
      </dd>
    </div>
  )
}

function PlanFeatures({ plan }: { plan: Plan }) {
  const features = Array.isArray(plan.features) ? plan.features : []
  if (!features.length) return null
  return (
    <ul className="space-y-1.5">
      {features.map((feature, index) => (
        <li
          key={`${feature}-${index}`}
          className="flex items-start gap-1.5 text-sm text-muted-foreground"
        >
          <Check
            aria-hidden="true"
            className="mt-0.5 size-3.5 shrink-0 text-chart-3"
          />
          <span>{feature}</span>
        </li>
      ))}
    </ul>
  )
}

export function PlanRail() {
  const [plans, setPlans] = useState<Plan[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false

    apiGet<PlansResponse>("/v1/plans")
      .then((data) => {
        if (cancelled) return
        const list = normalizePlans(data)
        setPlans(
          [...list].sort(
            (a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)
          )
        )
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(
          err instanceof Error
            ? err.message
            : "Không tải được bảng giá từ máy chủ."
        )
        setPlans([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [reloadKey])

  if (loading) {
    return (
      <div aria-busy="true">
        <p className="mb-3 font-mono text-xs text-muted-foreground">
          Đang tải bảng giá…
        </p>
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="border-b border-border bg-secondary px-4 py-3">
            <Skeleton className="h-4 w-44" />
          </div>
          {Array.from({ length: 4 }, (_, i) => (
            <div
              key={i}
              className="grid grid-cols-[minmax(88px,140px)_1fr_1fr] gap-4 border-b border-border px-4 py-3.5 last:border-b-0 sm:grid-cols-[160px_1fr_1fr_1fr]"
            >
              <Skeleton className="h-4 w-20 max-w-full" />
              <Skeleton className="h-4 w-24 max-w-full" />
              <Skeleton className="h-4 w-20 max-w-full" />
              <Skeleton className="hidden h-4 w-20 max-w-full sm:block" />
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <Alert
        variant="destructive"
        className="border-destructive/40 bg-destructive/10 px-4 py-4"
      >
        <AlertTitle>Không tải được bảng giá</AlertTitle>
        <AlertDescription className="mt-1 text-destructive/90">
          {error} Bảng giá lấy trực tiếp từ máy chủ — thử tải lại sau vài
          giây.
        </AlertDescription>
        <div className="mt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9 border-destructive/40"
            onClick={() => {
              setLoading(true)
              setError(null)
              setReloadKey((key) => key + 1)
            }}
          >
            Tải lại bảng giá
          </Button>
        </div>
      </Alert>
    )
  }

  if (!plans.length) {
    return (
      <Alert className="px-4 py-4">
        <AlertTitle>Chưa có gói nào đang bán</AlertTitle>
        <AlertDescription className="mt-1">
          Hệ thống chưa kích hoạt gói nào. Bạn vẫn có thể vào khu vực ứng
          dụng để xem trạng thái tài khoản và chờ bảng giá mở lại.
        </AlertDescription>
        <div className="mt-3">
          <Button asChild variant="outline" className="min-h-10 px-4">
            <a href="/app">Vào ứng dụng</a>
          </Button>
        </div>
      </Alert>
    )
  }

  const hasFeatures = plans.some(
    (plan) => Array.isArray(plan.features) && plan.features.length > 0
  )

  return (
    <>
      {/* Bảng giá trên tablet/desktop: rate rail với cột Pro nổi bật */}
      <div className="hidden overflow-hidden rounded-xl border border-border bg-card md:block">
        <Table>
          <TableHeader>
            <TableRow className="border-border bg-secondary hover:bg-secondary">
              <TableHead className="w-[160px] border border-border px-4 uppercase">
                Thuộc tính
              </TableHead>
              {plans.map((plan, index) => {
                const featured = isFeatured(plan)
                return (
                  <TableHead
                    key={planKey(plan, index)}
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
                        <Badge className="rounded font-mono text-[10px] tracking-[0.08em]">
                          PHỔ BIẾN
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
              <TableRow
                key={row.label}
                className="border-border hover:bg-foreground/[0.02]"
              >
                <TableCell className="border border-border px-4 py-3.5 text-[13px] whitespace-normal text-muted-foreground">
                  {row.label}
                </TableCell>
                {plans.map((plan, index) => {
                  const featured = isFeatured(plan)
                  return (
                    <TableCell
                      key={planKey(plan, index)}
                      className={cn(
                        "border border-border px-4 py-3.5 whitespace-normal",
                        featured && "border-primary bg-primary/[0.06]"
                      )}
                    >
                      <span
                        className={cn(
                          "data-num font-mono text-sm text-foreground",
                          row.cellClassName
                        )}
                      >
                        {row.render(plan)}
                      </span>
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}

            {hasFeatures ? (
              <TableRow
                key="features"
                className="border-border hover:bg-foreground/[0.02]"
              >
                <TableCell className="border border-border px-4 py-3.5 text-[13px] whitespace-normal text-muted-foreground">
                  Tính năng
                </TableCell>
                {plans.map((plan, index) => {
                  const featured = isFeatured(plan)
                  return (
                    <TableCell
                      key={planKey(plan, index)}
                      className={cn(
                        "border border-border px-4 py-3.5 whitespace-normal",
                        featured && "border-primary bg-primary/[0.06]"
                      )}
                    >
                      <PlanFeatures plan={plan} />
                    </TableCell>
                  )
                })}
              </TableRow>
            ) : null}

            <TableRow
              key="cta"
              className="border-border hover:bg-foreground/[0.02]"
            >
              <TableCell className="border border-border px-4 py-3.5 text-[13px] whitespace-normal text-muted-foreground">
                Bắt đầu
              </TableCell>
              {plans.map((plan, index) => {
                const featured = isFeatured(plan)
                return (
                  <TableCell
                    key={planKey(plan, index)}
                    className={cn(
                      "border border-border px-4 py-3.5 whitespace-normal",
                      featured && "border-primary bg-primary/[0.06]"
                    )}
                  >
                    <Button
                      asChild
                      variant={featured ? "default" : "outline"}
                      className="h-10 w-full px-3 whitespace-normal"
                    >
                      <a href="/app">
                        {isTrial(plan) ? "Dùng thử 3 ngày" : "Mua gói"}
                      </a>
                    </Button>
                  </TableCell>
                )
              })}
            </TableRow>
          </TableBody>
        </Table>
      </div>

      {/* Mobile: mỗi gói là một hàng dữ liệu xếp dọc, không phải bức tường card */}
      <div className="space-y-3 md:hidden">
        {plans.map((plan, index) => {
          const featured = isFeatured(plan)
          return (
            <Card
              key={planKey(plan, index)}
              className={cn(
                "gap-4 rounded-xl border border-border py-5 ring-0",
                featured && "border-primary bg-primary/[0.05]"
              )}
            >
              <CardHeader className="px-5">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base font-bold">
                    {plan.name || plan.code || "—"}
                  </CardTitle>
                  {featured ? (
                    <Badge className="rounded font-mono text-[10px] tracking-[0.08em]">
                      PHỔ BIẾN
                    </Badge>
                  ) : null}
                </div>
                {plan.description ? (
                  <p className="text-sm text-muted-foreground">
                    {plan.description}
                  </p>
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
                  <MobileStat
                    label="Lượt / ngày"
                    value={quotaLabel(plan.daily_quota)}
                  />
                  <MobileStat
                    label="Lượt / tháng"
                    value={quotaLabel(plan.monthly_quota)}
                  />
                  <MobileStat
                    label="Rate / phút"
                    value={rateLabel(plan.rate_limit_per_min)}
                  />
                  <MobileStat
                    label="API key"
                    value={`${formatNumber(plan.max_api_keys ?? 0)} key`}
                  />
                </dl>

                <PlanFeatures plan={plan} />

                <Button
                  asChild
                  variant={featured ? "default" : "outline"}
                  className="h-11 w-full px-4"
                >
                  <a href="/app">
                    {isTrial(plan) ? "Dùng thử 3 ngày" : "Mua gói"}
                  </a>
                </Button>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </>
  )
}
