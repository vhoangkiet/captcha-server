import { useEffect, useState, type FormEvent } from "react"
import { CircleAlert, KeyRound, LoaderCircle, Plus, Trash } from "lucide-react"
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { apiDelete, apiGet, apiPost } from "@/lib/api"
import { formatDate, formatNumber } from "@/lib/format"
import type { ApiKey, ApiKeyCreated, Me } from "@/lib/types"
import {
  ApiKeyStatusBadge,
  CopyButton,
  EmptyState,
  ErrorAlert,
  errorMessage,
  SectionHeading,
} from "./helpers"

type KeysResponse = { items: ApiKey[] }

export function ApiKeysView({
  me,
  onKeysChanged,
  onGoPlans,
}: {
  me: Me
  onKeysChanged: () => void
  onGoPlans: () => void
}) {
  const [keys, setKeys] = useState<ApiKey[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [createOpen, setCreateOpen] = useState(false)
  const [label, setLabel] = useState("")
  const [bound, setBound] = useState("")
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const [createdKey, setCreatedKey] = useState<string | null>(null)

  const [revokeTarget, setRevokeTarget] = useState<ApiKey | null>(null)
  const [revoking, setRevoking] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    apiGet<KeysResponse>("/v1/me/api-keys")
      .then((data) => {
        if (cancelled) return
        setKeys(Array.isArray(data?.items) ? data.items : [])
        setError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(errorMessage(err, "Không tải được danh sách API key."))
        setKeys([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  function reload() {
    setReloadKey((k) => k + 1)
  }

  const maxKeys = Number(me.subscription?.plan.max_api_keys ?? 0)
  const activeCount = keys.filter((k) => !k.revoked_at).length
  const noKeysAllowed = maxKeys <= 0
  const reachedMax = !noKeysAllowed && activeCount >= maxKeys
  const noPlan = !me.subscription
  const canCreate = !noPlan && !noKeysAllowed && !reachedMax

  function closeCreateDialog() {
    setCreateOpen(false)
    // Plaintext chỉ sống trong lúc dialog mở — đóng là xoá khỏi bộ nhớ UI.
    setCreatedKey(null)
    setCreateError(null)
    setCreating(false)
  }

  function openCreateDialog() {
    setLabel("")
    setBound("")
    setCreateError(null)
    setCreatedKey(null)
    setCreateOpen(true)
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (creating) return
    const boundName = bound.trim()
    if (!boundName) {
      setCreateError("Nhập tên nhân vật gắn với key này.")
      return
    }
    if (/\s/.test(boundName)) {
      setCreateError("Tên nhân vật không được chứa khoảng trắng.")
      return
    }
    setCreating(true)
    setCreateError(null)
    try {
      const res = await apiPost<ApiKeyCreated>("/v1/me/api-keys", {
        label: label.trim() || null,
        bound_username: boundName || null,
      })
      setCreatedKey(res.key)
      toast.success("Đã tạo API key.")
      reload()
      onKeysChanged()
    } catch (err) {
      setCreateError(errorMessage(err, "Không tạo được API key. Thử lại sau vài giây."))
    } finally {
      setCreating(false)
    }
  }

  async function handleRevoke() {
    if (!revokeTarget || revoking) return
    setRevoking(true)
    try {
      await apiDelete(`/v1/me/api-keys/${encodeURIComponent(revokeTarget.id)}`)
      toast.success("Đã thu hồi API key.")
      setRevokeTarget(null)
      reload()
      onKeysChanged()
    } catch (err) {
      toast.error(errorMessage(err, "Không thu hồi được key. Thử lại sau."))
    } finally {
      setRevoking(false)
    }
  }

  return (
    <section aria-label="API key">
      <SectionHeading
        title="API key"
        description="Mỗi key gắn với một tên nhân vật. Dán key đầy đủ vào client (trường apiKey) — trên dashboard chỉ hiện tiền tố."
        action={
          <Button
            type="button"
            disabled={!canCreate}
            onClick={openCreateDialog}
            className="min-h-10 px-4"
            aria-describedby={!canCreate ? "api-key-create-note" : undefined}
          >
            <Plus aria-hidden="true" />
            Tạo API key
          </Button>
        }
      />

      {noPlan ? (
        <Alert className="mb-4 border-chart-5/40 bg-chart-5/10 px-4 py-3.5">
          <CircleAlert aria-hidden="true" className="text-chart-5" />
          <AlertTitle>Chưa có gói active</AlertTitle>
          <AlertDescription className="mt-1">
            Cần kích hoạt gói (kể cả trial) mới tạo được API key.
          </AlertDescription>
          <div className="mt-3">
            <Button type="button" variant="outline" size="sm" className="min-h-9" onClick={onGoPlans}>
              Xem các gói
            </Button>
          </div>
        </Alert>
      ) : noKeysAllowed ? (
        <p id="api-key-create-note" className="mb-4 text-sm text-chart-5" role="status">
          Gói hiện tại không cho phép tạo API key. Liên hệ admin nếu bạn cần key.
        </p>
      ) : reachedMax ? (
        <p id="api-key-create-note" className="mb-4 text-sm text-chart-5" role="status">
          Đã đạt {formatNumber(maxKeys)} key tối đa của gói {me.subscription?.plan.name}. Thu hồi một
          key cũ hoặc nâng gói để tạo thêm.
        </p>
      ) : null}

      {loading ? (
        <div aria-busy="true" className="space-y-2.5 rounded-xl border border-border bg-card p-4">
          <p className="font-mono text-xs text-muted-foreground">Đang tải API key…</p>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-5 w-full animate-pulse rounded bg-muted" />
          ))}
        </div>
      ) : error ? (
        <ErrorAlert title="Không tải được API key" message={error} onRetry={reload} />
      ) : !keys.length ? (
        <div className="rounded-xl border border-border bg-card">
          <EmptyState
            icon={KeyRound}
            title="Chưa có API key nào"
            body="Tạo key đầu tiên, gắn với tên nhân vật, rồi dán key vào client. Key đầy đủ chỉ hiện một lần khi tạo."
            action={
              canCreate ? (
                <Button type="button" onClick={openCreateDialog} className="min-h-10 px-4">
                  <Plus aria-hidden="true" />
                  Tạo API key đầu tiên
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="border-border bg-secondary hover:bg-secondary">
                <TableHead className="px-4">Tiền tố</TableHead>
                <TableHead className="px-4">Nhãn</TableHead>
                <TableHead className="px-4">Nhân vật đã gắn</TableHead>
                <TableHead className="px-4">Ngày tạo</TableHead>
                <TableHead className="px-4">Dùng lần cuối</TableHead>
                <TableHead className="px-4">Trạng thái</TableHead>
                <TableHead className="px-4 text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((key) => {
                const revoked = Boolean(key.revoked_at)
                return (
                  <TableRow key={key.id} className="border-border hover:bg-foreground/[0.02]">
                    <TableCell className="data-num px-4 font-mono text-[13px] text-foreground">
                      {key.prefix}
                    </TableCell>
                    <TableCell className="px-4 text-foreground">{key.label || "—"}</TableCell>
                    <TableCell className="px-4 text-muted-foreground">
                      {key.bound_username || "—"}
                    </TableCell>
                    <TableCell className="px-4 whitespace-nowrap text-muted-foreground">
                      {formatDate(key.created_at)}
                    </TableCell>
                    <TableCell className="px-4 whitespace-nowrap text-muted-foreground">
                      {key.last_used_at ? formatDate(key.last_used_at) : "Chưa dùng"}
                    </TableCell>
                    <TableCell className="px-4">
                      <ApiKeyStatusBadge revoked={revoked} />
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      {!revoked ? (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => setRevokeTarget(key)}
                          className="min-h-9 px-2.5"
                          aria-label={`Thu hồi API key ${key.prefix}`}
                        >
                          <Trash aria-hidden="true" />
                          Thu hồi
                        </Button>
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

      {/* Dialog tạo key / hiện plaintext 1 lần */}
      <Dialog
        open={createOpen}
        onOpenChange={(next) => {
          if (!next) closeCreateDialog()
        }}
      >
        <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-2xl p-5 sm:max-w-md sm:p-6">
          {createdKey ? (
            <>
              <DialogHeader>
                <DialogTitle className="text-lg">API key mới</DialogTitle>
                <DialogDescription className="leading-relaxed">
                  Sao chép key ngay và dán vào client. Key đầy đủ chỉ hiện một lần này — đóng dialog
                  là không xem lại được nữa.
                </DialogDescription>
              </DialogHeader>
              <Alert className="border-chart-5/40 bg-chart-5/10 px-4 py-3.5">
                <CircleAlert aria-hidden="true" className="text-chart-5" />
                <AlertTitle>Lưu key ở nơi an toàn</AlertTitle>
                <AlertDescription className="mt-1">
                  Không chia sẻ key cho người khác. Thu hồi key cũ bất cứ lúc nào ở danh sách trên.
                </AlertDescription>
              </Alert>
              <code className="block rounded-lg border border-border bg-secondary px-3.5 py-3 font-mono text-sm break-all text-foreground select-all">
                {createdKey}
              </code>
              <div className="flex flex-wrap gap-2">
                <CopyButton text={createdKey} label="Sao chép key" className="min-h-10 px-4" />
                <Button type="button" onClick={closeCreateDialog} className="min-h-10 px-4">
                  Tôi đã lưu key
                </Button>
              </div>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="text-lg">Tạo API key</DialogTitle>
                <DialogDescription className="leading-relaxed">
                  Key gắn với một tên nhân vật và chỉ dùng cho nhân vật đó.
                </DialogDescription>
              </DialogHeader>

              {createError ? (
                <Alert variant="destructive" role="alert" className="border-destructive/40 bg-destructive/10 px-3.5 py-3">
                  <CircleAlert aria-hidden="true" />
                  <AlertTitle>Chưa tạo được key</AlertTitle>
                  <AlertDescription className="mt-1 text-destructive/90">{createError}</AlertDescription>
                </Alert>
              ) : null}

              <form onSubmit={handleCreate} noValidate className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="api-key-bound">Tên nhân vật</Label>
                  <Input
                    id="api-key-bound"
                    name="bound_username"
                    autoComplete="off"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    required
                    value={bound}
                    onChange={(e) => setBound(e.target.value)}
                    placeholder="Ví dụ: nhanvat1"
                    aria-invalid={createError ? true : undefined}
                    aria-describedby="api-key-bound-help"
                    className="h-11 px-3 text-base md:text-base"
                  />
                  <p id="api-key-bound-help" className="text-xs leading-relaxed text-muted-foreground">
                    Không phân biệt hoa thường. Client gửi khác tên này sẽ bị từ chối.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="api-key-label">
                    Nhãn <span className="font-normal text-muted-foreground">(không bắt buộc)</span>
                  </Label>
                  <Input
                    id="api-key-label"
                    name="label"
                    autoComplete="off"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Ví dụ: Máy ở nhà"
                    maxLength={64}
                    className="h-11 px-3 text-base md:text-base"
                  />
                </div>
                <DialogFooter className="-mx-5 -mb-5 px-5 sm:-mx-6 sm:-mb-6 sm:px-6">
                  <Button type="button" variant="ghost" disabled={creating} onClick={closeCreateDialog} className="min-h-10">
                    Huỷ
                  </Button>
                  <Button type="submit" disabled={creating} className="min-h-10">
                    {creating ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
                    {creating ? "Đang tạo…" : "Tạo key"}
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirm thu hồi */}
      <Dialog
        open={revokeTarget !== null}
        onOpenChange={(next) => {
          if (!next && !revoking) setRevokeTarget(null)
        }}
      >
        <DialogContent className="rounded-2xl p-5 sm:max-w-md sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-lg">Thu hồi API key?</DialogTitle>
            <DialogDescription className="leading-relaxed">
              Key{" "}
              <span className="font-mono text-foreground">{revokeTarget?.prefix}</span>
              {revokeTarget?.label ? (
                <>
                  {" "}
                  (<span className="text-foreground">{revokeTarget.label}</span>)
                </>
              ) : null}{" "}
              sẽ ngừng hoạt động ngay. Client đang dùng key này sẽ bị từ chối.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="-mx-5 -mb-5 px-5 sm:-mx-6 sm:-mb-6 sm:px-6">
            <Button
              type="button"
              variant="ghost"
              disabled={revoking}
              onClick={() => setRevokeTarget(null)}
              className="min-h-10"
            >
              Giữ lại key
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={revoking}
              onClick={() => void handleRevoke()}
              className="min-h-10 bg-destructive px-4 text-destructive-foreground hover:bg-destructive/90"
            >
              {revoking ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <Trash aria-hidden="true" />}
              {revoking ? "Đang thu hồi…" : "Thu hồi key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
