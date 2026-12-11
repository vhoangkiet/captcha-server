import { useCallback, useEffect, useState } from "react"
import {
  Clock,
  CreditCard,
  List,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  ScrollText,
  Settings as SettingsIcon,
  ShieldCheck,
  ShoppingBag,
  Users,
  Zap,
} from "lucide-react"
import { toast } from "sonner"
import { Brand } from "@/components/brand"
import { AuditTab } from "@/components/admin/audit-tab"
import { OrdersTab } from "@/components/admin/orders-tab"
import { PlansTab } from "@/components/admin/plans-tab"
import { SettingsTab } from "@/components/admin/settings-tab"
import { UsersTab } from "@/components/admin/users-tab"
import { ErrorBox, Spinner, errMsg } from "@/components/admin/shared"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { apiGet, apiPost } from "@/lib/api"
import { formatNumber, formatVND } from "@/lib/format"
import type { AdminStats, Me, Plan } from "@/lib/types"
import { cn } from "@/lib/utils"

const CONTAINER = "mx-auto w-full max-w-[1180px] px-4 sm:px-5"

const FOCUS_RING =
  "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"

type AuthState = "checking" | "guest" | "forbidden" | "admin"

const TABS = [
  { value: "users", label: "Người dùng", icon: Users },
  { value: "orders", label: "Đơn hàng", icon: ShoppingBag },
  { value: "plans", label: "Gói", icon: Package },
  { value: "settings", label: "Cài đặt", icon: SettingsIcon },
  { value: "audit", label: "Kiểm toán", icon: ScrollText },
] as const

type TabValue = (typeof TABS)[number]["value"]

function StatTile({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Users
  label: string
  value: string
  sub?: string
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-card px-4 py-4">
      <p className="flex items-center gap-1.5 font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
        <Icon aria-hidden="true" className="size-3.5 text-primary" />
        {label}
      </p>
      <p className="data-num mt-2 truncate font-mono text-xl font-semibold tracking-[-0.02em] text-foreground sm:text-2xl">
        {value}
      </p>
      {sub ? <p className="mt-1 truncate text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  )
}

function StatsGrid({
  stats,
  loading,
  error,
  onRetry,
}: {
  stats: AdminStats | null
  loading: boolean
  error: string | null
  onRetry: () => void
}) {
  if (loading) {
    return (
      <div aria-busy="true" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card px-4 py-4">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-7 w-24" />
            <Skeleton className="mt-2 h-3 w-28" />
          </div>
        ))}
      </div>
    )
  }
  if (error || !stats) {
    return <ErrorBox title="Không tải được số liệu" message={error ?? "Dữ liệu trống."} onRetry={onRetry} />
  }
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <StatTile
        icon={Users}
        label="Tổng user"
        value={formatNumber(stats.users.total)}
        sub={`${formatNumber(stats.users.active)} active · ${formatNumber(stats.users.new_today)} mới hôm nay`}
      />
      <StatTile
        icon={Zap}
        label="Gói đang chạy"
        value={formatNumber(stats.subscriptions.active)}
        sub={`${formatNumber(stats.subscriptions.expiring_7d)} hết hạn trong 7 ngày`}
      />
      <StatTile
        icon={CreditCard}
        label="Doanh thu hôm nay"
        value={formatVND(stats.orders.revenue_today)}
        sub={`${formatNumber(stats.orders.paid_today)} đơn đã trả`}
      />
      <StatTile
        icon={CreditCard}
        label="Doanh thu tháng"
        value={formatVND(stats.orders.revenue_month)}
        sub="Đơn paid trong tháng này"
      />
      <StatTile
        icon={Clock}
        label="Requests hôm nay"
        value={formatNumber(stats.usage.requests_today)}
        sub={`${formatNumber(stats.usage.solved_today)} giải được`}
      />
      <StatTile
        icon={List}
        label="Đơn chờ xử lý"
        value={formatNumber(stats.orders.pending)}
        sub="Chờ thanh toán"
      />
    </div>
  )
}

export default function AdminPage() {
  const [authState, setAuthState] = useState<AuthState>("checking")
  const [me, setMe] = useState<Me | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)

  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [loginBusy, setLoginBusy] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)

  const [tab, setTab] = useState<TabValue>("users")
  const [sheetOpen, setSheetOpen] = useState(false)

  const [stats, setStats] = useState<AdminStats | null>(null)
  const [statsLoading, setStatsLoading] = useState(false)
  const [statsError, setStatsError] = useState<string | null>(null)
  const [statsKey, setStatsKey] = useState(0)

  const [plans, setPlans] = useState<Plan[]>([])

  const loadStats = useCallback(async () => {
    setStatsLoading(true)
    setStatsError(null)
    try {
      const data = await apiGet<AdminStats>("/v1/admin/stats")
      setStats(data)
    } catch (err) {
      setStatsError(errMsg(err, "Không tải được số liệu tổng quan."))
      setStats(null)
    } finally {
      setStatsLoading(false)
    }
  }, [])

  const loadPlans = useCallback(async () => {
    try {
      const data = await apiGet<{ items: Plan[] } | Plan[]>("/v1/admin/plans")
      const list = Array.isArray(data) ? data : (data.items ?? [])
      setPlans([...list].sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)))
    } catch {
      setPlans([])
    }
  }, [])

  const checkSession = useCallback(async () => {
    setAuthState("checking")
    setAuthError(null)
    try {
      const data = await apiGet<Me>("/v1/me")
      setMe(data)
      if (data.user.role === "admin") {
        setAuthState("admin")
      } else {
        setAuthState("forbidden")
      }
    } catch (err) {
      setMe(null)
      const status = (err as { status?: number }).status
      if (status === 401) {
        setAuthState("guest")
      } else {
        setAuthError(errMsg(err, "Không kiểm tra được phiên đăng nhập."))
        setAuthState("guest")
      }
    }
  }, [])

  useEffect(() => {
    void checkSession()
  }, [checkSession])

  useEffect(() => {
    function onUnauthorized() {
      setMe(null)
      setPlans([])
      setStats(null)
      setAuthState("guest")
    }
    window.addEventListener("captcha:unauthorized", onUnauthorized)
    return () => window.removeEventListener("captcha:unauthorized", onUnauthorized)
  }, [])

  useEffect(() => {
    if (authState === "admin") {
      void loadStats()
      void loadPlans()
    }
  }, [authState, loadStats, loadPlans, statsKey])

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault()
    setLoginError(null)
    if (!username.trim() || !password) {
      setLoginError("Nhập tên đăng nhập và mật khẩu.")
      return
    }
    setLoginBusy(true)
    try {
      await apiPost("/v1/auth/login", { username: username.trim(), password })
      const data = await apiGet<Me>("/v1/me")
      setMe(data)
      setPassword("")
      if (data.user.role === "admin") {
        setAuthState("admin")
        toast.success(`Xin chào, ${data.user.username} — đã vào Control desk.`)
      } else {
        setAuthState("forbidden")
        toast.error("Tài khoản này không có quyền admin.")
      }
    } catch (err) {
      const msg = errMsg(err, "Đăng nhập thất bại.")
      setLoginError(msg)
      toast.error(msg)
    } finally {
      setLoginBusy(false)
    }
  }

  async function handleLogout() {
    try {
      await apiPost("/v1/auth/logout", {})
    } catch {
      // Session có thể đã hết hạn — vẫn thoát giao diện.
    }
    setMe(null)
    setStats(null)
    setPlans([])
    setAuthState("guest")
    setUsername("")
    setPassword("")
    setLoginError(null)
    toast.success("Đã đăng xuất.")
  }

  const refreshStats = useCallback(() => setStatsKey((k) => k + 1), [])
  const refreshPlans = useCallback(() => {
    void loadPlans()
    refreshStats()
  }, [loadPlans, refreshStats])

  /* ---------- Checking ---------- */
  if (authState === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <Card className="w-full max-w-[400px] rounded-xl border border-border py-6 ring-0" aria-busy="true">
          <CardContent className="px-6">
            <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
              <Spinner />
              Đang kiểm tra phiên đăng nhập…
            </div>
            <Skeleton className="mt-4 h-9 w-full" />
            <Skeleton className="mt-2 h-9 w-full" />
          </CardContent>
        </Card>
      </div>
    )
  }

  /* ---------- Guest: login card ---------- */
  if (authState === "guest") {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10">
        <main className="w-full max-w-[420px] min-w-0">
          <div className="mb-5 flex justify-center">
            <Brand />
          </div>
          <Card className="rounded-xl border border-border py-6 ring-0">
            <CardHeader className="px-6">
              <CardTitle className="flex flex-wrap items-center gap-2 text-lg font-bold">
                Đăng nhập admin
                <Badge className="rounded font-mono text-[10px] tracking-[0.08em]">ADMIN</Badge>
              </CardTitle>
              <CardDescription>
                Chỉ tài khoản có quyền admin mới vào được Control desk.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-6 pt-2">
              {authError ? (
                <Alert variant="destructive" className="mb-4 border-destructive/40 bg-destructive/10 px-3 py-3">
                  <AlertTitle>Chưa kiểm tra được phiên</AlertTitle>
                  <AlertDescription className="mt-1 text-destructive/90">{authError}</AlertDescription>
                </Alert>
              ) : null}
              {loginError ? (
                <Alert variant="destructive" className="mb-4 border-destructive/40 bg-destructive/10 px-3 py-3">
                  <AlertTitle>Đăng nhập thất bại</AlertTitle>
                  <AlertDescription className="mt-1 text-destructive/90">{loginError}</AlertDescription>
                </Alert>
              ) : null}
              <form onSubmit={handleLogin} className="space-y-4" noValidate={false}>
                <div className="space-y-1.5">
                  <Label htmlFor="admin-username">Tên đăng nhập</Label>
                  <Input
                    id="admin-username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    autoFocus
                    required
                    placeholder="admin"
                    className="h-11 text-base sm:h-10"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={loginBusy}
                    aria-invalid={!!loginError}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="admin-password">Mật khẩu</Label>
                  <Input
                    id="admin-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    className="h-11 text-base sm:h-10"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={loginBusy}
                    aria-invalid={!!loginError}
                  />
                </div>
                <Button type="submit" className="min-h-11 w-full px-4 text-[15px]" disabled={loginBusy}>
                  {loginBusy ? <Spinner /> : <ShieldCheck aria-hidden="true" />}
                  {loginBusy ? "Đang đăng nhập…" : "Đăng nhập"}
                </Button>
              </form>
              <p className="mt-4 text-center text-sm text-muted-foreground">
                Chưa có tài khoản?{" "}
                <a href="/app" className={cn("rounded-sm font-medium text-primary underline-offset-4 hover:underline", FOCUS_RING)}>
                  Vào ứng dụng
                </a>
              </p>
            </CardContent>
          </Card>
        </main>
      </div>
    )
  }

  /* ---------- Forbidden: role user ---------- */
  if (authState === "forbidden") {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10">
        <main className="w-full max-w-[420px] min-w-0">
          <Card className="rounded-xl border border-border py-6 ring-0">
            <CardContent className="px-6 text-center">
              <p className="font-mono text-xs tracking-[0.12em] text-muted-foreground">ADMIN · FORBIDDEN</p>
              <h1 className="font-heading mt-2 text-2xl font-bold tracking-[-0.02em]">
                Không có quyền admin
              </h1>
              <p className="mx-auto mt-2 max-w-[44ch] text-sm leading-relaxed text-muted-foreground">
                Tài khoản{" "}
                <strong className="text-foreground">{me?.user.username ?? "hiện tại"}</strong> là
                tài khoản thường. Control desk chỉ dành cho admin — đăng nhập bằng tài khoản khác
                hoặc quay về ứng dụng.
              </p>
              <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
                <Button type="button" variant="outline" className="min-h-11 px-4" onClick={handleLogout}>
                  <LogOut aria-hidden="true" />
                  Đăng xuất
                </Button>
                <Button asChild className="min-h-11 px-4">
                  <a href="/app">Vào ứng dụng</a>
                </Button>
              </div>
            </CardContent>
          </Card>
        </main>
      </div>
    )
  }

  /* ---------- Admin shell ---------- */
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#admin-main"
        className={`sr-only z-[60] rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 ${FOCUS_RING}`}
      >
        Bỏ qua đến nội dung
      </a>

      <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-md">
        <div className={`${CONTAINER} flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 py-2.5 sm:py-3`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <Brand />
            <Badge className="rounded font-mono text-[10px] tracking-[0.08em]">ADMIN</Badge>
          </div>

          <div className="ml-auto flex items-center gap-2">
            {me?.user.username ? (
              <span className="hidden max-w-[180px] truncate font-mono text-sm text-muted-foreground sm:block" title={me.user.username}>
                {me.user.username}
              </span>
            ) : null}
            <Button asChild variant="ghost" size="sm" className="hidden min-h-10 md:inline-flex">
              <a href="/app">Ứng dụng</a>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="hidden min-h-10 sm:inline-flex"
              onClick={handleLogout}
            >
              <LogOut aria-hidden="true" />
              Đăng xuất
            </Button>

            {/* Mobile Sheet menu */}
            <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="min-h-11 min-w-11 md:hidden"
                  aria-label="Mở menu quản trị"
                >
                  <Menu aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[280px] max-w-[85vw]">
                <SheetHeader>
                  <SheetTitle>Control desk</SheetTitle>
                  <SheetDescription>
                    {me?.user.username ? `Đang đăng nhập: ${me.user.username}` : "Quản trị hệ thống"}
                  </SheetDescription>
                </SheetHeader>
                <nav aria-label="Chuyển tab quản trị" className="flex flex-col gap-1 px-4">
                  {TABS.map((t) => {
                    const Icon = t.icon
                    return (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => {
                          setTab(t.value)
                          setSheetOpen(false)
                        }}
                        aria-current={tab === t.value ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-left text-[15px] font-medium transition-colors",
                          tab === t.value
                            ? "bg-secondary text-foreground"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                          FOCUS_RING
                        )}
                      >
                        <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
                        {t.label}
                      </button>
                    )
                  })}
                </nav>
                <div className="mt-auto flex flex-col gap-2 border-t border-border p-4">
                  <Button asChild variant="outline" className="min-h-11 w-full">
                    <a href="/app">Vào ứng dụng</a>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 w-full"
                    onClick={() => {
                      setSheetOpen(false)
                      void handleLogout()
                    }}
                  >
                    <LogOut aria-hidden="true" />
                    Đăng xuất
                  </Button>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      <main id="admin-main" className={`${CONTAINER} min-w-0 py-6 sm:py-8`}>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <p className="font-mono text-xs tracking-[0.12em] text-muted-foreground">
              SIGNAL ROOM · CONTROL DESK
            </p>
            <h1 className="font-heading mt-1 text-[28px] leading-tight font-bold tracking-[-0.02em] sm:text-[32px]">
              Control desk
            </h1>
            <p className="mt-1 max-w-[62ch] text-sm text-muted-foreground sm:text-[15px]">
              Vận hành user, đơn hàng, gói và cài đặt. Số liệu lấy trực tiếp từ máy chủ.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 sm:min-h-9"
            disabled={statsLoading}
            onClick={refreshStats}
          >
            {statsLoading ? <Spinner /> : <RefreshCw aria-hidden="true" />}
            Làm mới số liệu
          </Button>
        </div>

        <StatsGrid stats={stats} loading={statsLoading} error={statsError} onRetry={refreshStats} />

        <Tabs value={tab} onValueChange={(v) => setTab(v as TabValue)} className="mt-6 min-w-0">
          <div className="min-w-0 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <TabsList aria-label="Mục quản trị" className="h-11 w-max min-w-full justify-start sm:h-10">
              {TABS.map((t) => {
                const Icon = t.icon
                return (
                  <TabsTrigger key={t.value} value={t.value} className="min-h-10 px-3.5 sm:min-h-9">
                    <Icon aria-hidden="true" />
                    {t.label}
                  </TabsTrigger>
                )
              })}
            </TabsList>
          </div>

          <TabsContent value="users" className="mt-4 min-w-0">
            <UsersTab plans={plans} currentUserId={me?.user.id ?? ""} onChanged={refreshStats} />
          </TabsContent>
          <TabsContent value="orders" className="mt-4 min-w-0">
            <OrdersTab plans={plans} onChanged={refreshStats} />
          </TabsContent>
          <TabsContent value="plans" className="mt-4 min-w-0">
            <PlansTab onChanged={refreshPlans} />
          </TabsContent>
          <TabsContent value="settings" className="mt-4 min-w-0">
            <SettingsTab />
          </TabsContent>
          <TabsContent value="audit" className="mt-4 min-w-0">
            <AuditTab />
          </TabsContent>
        </Tabs>
      </main>

      <footer className="border-t border-border">
        <div className={`${CONTAINER} flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-5 text-[13px] text-muted-foreground`}>
          <Brand />
          <p>Control desk · Mọi thao tác đều ghi vào nhật ký kiểm toán.</p>
        </div>
      </footer>
    </div>
  )
}
