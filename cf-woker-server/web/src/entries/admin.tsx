import { createRoot } from "react-dom/client"
import "@/index.css"
import { Providers } from "@/components/providers"
import AdminPage from "@/pages/admin"

createRoot(document.getElementById("root")!).render(
  <Providers>
    <AdminPage />
  </Providers>,
)
