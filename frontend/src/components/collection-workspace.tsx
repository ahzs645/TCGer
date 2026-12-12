"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useSyncExternalStore } from "react";
import { serverLibrary } from "@tcg/client-runtime/remote";
import { sessionTransport } from "@/lib/api/transport";
import {
  capturePrivateSession,
  privateSessionGeneration,
  subscribePrivateSession,
} from "@/lib/private-session";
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

export function CollectionWorkspace({
  demo: demoRoute = false,
}: {
  demo?: boolean;
}) {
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
            service: serverLibrary(sessionTransport, token),
          }
        : null,
    [generation, token],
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
