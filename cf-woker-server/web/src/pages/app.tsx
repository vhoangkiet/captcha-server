import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Brand } from "@/components/brand"
import { AccountView } from "@/components/app/account-view"
import { ApiKeysView } from "@/components/app/api-keys-view"
import { AppShell, type AppSection } from "@/components/app/app-shell"
import { AuthView } from "@/components/app/auth-view"
import { GuideView } from "@/components/app/guide-view"
import { errorMessage } from "@/components/app/helpers"
import { OrdersView } from "@/components/app/orders-view"
import { Overview } from "@/components/app/overview"
import { PaymentDialog } from "@/components/app/payment-dialog"
import { PlansView } from "@/components/app/plans-view"
import { UsageView } from "@/components/app/usage-view"
import { Skeleton } from "@/components/ui/skeleton"
import { apiGet, apiPost, ApiError } from "@/lib/api"
import type { Me, Order } from "@/lib/types"

type BootState = "loading" | "anon" | "authed"

function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401
}

export default function AppPage() {
  const [boot, setBoot] = useState<BootState>("loading")
  const [me, setMe] = useState<Me | null>(null)
  const [bootError, setBootError] = useState<string | null>(null)
  const [section, setSection] = useState<AppSection>("overview")
  const [paymentOrder, setPaymentOrder] = useState<Order | null>(null)
  const [ordersRefreshKey, setOrdersRefreshKey] = useState(0)
  const [loggingOut, setLoggingOut] = useState(false)
  const [refreshingMe, setRefreshingMe] = useState(false)
  const bootSeqRef = useRef(0)

  const loadMe = useCallback(async (): Promise<Me> => {
    const data = await apiGet<Me>("/v1/me")
    setMe(data)
    setBoot("authed")
    setBootError(null)
    return data
  }, [])

  const bootLoad = useCallback(() => {
    const seq = ++bootSeqRef.current
    setBoot("loading")
    setBootError(null)
    apiGet<Me>("/v1/me")
      .then((data) => {
        if (bootSeqRef.current !== seq) return
        setMe(data)
        setBoot("authed")
      })
      .catch((err: unknown) => {
        if (bootSeqRef.current !== seq) return
        setMe(null)
        setBoot("anon")
        if (!isUnauthorized(err)) {
          setBootError(errorMessage(err, "Không kết nối được máy chủ."))
        }
      })
  }, [])

  // Kiểm tra phiên lúc mở trang.
  useEffect(() => {
    bootLoad()
  }, [bootLoad])

  // API trả 401 ở bất cứ đâu (hết phiên, bị khoá...) → quay về màn đăng nhập.
  useEffect(() => {
    function onUnauthorized() {
      bootSeqRef.current += 1
      setMe(null)
      setPaymentOrder(null)
      setSection("overview")
      setBoot("anon")
      setBootError(null)
    }
    window.addEventListener("captcha:unauthorized", onUnauthorized)
    return () => window.removeEventListener("captcha:unauthorized", onUnauthorized)
  }, [])

  const handleAuthed = useCallback(async () => {
    try {
      await loadMe()
      setSection("overview")
    } catch (err) {
      if (!isUnauthorized(err)) {
        setBootError(errorMessage(err, "Không tải được hồ sơ sau khi đăng nhập."))
      }
      setBoot("anon")
    }
  }, [loadMe])

  const refreshMeSilently = useCallback(() => {
    loadMe().catch((err: unknown) => {
      if (!isUnauthorized(err)) {
        // 401 đã có listener toàn cục xử lý; lỗi khác giữ nguyên dữ liệu cũ.
      }
    })
  }, [loadMe])

  const handleRefreshMe = useCallback(() => {
    if (refreshingMe) return
    setRefreshingMe(true)
    loadMe()
      .catch((err: unknown) => {
        if (!isUnauthorized(err)) {
          toast.error(errorMessage(err, "Không làm mới được thông tin tài khoản."))
        }
      })
      .finally(() => setRefreshingMe(false))
  }, [loadMe, refreshingMe])

  const handleLogout = useCallback(() => {
    if (loggingOut) return
    setLoggingOut(true)
    apiPost("/v1/auth/logout", {})
      .catch(() => undefined)
      .finally(() => {
        bootSeqRef.current += 1
        setLoggingOut(false)
        setMe(null)
        setPaymentOrder(null)
        setSection("overview")
        setBoot("anon")
        setBootError(null)
        toast.success("Đã đăng xuất.")
      })
  }, [loggingOut])

  const handleOrderActivated = useCallback(() => {
    // Đơn 0đ / paid kích hoạt ngay: tải lại quota, không mở dialog QR.
    toast.success("Gói đã được kích hoạt. Quota đã được cập nhật.")
    setOrdersRefreshKey((k) => k + 1)
    refreshMeSilently()
    setSection("overview")
  }, [refreshMeSilently])

  const handlePaymentPaid = useCallback(
    (_order: Order) => {
      void _order
      setOrdersRefreshKey((k) => k + 1)
      refreshMeSilently()
      setSection("overview")
    },
    [refreshMeSilently]
  )

  const handleOrdersChanged = useCallback(() => {
    setOrdersRefreshKey((k) => k + 1)
  }, [])

  const closePayment = useCallback(() => setPaymentOrder(null), [])

  if (boot === "loading") {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <main
          aria-busy="true"
          className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-4 py-8 sm:px-6"
        >
          <div className="flex items-center justify-between gap-4">
            <Brand />
            <Skeleton className="h-6 w-32" />
          </div>
          <Skeleton className="h-9 w-64 max-w-full" />
          <div className="grid gap-4 sm:grid-cols-3">
            <Skeleton className="h-36 w-full rounded-xl" />
            <Skeleton className="h-36 w-full rounded-xl" />
            <Skeleton className="h-36 w-full rounded-xl" />
          </div>
          <Skeleton className="h-48 w-full rounded-xl" />
          <p className="font-mono text-xs text-muted-foreground" role="status">
            Đang tải tài khoản…
          </p>
        </main>
      </div>
    )
  }

  if (boot === "anon" || !me) {
    return (
      <AuthView onAuthed={handleAuthed} bootError={bootError} onRetryBoot={bootLoad} />
    )
  }

  return (
    <>
      <AppShell
        me={me}
        section={section}
        onSection={setSection}
        onLogout={handleLogout}
        loggingOut={loggingOut}
        onRefreshMe={handleRefreshMe}
        refreshingMe={refreshingMe}
      >
        {section === "overview" ? (
          <Overview
            me={me}
            onGoPlans={() => setSection("plans")}
            onGoKeys={() => setSection("keys")}
            onGoGuide={() => setSection("guide")}
            onGoUsage={() => setSection("usage")}
          />
        ) : section === "plans" ? (
          <PlansView
            me={me}
            onPayOrder={setPaymentOrder}
            onOrderActivated={handleOrderActivated}
          />
        ) : section === "keys" ? (
          <ApiKeysView
            me={me}
            onKeysChanged={refreshMeSilently}
            onGoPlans={() => setSection("plans")}
          />
        ) : section === "orders" ? (
          <OrdersView
            refreshKey={ordersRefreshKey}
            onPayOrder={setPaymentOrder}
            onGoPlans={() => setSection("plans")}
          />
        ) : section === "usage" ? (
          <UsageView />
        ) : section === "guide" ? (
          <GuideView onGoKeys={() => setSection("keys")} onGoPlans={() => setSection("plans")} />
        ) : (
          <AccountView me={me} onLogout={handleLogout} loggingOut={loggingOut} />
        )}
      </AppShell>

      <PaymentDialog
        order={paymentOrder}
        onClose={closePayment}
        onPaid={handlePaymentPaid}
        onChanged={handleOrdersChanged}
      />
    </>
  )
}
