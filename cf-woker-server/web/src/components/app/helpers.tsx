import { useEffect, useState, type ReactNode } from "react"
import { Check, CircleAlert, Copy, LoaderCircle } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { copyText, statusLabel } from "@/lib/format"
import { cn } from "@/lib/utils"

export const FOCUS_RING =
  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

/** limit 0 (hoặc sentinel DB lớn) nghĩa là không giới hạn. */
export function isUnlimited(limit: number | null | undefined): boolean {
  const n = Number(limit ?? 0)
  return n <= 0 || n >= 2147483647
}

export function quotaPercent(used: number, limit: number): number {
  if (isUnlimited(limit)) return 0
  if (!Number.isFinite(used) || limit <= 0) return 0
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)))
}

export function formatCountdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "00:00"
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, "0")
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`
}

export function useNow(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(id)
  }, [active, intervalMs])
  return now
}

export function CopyButton({
  text,
  label = "Sao chép",
  successMessage = "Đã sao chép.",
  className,
  variant = "outline",
  size = "sm",
}: {
  text: string
  label?: string
  successMessage?: string
  className?: string
  variant?: "outline" | "ghost" | "secondary" | "default"
  size?: "sm" | "default" | "icon-sm" | "icon"
}) {
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!copied) return
    const id = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(id)
  }, [copied])

  async function handleCopy() {
    if (busy || !text) return
    setBusy(true)
    const ok = await copyText(text)
    setBusy(false)
    if (ok) {
      setCopied(true)
      toast.success(successMessage)
    } else {
      toast.error("Không sao chép được. Hãy chọn và sao chép thủ công.")
    }
  }

  const isIconOnly = size === "icon-sm" || size === "icon"
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      onClick={handleCopy}
      disabled={busy || !text}
      aria-label={isIconOnly ? label : undefined}
      className={className}
    >
      {busy ? (
        <LoaderCircle aria-hidden="true" className="animate-spin" />
      ) : copied ? (
        <Check aria-hidden="true" className="text-chart-3" />
      ) : (
        <Copy aria-hidden="true" />
      )}
      {isIconOnly ? null : copied ? "Đã chép" : label}
    </Button>
  )
}

type BadgeTone = "success" | "warning" | "danger" | "neutral" | "primary"

const TONE_CLASS: Record<BadgeTone, string> = {
  success: "border-chart-3/40 bg-chart-3/10 text-chart-3",
  warning: "border-chart-5/40 bg-chart-5/10 text-chart-5",
  danger: "border-destructive/40 bg-destructive/10 text-destructive",
  neutral: "border-border bg-secondary text-muted-foreground",
  primary: "border-primary/40 bg-primary/10 text-primary",
}

export function StatusBadge({
  tone,
  children,
  className,
}: {
  tone: BadgeTone
  children: ReactNode
  className?: string
}) {
  return (
    <Badge variant="outline" className={cn("rounded px-2", TONE_CLASS[tone], className)}>
      {children}
    </Badge>
  )
}

export function orderStatusTone(status: string): BadgeTone {
  switch (status) {
    case "paid":
      return "success"
    case "pending":
      return "warning"
    case "cancelled":
    case "expired":
    case "refunded":
      return "danger"
    default:
      return "neutral"
  }
}

export function OrderStatusBadge({ status }: { status: string }) {
  return (
    <StatusBadge tone={orderStatusTone(status)}>{statusLabel(status)}</StatusBadge>
  )
}

export function ApiKeyStatusBadge({ revoked }: { revoked: boolean }) {
  return revoked ? (
    <StatusBadge tone="danger">Đã thu hồi</StatusBadge>
  ) : (
    <StatusBadge tone="success">Đang hoạt động</StatusBadge>
  )
}

export function SectionHeading({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 max-w-[62ch]">
        <h2 className="font-heading text-xl font-bold tracking-[-0.02em] text-foreground sm:text-2xl">
          {title}
        </h2>
        {description ? (
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  )
}

export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: typeof Copy
  title: string
  body?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-start gap-3 px-5 py-10 sm:px-8">
      <span
        aria-hidden="true"
        className="grid size-11 place-items-center rounded-lg border border-border bg-secondary text-primary"
      >
        <Icon className="size-5" />
      </span>
      <h3 className="font-heading max-w-[36ch] text-lg leading-snug font-semibold text-balance text-foreground">
        {title}
      </h3>
      {body ? (
        <p className="max-w-[56ch] text-sm leading-relaxed text-muted-foreground">{body}</p>
      ) : null}
      {action ? <div className="mt-1 flex flex-wrap gap-2">{action}</div> : null}
    </div>
  )
}

export function ErrorAlert({
  title,
  message,
  onRetry,
  retryLabel = "Thử lại",
}: {
  title: string
  message: string
  onRetry?: () => void
  retryLabel?: string
}) {
  return (
    <Alert variant="destructive" className="border-destructive/40 bg-destructive/10 px-4 py-4">
      <CircleAlert aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="mt-1 text-destructive/90">{message}</AlertDescription>
      {onRetry ? (
        <div className="mt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-9 border-destructive/40"
            onClick={onRetry}
          >
            {retryLabel}
          </Button>
        </div>
      ) : null}
    </Alert>
  )
}
