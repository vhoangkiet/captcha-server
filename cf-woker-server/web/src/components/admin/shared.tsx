import { ChevronLeft, ChevronRight, Loader2, RefreshCw } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { statusLabel } from "@/lib/format"
import { cn } from "@/lib/utils"

export function errMsg(err: unknown, fallback = "Có lỗi xảy ra. Thử lại sau vài giây."): string {
  return err instanceof Error && err.message ? err.message : fallback
}

export function shortId(id: string | null | undefined): string {
  if (!id) return "—"
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-hidden="true" className={cn("size-4 animate-spin", className)} />
}

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  active: "default",
  paid: "default",
  pending: "outline",
  blocked: "destructive",
  expired: "secondary",
  cancelled: "secondary",
  refunded: "destructive",
  admin: "default",
  user: "outline",
}

export function StatusBadge({ status }: { status: string }) {
  const variant = STATUS_VARIANT[status] ?? "secondary"
  const extra =
    status === "pending"
      ? "border-[#ffb454]/60 text-[#ffb454]"
      : status === "active" || status === "paid"
        ? "bg-[#3ee6a8]/15 text-[#3ee6a8] border-[#3ee6a8]/30"
        : undefined
  return (
    <Badge variant={variant} className={cn("rounded font-mono text-[11px]", extra)}>
      {statusLabel(status)}
    </Badge>
  )
}

export function RoleBadge({ role }: { role: string }) {
  return (
    <Badge
      variant={role === "admin" ? "default" : "outline"}
      className="rounded font-mono text-[11px]"
    >
      {role === "admin" ? "Admin" : "User"}
    </Badge>
  )
}

export function ErrorBox({
  title,
  message,
  onRetry,
}: {
  title: string
  message: string
  onRetry?: () => void
}) {
  return (
    <Alert variant="destructive" className="border-destructive/40 bg-destructive/10 px-4 py-4">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="mt-1 text-destructive/90">{message}</AlertDescription>
      {onRetry ? (
        <div className="mt-3">
          <Button type="button" variant="outline" size="sm" className="min-h-10 border-destructive/40" onClick={onRetry}>
            <RefreshCw aria-hidden="true" />
            Tải lại
          </Button>
        </div>
      ) : null}
    </Alert>
  )
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="font-heading text-base font-semibold">{title}</p>
      <p className="mx-auto mt-1 max-w-[52ch] text-sm text-muted-foreground">{body}</p>
    </div>
  )
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div aria-busy="true" className="space-y-2 px-2 py-3">
      <p className="px-2 font-mono text-xs text-muted-foreground">Đang tải dữ liệu…</p>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex gap-3 px-2">
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  )
}

export function Pagination({
  page,
  total,
  pageSize,
  onPageChange,
}: {
  page: number
  total: number
  pageSize: number
  onPageChange: (page: number) => void
}) {
  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)))
  const safePage = Math.min(page, totalPages)
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <p className="data-num font-mono text-xs text-muted-foreground" aria-live="polite">
        {total} bản ghi · Trang {safePage}/{totalPages}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-10 px-3 sm:min-h-9"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          aria-label="Trang trước"
        >
          <ChevronLeft aria-hidden="true" />
          Trước
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-10 px-3 sm:min-h-9"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          aria-label="Trang sau"
        >
          Sau
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}

export function numInput(value: string, fallback = 0): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}
