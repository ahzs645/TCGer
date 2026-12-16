"use client";

import React from "react";
import {
  ConvexBetterAuthProvider,
  type AuthClient,
} from "@convex-dev/better-auth/react";
import { ConvexReactClient } from "convex/react";

import { authClient, useSession } from "@/lib/auth-client";
import { toAuthUser } from "@/lib/auth-helpers";
import { ensureDemoInterceptor, isDemoMode } from "@/lib/demo-mode";
import {
  getSingleUserAuthUser,
  isSingleUserModeEnabled,
  SINGLE_USER_TOKEN,
} from "@/lib/single-user-mode";
import { resolvePublicConvexOrigin } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import {
  authLifecycleRevision,
  canSynchronizeAuthSession,
  subscribeAuthLifecycle,
} from "@/lib/auth-lifecycle";

function AuthSessionSync() {
  ensureDemoInterceptor();

  const { data: session, isPending } = useSession();
  const authRevision = React.useSyncExternalStore(
    subscribeAuthLifecycle,
    authLifecycleRevision,
    () => 0,
  );
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const setAuth = useAuthStore((state) => state.setAuth);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const singleUserMode = isSingleUserModeEnabled();

  React.useEffect(() => {
    const onDemoRoute =
      typeof window !== "undefined" &&
      (window.location.pathname === "/demo" ||
        window.location.pathname.startsWith("/demo/"));

    if (onDemoRoute || isDemoMode()) {
      return;
    }

    if (singleUserMode) {
      setAuth(getSingleUserAuthUser(), SINGLE_USER_TOKEN);
      return;
    }

    if (isPending) {
      return;
    }

    const user = session?.user as Record<string, unknown> | undefined;
    const token = session?.session?.token;
    // The hook can retain an older response after a failed or superseded fetch.
    // Only a snapshot approved by the current auth intent may change accounts.
    if (!canSynchronizeAuthSession(user?.id as string | undefined, token))
      return;

    if (!user || !token) {
      if (isAuthenticated) {
        clearAuth();
      }
      return;
    }

    setAuth(toAuthUser(user), token);
  }, [
    authRevision,
    clearAuth,
    isAuthenticated,
    isPending,
    session,
    setAuth,
    singleUserMode,
  ]);

  return null;
}

export function ConvexClientProvider({
  children,
  initialToken,
}: {
  children: React.ReactNode;
  initialToken?: string | null;
}) {
  ensureDemoInterceptor();
  const [convexClient] = React.useState(
    () => new ConvexReactClient(resolvePublicConvexOrigin()),
  );

  return (
    <ConvexBetterAuthProvider
      client={convexClient}
      // The adapter derives its AuthClient from a generic plugin list, which
      // collapses useSession().data to never once its own type imports resolve.
      authClient={authClient as unknown as AuthClient}
      initialToken={initialToken}
      data-oid="40dpbt1"
    >
      <AuthSessionSync data-oid="l8vquw2" />
      {children}
    </ConvexBetterAuthProvider>
  );
}
