export function formatVND(value: number | null | undefined): string {
  const n = Number(value ?? 0)
  if (!Number.isFinite(n)) return "—"
  return `${new Intl.NumberFormat("vi-VN").format(n)} ₫`
}

export function formatNumber(value: number | null | undefined): string {
  const n = Number(value ?? 0)
  if (!Number.isFinite(n)) return "—"
  return new Intl.NumberFormat("vi-VN").format(n)
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export function formatDay(value: string | null | undefined): string {
  if (!value) return "—"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleDateString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  })
}

export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard
    .writeText(text)
    .then(() => true)
    .catch(() => false)
}

export function statusLabel(status: string): string {
  const map: Record<string, string> = {
    pending: "Chờ thanh toán",
    paid: "Đã thanh toán",
    expired: "Hết hạn",
    cancelled: "Đã huỷ",
    refunded: "Hoàn tiền",
    active: "Đang hoạt động",
    blocked: "Bị khoá",
    solved: "Giải được",
    skipped: "Bỏ qua",
    failed: "Lỗi",
  }
  return map[status] ?? status
}
