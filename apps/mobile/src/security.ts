import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, NativeModules, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as Authentication from "expo-local-authentication";
import { parseLibraryLink, type AppleBridge } from "@tcg/client-runtime";

export const apple: AppleBridge | undefined =
  Platform.OS === "ios" ? NativeModules.TCGerLibrary : undefined;
const key = "tcger.preview.lock";
export function useSecurity() {
  const [enabled, setEnabled] = useState<boolean>();
  const [error, showError] = useState("");
  const [locked, setLocked] = useState(true);
  const [foreground, show] = useState(AppState.currentState === "active");
  const [pending, setPending] = useState(false);
  const [link, setLink] = useState<string>();
  const generation = useRef(0);
  const running = useRef(false);

  const initialize = useCallback(async () => {
    showError("");
    try {
      await apple?.invoke("reset", "{}");
      const value = await SecureStore.getItemAsync(key);
      if (value !== null && value !== "1" && value !== "0") throw new Error();
      setEnabled(value === "1");
      setLocked(value === "1");
    } catch {
      showError(
        "Unable to verify the device lock. Unlock your device and retry.",
      );
    }
  }, []);
  useEffect(() => {
    void initialize();
    const receive = (url: string) => {
      if (parseLibraryLink(url)) setLink(url);
    };
    void Linking.getInitialURL()
      .then((url) => {
        if (url) receive(url);
      })
      .catch(() => {});
    const urls = Linking.addEventListener("url", ({ url }) => receive(url));
    const states = AppState.addEventListener("change", (state) => {
      show(state === "active");
      if (state === "background") {
        generation.current++;
        setLocked(true);
      }
    });
    return () => {
      urls.remove();
      states.remove();
    };
  }, [initialize]);

  async function verify() {
    if (running.current) throw new Error("Authentication in progress.");
    const request = generation.current;
    running.current = true;
    setPending(true);
    try {
      const response = await Authentication.authenticateAsync({
        promptMessage: "Unlock TCGer",
        cancelLabel: "Cancel",
        biometricsSecurityLevel: "strong",
      });
      if (!response.success || generation.current !== request)
        throw new Error("Device authentication was not completed.");
    } finally {
      running.current = false;
      setPending(false);
    }
  }
  async function toggle(
    next: boolean,
    sync?: (value: boolean) => Promise<void>,
  ) {
    await verify();
    const start = generation.current;
    // On enable, suppress widgets before enabling the persistent setting.
    if (next) await sync?.(true);
    await SecureStore.setItemAsync(key, next ? "1" : "0");
    setEnabled(next);
    setLocked(generation.current !== start);
    if (!next) await sync?.(false);
  }
  async function unlock() {
    if (enabled === undefined) return initialize();
    showError("");
    try {
      await verify();
      setLocked(false);
    } catch {
      showError("Authentication failed or was cancelled. Try again.");
    }
  }
  return {
    enabled,
    error,
    pending,
    unlock,
    toggle,
    link,
    consume: () => setLink(undefined),
    foreground,
    shield: enabled === undefined || (enabled && (locked || !foreground)),
  };
}
