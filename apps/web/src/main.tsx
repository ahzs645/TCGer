import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";

import { ensureDemoInterceptor } from "@/lib/demo-mode";
import { createAppRouter } from "./router/routes";

// Pages load on demand, so demo mode must own fetch before the first one
// renders rather than when its providers mount.
ensureDemoInterceptor();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={createAppRouter()} />
  </StrictMode>,
);
