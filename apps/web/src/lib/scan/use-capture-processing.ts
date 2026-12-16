"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { cardGeometryClient } from "../api/card-geometry";
import { capturePrivateSession } from "../private-session";
import {
  DEMO_MODE_STORAGE_KEY,
  SCANNER_ENGINE_STORAGE_KEY,
} from "../storage/keys";
import { initialScannerEngine, type ScannerEngine } from "./capture-geometry";

const listeners = new Set<() => void>();
let memoryChoice: ScannerEngine | null = null;

export function scannerInDemo(token: string | null): boolean {
  if (token?.startsWith("demo-")) return true;
  if (typeof window === "undefined") return false;
  if (
    window.location.pathname === "/demo" ||
    window.location.pathname.startsWith("/demo/")
  )
    return true;
  try {
    return localStorage.getItem(DEMO_MODE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function snapshot(): string | null {
  try {
    return localStorage.getItem(SCANNER_ENGINE_STORAGE_KEY);
  } catch {
    return memoryChoice;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === SCANNER_ENGINE_STORAGE_KEY || event.key === null)
      listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function chooseEngine(engine: ScannerEngine) {
  memoryChoice = engine;
  try {
    localStorage.setItem(SCANNER_ENGINE_STORAGE_KEY, engine);
  } catch {
    /* The explicit choice still applies for this visit when storage is blocked. */
  }
  for (const listener of listeners) listener();
}

/** Both ordinary scan entry points share the user's explicit privacy choice. */
export function useCaptureProcessing(token: string | null) {
  const saved = useSyncExternalStore(subscribe, snapshot, () => null);
  const demo = scannerInDemo(token);
  const connected = Boolean(token) && !demo;
  return {
    engine: initialScannerEngine(saved, connected),
    chooseEngine,
    connected,
    demo,
  };
}

/** No image is sent during discovery, and stale account responses are discarded. */
export function useGeometryAvailability(
  token: string | null,
  connected: boolean,
) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    token: string;
    revision: number;
    available: boolean;
  } | null>(null);
  const current = result?.token === token && result?.revision === revision;
  useEffect(() => {
    if (!connected || !token) return;
    const controller = new AbortController();
    const origin = capturePrivateSession(token);
    const publish = (available: boolean) => {
      if (origin.current() && !controller.signal.aborted)
        setResult({ token, revision, available });
    };
    void cardGeometryClient
      .availability({ token, signal: controller.signal })
      .then((value) => publish(value.available))
      .catch(() => publish(false));
    return () => controller.abort();
  }, [connected, token, revision]);
  return {
    available: connected && current && result?.available === true,
    checking: connected && !current,
    retry: () => setRevision((value) => value + 1),
  };
}
