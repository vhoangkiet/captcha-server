import { useCallback, useEffect, useState } from "react"
import { Ban, Pencil, Plus } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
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
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api"
import { formatNumber, formatVND } from "@/lib/format"
import type { Plan } from "@/lib/types"
import { EmptyState, ErrorBox, Spinner, TableSkeleton, errMsg, numInput } from "./shared"

interface PlanForm {
  code: string
  name: string
  description: string
  price_vnd: string
  duration_days: string
  daily_quota: string
  monthly_quota: string
  rate_limit_per_min: string
  max_api_keys: string
  sort_order: string
  features: string
  active: boolean
}

const EMPTY_FORM: PlanForm = {
  code: "",
  name: "",
  description: "",
  price_vnd: "0",
  duration_days: "30",
  daily_quota: "0",
  monthly_quota: "0",
  rate_limit_per_min: "60",
  max_api_keys: "1",
  sort_order: "0",
  features: "",
  active: true,
}

function quotaLabel(v: number): string {
  return v > 0 ? formatNumber(v) : "Không giới hạn"
}

export function PlansTab({ onChanged }: { onChanged: () => void }) {
  const [plans, setPlans] = useState<Plan[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Plan | null>(null)
  const [form, setForm] = useState<PlanForm>(EMPTY_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const [deactivatePlan, setDeactivatePlan] = useState<Plan | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await apiGet<{ items: Plan[] } | Plan[]>("/v1/admin/plans")
      const list = Array.isArray(data) ? data : (data.items ?? [])
      setPlans(
        [...list].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
      )
    } catch (err) {
      setError(errMsg(err, "Không tải được danh sách gói."))
      setPlans([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  function openCreate() {
    setEditing(null)
    setForm(EMPTY_FORM)
    setFormError(null)
    setFormOpen(true)
  }

  function openEdit(plan: Plan) {
    setEditing(plan)
    setForm({
      code: plan.code,
      name: plan.name,
      description: plan.description ?? "",
      price_vnd: String(plan.price_vnd ?? 0),
      duration_days: String(plan.duration_days ?? 30),
      daily_quota: String(plan.daily_quota ?? 0),
      monthly_quota: String(plan.monthly_quota ?? 0),
      rate_limit_per_min: String(plan.rate_limit_per_min ?? 0),
      max_api_keys: String(plan.max_api_keys ?? 1),
      sort_order: String(plan.sort_order ?? 0),
      features: (plan.features ?? []).join("\n"),
      active: !!plan.active,
    })
    setFormError(null)
    setFormOpen(true)
  }

  function setField<K extends keyof PlanForm>(key: K, value: PlanForm[K]) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  async function save() {
    setFormError(null)
    if (!form.name.trim()) {
      setFormError("Tên gói bắt buộc.")
      return
    }
    if (!editing && !form.code.trim()) {
      setFormError("Mã gói (code) bắt buộc khi tạo mới.")
      return
    }
    const price = numInput(form.price_vnd, -1)
    if (price < 0) {
      setFormError("Giá phải >= 0.")
      return
    }
    const duration = numInput(form.duration_days, 0)
    if (duration <= 0) {
      setFormError("Thời hạn phải > 0 ngày.")
      return
    }
    const features = form.features
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)
    const body: Record<string, unknown> = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      price_vnd: price,
      duration_days: duration,
      daily_quota: numInput(form.daily_quota),
      monthly_quota: numInput(form.monthly_quota),
      rate_limit_per_min: numInput(form.rate_limit_per_min),
      max_api_keys: numInput(form.max_api_keys, 1),
      sort_order: numInput(form.sort_order),
      features,
      active: form.active,
    }
    if (!editing) body.code = form.code.trim()

    setSaving(true)
    try {
      if (editing) {
        await apiPut(`/v1/admin/plans/${editing.id}`, body)
        toast.success(`Đã lưu gói ${editing.name}.`)
      } else {
        await apiPost("/v1/admin/plans", body)
        toast.success(`Đã tạo gói ${form.name.trim()}.`)
      }
      setFormOpen(false)
      onChanged()
      setReloadKey((k) => k + 1)
    } catch (err) {
      const msg = errMsg(err, "Lưu gói thất bại.")
      setFormError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  async function doDeactivate() {
    if (!deactivatePlan) return
    setBusyId(deactivatePlan.id)
    try {
      await apiDelete(`/v1/admin/plans/${deactivatePlan.id}`)
      toast.success(`Đã tắt gói ${deactivatePlan.name}. Gói sẽ không hiện trên bảng giá.`)
      setDeactivatePlan(null)
      onChanged()
      setReloadKey((k) => k + 1)
    } catch (err) {
      toast.error(errMsg(err, "Tắt gói thất bại."))
    } finally {
      setBusyId(null)
    }
  }

  const numField = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    hint?: string
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={id}
        type="number"
        min={0}
        inputMode="numeric"
        className="h-11 sm:h-9"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )

  return (
    <section aria-label="Gói" className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[62ch] text-sm text-muted-foreground">
          Sửa giá chỉ ảnh hưởng đơn mới. Quota / rate / số key áp dụng ngay cho user đang dùng gói.
          Quota = 0 nghĩa là không giới hạn.
        </p>
        <Button type="button" className="min-h-11 sm:min-h-9" onClick={openCreate}>
          <Plus aria-hidden="true" />
          Tạo gói mới
        </Button>
      </div>

      <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
        {loading ? (
          <TableSkeleton cols={6} />
        ) : error ? (
          <div className="p-4">
            <ErrorBox
              title="Không tải được danh sách gói"
              message={error}
              onRetry={() => setReloadKey((k) => k + 1)}
            />
          </div>
        ) : plans.length === 0 ? (
          <EmptyState
            title="Chưa có gói nào"
            body="Tạo gói đầu tiên bằng nút “Tạo gói mới” ở trên."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-border bg-secondary hover:bg-secondary">
                <TableHead className="px-4">Gói</TableHead>
                <TableHead>Giá</TableHead>
                <TableHead>Thời hạn</TableHead>
                <TableHead>Quota ngày / tháng</TableHead>
                <TableHead>Rate / phút</TableHead>
                <TableHead>Max key</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead className="px-4 text-right">Hành động</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans.map((plan) => (
                <TableRow key={plan.id} className="border-border">
                  <TableCell className="max-w-[220px] px-4 whitespace-normal">
                    <span className="block font-medium">{plan.name}</span>
                    <span className="font-mono text-xs text-muted-foreground">{plan.code}</span>
                    {plan.description ? (
                      <span className="block text-xs text-muted-foreground">{plan.description}</span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <span className="data-num font-mono font-medium whitespace-nowrap">
                      {formatVND(plan.price_vnd)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="data-num font-mono text-xs whitespace-nowrap">
                      {formatNumber(plan.duration_days)} ngày
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="data-num font-mono text-xs whitespace-nowrap">
                      {quotaLabel(plan.daily_quota)} / {quotaLabel(plan.monthly_quota)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="data-num font-mono text-xs whitespace-nowrap">
                      {quotaLabel(plan.rate_limit_per_min)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="data-num font-mono text-xs">{formatNumber(plan.max_api_keys)}</span>
                  </TableCell>
                  <TableCell>
                    {plan.active ? (
                      <Badge className="rounded bg-[#3ee6a8]/15 font-mono text-[11px] text-[#3ee6a8] border border-[#3ee6a8]/30">
                        Đang bán
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="rounded font-mono text-[11px]">
                        Đã tắt
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="px-4">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-9"
                        disabled={busyId === plan.id}
                        onClick={() => openEdit(plan)}
                      >
                        <Pencil aria-hidden="true" />
                        Sửa
                      </Button>
                      {plan.active ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-9 text-destructive hover:text-destructive"
                          disabled={busyId === plan.id}
                          onClick={() => setDeactivatePlan(plan)}
                        >
                          <Ban aria-hidden="true" />
                          Tắt gói
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Create / Edit dialog */}
      <Dialog open={formOpen} onOpenChange={(open) => !open && !saving && setFormOpen(false)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>{editing ? `Sửa gói ${editing.name}` : "Tạo gói mới"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "Mã gói (code) không đổi được. Các thay đổi còn lại lưu ngay."
                : "Mã gói (code) là duy nhất, viết thường không dấu, vd: basic, pro."}
            </DialogDescription>
          </DialogHeader>

          {formError ? (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="plan-code">Mã gói (code)</Label>
              <Input
                id="plan-code"
                name="code"
                autoComplete="off"
                placeholder="basic"
                className="h-11 font-mono sm:h-9"
                value={form.code}
                disabled={!!editing}
                onChange={(e) => setField("code", e.target.value)}
              />
              {editing ? <p className="text-xs text-muted-foreground">Code cố định sau khi tạo.</p> : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-name">Tên gói</Label>
              <Input
                id="plan-name"
                name="name"
                autoComplete="off"
                placeholder="Cơ bản"
                className="h-11 sm:h-9"
                value={form.name}
                onChange={(e) => setField("name", e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="plan-desc">Mô tả (tuỳ chọn)</Label>
              <Input
                id="plan-desc"
                name="description"
                autoComplete="off"
                className="h-11 sm:h-9"
                value={form.description}
                onChange={(e) => setField("description", e.target.value)}
              />
            </div>
            {numField("plan-price", "Giá (VND)", form.price_vnd, (v) => setField("price_vnd", v))}
            {numField("plan-duration", "Thời hạn (ngày)", form.duration_days, (v) => setField("duration_days", v))}
            {numField("plan-daily", "Quota / ngày (0 = ∞)", form.daily_quota, (v) => setField("daily_quota", v))}
            {numField("plan-monthly", "Quota / tháng (0 = ∞)", form.monthly_quota, (v) => setField("monthly_quota", v))}
            {numField("plan-rate", "Rate / phút (0 = ∞)", form.rate_limit_per_min, (v) => setField("rate_limit_per_min", v))}
            {numField("plan-keys", "Max API key", form.max_api_keys, (v) => setField("max_api_keys", v))}
            {numField("plan-sort", "Thứ tự hiển thị", form.sort_order, (v) => setField("sort_order", v))}

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="plan-features">Tính năng — mỗi dòng một mục</Label>
              <Textarea
                id="plan-features"
                name="features"
                rows={4}
                placeholder={"2000 lượt/ngày\nHỗ trợ Zalo"}
                value={form.features}
                onChange={(e) => setField("features", e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 sm:col-span-2">
              <Label htmlFor="plan-active" className="leading-snug">
                Đang bán (active)
                <span className="block text-xs font-normal text-muted-foreground">
                  Tắt thì gói ẩn khỏi bảng giá và không mua được.
                </span>
              </Label>
              <Switch
                id="plan-active"
                checked={form.active}
                onCheckedChange={(v) => setField("active", v)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 sm:min-h-9"
              onClick={() => setFormOpen(false)}
              disabled={saving}
            >
              Huỷ
            </Button>
            <Button type="button" className="min-h-11 sm:min-h-9" onClick={save} disabled={saving}>
              {saving ? <Spinner /> : null}
              {editing ? "Lưu thay đổi" : "Tạo gói"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Deactivate confirm */}
      <Dialog
        open={!!deactivatePlan}
        onOpenChange={(open) => !open && setDeactivatePlan(null)}
      >
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Tắt gói này?</DialogTitle>
            <DialogDescription>
              {deactivatePlan ? (
                <>
                  Gói <strong>{deactivatePlan.name}</strong> (<span className="font-mono">{deactivatePlan.code}</span>)
                  sẽ ẩn khỏi bảng giá. User đang dùng gói vẫn dùng được tới khi hết hạn.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 sm:min-h-9"
              onClick={() => setDeactivatePlan(null)}
              disabled={busyId === deactivatePlan?.id}
            >
              Huỷ
            </Button>
            <Button
              type="button"
              variant="destructive"
              className="min-h-11 sm:min-h-9"
              onClick={doDeactivate}
              disabled={busyId === deactivatePlan?.id}
            >
              {busyId === deactivatePlan?.id ? <Spinner /> : <Ban aria-hidden="true" />}
              Tắt gói
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
