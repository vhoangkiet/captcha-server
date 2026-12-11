import { createRoot } from "react-dom/client"
import "@/index.css"
import { Providers } from "@/components/providers"
import AppPage from "@/pages/app"

createRoot(document.getElementById("root")!).render(
  <Providers>
    <AppPage />
  </Providers>,
)
