// @tcger-feature {"id":"navigation.appLinks","platform":"web","status":"partial","limitation":"Normal web aliases preserve targets. GitHub Pages publishes associations and a browser 404 fallback through demo entry; it uses sample/browser data and cannot access native private records. Hosted association headers and signed-device cold/warm links require verification."}
import "./fonts.css";
import "./globals.css";

import type { ReactNode } from "react";

import { ConvexClientProvider } from "@/components/providers/convex-client-provider";
import { QueryProvider } from "@/components/providers/query-provider";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { SetupGuard } from "@/components/auth/setup-guard";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import { isSingleUserModeEnabled } from "@/lib/single-user-mode";

// Document metadata (title template, manifest, icons, theme colour) lives in
// index.html and src/lib/metadata.ts. Single-user settings arrive from the
// server as window.__TCGER_SINGLE_USER__ before this module runs.
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <ConvexClientProvider data-oid=".wkkdfy">
        <ThemeProvider data-oid="jr5d..d">
          <QueryProvider data-oid="iu_0g7w">
            <SetupGuard singleUserMode={isSingleUserModeEnabled()} data-oid="6n258ug">
              {children}
            </SetupGuard>
          </QueryProvider>
        </ThemeProvider>
      </ConvexClientProvider>
      <ServiceWorkerRegister />
    </>
  );
}
