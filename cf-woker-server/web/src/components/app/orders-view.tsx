import { useEffect, useMemo, useState } from "react"
import { Ban, LoaderCircle, ReceiptText } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { apiGet, apiPost } from "@/lib/api"
import { formatDate, formatNumber, formatVND } from "@/lib/format"
import type { Order, Page, Plan } from "@/lib/types"
import {
  EmptyState,
  ErrorAlert,
  errorMessage,
  OrderStatusBadge,
  SectionHeading,
} from "./helpers"

export function OrdersView({
  refreshKey,
  onPayOrder,
  onGoPlans,
}: {
  refreshKey: number
  onPayOrder: (order: Order) => void
  onGoPlans: () => void
}) {
  const [orders, setOrders] = useState<Order[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [planNames, setPlanNames] = useState<Record<string, string>>({})
  const [payingId, setPayingId] = useState<string | null>(null)
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null)
  const [cancelling, setCancelling] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    apiGet<Page<Order>>("/v1/orders?page=1&page_size=20")
      .then((data) => {
        if (cancelled) return
        setOrders(Array.isArray(data?.items) ? data.items : [])
        setTotal(Number(data?.total ?? 0))
        setError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(errorMessage(err, "Không tải được danh sách đơn hàng."))
        setOrders([])
        setTotal(0)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey, refreshKey])

  useEffect(() => {
    let cancelled = false
    apiGet<unknown>("/v1/plans")
      .then((data) => {
        if (cancelled) return
        const list = (Array.isArray(data)
          ? data
          : ((data as { items?: Plan[] })?.items ?? [])) as Plan[]
        const map: Record<string, string> = {}
        for (const plan of list) {
          if (plan.id) map[plan.id] = plan.name || plan.code
          if (plan.code) map[plan.code] = plan.name || plan.code
        }
        setPlanNames(map)
      })
      .catch(() => {
        // Tên gói chỉ là hiển thị — fallback về plan_id nếu tải lỗi.
      })
    return () => {
      cancelled = true
    }
  }, [])

  function reload() {
    setReloadKey((k) => k + 1)
  }

  const pendingCount = useMemo(() => orders.filter((o) => o.status === "pending").length, [orders])

  async function handlePay(order: Order) {
    if (payingId) return
    setPayingId(order.id)
    try {
      const detail = await apiGet<Order>(`/v1/orders/${encodeURIComponent(order.id)}`)
      onPayOrder({ ...detail, plan_name: detail.plan_name ?? order.plan_name })
    } catch (err) {
      toast.error(errorMessage(err, "Không mở được đơn thanh toán. Thử lại sau."))
    } finally {
      setPayingId(null)
    }
  }

  async function handleCancel() {
    if (!cancelTarget || cancelling) return
    setCancelling(true)
    try {
      await apiPost(`/v1/orders/${encodeURIComponent(cancelTarget.id)}/cancel`, {})
      toast.success("Đã huỷ đơn hàng.")
      setCancelTarget(null)
      reload()
    } catch (err) {
      toast.error(errorMessage(err, "Không huỷ được đơn. Thử lại sau."))
    } finally {
      setCancelling(false)
    }
  }

  return (
    <section aria-label="Đơn hàng">
      <SectionHeading
        title="Đơn hàng"
        description="Đơn chờ thanh toán có thể mở lại để quét QR, hoặc huỷ bất cứ lúc nào."
        action={
          <Button type="button" variant="outline" onClick={onGoPlans} className="min-h-10 px-4">
            Mua gói mới
          </Button>
        }
      />

      {!loading && !error && total > 0 ? (
        <p className="data-num mb-3 font-mono text-xs text-muted-foreground" role="status">
          Tổng {formatNumber(total)} đơn{pendingCount > 0 ? ` · ${pendingCount} đang chờ thanh toán` : ""}
          {total > orders.length ? ` · hiển thị ${orders.length} đơn gần nhất` : ""}
        </p>
      ) : null}

      {loading ? (
        <div aria-busy="true" className="space-y-2.5 rounded-xl border border-border bg-card p-4">
          <p className="font-mono text-xs text-muted-foreground">Đang tải đơn hàng…</p>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-5 w-full animate-pulse rounded bg-muted" />
          ))}
        </div>
      ) : error ? (
        <ErrorAlert title="Không tải được đơn hàng" message={error} onRetry={reload} />
      ) : !orders.length ? (
        <div className="rounded-xl border border-border bg-card">
          <EmptyState
            icon={ReceiptText}
            title="Chưa có đơn hàng nào"
            body="Khi mua gói, đơn hàng và mã thanh toán sẽ hiện ở đây."
            action={
              <Button type="button" onClick={onGoPlans} className="min-h-10 px-4">
                Xem các gói
              </Button>
            }
          />
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="border-border bg-secondary hover:bg-secondary">
                <TableHead className="px-4">Mã đơn</TableHead>
                <TableHead className="px-4">Gói</TableHead>
                <TableHead className="px-4 text-right">Số tiền</TableHead>
                <TableHead className="px-4">Trạng thái</TableHead>
                <TableHead className="px-4">Ngày tạo</TableHead>
                <TableHead className="px-4">Hết hạn</TableHead>
                <TableHead className="px-4 text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => {
                const pending = order.status === "pending"
                const paying = payingId === order.id
                return (
                  <TableRow key={order.id} className="border-border hover:bg-foreground/[0.02]">
                    <TableCell className="data-num px-4 font-mono text-[13px] whitespace-nowrap text-foreground">
                      {order.code}
                    </TableCell>
                    <TableCell className="px-4 text-muted-foreground">
                      {order.plan_name || planNames[order.plan_id] || order.plan_id}
                    </TableCell>
                    <TableCell className="data-num px-4 text-right font-mono whitespace-nowrap text-foreground">
                      {formatVND(order.amount_vnd)}
                    </TableCell>
                    <TableCell className="px-4">
                      <OrderStatusBadge status={order.status} />
                    </TableCell>
                    <TableCell className="px-4 whitespace-nowrap text-muted-foreground">
                      {formatDate(order.created_at)}
                    </TableCell>
                    <TableCell className="px-4 whitespace-nowrap text-muted-foreground">
                      {pending ? formatDate(order.expires_at) : "—"}
                    </TableCell>
                    <TableCell className="px-4">
                      {pending ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            disabled={paying}
                            onClick={() => void handlePay(order)}
                            className="min-h-9 px-3"
                            aria-label={`Thanh toán đơn ${order.code}`}
                          >
                            {paying ? (
                              <LoaderCircle aria-hidden="true" className="animate-spin" />
                            ) : null}
                            Thanh toán
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={paying}
                            onClick={() => setCancelTarget(order)}
                            className="min-h-9 px-2.5"
                            aria-label={`Huỷ đơn ${order.code}`}
                          >
                            <Ban aria-hidden="true" />
                            Huỷ
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog
        open={cancelTarget !== null}
        onOpenChange={(next) => {
          if (!next && !cancelling) setCancelTarget(null)
        }}
      >
        <DialogContent className="rounded-2xl p-5 sm:max-w-md sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-lg">Huỷ đơn hàng?</DialogTitle>
            <DialogDescription className="leading-relaxed">
              Đơn <span className="font-mono text-foreground">{cancelTarget?.code}</span> trị giá{" "}
              <span className="font-mono text-foreground">
                {cancelTarget ? formatVND(cancelTarget.amount_vnd) : ""}
              </span>{" "}
              sẽ bị huỷ và không thanh toán được nữa. Bạn có thể tạo đơn mới bất cứ lúc nào.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="-mx-5 -mb-5 px-5 sm:-mx-6 sm:-mb-6 sm:px-6">
            <Button
              type="button"
              variant="ghost"
              disabled={cancelling}
              onClick={() => setCancelTarget(null)}
              className="min-h-10"
            >
              Giữ lại đơn
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={cancelling}
              onClick={() => void handleCancel()}
              className="min-h-10 bg-destructive px-4 text-destructive-foreground hover:bg-destructive/90"
            >
              {cancelling ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <Ban aria-hidden="true" />}
              {cancelling ? "Đang huỷ…" : "Huỷ đơn"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
