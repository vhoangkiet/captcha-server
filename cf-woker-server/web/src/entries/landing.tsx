import { createRoot } from "react-dom/client"
import "@/index.css"
import { Providers } from "@/components/providers"
import LandingPage from "@/pages/landing"

createRoot(document.getElementById("root")!).render(
  <Providers>
    <LandingPage />
  </Providers>,
)
