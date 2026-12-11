import { useState, type FormEvent } from "react"
import { ArrowRight, CircleAlert, Eye, EyeOff, LoaderCircle, RotateCw } from "lucide-react"
import { toast } from "sonner"
import { Brand } from "@/components/brand"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { apiPost } from "@/lib/api"
import { cn } from "@/lib/utils"
import { FOCUS_RING, errorMessage } from "./helpers"

type Mode = "login" | "register"

function validateForm(mode: Mode, username: string, password: string, email: string): string | null {
  const u = username.trim()
  if (u.length < 3 || u.length > 32) return "Tên đăng nhập cần từ 3 đến 32 ký tự."
  if (!/^[a-zA-Z0-9_.-]+$/.test(u))
    return "Tên đăng nhập chỉ gồm chữ, số, dấu _, dấu . và dấu -."
  if (password.length < 6 || password.length > 128)
    return "Mật khẩu cần từ 6 đến 128 ký tự."
  if (mode === "register" && email.trim()) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Email không hợp lệ."
  }
  return null
}

export function AuthView({
  onAuthed,
  bootError,
  onRetryBoot,
}: {
  onAuthed: () => Promise<void>
  bootError?: string | null
  onRetryBoot?: () => void
}) {
  const [mode, setMode] = useState<Mode>("login")
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [email, setEmail] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
    setShowPassword(false)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const validationError = validateForm(mode, username, password, email)
    if (validationError) {
      setError(validationError)
      return
    }
    setError(null)
    setBusy(true)
    try {
      const cleanUsername = username.trim()
      if (mode === "register") {
        await apiPost("/v1/auth/register", {
          username: cleanUsername,
          password,
          email: email.trim() || null,
        })
        // API đăng ký không tạo phiên — đăng nhập ngay bằng thông tin vừa tạo.
        try {
          await apiPost("/v1/auth/login", { username: cleanUsername, password })
        } catch {
          setMode("login")
          setBusy(false)
          toast.success("Đăng ký xong. Đăng nhập để vào dashboard.")
          return
        }
        toast.success("Đăng ký xong, đã đăng nhập.")
      } else {
        await apiPost("/v1/auth/login", { username: cleanUsername, password })
        toast.success("Đăng nhập thành công.")
      }
      await onAuthed()
    } catch (err) {
      setError(errorMessage(err, "Không xử lý được yêu cầu. Thử lại sau vài giây."))
    } finally {
      setBusy(false)
    }
  }

  const isLogin = mode === "login"

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#auth-main"
        className={`sr-only z-[60] rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 ${FOCUS_RING}`}
      >
        Bỏ qua đến form đăng nhập
      </a>

      <main id="auth-main" className="mx-auto w-full max-w-[460px] px-4 py-10 sm:py-14">
        <div className="mb-6 flex justify-center">
          <Brand />
        </div>

        {bootError ? (
          <Alert className="mb-4 border-chart-5/40 bg-chart-5/10 px-4 py-3.5">
            <CircleAlert aria-hidden="true" className="text-chart-5" />
            <AlertTitle>Chưa tải được hồ sơ</AlertTitle>
            <AlertDescription className="mt-1">{bootError}</AlertDescription>
            {onRetryBoot ? (
              <div className="mt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-9"
                  onClick={onRetryBoot}
                >
                  <RotateCw aria-hidden="true" />
                  Kiểm tra lại phiên
                </Button>
              </div>
            ) : null}
          </Alert>
        ) : null}

        <Card className="gap-5 rounded-2xl border border-border py-6 ring-0">
          <CardHeader className="px-6">
            <p className="font-mono text-[11px] tracking-[0.12em] text-primary">SIGNAL ROOM · APP</p>
            <CardTitle className="font-heading text-2xl font-bold tracking-[-0.02em]">
              {isLogin ? "Đăng nhập" : "Tạo tài khoản"}
            </CardTitle>
            <CardDescription className="leading-relaxed">
              {isLogin
                ? "Vào dashboard để xem quota, tạo API key và mua gói."
                : "Đăng ký xong dùng thử 3 ngày miễn phí. Email không bắt buộc."}
            </CardDescription>
          </CardHeader>

          <CardContent className="px-6">
            <div
              role="group"
              aria-label="Chọn đăng nhập hoặc đăng ký"
              className="mb-5 grid grid-cols-2 gap-1 rounded-lg border border-border bg-secondary p-1"
            >
              {(
                [
                  { value: "login", label: "Đăng nhập" },
                  { value: "register", label: "Đăng ký" },
                ] as const
              ).map((option) => {
                const active = mode === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => switchMode(option.value)}
                    className={cn(
                      "min-h-10 rounded-md px-3 text-sm font-medium transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                      FOCUS_RING
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>

            {error ? (
              <Alert
                variant="destructive"
                role="alert"
                className="mb-4 border-destructive/40 bg-destructive/10 px-3.5 py-3"
              >
                <CircleAlert aria-hidden="true" />
                <AlertTitle>{isLogin ? "Đăng nhập chưa được" : "Đăng ký chưa được"}</AlertTitle>
                <AlertDescription className="mt-1 text-destructive/90">{error}</AlertDescription>
              </Alert>
            ) : null}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="app-username">Tên đăng nhập</Label>
                <Input
                  id="app-username"
                  name="username"
                  autoComplete="username"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  minLength={3}
                  maxLength={32}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Ví dụ: gameacc01"
                  aria-invalid={error ? true : undefined}
                  className="h-11 px-3 text-base md:text-base"
                />
                <p className="text-xs text-muted-foreground">
                  3–32 ký tự, gồm chữ, số, dấu _, dấu . và dấu -.
                </p>
              </div>

              {!isLogin ? (
                <div className="space-y-2">
                  <Label htmlFor="app-email">
                    Email <span className="font-normal text-muted-foreground">(không bắt buộc)</span>
                  </Label>
                  <Input
                    id="app-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ban@example.com"
                    aria-invalid={error ? true : undefined}
                    className="h-11 px-3 text-base md:text-base"
                  />
                </div>
              ) : null}

              <div className="space-y-2">
                <Label htmlFor="app-password">Mật khẩu</Label>
                <div className="relative">
                  <Input
                    id="app-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={isLogin ? "current-password" : "new-password"}
                    required
                    minLength={6}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Ít nhất 6 ký tự"
                    aria-invalid={error ? true : undefined}
                    className="h-11 px-3 pr-11 text-base md:text-base"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute top-1/2 right-1.5 size-8 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? (
                      <EyeOff aria-hidden="true" className="size-4" />
                    ) : (
                      <Eye aria-hidden="true" className="size-4" />
                    )}
                  </Button>
                </div>
              </div>

              <Button type="submit" disabled={busy} className="h-11 w-full px-4 text-[15px]">
                {busy ? (
                  <LoaderCircle aria-hidden="true" className="animate-spin" />
                ) : (
                  <ArrowRight aria-hidden="true" />
                )}
                {busy
                  ? isLogin
                    ? "Đang đăng nhập…"
                    : "Đang tạo tài khoản…"
                  : isLogin
                    ? "Đăng nhập"
                    : "Đăng ký và dùng thử"}
              </Button>
            </form>

            <p className="mt-4 text-center text-sm text-muted-foreground">
              {isLogin ? "Chưa có tài khoản? " : "Đã có tài khoản? "}
              <button
                type="button"
                onClick={() => switchMode(isLogin ? "register" : "login")}
                className={`rounded-sm font-medium text-accent-foreground underline-offset-4 hover:underline ${FOCUS_RING}`}
              >
                {isLogin ? "Đăng ký dùng thử 3 ngày" : "Đăng nhập"}
              </button>
            </p>
          </CardContent>
        </Card>

        <p className="mt-5 text-center">
          <a
            href="/"
            className={`rounded-md px-1 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground ${FOCUS_RING}`}
          >
            ← Về trang chủ
          </a>
        </p>
      </main>
    </div>
  )
}
