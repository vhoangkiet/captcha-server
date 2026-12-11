import { useCallback, useEffect, useState } from "react"
import { Ban, CheckCircle2, Eye, RotateCcw, Search } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { apiGet, apiPost } from "@/lib/api"
import { formatDate, formatVND } from "@/lib/format"
import type { Page, Plan } from "@/lib/types"
import {
  EmptyState,
  ErrorBox,
  Pagination,
  Spinner,
  StatusBadge,
  TableSkeleton,
  errMsg,
  shortId,
} from "./shared"

interface AdminOrder {
  id: string
  code: string
  user_id?: string | null
  username?: string | null
  plan_id: string
  plan_name?: string | null
  plan_code?: string | null
  amount_vnd: number
  status: string
  payment_method?: string | null
  payment_ref?: string | null
  created_at: string
  expires_at?: string | null
  paid_at?: string | null
  confirmed_by?: string | null
}

type ActionKind = "confirm" | "cancel" | "refund"

export function OrdersTab({
  plans,
  onChanged,
}: {
  plans: Plan[]
  onChanged: () => void
}) {
  const [items, setItems] = useState<AdminOrder[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [qInput, setQInput] = useState("")
  const [q, setQ] = useState("")
  const [status, setStatus] = useState("all")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionOrder, setActionOrder] = useState<AdminOrder | null>(null)
  const [actionKind, setActionKind] = useState<ActionKind>("confirm")
  const [paymentRef, setPaymentRef] = useState("")
  const [cancelSub, setCancelSub] = useState(true)
  const [detail, setDetail] = useState<AdminOrder | null>(null)

  const planMap = new Map(plans.map((p) => [p.id, p]))

  // API admin không trả username trong đơn — map user_id -> username từ danh sách user (tối đa 100).
  const [userMap, setUserMap] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    let cancelled = false
    apiGet<Page<{ id: string; username: string }>>("/v1/admin/users?page=1&page_size=100")
      .then((data) => {
        if (cancelled) return
        setUserMap(new Map((data.items ?? []).map((u) => [u.id, u.username])))
      })
      .catch(() => {
        // Không map được thì cột User hiển thị user_id rút gọn.
      })
    return () => {
      cancelled = true
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
      })
      if (q.trim()) params.set("q", q.trim())
      if (status !== "all") params.set("status", status)
      const data = await apiGet<Page<AdminOrder>>(`/v1/admin/orders?${params.toString()}`)
      setItems(data.items ?? [])
      setTotal(data.total ?? 0)
    } catch (err) {
      setError(errMsg(err, "Không tải được danh sách đơn hàng."))
      setItems([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, q, status])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  useEffect(() => {
    const t = setTimeout(() => {
      if (qInput !== q) {
        setQ(qInput)
        setPage(1)
      }
    }, 450)
    return () => clearTimeout(t)
  }, [qInput, q])

  function openAction(order: AdminOrder, kind: ActionKind) {
    setActionOrder(order)
    setActionKind(kind)
    setPaymentRef("")
    setCancelSub(true)
  }

  async function doAction() {
    if (!actionOrder) return
    setBusyId(actionOrder.id)
    try {
      if (actionKind === "confirm") {
        const ref = paymentRef.trim()
        await apiPost(
          `/v1/admin/orders/${actionOrder.id}/confirm`,
          ref ? { payment_ref: ref } : {}
        )
        toast.success(`Đã xác nhận đơn ${actionOrder.code}. Gói đã được kích hoạt.`)
      } else if (actionKind === "cancel") {
        await apiPost(`/v1/admin/orders/${actionOrder.id}/cancel`, {})
        toast.success(`Đã huỷ đơn ${actionOrder.code}.`)
      } else {
        await apiPost(`/v1/admin/orders/${actionOrder.id}/refund`, {
          cancel_subscription: cancelSub,
        })
        toast.success(`Đã hoàn tiền đơn ${actionOrder.code}.`)
      }
      setActionOrder(null)
      onChanged()
      setReloadKey((k) => k + 1)
    } catch (err) {
      toast.error(errMsg(err, "Thao tác thất bại."))
    } finally {
      setBusyId(null)
    }
  }

  const actionMeta =
    actionKind === "confirm"
      ? { title: "Xác nhận đã thanh toán", action: "Xác nhận thanh toán", destructive: false }
      : actionKind === "cancel"
        ? { title: "Huỷ đơn hàng?", action: "Huỷ đơn", destructive: true }
        : { title: "Hoàn tiền đơn hàng?", action: "Hoàn tiền", destructive: true }

  function planLabel(order: AdminOrder): string {
    if (order.plan_name) return order.plan_name
    const p = planMap.get(order.plan_id)
    if (p) return `${p.name} (${p.code})`
    if (order.plan_code) return order.plan_code
    return shortId(order.plan_id)
  }

  function userLabel(order: AdminOrder): string {
    if (order.username) return order.username
    if (order.user_id && userMap.has(order.user_id)) return userMap.get(order.user_id) as string
    return order.user_id ? shortId(order.user_id) : "—"
  }

  return (
    <section aria-label="Đơn hàng" className="min-w-0">
      <form
        className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
        onSubmit={(e) => {
          e.preventDefault()
          setQ(qInput)
          setPage(1)
        }}
      >
        <div className="min-w-0 flex-1 space-y-1.5 sm:min-w-[220px]">
          <Label htmlFor="admin-order-q">Tìm mã đơn / user</Label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="admin-order-q"
              name="q"
              type="search"
              autoComplete="off"
              placeholder="Nhập mã CAP… hoặc user…"
              className="h-11 pl-9 sm:h-9"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-order-status">Trạng thái</Label>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v)
              setPage(1)
            }}
          >
            <SelectTrigger id="admin-order-status" className="h-11 w-full sm:h-9 sm:w-[190px]">
              <SelectValue placeholder="Tất cả" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả trạng thái</SelectItem>
              <SelectItem value="pending">Chờ thanh toán</SelectItem>
              <SelectItem value="paid">Đã thanh toán</SelectItem>
              <SelectItem value="expired">Hết hạn</SelectItem>
              <SelectItem value="cancelled">Đã huỷ</SelectItem>
              <SelectItem value="refunded">Hoàn tiền</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-order-size">Mỗi trang</Label>
          <Select
            value={String(pageSize)}
            onValueChange={(v) => {
              setPageSize(Number(v))
              setPage(1)
            }}
          >
            <SelectTrigger id="admin-order-size" className="h-11 w-full sm:h-9 sm:w-[110px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="10">10</SelectItem>
              <SelectItem value="20">20</SelectItem>
              <SelectItem value="50">50</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" variant="outline" className="min-h-11 sm:min-h-9">
          <Search aria-hidden="true" />
          Tìm
        </Button>
      </form>

      <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
        {loading ? (
          <TableSkeleton cols={6} />
        ) : error ? (
          <div className="p-4">
            <ErrorBox
              title="Không tải được đơn hàng"
              message={error}
              onRetry={() => setReloadKey((k) => k + 1)}
            />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="Chưa có đơn nào khớp"
            body="Thử xoá từ khoá hoặc chọn trạng thái khác. Đơn chờ thanh toán sẽ hiện khi user tạo đơn mới."
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow className="border-border bg-secondary hover:bg-secondary">
                  <TableHead className="px-4">Mã đơn</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Gói</TableHead>
                  <TableHead>Số tiền</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Ngày tạo</TableHead>
                  <TableHead className="px-4 text-right">Hành động</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((order) => {
                  const busy = busyId === order.id
                  return (
                    <TableRow key={order.id} className="border-border">
                      <TableCell className="px-4">
                        <span className="font-mono font-medium text-foreground">{order.code}</span>
                        <span className="block font-mono text-[11px] text-muted-foreground">
                          {shortId(order.id)}
                        </span>
                      </TableCell>
                      <TableCell className="max-w-[160px] whitespace-normal">
                        <span className="block truncate" title={order.user_id ?? undefined}>
                          {userLabel(order)}
                        </span>
                        {order.user_id && userLabel(order) !== shortId(order.user_id) ? (
                          <span className="block font-mono text-[11px] text-muted-foreground">
                            {shortId(order.user_id)}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="whitespace-normal">{planLabel(order)}</TableCell>
                      <TableCell>
                        <span className="data-num font-mono font-medium">
                          {formatVND(order.amount_vnd)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={order.status} />
                      </TableCell>
                      <TableCell>
                        <span className="data-num font-mono text-xs whitespace-nowrap">
                          {formatDate(order.created_at)}
                        </span>
                        {order.paid_at ? (
                          <span className="block text-[11px] text-muted-foreground">
                            Đã trả {formatDate(order.paid_at)}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-4">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="min-h-9"
                            disabled={busy}
                            onClick={() => setDetail(order)}
                            aria-label={`Xem chi tiết đơn ${order.code}`}
                          >
                            <Eye aria-hidden="true" />
                            Chi tiết
                          </Button>
                          {order.status === "pending" ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                className="min-h-9"
                                disabled={busy}
                                onClick={() => openAction(order, "confirm")}
                              >
                                <CheckCircle2 aria-hidden="true" />
                                Xác nhận
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="min-h-9 text-destructive hover:text-destructive"
                                disabled={busy}
                                onClick={() => openAction(order, "cancel")}
                              >
                                <Ban aria-hidden="true" />
                                Huỷ
                              </Button>
                            </>
                          ) : null}
                          {order.status === "paid" ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-9 text-destructive hover:text-destructive"
                              disabled={busy}
                              onClick={() => openAction(order, "refund")}
                            >
                              <RotateCcw aria-hidden="true" />
                              Hoàn tiền
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            <div className="border-t border-border">
              <Pagination page={page} total={total} pageSize={pageSize} onPageChange={setPage} />
            </div>
          </>
        )}
      </div>

      {/* Action dialog */}
      <Dialog open={!!actionOrder} onOpenChange={(open) => !open && setActionOrder(null)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{actionMeta.title}</DialogTitle>
            <DialogDescription>
              {actionOrder ? (
                <>
                  Đơn <strong className="font-mono">{actionOrder.code}</strong> ·{" "}
                  {formatVND(actionOrder.amount_vnd)} · {planLabel(actionOrder)}.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          {actionKind === "confirm" ? (
            <div className="space-y-1.5">
              <Label htmlFor="order-payment-ref">Mã tham chiếu thanh toán (tuỳ chọn)</Label>
              <Input
                id="order-payment-ref"
                name="payment_ref"
                autoComplete="off"
                placeholder="VD: GD123456…"
                className="h-11 sm:h-9"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Để trống nếu không có mã. Gói sẽ được kích hoạt ngay sau khi xác nhận.
              </p>
            </div>
          ) : null}

          {actionKind === "cancel" ? (
            <p className="text-sm text-muted-foreground">
              Đơn sẽ chuyển sang trạng thái đã huỷ và user không thanh toán được nữa.
            </p>
          ) : null}

          {actionKind === "refund" ? (
            <div className="flex items-start gap-2.5">
              <Checkbox
                id="refund-cancel-sub"
                checked={cancelSub}
                onCheckedChange={(v) => setCancelSub(v === true)}
                className="mt-0.5"
              />
              <Label htmlFor="refund-cancel-sub" className="items-start leading-snug">
                <span>
                  Đồng thời huỷ subscription gắn với đơn này
                  <span className="block text-xs font-normal text-muted-foreground">
                    Bỏ chọn nếu chỉ ghi nhận hoàn tiền mà giữ nguyên gói đang chạy.
                  </span>
                </span>
              </Label>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 sm:min-h-9"
              onClick={() => setActionOrder(null)}
              disabled={busyId === actionOrder?.id}
            >
              Huỷ bỏ
            </Button>
            <Button
              type="button"
              variant={actionMeta.destructive ? "destructive" : "default"}
              className="min-h-11 sm:min-h-9"
              onClick={doAction}
              disabled={busyId === actionOrder?.id}
            >
              {busyId === actionOrder?.id ? <Spinner /> : null}
              {actionMeta.action}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Detail dialog */}
      <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>
              Chi tiết đơn{" "}
              <span className="font-mono">{detail?.code}</span>
            </DialogTitle>
            <DialogDescription>Thông tin đơn hàng lấy từ máy chủ lúc mở.</DialogDescription>
          </DialogHeader>
          {detail ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Trạng thái</dt>
                <dd className="mt-1">
                  <StatusBadge status={detail.status} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Số tiền</dt>
                <dd className="data-num mt-1 font-mono font-semibold">
                  {formatVND(detail.amount_vnd)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">User</dt>
                <dd className="mt-1 break-all">
                  {userLabel(detail)}
                  {detail.user_id ? (
                    <span className="block font-mono text-xs text-muted-foreground">{detail.user_id}</span>
                  ) : null}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Gói</dt>
                <dd className="mt-1 break-all">{planLabel(detail)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Ngày tạo</dt>
                <dd className="data-num mt-1 font-mono text-xs">{formatDate(detail.created_at)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Hết hạn thanh toán</dt>
                <dd className="data-num mt-1 font-mono text-xs">
                  {formatDate(detail.expires_at ?? null)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Đã thanh toán</dt>
                <dd className="data-num mt-1 font-mono text-xs">
                  {formatDate(detail.paid_at ?? null)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Phương thức</dt>
                <dd className="mt-1">{detail.payment_method || "—"}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-muted-foreground">Mã đơn (id)</dt>
                <dd className="mt-1 font-mono text-xs break-all">{detail.id}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Plan ID</dt>
                <dd className="mt-1 font-mono text-xs break-all">{detail.plan_id}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Payment ref</dt>
                <dd className="mt-1 font-mono text-xs break-all">{detail.payment_ref || "—"}</dd>
              </div>
            </dl>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 sm:min-h-9"
              onClick={() => setDetail(null)}
            >
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
