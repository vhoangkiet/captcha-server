import { useCallback, useEffect, useRef, useState } from "react"
import { CircleAlert, LoaderCircle, RefreshCw, Timer } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { apiGet, apiPost, ApiError } from "@/lib/api"
import { formatDate, formatVND, statusLabel } from "@/lib/format"
import type { Order } from "@/lib/types"
import { cn } from "@/lib/utils"
import { CopyButton, formatCountdown, OrderStatusBadge, useNow } from "./helpers"

const TERMINAL = new Set(["paid", "expired", "cancelled", "refunded"])

function BankRow({
  label,
  value,
  mono = true,
  strong = false,
}: {
  label: string
  value: string
  mono?: boolean
  strong?: boolean
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <dt className="shrink-0 text-[13px] text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1.5 text-right">
        <span
          className={cn(
            "min-w-0 break-all text-sm text-foreground",
            mono && "data-num font-mono",
            strong && "font-semibold text-primary"
          )}
        >
          {value}
        </span>
        <CopyButton
          text={value}
          label={`Sao chép ${label.toLowerCase()}`}
          successMessage={`Đã chép ${label.toLowerCase()}.`}
          size="icon-sm"
          variant="ghost"
          className="size-8 shrink-0 text-muted-foreground hover:text-foreground"
        />
      </dd>
    </div>
  )
}

export function PaymentDialog({
  order,
  onClose,
  onPaid,
  onChanged,
}: {
  order: Order | null
  onClose: () => void
  onPaid: (order: Order) => void
  onChanged: () => void
}) {
  const open = order !== null
  const orderId = order?.id ?? null
  const [current, setCurrent] = useState<Order | null>(null)
  const [qrError, setQrError] = useState(false)
  const [checking, setChecking] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const handledRef = useRef<string | null>(null)

  // Đồng bộ đơn mở dialog (giữ thông tin thanh toán từ lúc tạo đơn).
  useEffect(() => {
    setCurrent(order)
    setQrError(false)
    setChecking(false)
    setCancelling(false)
    handledRef.current = null
  }, [order])

  const expiresAt = current?.expires_at ?? order?.expires_at ?? null
  const status = current?.status ?? order?.status ?? ""
  const isTerminal = TERMINAL.has(status)
  const now = useNow(open && !isTerminal, 1000)
  const remainingMs = expiresAt ? Math.max(0, Date.parse(expiresAt) - now) : 0
  const expiredByClock = Boolean(expiresAt) && remainingMs <= 0 && status === "pending"

  const checkNow = useCallback(async () => {
    if (!orderId || handledRef.current === orderId) return
    setChecking(true)
    try {
      const fresh = await apiGet<Order>(`/v1/orders/${encodeURIComponent(orderId)}`)
      setCurrent((prev) => ({ ...fresh, payment: fresh.payment ?? prev?.payment ?? order?.payment ?? null }))
      if (fresh.status === "paid") {
        handledRef.current = orderId
        toast.success("Thanh toán thành công. Gói đã được kích hoạt.")
        onPaid(fresh)
        onClose()
      } else if (fresh.status === "expired" || fresh.status === "cancelled" || fresh.status === "refunded") {
        handledRef.current = orderId
        toast.error(
          fresh.status === "expired"
            ? "Đơn đã hết hạn. Tạo đơn mới để thanh toán."
            : `Đơn đã ${statusLabel(fresh.status).toLowerCase()}.`
        )
        onChanged()
      }
    } catch (err) {
      // 401 đã được xử lý bởi listener toàn cục; lỗi tạm thời thì chờ vòng poll sau.
      if (!(err instanceof ApiError) || err.status !== 401) {
        // Giữ im lặng trong chế độ poll để không spam toast mỗi 5 giây.
      }
    } finally {
      setChecking(false)
    }
  }, [orderId, order?.payment, onPaid, onClose, onChanged])

  // Poll mỗi 5 giây khi dialog đang mở và đơn còn pending.
  useEffect(() => {
    if (!open || !orderId || status !== "pending") return
    const id = window.setInterval(() => {
      void checkNow()
    }, 5000)
    return () => window.clearInterval(id)
  }, [open, orderId, status, checkNow])

  async function handleCancel() {
    if (!orderId || cancelling) return
    setCancelling(true)
    try {
      await apiPost(`/v1/orders/${encodeURIComponent(orderId)}/cancel`, {})
      toast.success("Đã huỷ đơn hàng.")
      handledRef.current = orderId
      onChanged()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không huỷ được đơn. Thử lại sau.")
    } finally {
      setCancelling(false)
    }
  }

  const payment = current?.payment ?? order?.payment ?? null
  const amount = payment?.amount_vnd ?? current?.amount_vnd ?? order?.amount_vnd ?? 0
  const memo = payment?.memo ?? current?.code ?? order?.code ?? ""
  const showFailure = status === "expired" || status === "cancelled" || status === "refunded" || expiredByClock

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-2xl p-5 sm:max-w-md sm:p-6">
        <DialogHeader>
          <DialogTitle className="text-lg">
            Thanh toán đơn <span className="font-mono">{current?.code ?? order?.code ?? ""}</span>
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            Quét mã VietQR hoặc chuyển khoản đúng số tiền và nội dung bên dưới. Gói tự kích hoạt khi
            tiền vào tài khoản.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <OrderStatusBadge status={status || "pending"} />
            <p
              aria-live="polite"
              className={cn(
                "data-num flex items-center gap-1.5 font-mono text-sm",
                expiredByClock ? "font-semibold text-destructive" : "text-muted-foreground"
              )}
            >
              <Timer aria-hidden="true" className="size-4 shrink-0" />
              {expiredByClock ? "Đã hết hạn" : <>Hết hạn sau {formatCountdown(remainingMs)}</>}
            </p>
          </div>

          {showFailure ? (
            <Alert variant="destructive" className="border-destructive/40 bg-destructive/10 px-4 py-3.5">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>
                {status === "expired" || expiredByClock ? "Đơn đã hết hạn" : `Đơn ${statusLabel(status).toLowerCase()}`}
              </AlertTitle>
              <AlertDescription className="mt-1 text-destructive/90">
                Đơn này không thanh toán được nữa. Đóng dialog và tạo đơn mới ở mục Mua gói.
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <p className="data-num text-center font-mono text-[28px] leading-none font-semibold tracking-[-0.02em] text-primary">
                {formatVND(amount)}
              </p>

              {payment?.qr_url && !qrError ? (
                <img
                  src={payment.qr_url}
                  alt="Mã QR thanh toán VietQR"
                  width={400}
                  height={400}
                  onError={() => setQrError(true)}
                  className="mx-auto aspect-square w-52 max-w-full rounded-xl border border-border bg-white object-contain p-2"
                />
              ) : (
                <Alert className="border-chart-5/40 bg-chart-5/10 px-4 py-3.5">
                  <CircleAlert aria-hidden="true" className="text-chart-5" />
                  <AlertTitle>Không hiện được mã QR</AlertTitle>
                  <AlertDescription className="mt-1">
                    Hãy chuyển khoản theo thông tin ngân hàng bên dưới. Nội dung chuyển khoản phải là{" "}
                    <span className="font-mono font-semibold text-foreground">{memo}</span>.
                  </AlertDescription>
                </Alert>
              )}

              {payment ? (
                <dl className="divide-y divide-border rounded-xl border border-border bg-secondary/50 px-4">
                  <BankRow label="Ngân hàng" value={payment.bank_id || "—"} />
                  <BankRow label="Số tài khoản" value={payment.account_no || "—"} />
                  <BankRow label="Chủ tài khoản" value={payment.account_name || "—"} mono={false} />
                  <BankRow label="Số tiền" value={formatVND(payment.amount_vnd ?? amount)} />
                  <BankRow label="Nội dung chuyển khoản" value={memo || "—"} strong />
                </dl>
              ) : (
                <dl className="divide-y divide-border rounded-xl border border-border bg-secondary/50 px-4">
                  <BankRow label="Nội dung chuyển khoản" value={memo || "—"} strong />
                  <BankRow label="Số tiền" value={formatVND(amount)} />
                </dl>
              )}

              <p aria-live="polite" className="flex items-center justify-center gap-2 text-center text-[13px] text-muted-foreground">
                <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin text-accent-foreground" />
                Đang chờ thanh toán — tự kiểm tra mỗi 5 giây.
              </p>
              {expiresAt ? (
                <p className="text-center text-xs text-muted-foreground">
                  Đơn hết hạn lúc {formatDate(expiresAt)}
                </p>
              ) : null}
            </>
          )}
        </div>

        <DialogFooter className="-mx-5 -mb-5 mt-1 px-5 sm:-mx-6 sm:-mb-6 sm:px-6">
          {status === "pending" && !showFailure ? (
            <Button
              type="button"
              variant="outline"
              disabled={cancelling || checking}
              onClick={handleCancel}
              className="min-h-10"
            >
              {cancelling ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
              Huỷ đơn
            </Button>
          ) : null}
          <Button type="button" variant="ghost" onClick={onClose} className="min-h-10">
            Đóng
          </Button>
          {status === "pending" && !showFailure ? (
            <Button type="button" disabled={checking} onClick={() => void checkNow()} className="min-h-10">
              {checking ? (
                <LoaderCircle aria-hidden="true" className="animate-spin" />
              ) : (
                <RefreshCw aria-hidden="true" />
              )}
              Tôi đã chuyển khoản
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
