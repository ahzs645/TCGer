"use client";

import dynamic from "@/lib/dynamic";
import { Link } from "@/lib/navigation";
import { useRouter } from "@/lib/navigation";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { Display } from "@tcg/client-runtime";
import { publishInventoryChange } from "@/lib/inventory-events";
import { browserScanner } from "@/lib/scan/browser-scanner";
import { serverLibrary } from "@tcg/client-runtime/remote";
import { sessionTransport } from "@/lib/api/transport";
import {
  capturePrivateSession,
  privateSessionGeneration,
  subscribePrivateSession,
} from "@/lib/private-session";
import { browserMedia } from "./workspace-media";
import { isDemoMode } from "@/lib/demo-mode";
import { useAuthStore } from "@/stores/auth";
import { useWishlistsStore } from "@/stores/wishlists";

// Keep the React Native Web renderer out of unrelated routes and mount it
// only after browser auth hydration and installation of the demo adapter.
const Workspace = dynamic(
  () => import("@tcg/client-ui").then((module) => module.Workspace),
  { ssr: false },
);

function pickPhoto(source: "camera" | "library") {
  return new Promise<File | null>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (source === "camera") input.capture = "environment";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

function observeVisibility(notify: () => void) {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}

// A browser can report "offline" while the LAN server is still reachable.
// Probe on either signal and let the runtime decide when reads need a retry.
function observeNetwork(notify: () => void) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

// @tcger-feature {"id":"library.liveUpdates","platform":"web","status":"implemented","modes":["server"],"requires":["authenticated-server"],"limitation":"The shared workspace follows binders, wishlists and display preferences while visible."}
export function CollectionWorkspace({
  demo: demoRoute = false,
}: {
  demo?: boolean;
}) {
  const visible = useSyncExternalStore(
    observeVisibility,
    () => !document.hidden,
    () => false,
  );
  const demoActive = isDemoMode();
  const demo = demoRoute || demoActive;
  const router = useRouter();
  const token = useAuthStore((state) => state.token);
  const generation = useSyncExternalStore(
    subscribePrivateSession,
    privateSessionGeneration,
    () => 0,
  );
  const scope = useMemo(
    () =>
      token
        ? {
            generation,
            session: capturePrivateSession(token),
            service: {
              ...serverLibrary(sessionTransport, token),
              scanner: demo ? undefined : browserScanner,
            },
          }
        : null,
    [demo, generation, token],
  );
  const syncSnapshot = useCallback(
    (display: Display) => {
      if (!scope?.session.current()) return;
      const auth = useAuthStore.getState();
      if (
        auth.user &&
        (auth.user.showPricing !== display.showPricing ||
          auth.user.showCardNumbers !== display.showCardNumbers)
      )
        auth.updateStoredPreferences({
          showPricing: display.showPricing,
          showCardNumbers: display.showCardNumbers,
        });
      useWishlistsStore.setState({ hasFetched: false });
      publishInventoryChange(scope.session);
    },
    [scope],
  );
  if (!scope || (demoRoute && !demoActive)) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <Link className="underline" href={demo ? "/demo" : "/"}>
          {demo ? "Enter Demo" : "Return to sign in"}
        </Link>
      </main>
    );
  }
  return (
    <main className="flex h-dvh flex-col">
      <Workspace
        active={demo || visible}
        observeNetwork={observeNetwork}
        onSnapshot={demo ? undefined : syncSnapshot}
        io={browserMedia}
        demo={demo}
        key={scope.generation}
        source={demo ? "TCGer Demo" : "Connected library"}
        service={scope.service}
        pick={demo ? undefined : pickPhoto}
        availableTools={
          demo
            ? ["history", "sets", "guides", "analytics", "finance"]
            : undefined
        }
        accountClosed={
          demo
            ? undefined
            : () => {
                if (!scope.session.current()) return;
                useAuthStore.getState().clearAuth();
                router.replace("/");
              }
        }
        exitLabel="Return to dashboard"
        exit={() => router.push(demo ? "/demo/dashboard" : "/")}
        onChanged={(change) => {
          if (!scope.session.current()) return;
          if (change.type === "preferences")
            useAuthStore.getState().updateStoredPreferences(change.values);
          else if (change.type === "removeWish" || change.kind === "wishlists")
            useWishlistsStore.setState({ hasFetched: false });
        }}
      />
    </main>
  );
}
