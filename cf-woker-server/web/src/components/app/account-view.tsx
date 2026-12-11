import { useState, type FormEvent } from "react"
import { CircleAlert, Eye, EyeOff, LoaderCircle, LogOut } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { apiPost } from "@/lib/api"
import { formatDate } from "@/lib/format"
import type { Me } from "@/lib/types"
import { errorMessage, SectionHeading, StatusBadge } from "./helpers"

function PasswordField({
  id,
  label,
  autoComplete,
  value,
  onChange,
  invalid,
  hint,
}: {
  id: string
  label: string
  autoComplete: string
  value: string
  onChange: (value: string) => void
  invalid?: boolean
  hint?: string
}) {
  const [show, setShow] = useState(false)
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          name={id}
          type={show ? "text" : "password"}
          autoComplete={autoComplete}
          required
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={invalid ? true : undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className="h-11 px-3 pr-11 text-base md:text-base"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={show ? `Ẩn ${label.toLowerCase()}` : `Hiện ${label.toLowerCase()}`}
          aria-pressed={show}
          onClick={() => setShow((v) => !v)}
          className="absolute top-1/2 right-1.5 size-8 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          {show ? (
            <EyeOff aria-hidden="true" className="size-4" />
          ) : (
            <Eye aria-hidden="true" className="size-4" />
          )}
        </Button>
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

export function AccountView({
  me,
  onLogout,
  loggingOut,
}: {
  me: Me
  onLogout: () => void
  loggingOut: boolean
}) {
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (newPassword.length < 6 || newPassword.length > 128) {
      setError("Mật khẩu mới cần từ 6 đến 128 ký tự.")
      return
    }
    if (newPassword !== confirmPassword) {
      setError("Mật khẩu nhập lại chưa khớp. Kiểm tra lại hai ô mật khẩu mới.")
      return
    }
    if (newPassword === currentPassword) {
      setError("Mật khẩu mới phải khác mật khẩu hiện tại.")
      return
    }
    setError(null)
    setBusy(true)
    try {
      await apiPost("/v1/me/password", {
        current_password: currentPassword,
        new_password: newPassword,
      })
      toast.success("Đã đổi mật khẩu. Các phiên khác đã bị đăng xuất.")
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
    } catch (err) {
      setError(errorMessage(err, "Không đổi được mật khẩu. Thử lại sau vài giây."))
    } finally {
      setBusy(false)
    }
  }

  const infoRows: { label: string; value: string; mono?: boolean }[] = [
    { label: "Tên đăng nhập", value: me.user.username, mono: true },
    { label: "Email", value: me.user.email || "—" },
    { label: "Ngày tạo tài khoản", value: formatDate(me.user.created_at) },
    { label: "Đăng nhập gần nhất", value: me.user.last_login_at ? formatDate(me.user.last_login_at) : "—" },
    { label: "Gói dùng thử đã dùng", value: me.trial_used ? "Đã dùng" : "Chưa dùng" },
  ]

  return (
    <section aria-label="Tài khoản" className="max-w-[720px]">
      <SectionHeading
        title="Tài khoản"
        description="Thông tin đăng nhập, đổi mật khẩu và phiên đăng nhập của bạn."
      />

      <div className="space-y-5">
        <Card className="gap-4 rounded-xl border border-border py-5 ring-0">
          <CardHeader className="px-5">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base font-bold">Thông tin tài khoản</CardTitle>
              {me.user.role === "admin" ? (
                <StatusBadge tone="primary">Quản trị viên</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">Người dùng</StatusBadge>
              )}
              {me.user.status === "active" ? (
                <StatusBadge tone="success">Đang hoạt động</StatusBadge>
              ) : (
                <StatusBadge tone="danger">Bị khoá</StatusBadge>
              )}
            </div>
          </CardHeader>
          <CardContent className="px-5">
            <dl className="divide-y divide-border">
              {infoRows.map((row) => (
                <div key={row.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
                  <dt className="text-[13px] text-muted-foreground">{row.label}</dt>
                  <dd
                    className={`min-w-0 text-sm break-all text-foreground ${row.mono ? "data-num font-mono" : ""}`}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>

        <Card className="gap-4 rounded-xl border border-border py-5 ring-0">
          <CardHeader className="px-5">
            <CardTitle className="text-base font-bold">Đổi mật khẩu</CardTitle>
            <CardDescription>
              Sau khi đổi, các phiên đăng nhập khác sẽ bị đăng xuất. Phiên hiện tại vẫn dùng được.
            </CardDescription>
          </CardHeader>
          <CardContent className="px-5">
            {error ? (
              <Alert
                variant="destructive"
                role="alert"
                className="mb-4 border-destructive/40 bg-destructive/10 px-3.5 py-3"
              >
                <CircleAlert aria-hidden="true" />
                <AlertTitle>Chưa đổi được mật khẩu</AlertTitle>
                <AlertDescription className="mt-1 text-destructive/90">{error}</AlertDescription>
              </Alert>
            ) : null}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <PasswordField
                id="account-current-password"
                label="Mật khẩu hiện tại"
                autoComplete="current-password"
                value={currentPassword}
                onChange={setCurrentPassword}
                invalid={Boolean(error)}
              />
              <PasswordField
                id="account-new-password"
                label="Mật khẩu mới"
                autoComplete="new-password"
                value={newPassword}
                onChange={setNewPassword}
                invalid={Boolean(error)}
                hint="Từ 6 đến 128 ký tự."
              />
              <PasswordField
                id="account-confirm-password"
                label="Nhập lại mật khẩu mới"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                invalid={Boolean(error)}
              />
              <Button type="submit" disabled={busy} className="min-h-11 px-5">
                {busy ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
                {busy ? "Đang đổi mật khẩu…" : "Đổi mật khẩu"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="gap-4 rounded-xl border border-border py-5 ring-0">
          <CardHeader className="px-5">
            <CardTitle className="text-base font-bold">Phiên đăng nhập</CardTitle>
            <CardDescription>Đăng xuất khỏi trình duyệt này.</CardDescription>
          </CardHeader>
          <CardContent className="px-5">
            <Button
              type="button"
              variant="outline"
              disabled={loggingOut}
              onClick={onLogout}
              className="min-h-11 px-4"
            >
              {loggingOut ? (
                <LoaderCircle aria-hidden="true" className="animate-spin" />
              ) : (
                <LogOut aria-hidden="true" />
              )}
              {loggingOut ? "Đang đăng xuất…" : "Đăng xuất"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </section>
  )
}
