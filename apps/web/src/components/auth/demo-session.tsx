"use client";

import { useEffect, useState } from "react";

import { demoLogin } from "@/lib/api/demo-adapter";
import { setDemoMode } from "@/lib/demo-mode";
import { usePathname } from "@/lib/navigation";
import { useAuthStore } from "@/stores/auth";

// Signing out remounts the pages, so this must outlive the component.
let checked = false;

/**
 * Opens the sample account for a visitor who followed a link straight to a
 * demo page. Without it, half of the page reads the sample collection and the
 * rest behaves as signed out, so the numbers disagree.
 *
 * It runs once per page load, so signing out of the demo is not undone, and it
 * never replaces an account that is already signed in.
 */
export function DemoSession({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()?.replace(/\/+$/, "") ?? "";
  const [ready, setReady] = useState(
    () =>
      checked ||
      pathname === "/demo" ||
      pathname.startsWith("/demo/shared/") ||
      Boolean(useAuthStore.getState().token),
  );

  useEffect(() => {
    checked = true;
    if (ready) return;
    setDemoMode(true);
    const { user, token } = demoLogin();
    useAuthStore.getState().setAuth(user, token);
    setReady(true);
  }, [ready]);

  return ready ? <>{children}</> : null;
}
