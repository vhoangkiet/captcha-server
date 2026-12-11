import { cn } from "@/lib/utils"

export function Brand({ className }: { className?: string }) {
  return (
    <a
      href="/"
      className={cn(
        "inline-flex shrink-0 items-center gap-2.5 rounded-md font-bold text-foreground no-underline transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
        className
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-[30px] shrink-0 place-items-center rounded-lg bg-primary font-mono text-sm font-bold text-primary-foreground"
      >
        C
      </span>
      <span>Captcha SaaS</span>
    </a>
  )
}
