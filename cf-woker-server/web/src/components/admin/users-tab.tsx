import { useCallback, useEffect, useState } from "react"
import { Ban, Copy, KeyRound, KeySquare, Package, Search, ShieldCheck, Unlock } from "lucide-react"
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
import { copyText, formatDate } from "@/lib/format"
import type { AdminUser, Page, Plan } from "@/lib/types"
import {
  EmptyState,
  ErrorBox,
  Pagination,
  RoleBadge,
  Spinner,
  StatusBadge,
  TableSkeleton,
  errMsg,
  shortId,
} from "./shared"

type ConfirmKind = "block" | "unblock" | "reset" | "role" | "revoke-keys"

export function UsersTab({
  plans,
  currentUserId,
  onChanged,
}: {
  plans: Plan[]
  currentUserId: string
  onChanged: () => void
}) {
  const [items, setItems] = useState<AdminUser[]>([])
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
  const [grantUser, setGrantUser] = useState<AdminUser | null>(null)
  const [grantPlanId, setGrantPlanId] = useState("")
  const [grantDays, setGrantDays] = useState("")
  const [confirmUser, setConfirmUser] = useState<AdminUser | null>(null)
  const [confirmKind, setConfirmKind] = useState<ConfirmKind>("block")
  const [tempPass, setTempPass] = useState<{ username: string; password: string } | null>(null)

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
      const data = await apiGet<Page<AdminUser>>(`/v1/admin/users?${params.toString()}`)
      setItems(data.items ?? [])
      setTotal(data.total ?? 0)
    } catch (err) {
      setError(errMsg(err, "Không tải được danh sách người dùng."))
      setItems([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [page, pageSize, q, status])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      if (qInput !== q) {
        setQ(qInput)
        setPage(1)
      }
    }, 450)
    return () => clearTimeout(t)
  }, [qInput, q])

  function openGrant(user: AdminUser) {
    const active = plans.filter((p) => p.active)
    setGrantPlanId((active[0] ?? plans[0])?.id ?? "")
    setGrantDays("")
    setGrantUser(user)
  }

  async function doGrant() {
    if (!grantUser || !grantPlanId) return
    setBusyId(grantUser.id)
    try {
      const body: Record<string, unknown> = { plan_id: grantPlanId }
      const days = Number(grantDays)
      if (grantDays.trim() && Number.isFinite(days) && days > 0) body.days = days
      await apiPost(`/v1/admin/users/${grantUser.id}/grant`, body)
      toast.success(`Đã cấp gói cho ${grantUser.username}.`)
      setGrantUser(null)
      onChanged()
      setReloadKey((k) => k + 1)
    } catch (err) {
      toast.error(errMsg(err, "Cấp gói thất bại."))
    } finally {
      setBusyId(null)
    }
  }

  async function doConfirm() {
    if (!confirmUser) return
    setBusyId(confirmUser.id)
    try {
      if (confirmKind === "block" || confirmKind === "unblock") {
        const next = confirmKind === "block" ? "blocked" : "active"
        await apiPost(`/v1/admin/users/${confirmUser.id}/status`, { status: next })
        toast.success(
          next === "blocked"
            ? `Đã khoá ${confirmUser.username}.`
            : `Đã mở khoá ${confirmUser.username}.`
        )
        setConfirmUser(null)
        onChanged()
        setReloadKey((k) => k + 1)
      } else if (confirmKind === "reset") {
        const res = await apiPost<{ temp_password: string }>(
          `/v1/admin/users/${confirmUser.id}/reset-password`,
          {}
        )
        const username = confirmUser.username
        setConfirmUser(null)
        setTempPass({ username, password: res.temp_password })
      } else if (confirmKind === "revoke-keys") {
        const res = await apiPost<{ ok: boolean; revoked: number }>(
          `/v1/admin/users/${confirmUser.id}/revoke-keys`,
          {}
        )
        toast.success(
          `Đã thu hồi ${res.revoked ?? 0} API key của ${confirmUser.username}.`
        )
        setConfirmUser(null)
        onChanged()
        setReloadKey((k) => k + 1)
      } else if (confirmKind === "role") {
        const nextRole = confirmUser.role === "admin" ? "user" : "admin"
        await apiPost(`/v1/admin/users/${confirmUser.id}/role`, { role: nextRole })
        toast.success(
          nextRole === "admin"
            ? `Đã nâng ${confirmUser.username} lên admin.`
            : `Đã hạ quyền ${confirmUser.username} xuống user.`
        )
        setConfirmUser(null)
        onChanged()
        setReloadKey((k) => k + 1)
      }
    } catch (err) {
      toast.error(errMsg(err, "Thao tác thất bại."))
    } finally {
      setBusyId(null)
    }
  }

  const confirmText =
    confirmKind === "block"
      ? { title: "Khoá tài khoản?", body: "Người dùng sẽ bị đăng xuất khỏi mọi thiết bị và không đăng nhập được.", action: "Khoá tài khoản" }
      : confirmKind === "unblock"
        ? { title: "Mở khoá tài khoản?", body: "Tài khoản sẽ đăng nhập lại được bình thường.", action: "Mở khoá" }
        : confirmKind === "reset"
          ? { title: "Đặt lại mật khẩu?", body: "Hệ thống tạo mật khẩu tạm mới, xoá mọi session. Mật khẩu tạm chỉ hiện một lần — hãy gửi ngay cho người dùng.", action: "Tạo mật khẩu tạm" }
          : confirmKind === "revoke-keys"
            ? { title: "Thu hồi toàn bộ API key?", body: "Mọi API key đang dùng sẽ bị thu hồi ngay và không dùng được nữa. Người dùng phải tạo key mới trong ứng dụng.", action: "Thu hồi key" }
            : {
              title: confirmUser?.role === "admin" ? "Hạ quyền xuống user?" : "Nâng lên admin?",
              body:
                confirmUser?.role === "admin"
                  ? "Người dùng sẽ mất quyền admin sau thao tác này."
                  : "Người dùng sẽ có toàn quyền quản trị hệ thống.",
              action: "Xác nhận đổi quyền",
            }

  return (
    <section aria-label="Người dùng" className="min-w-0">
      <form
        className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
        onSubmit={(e) => {
          e.preventDefault()
          setQ(qInput)
          setPage(1)
        }}
      >
        <div className="min-w-0 flex-1 space-y-1.5 sm:min-w-[220px]">
          <Label htmlFor="admin-user-q">Tìm theo tên hoặc email</Label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id="admin-user-q"
              name="q"
              type="search"
              autoComplete="off"
              placeholder="Nhập username hoặc email…"
              className="h-11 pl-9 sm:h-9"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-user-status">Trạng thái</Label>
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v)
              setPage(1)
            }}
          >
            <SelectTrigger id="admin-user-status" className="h-11 w-full sm:h-9 sm:w-[170px]">
              <SelectValue placeholder="Tất cả" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả trạng thái</SelectItem>
              <SelectItem value="active">Đang hoạt động</SelectItem>
              <SelectItem value="blocked">Bị khoá</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-user-size">Mỗi trang</Label>
          <Select
            value={String(pageSize)}
            onValueChange={(v) => {
              setPageSize(Number(v))
              setPage(1)
            }}
          >
            <SelectTrigger id="admin-user-size" className="h-11 w-full sm:h-9 sm:w-[110px]">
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
          <TableSkeleton cols={5} />
        ) : error ? (
          <div className="p-4">
            <ErrorBox
              title="Không tải được người dùng"
              message={error}
              onRetry={() => setReloadKey((k) => k + 1)}
            />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="Chưa có người dùng nào khớp"
            body="Thử xoá từ khoá tìm kiếm hoặc chọn trạng thái khác."
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow className="border-border bg-secondary hover:bg-secondary">
                  <TableHead className="px-4">Người dùng</TableHead>
                  <TableHead>Quyền</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Gói / hạn</TableHead>
                  <TableHead className="px-4 text-right">Hành động</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((user) => {
                  const isSelf = user.id === currentUserId
                  const busy = busyId === user.id
                  return (
                    <TableRow key={user.id} className="border-border">
                      <TableCell className="max-w-[240px] px-4 whitespace-normal">
                        <span className="block font-medium text-foreground">{user.username}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {user.email || "—"}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {shortId(user.id)} · {formatDate(user.created_at)}
                        </span>
                      </TableCell>
                      <TableCell>
                        <RoleBadge role={user.role} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={user.status} />
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {user.subscription ? (
                          <>
                            <span className="block font-medium">
                              {user.subscription.plan_name || user.subscription.plan_code || "—"}
                            </span>
                            <span className="data-num block font-mono text-xs text-muted-foreground">
                              Hết hạn {formatDate(user.subscription.expires_at)} · còn{" "}
                              {user.subscription.days_left}d
                            </span>
                          </>
                        ) : (
                          <span className="text-sm text-muted-foreground">Chưa có gói</span>
                        )}
                      </TableCell>
                      <TableCell className="px-4">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-9"
                            disabled={busy}
                            onClick={() => openGrant(user)}
                          >
                            <Package aria-hidden="true" />
                            Cấp gói
                          </Button>
                          {user.status === "blocked" ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-9"
                              disabled={busy || isSelf}
                              title={isSelf ? "Không tự mở khoá chính mình" : undefined}
                              onClick={() => {
                                setConfirmKind("unblock")
                                setConfirmUser(user)
                              }}
                            >
                              <Unlock aria-hidden="true" />
                              Mở khoá
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-9 text-destructive hover:text-destructive"
                              disabled={busy || isSelf}
                              title={isSelf ? "Không tự khoá chính mình" : undefined}
                              onClick={() => {
                                setConfirmKind("block")
                                setConfirmUser(user)
                              }}
                            >
                              <Ban aria-hidden="true" />
                              Khoá
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="min-h-9"
                            disabled={busy || isSelf}
                            title={isSelf ? "Không đặt lại mật khẩu của chính mình tại đây" : undefined}
                            onClick={() => {
                              setConfirmKind("reset")
                              setConfirmUser(user)
                            }}
                          >
                            <KeyRound aria-hidden="true" />
                            Mật khẩu
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="min-h-9 text-destructive hover:text-destructive"
                            disabled={busy}
                            onClick={() => {
                              setConfirmKind("revoke-keys")
                              setConfirmUser(user)
                            }}
                          >
                            <KeySquare aria-hidden="true" />
                            Thu hồi key
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="min-h-9"
                            disabled={busy || isSelf}
                            title={isSelf ? "Không tự đổi quyền của chính mình" : undefined}
                            onClick={() => {
                              setConfirmKind("role")
                              setConfirmUser(user)
                            }}
                          >
                            <ShieldCheck aria-hidden="true" />
                            {user.role === "admin" ? "Hạ quyền" : "Nâng admin"}
                          </Button>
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

      {/* Grant dialog */}
      <Dialog open={!!grantUser} onOpenChange={(open) => !open && setGrantUser(null)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Cấp / gia hạn gói</DialogTitle>
            <DialogDescription>
              {grantUser ? (
                <>
                  Chọn gói cho <strong>{grantUser.username}</strong>. Để trống số ngày thì dùng
                  thời hạn mặc định của gói.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="grant-plan">Gói</Label>
              <Select value={grantPlanId} onValueChange={setGrantPlanId} disabled={!plans.length}>
                <SelectTrigger id="grant-plan" className="h-11 w-full sm:h-9">
                  <SelectValue placeholder={plans.length ? "Chọn gói" : "Chưa có gói nào"} />
                </SelectTrigger>
                <SelectContent>
                  {plans.map((p) => (
                    <SelectItem key={p.id} value={p.id} disabled={!p.active}>
                      {p.name} ({p.code}){p.active ? "" : " — đã tắt"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!plans.length ? (
                <p className="text-xs text-muted-foreground">Chưa có gói trong hệ thống.</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="grant-days">Số ngày (tuỳ chọn)</Label>
              <Input
                id="grant-days"
                name="days"
                type="number"
                min={1}
                inputMode="numeric"
                placeholder="Mặc định theo gói"
                className="h-11 sm:h-9"
                value={grantDays}
                onChange={(e) => setGrantDays(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 sm:min-h-9"
              onClick={() => setGrantUser(null)}
              disabled={busyId === grantUser?.id}
            >
              Huỷ
            </Button>
            <Button
              type="button"
              className="min-h-11 sm:min-h-9"
              onClick={doGrant}
              disabled={!grantPlanId || busyId === grantUser?.id}
            >
              {busyId === grantUser?.id ? <Spinner /> : <Package aria-hidden="true" />}
              Cấp gói
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm dialog */}
      <Dialog open={!!confirmUser} onOpenChange={(open) => !open && setConfirmUser(null)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>{confirmText.title}</DialogTitle>
            <DialogDescription>
              {confirmUser ? (
                <>
                  {confirmText.body}{" "}
                  <strong>
                    {confirmUser.username}
                    {confirmUser.email ? ` (${confirmUser.email})` : ""}
                  </strong>
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 sm:min-h-9"
              onClick={() => setConfirmUser(null)}
              disabled={busyId === confirmUser?.id}
            >
              Huỷ
            </Button>
            <Button
              type="button"
              variant={
                confirmKind === "block" || confirmKind === "revoke-keys"
                  ? "destructive"
                  : "default"
              }
              className="min-h-11 sm:min-h-9"
              onClick={doConfirm}
              disabled={busyId === confirmUser?.id}
            >
              {busyId === confirmUser?.id ? <Spinner /> : null}
              {confirmText.action}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Temp password dialog — chỉ hiện 1 lần */}
      <Dialog open={!!tempPass} onOpenChange={(open) => !open && setTempPass(null)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Mật khẩu tạm mới</DialogTitle>
            <DialogDescription>
              Chỉ hiện một lần cho tài khoản <strong>{tempPass?.username}</strong>. Gửi ngay cho
              người dùng và nhắc đổi mật khẩu sau khi đăng nhập.
            </DialogDescription>
          </DialogHeader>
          <Alert className="border-[#ffb454]/60 bg-[#ffb454]/10 px-3 py-3 text-foreground">
            <AlertTitle>Mật khẩu tạm</AlertTitle>
            <AlertDescription className="mt-1 flex flex-wrap items-center gap-2 text-foreground">
              <code className="rounded-md bg-background px-2.5 py-1.5 font-mono text-base font-semibold break-all">
                {tempPass?.password}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-10"
                onClick={async () => {
                  if (!tempPass) return
                  const ok = await copyText(tempPass.password)
                  if (ok) toast.success("Đã sao chép mật khẩu tạm.")
                  else toast.error("Không sao chép được. Sao chép tay chuỗi trên.")
                }}
              >
                <Copy aria-hidden="true" />
                Sao chép
              </Button>
            </AlertDescription>
          </Alert>
          <DialogFooter>
            <Button
              type="button"
              className="min-h-11 sm:min-h-9"
              onClick={() => {
                toast.info("Đã đóng. Mật khẩu tạm sẽ không hiện lại.")
                setTempPass(null)
              }}
            >
              Đã lưu — đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
