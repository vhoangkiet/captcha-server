import { Card } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Separator } from "@/components/ui/separator"

// Bitmap mẫu 10 cột x 20 hàng. Các chỉ số cell được bật sáng (khớp bản cũ).
const BITMAP_ON = new Set([
  12, 13, 14, 15, 22, 25, 32, 35, 42, 45, 52, 53, 54, 55, 62, 65, 72, 75, 82,
  85, 92, 93, 94, 95, 112, 113, 114, 115, 122, 125, 132, 135, 142, 145, 152,
  153, 154, 155, 162, 165, 172, 175, 182, 185, 192, 193, 194, 195,
])

export function DecodeConsole() {
  return (
    <aside aria-label="Bảng decode mẫu">
      <Card className="scanline gap-4 rounded-2xl border border-border py-5 ring-0">
        <div className="flex items-center justify-between px-5">
          <span className="font-mono text-xs tracking-[0.08em] text-muted-foreground">
            DECODE CONSOLE
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tracking-wider text-chart-3">
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-chart-3"
            />
            LIVE
          </span>
        </div>

        <div className="px-5">
          <div
            aria-hidden="true"
            className="mx-auto grid w-[220px] max-w-full grid-cols-10 gap-[2px] rounded-lg border border-border bg-background p-2.5"
          >
            {Array.from({ length: 200 }, (_, i) => (
              <span
                key={i}
                className={
                  BITMAP_ON.has(i)
                    ? "aspect-square rounded-[1px] bg-chart-2 shadow-[0_0_6px_rgba(110,231,249,0.4)]"
                    : "aspect-square rounded-[1px] bg-secondary"
                }
              />
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-x-5 gap-y-3 px-5">
          <div>
            <div className="font-mono text-[40px] leading-none font-semibold tracking-[0.05em] text-foreground tabular-nums sm:text-[44px]">
              8988
            </div>
            <div className="mt-1.5 font-mono text-xs text-muted-foreground">
              kết quả giải
            </div>
          </div>
          <div className="font-mono text-xs text-muted-foreground">
            <strong className="data-num mb-0.5 block text-base font-semibold text-foreground">
              0.982
            </strong>
            confidence
          </div>
          <div className="font-mono text-xs text-muted-foreground">
            <strong className="data-num mb-0.5 block text-base font-semibold text-foreground">
              112 ms
            </strong>
            độ trễ
          </div>
        </div>

        <div className="px-5">
          <Separator />
        </div>

        <div className="px-5">
          <div className="mb-1.5 flex items-center justify-between font-mono text-xs text-muted-foreground">
            <span>Quota hôm nay</span>
            <span className="data-num">248 / 300</span>
          </div>
          <Progress
            value={82.7}
            aria-label="Quota hôm nay: 248 trên 300 lượt"
            className="h-2 [&_[data-slot=progress-indicator]]:bg-gradient-to-r [&_[data-slot=progress-indicator]]:from-primary [&_[data-slot=progress-indicator]]:to-chart-2"
          />
          <p className="mt-3 font-mono text-[11px] text-muted-foreground">
            bitmap 10×20 · Avatar captcha · gating an toàn
          </p>
        </div>
      </Card>
    </aside>
  )
}
