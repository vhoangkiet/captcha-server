import { useCallback, useEffect, useState } from "react"
import { Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
import { apiGet } from "@/lib/api"
import { formatDate } from "@/lib/format"
import type { AuditLog, Page } from "@/lib/types"
import { EmptyState, ErrorBox, Pagination, TableSkeleton, errMsg, shortId } from "./shared"

const PRESETS: { value: string; label: string }[] = [
  { value: "all", label: "Tất cả hành động" },
  { value: "payment_unmatched", label: "payment_unmatched" },
  { value: "payment_underpaid", label: "payment_underpaid" },
  { value: "payment_overpaid", label: "payment_overpaid" },
  { value: "payment_duplicate", label: "payment_duplicate" },
  { value: "payment_ambiguous", label: "payment_ambiguous" },
  { value: "payment_late", label: "payment_late" },
  { value: "order_confirmed", label: "order_confirmed" },
  { value: "order_cancelled", label: "order_cancelled" },
  { value: "order_refunded", label: "order_refunded" },
  { value: "settings_update", label: "settings_update" },
  { value: "user_status", label: "user_status" },
  { value: "password_reset", label: "password_reset" },
]

export function AuditTab() {
  const [items, setItems] = useState<AuditLog[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [preset, setPreset] = useState("all")
  const [actionInput, setActionInput] = useState("")
  const [action, setAction] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({
        page: String(page),
        page_size: String(pageSize),
      })
      const effective = action.trim() || (preset !== "all" ? preset : "")
      if (effective) params.set("action", effective)
      const data = await apiGet<Page<AuditLog>>(`/v1/admin/audit?${params.toString()}`)
      setItems(data.items ?? [])
      setTotal(data.total ?? 0)
    } catch (err) {
      setError(errMsg(err, "Không tải được nhật ký kiểm toán."))
      setItems([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, action, preset])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  useEffect(() => {
    const t = setTimeout(() => {
      if (actionInput !== action) {
        setAction(actionInput)
        setPage(1)
      }
    }, 450)
    return () => clearTimeout(t)
  }, [actionInput, action])

  return (
    <section aria-label="Nhật ký kiểm toán" className="min-w-0">
      <form
        className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
        onSubmit={(e) => {
          e.preventDefault()
          setAction(actionInput)
          setPage(1)
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="audit-preset">Lọc nhanh</Label>
          <Select
            value={preset}
            onValueChange={(v) => {
              setPreset(v)
              if (v !== "all") setActionInput("")
              setPage(1)
            }}
          >
            <SelectTrigger id="audit-preset" className="h-11 w-full sm:h-9 sm:w-[220px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRESETS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 flex-1 space-y-1.5 sm:min-w-[220px]">
          <Label htmlFor="audit-action">Action cụ thể</Label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="audit-action"
              name="action"
              autoComplete="off"
              placeholder="VD: payment_unmatched"
              className="h-11 pl-9 font-mono sm:h-9"
              value={actionInput}
              onChange={(e) => setActionInput(e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-size">Mỗi trang</Label>
          <Select
            value={String(pageSize)}
            onValueChange={(v) => {
              setPageSize(Number(v))
              setPage(1)
            }}
          >
            <SelectTrigger id="audit-size" className="h-11 w-full sm:h-9 sm:w-[110px]">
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
          Lọc
        </Button>
      </form>

      <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
        {loading ? (
          <TableSkeleton cols={6} />
        ) : error ? (
          <div className="p-4">
            <ErrorBox
              title="Không tải được nhật ký"
              message={error}
              onRetry={() => setReloadKey((k) => k + 1)}
            />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="Chưa có bản ghi nào khớp"
            body="Thử bỏ lọc action hoặc chuyển sang trang khác. Mọi thao tác admin đều được ghi lại tại đây."
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow className="border-border bg-secondary hover:bg-secondary">
                  <TableHead className="px-4">Thời gian</TableHead>
                  <TableHead>Người thực hiện</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Đối tượng</TableHead>
                  <TableHead>Chi tiết</TableHead>
                  <TableHead className="px-4">IP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((log) => (
                  <TableRow key={log.id} className="border-border">
                    <TableCell className="px-4">
                      <span className="data-num font-mono text-xs whitespace-nowrap">
                        {formatDate(log.created_at)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono text-xs" title={log.actor_id ?? undefined}>
                        {shortId(log.actor_id)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="rounded font-mono text-[11px]">
                        {log.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-[180px] whitespace-normal">
                      {log.target_type || log.target_id ? (
                        <span className="text-xs">
                          {log.target_type ? <span className="text-muted-foreground">{log.target_type}: </span> : null}
                          <span className="font-mono break-all">{shortId(log.target_id)}</span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-[280px] whitespace-normal">
                      <span className="text-xs break-words text-muted-foreground">
                        {log.detail || "—"}
                      </span>
                    </TableCell>
                    <TableCell className="px-4">
                      <span className="font-mono text-xs">{log.ip || "—"}</span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="border-t border-border">
              <Pagination page={page} total={total} pageSize={pageSize} onPageChange={setPage} />
            </div>
          </>
        )}
      </div>
    </section>
  )
}
