# Captcha SaaS frontend

React + Vite + Tailwind CSS v4 + shadcn/ui. Font self-host: Be Vietnam Pro + IBM Plex Mono.

```bash
npm install
npm run dev      # Vite dev, proxy /v1 -> 127.0.0.1:8787
npm run build    # output dist/, served by Worker Static Assets
```

Source:
- `src/pages/landing.tsx` — landing
- `src/pages/app.tsx` — user dashboard
- `src/pages/admin.tsx` — admin control desk
- `src/components/ui/` — shadcn components
- `src/lib/` — API client, types, format
- `src/index.css` — design tokens + font-face

Design brief: `../docs/DESIGN.md`.
