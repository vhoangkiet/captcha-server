import { useState, type ReactNode } from "react"
import {
  BookOpen,
  ChartColumn,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  ReceiptText,
  RotateCw,
  UserRound,
} from "lucide-react"
import { Brand } from "@/components/brand"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { formatDate } from "@/lib/format"
import type { Me } from "@/lib/types"
import { cn } from "@/lib/utils"
import { FOCUS_RING } from "./helpers"

export type AppSection =
  | "overview"
  | "plans"
  | "keys"
  | "orders"
  | "usage"
  | "guide"
  | "account"

export const APP_NAV: { id: AppSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "Tổng quan", icon: LayoutDashboard },
  { id: "plans", label: "Mua gói", icon: CreditCard },
  { id: "keys", label: "API key", icon: KeyRound },
  { id: "orders", label: "Đơn hàng", icon: ReceiptText },
  { id: "usage", label: "Sử dụng", icon: ChartColumn },
  { id: "guide", label: "Hướng dẫn", icon: BookOpen },
  { id: "account", label: "Tài khoản", icon: UserRound },
]

function PlanChip({ me, compact = false }: { me: Me; compact?: boolean }) {
  const sub = me.subscription
  if (!sub) {
    return (
      <Badge variant="outline" className="rounded border-border bg-secondary px-2 text-muted-foreground">
        Chưa có gói
      </Badge>
    )
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge className="rounded px-2">{sub.plan.name}</Badge>
      {!compact ? (
        <Badge variant="outline" className="data-num rounded border-border px-2 font-mono">
          {sub.days_left} ngày còn lại
        </Badge>
      ) : null}
    </span>
  )
}

function SidebarPlanBox({
  me,
  onGoPlans,
}: {
  me: Me
  onGoPlans: () => void
}) {
  const sub = me.subscription
  if (!sub) {
    return (
      <div className="rounded-xl border border-border bg-card px-3.5 py-3">
        <p className="font-mono text-[11px] tracking-[0.1em] text-muted-foreground">GÓI HIỆN TẠI</p>
        <p className="mt-1.5 text-sm font-semibold text-foreground">Chưa có gói</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          Bắt đầu bằng trial 3 ngày miễn phí.
        </p>
        <Button type="button" size="sm" className="mt-3 h-9 w-full px-3" onClick={onGoPlans}>
          Xem các gói
        </Button>
      </div>
    )
  }
  return (
    <div className="rounded-xl border border-primary/40 bg-primary/[0.06] px-3.5 py-3">
      <p className="font-mono text-[11px] tracking-[0.1em] text-muted-foreground">GÓI HIỆN TẠI</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <span className="text-sm leading-snug font-bold text-foreground">{sub.plan.name}</span>
        <Badge className="rounded px-1.5 font-mono text-[10px]">ACTIVE</Badge>
      </div>
      <p className="data-num mt-2 font-mono text-xs text-muted-foreground">
        Còn {sub.days_left} ngày
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">Hết hạn {formatDate(sub.expires_at)}</p>
    </div>
  )
}

function NavList({
  section,
  onSelect,
  vertical = true,
}: {
  section: AppSection
  onSelect: (section: AppSection) => void
  vertical?: boolean
}) {
  return (
    <nav
      aria-label="Điều hướng ứng dụng"
      className={vertical ? "flex flex-col gap-1" : "flex gap-1 overflow-x-auto"}
    >
      {APP_NAV.map((item) => {
        const Icon = item.icon
        const active = section === item.id
        return (
          <button
            key={item.id}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => onSelect(item.id)}
            className={cn(
              "min-h-11 shrink-0 items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium whitespace-nowrap transition-colors",
              vertical ? "flex w-full" : "inline-flex",
              active
                ? "bg-secondary text-accent-foreground ring-1 ring-border"
                : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
              FOCUS_RING
            )}
          >
            <Icon
              aria-hidden="true"
              className={cn("size-[18px] shrink-0", active ? "text-primary" : "text-muted-foreground")}
            />
            {item.label}
          </button>
        )
      })}
    </nav>
  )
}

export function AppShell({
  me,
  section,
  onSection,
  onLogout,
  loggingOut,
  onRefreshMe,
  refreshingMe,
  children,
}: {
  me: Me
  section: AppSection
  onSection: (section: AppSection) => void
  onLogout: () => void
  loggingOut: boolean
  onRefreshMe: () => void
  refreshingMe: boolean
  children: ReactNode
}) {
  const [sheetOpen, setSheetOpen] = useState(false)
  const sub = me.subscription

  function go(next: AppSection) {
    onSection(next)
    setSheetOpen(false)
  }

  const sidebarBody = (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      <div className="px-1">
        <Brand />
      </div>
      <SidebarPlanBox me={me} onGoPlans={() => go("plans")} />
      <NavList section={section} onSelect={go} />
      <div className="mt-auto border-t border-border pt-4">
        <p className="truncate px-2 font-mono text-xs text-foreground" title={me.user.username}>
          {me.user.username}
        </p>
        {me.user.email ? (
          <p className="truncate px-2 pt-0.5 text-xs text-muted-foreground" title={me.user.email}>
            {me.user.email}
          </p>
        ) : null}
        <Button
          type="button"
          variant="outline"
          disabled={loggingOut}
          onClick={onLogout}
          className="mt-3 h-10 w-full justify-start px-3"
        >
          {loggingOut ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : (
            <LogOut aria-hidden="true" />
          )}
          {loggingOut ? "Đang đăng xuất…" : "Đăng xuất"}
        </Button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <a
        href="#main"
        className={`sr-only z-[70] rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium text-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3 ${FOCUS_RING}`}
      >
        Bỏ qua đến nội dung
      </a>

      {/* Sidebar desktop 230px */}
      <aside className="sticky top-0 hidden h-screen w-[230px] shrink-0 border-r border-border bg-sidebar lg:flex lg:flex-col">
        {sidebarBody}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header mobile */}
        <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2.5 px-3 py-2.5 sm:px-4">
            <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
              <SheetTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Mở menu điều hướng"
                  className="size-11 shrink-0"
                >
                  <Menu aria-hidden="true" className="size-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[280px] bg-sidebar p-0 sm:max-w-[300px]">
                <SheetHeader className="border-b border-border px-4 py-3 text-left">
                  <SheetTitle>Điều hướng</SheetTitle>
                  <SheetDescription>Chọn mục để mở trong ứng dụng.</SheetDescription>
                </SheetHeader>
                <div className="flex max-h-[calc(100dvh-140px)] flex-col overflow-y-auto">
                  {sidebarBody}
                </div>
              </SheetContent>
            </Sheet>
            <div className="min-w-0 flex-1">
              <Brand />
            </div>
            <PlanChip me={me} compact />
          </div>

          {/* Tab ngang trên mobile */}
          <div className="border-t border-border px-3 py-2 sm:px-4">
            <NavList section={section} onSelect={onSection} vertical={false} />
          </div>
        </header>

        <main id="main" className="mx-auto w-full min-w-0 max-w-[1100px] flex-1 px-4 py-6 sm:px-6 sm:py-8">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <h1 className="font-heading max-w-[22ch] text-[26px] leading-[1.12] font-bold tracking-[-0.02em] text-balance sm:text-3xl">
                Xin chào, {me.user.username}
              </h1>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <PlanChip me={me} />
                {sub ? (
                  <span className="text-xs text-muted-foreground">
                    Hết hạn {formatDate(sub.expires_at)}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">Kích hoạt gói để dùng API key</span>
                )}
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={refreshingMe}
              onClick={onRefreshMe}
              className="min-h-10 shrink-0 px-3.5"
              aria-label="Làm mới thông tin tài khoản"
            >
              {refreshingMe ? (
                <LoaderCircle aria-hidden="true" className="animate-spin" />
              ) : (
                <RotateCw aria-hidden="true" />
              )}
              <span className="hidden sm:inline">Làm mới</span>
            </Button>
          </div>

          {children}
        </main>

        <footer className="border-t border-border">
          <div className="mx-auto flex w-full max-w-[1100px] flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 py-5 text-[13px] text-muted-foreground sm:px-6">
            <span>Captcha SaaS — Signal Room</span>
            <a
              href="/"
              className={`rounded-md px-1 py-1 transition-colors hover:text-foreground ${FOCUS_RING}`}
            >
              Về trang chủ
            </a>
          </div>
        </footer>
      </div>
    </div>
  )
}
