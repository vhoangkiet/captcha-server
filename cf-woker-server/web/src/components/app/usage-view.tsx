import { useEffect, useMemo, useState } from "react"
import { ChartColumn } from "lucide-react"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { apiGet } from "@/lib/api"
import { formatDay, formatNumber } from "@/lib/format"
import type { UsageDay } from "@/lib/types"
import { EmptyState, ErrorAlert, errorMessage, SectionHeading } from "./helpers"

type UsageResponse = { days: number; items: UsageDay[] }

const TOTALS: { label: string; key: keyof UsageDay }[] = [
  { label: "Tổng request", key: "requests" },
  { label: "Giải được", key: "solved" },
  { label: "Bỏ qua (skip)", key: "skipped" },
  { label: "Lỗi", key: "failed" },
]

export function UsageView() {
  const [items, setItems] = useState<UsageDay[]>([])
  const [days, setDays] = useState(30)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    apiGet<UsageResponse>("/v1/me/usage?days=30")
      .then((data) => {
        if (cancelled) return
        setItems(Array.isArray(data?.items) ? data.items : [])
        setDays(Number(data?.days ?? 30))
        setError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(errorMessage(err, "Không tải được lịch sử sử dụng."))
        setItems([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const totals = useMemo(() => {
    const sum = { requests: 0, solved: 0, skipped: 0, failed: 0 }
    for (const day of items) {
      sum.requests += Number(day.requests ?? 0)
      sum.solved += Number(day.solved ?? 0)
      sum.skipped += Number(day.skipped ?? 0)
      sum.failed += Number(day.failed ?? 0)
    }
    return sum
  }, [items])

  return (
    <section aria-label="Lịch sử sử dụng">
      <SectionHeading
        title="Sử dụng"
        description={`Request xử lý theo từng ngày trong ${days} ngày gần nhất. Quota tính theo tổng request đã xử lý.`}
      />

      {loading ? (
        <div aria-busy="true" className="space-y-2.5 rounded-xl border border-border bg-card p-4">
          <p className="font-mono text-xs text-muted-foreground">Đang tải lịch sử sử dụng…</p>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-5 w-full animate-pulse rounded bg-muted" />
          ))}
        </div>
      ) : error ? (
        <ErrorAlert
          title="Không tải được lịch sử sử dụng"
          message={error}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      ) : !items.length ? (
        <div className="rounded-xl border border-border bg-card">
          <EmptyState
            icon={ChartColumn}
            title="Chưa có lượt sử dụng nào"
            body="Client gửi captcha bằng API key thì số liệu theo ngày sẽ hiện ở đây."
          />
        </div>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {TOTALS.map((total) => (
              <div key={total.key} className="rounded-xl border border-border bg-card px-4 py-4">
                <dt className="text-xs text-muted-foreground">{total.label}</dt>
                <dd className="data-num mt-1 font-mono text-2xl font-semibold text-foreground">
                  {formatNumber(totals[total.key as keyof typeof totals])}
                </dd>
              </div>
            ))}
          </dl>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow className="border-border bg-secondary hover:bg-secondary">
                  <TableHead className="px-4">Ngày</TableHead>
                  <TableHead className="px-4 text-right">Request</TableHead>
                  <TableHead className="px-4 text-right">Giải được</TableHead>
                  <TableHead className="px-4 text-right">Bỏ qua</TableHead>
                  <TableHead className="px-4 text-right">Lỗi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...items]
                  .sort((a, b) => String(b.day).localeCompare(String(a.day)))
                  .map((day) => (
                    <TableRow key={day.day} className="border-border hover:bg-foreground/[0.02]">
                      <TableCell className="px-4 font-medium whitespace-nowrap text-foreground">
                        {formatDay(day.day)}
                      </TableCell>
                      <TableCell className="data-num px-4 text-right font-mono text-foreground">
                        {formatNumber(day.requests)}
                      </TableCell>
                      <TableCell className="data-num px-4 text-right font-mono text-chart-3">
                        {formatNumber(day.solved)}
                      </TableCell>
                      <TableCell className="data-num px-4 text-right font-mono text-chart-5">
                        {formatNumber(day.skipped)}
                      </TableCell>
                      <TableCell className="data-num px-4 text-right font-mono text-destructive">
                        {formatNumber(day.failed)}
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </div>

          <p className="text-xs leading-relaxed text-muted-foreground">
            “Bỏ qua” là request hệ thống không gửi đáp án khi captcha không đủ rõ. Request bỏ qua vẫn
            được ghi nhận trong lịch sử này.
          </p>
        </div>
      )}
    </section>
  )
}
