import { Brand } from "@/components/brand"
import { Button } from "@/components/ui/button"

const NAV_LINKS = [
  { href: "#signal", label: "Tín hiệu" },
  { href: "#pricing", label: "Bảng giá" },
  { href: "#steps", label: "Cách dùng" },
  { href: "#faq", label: "FAQ" },
] as const

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-[1180px] flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2.5 sm:px-5 lg:h-16 lg:flex-nowrap lg:py-0">
        <Brand />

        <nav
          aria-label="Điều hướng chính"
          className="order-3 flex w-full items-center gap-4 overflow-x-auto lg:order-none lg:ml-auto lg:w-auto lg:overflow-visible"
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="inline-flex min-h-11 shrink-0 items-center rounded-md px-0.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:min-h-11"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <Button
          asChild
          className="ml-auto min-h-11 px-4 text-sm lg:ml-5 lg:min-h-9"
        >
          <a href="/app">Dùng thử 3 ngày</a>
        </Button>
      </div>
    </header>
  )
}
