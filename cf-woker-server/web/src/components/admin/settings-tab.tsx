import { useCallback, useEffect, useState } from "react"
import { TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { apiGet, apiPut } from "@/lib/api"
import type { Settings } from "@/lib/types"
import { ErrorBox, Spinner, errMsg, numInput } from "./shared"

function isBankConfigured(s: Settings | null): boolean {
  if (!s) return false
  return !!(
    s.bank_id?.trim() &&
    s.bank_account_no?.trim() &&
    s.bank_account_name?.trim()
  )
}

export function SettingsTab() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await apiGet<Settings>("/v1/admin/settings")
      setSettings(data)
    } catch (err) {
      setError(errMsg(err, "Không tải được cài đặt hệ thống."))
      setSettings(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  function setStr<K extends "site_name" | "support_contact" | "announcement" | "bank_id" | "bank_account_no" | "bank_account_name" | "bank_template" | "sepay_account_no">(
    key: K,
    value: string
  ) {
    setSettings((s) => (s ? { ...s, [key]: value } : s))
  }
  function setBool(key: "registration_enabled" | "trial_enabled" | "orders_enabled", value: boolean) {
    setSettings((s) => (s ? { ...s, [key]: value } : s))
  }

  async function save() {
    if (!settings) return
    setFormError(null)
    const ttl = numInput(String(settings.order_ttl_minutes), -1)
    if (ttl < 1 || ttl > 10080) {
      setFormError("Thời hạn đơn phải trong 1–10080 phút.")
      toast.error("Thời hạn đơn phải trong 1–10080 phút.")
      return
    }
    const days = numInput(String(settings.user_info_default_days), -1)
    if (days < 0 || days > 3650) {
      setFormError("Ngày mặc định phải trong 0–3650.")
      toast.error("Ngày mặc định phải trong 0–3650.")
      return
    }
    setSaving(true)
    try {
      await apiPut("/v1/admin/settings", {
        ...settings,
        order_ttl_minutes: ttl,
        user_info_default_days: days,
      })
      toast.success("Đã lưu cài đặt hệ thống.")
      setReloadKey((k) => k + 1)
    } catch (err) {
      const msg = errMsg(err, "Lưu cài đặt thất bại.")
      setFormError(msg)
      toast.error(msg)
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <section aria-label="Cài đặt" aria-busy="true" className="min-w-0">
        <p className="mb-3 font-mono text-xs text-muted-foreground">Đang tải cài đặt…</p>
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-3 rounded-xl border border-border bg-card p-4">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-2/3" />
            </div>
          ))}
        </div>
      </section>
    )
  }

  if (error || !settings) {
    return (
      <section aria-label="Cài đặt" className="min-w-0">
        <ErrorBox
          title="Không tải được cài đặt"
          message={error ?? "Dữ liệu cài đặt trống."}
          onRetry={() => setReloadKey((k) => k + 1)}
        />
      </section>
    )
  }

  const bankOk = isBankConfigured(settings)

  const textField = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    opts?: { placeholder?: string; autoComplete?: string; mono?: boolean }
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={id}
        autoComplete={opts?.autoComplete ?? "off"}
        placeholder={opts?.placeholder}
        className={`h-11 sm:h-9 ${opts?.mono ? "font-mono" : ""}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )

  const switchRow = (
    id: string,
    label: string,
    hint: string,
    checked: boolean,
    onChange: (v: boolean) => void
  ) => (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5">
      <Label htmlFor={id} className="leading-snug">
        <span>
          {label}
          <span className="block text-xs font-normal text-muted-foreground">{hint}</span>
        </span>
      </Label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  )

  return (
    <section aria-label="Cài đặt" className="min-w-0">
      {!bankOk ? (
        <Alert className="mb-4 border-[#ffb454]/60 bg-[#ffb454]/10 px-4 py-3.5 text-foreground [&>svg]:text-[#ffb454]">
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>Ngân hàng chưa cấu hình đầy đủ</AlertTitle>
          <AlertDescription className="mt-1 text-foreground/80">
            Thiếu mã ngân hàng, số tài khoản hoặc tên tài khoản. User sẽ không tạo được đơn trả phí
            cho tới khi điền đủ ở mục Ngân hàng bên dưới.
          </AlertDescription>
        </Alert>
      ) : null}

      {formError ? (
        <p
          role="alert"
          className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {formError}
        </p>
      ) : null}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        className="min-w-0"
      >
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {/* Cột trái: Site + Bank */}
          <div className="min-w-0 space-y-4">
            <Card className="gap-0 rounded-xl border border-border py-5 ring-0">
              <CardHeader className="px-5">
                <CardTitle className="font-mono text-xs tracking-[0.12em] text-muted-foreground">
                  SITE
                </CardTitle>
                <h3 className="font-heading text-base font-semibold">Thông tin trang</h3>
              </CardHeader>
              <CardContent className="space-y-4 px-5 pt-4">
                {textField("set-site-name", "Tên trang", settings.site_name, (v) => setStr("site_name", v))}
                {textField("set-support", "Liên hệ hỗ trợ", settings.support_contact, (v) => setStr("support_contact", v), {
                  placeholder: "Zalo / Telegram / email…",
                })}
                <div className="space-y-1.5">
                  <Label htmlFor="set-announcement">Thông báo (hiển thị cho user)</Label>
                  <Textarea
                    id="set-announcement"
                    name="announcement"
                    rows={3}
                    placeholder="Để trống nếu không có thông báo."
                    value={settings.announcement}
                    onChange={(e) => setStr("announcement", e.target.value)}
                  />
                </div>
              </CardContent>
            </Card>

            <Card className="gap-0 rounded-xl border border-border py-5 ring-0">
              <CardHeader className="px-5">
                <CardTitle className="font-mono text-xs tracking-[0.12em] text-muted-foreground">
                  BANK · VIETQR
                </CardTitle>
                <h3 className="font-heading text-base font-semibold">Ngân hàng nhận tiền</h3>
              </CardHeader>
              <CardContent className="space-y-4 px-5 pt-4">
                {textField("set-bank-id", "Mã ngân hàng (bank_id)", settings.bank_id, (v) => setStr("bank_id", v), {
                  placeholder: "MB, VCB, BIDV…",
                  mono: true,
                })}
                {textField("set-bank-account-no", "Số tài khoản", settings.bank_account_no, (v) => setStr("bank_account_no", v), {
                  mono: true,
                })}
                {textField("set-bank-account-name", "Tên tài khoản", settings.bank_account_name, (v) => setStr("bank_account_name", v))}
                {textField("set-bank-template", "Mẫu VietQR (template)", settings.bank_template, (v) => setStr("bank_template", v), {
                  placeholder: "compact2",
                  mono: true,
                })}
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Mã đơn (CAP…) là nội dung chuyển khoản. Hệ thống dùng chính các thông tin này để
                  tạo QR VietQR cho người mua.
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Cột phải: Features + SePay */}
          <div className="min-w-0 space-y-4">
            <Card className="gap-0 rounded-xl border border-border py-5 ring-0">
              <CardHeader className="px-5">
                <CardTitle className="font-mono text-xs tracking-[0.12em] text-muted-foreground">
                  FEATURES
                </CardTitle>
                <h3 className="font-heading text-base font-semibold">Tính năng &amp; đơn hàng</h3>
              </CardHeader>
              <CardContent className="space-y-3 px-5 pt-4">
                {switchRow(
                  "set-reg",
                  "Cho phép đăng ký",
                  "Tắt thì không tạo tài khoản mới được.",
                  settings.registration_enabled,
                  (v) => setBool("registration_enabled", v)
                )}
                {switchRow(
                  "set-trial",
                  "Cho dùng thử",
                  "Gói trial 0đ kích hoạt ngay nếu bật.",
                  settings.trial_enabled,
                  (v) => setBool("trial_enabled", v)
                )}
                {switchRow(
                  "set-orders",
                  "Cho tạo đơn trả phí",
                  "Tắt thì user chỉ xem được, không mua gói mới.",
                  settings.orders_enabled,
                  (v) => setBool("orders_enabled", v)
                )}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="set-ttl">Hết hạn đơn (phút)</Label>
                    <Input
                      id="set-ttl"
                      name="order_ttl_minutes"
                      type="number"
                      min={1}
                      max={10080}
                      inputMode="numeric"
                      className="h-11 sm:h-9"
                      value={String(settings.order_ttl_minutes)}
                      onChange={(e) =>
                        setSettings((s) => (s ? { ...s, order_ttl_minutes: numInput(e.target.value) } : s))
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="set-user-days">Ngày mặc định /user-info</Label>
                    <Input
                      id="set-user-days"
                      name="user_info_default_days"
                      type="number"
                      min={0}
                      max={3650}
                      inputMode="numeric"
                      className="h-11 sm:h-9"
                      value={String(settings.user_info_default_days)}
                      onChange={(e) =>
                        setSettings((s) =>
                          s ? { ...s, user_info_default_days: numInput(e.target.value) } : s
                        )
                      }
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="gap-0 rounded-xl border border-border py-5 ring-0">
              <CardHeader className="px-5">
                <CardTitle className="font-mono text-xs tracking-[0.12em] text-muted-foreground">
                  SEPAY WEBHOOK
                </CardTitle>
                <h3 className="font-heading text-base font-semibold">SePay</h3>
              </CardHeader>
              <CardContent className="space-y-4 px-5 pt-4">
                <div className="space-y-1.5">
                  <Label htmlFor="set-sepay-mode">Xác thực webhook</Label>
                  <Select
                    value={settings.sepay_auth_mode || "hmac"}
                    onValueChange={(v) =>
                      setSettings((s) => (s ? { ...s, sepay_auth_mode: v } : s))
                    }
                  >
                    <SelectTrigger id="set-sepay-mode" className="h-11 w-full sm:h-9">
                      <SelectValue placeholder="Chọn chế độ xác thực" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="hmac">hmac — ký HMAC-SHA256 (khuyến nghị)</SelectItem>
                      <SelectItem value="api_key">api_key — Authorization Apikey</SelectItem>
                      <SelectItem value="none">none — không xác thực (chỉ dev)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {textField("set-sepay-account", "Số tài khoản SePay", settings.sepay_account_no, (v) => setStr("sepay_account_no", v), {
                  mono: true,
                })}
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Secret webhook không lưu trong settings này — đặt bằng biến môi trường của Worker.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Lưu xong trang sẽ tải lại giá trị từ máy chủ để bạn đối chiếu.
          </p>
          <Button type="submit" className="min-h-11 px-5 sm:min-h-10" disabled={saving}>
            {saving ? <Spinner /> : null}
            {saving ? "Đang lưu…" : "Lưu cài đặt"}
          </Button>
        </div>
      </form>
    </section>
  )
}
