"use client";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Text, View, Switch } from "react-native";
import type { Client, Snapshot } from "@tcg/client-runtime";
import type { Photo, Quad } from "@tcg/client-runtime/operations";
import type { FileStore, ScopedStore } from "@tcg/client-runtime/inventory";
import { Button, Chip, Loading, styles as s, useLoad, message } from "./ui";
import type { Perform } from "./explorer";

export interface CameraProps {
  torch: boolean;
  capture: number;
  onPhoto: (photo: Photo) => void;
  fail: (reason: string) => void;
}
export interface WorkspaceIO {
  id: () => string;
  store: FileStore;
  camera: ComponentType<CameraProps>;
  photos: (many: boolean) => Promise<Photo[]>;
  decode: (uri: string) => Promise<Photo>;
  encode: (photo: Photo) => Promise<string>;
  rotate: (photo: Photo, degrees: number) => Promise<Photo>;
  crop: (source: Photo, quad: Quad) => Promise<Photo>;
  cache: (
    key: string,
    urls: string[],
    progress: (n: number) => void,
    signal: AbortSignal,
  ) => Promise<Record<string, string>>;
  clear: (key: string) => Promise<void>;
  share: (message: string) => Promise<void>;
  exportFile: (json: string) => Promise<void>;
  importFile: () => Promise<unknown | null>;
}
export const panels = {
  packs: "Pack studio",
  scanner: "Scan cards",
  dex: "Pokédex",
  folders: "Smart folders",
  intake: "Add physical cards",
  finance: "Costs and sales",
  audit: "Storage audit",
  downloads: "Game downloads",
  debug: "Scanner diagnostics",
} as const;
export type Panel = keyof typeof panels;
export interface Context {
  client: Client;
  remote?: NonNullable<Client["remote"]>;
  data: Snapshot;
  io: WorkspaceIO;
  files: ScopedStore;
  busy: boolean;
  perform: Perform;
  report: (value: { error?: string; notice?: string }) => void;
  show: (panel: Panel) => void;
  updated: () => void;
  demo: boolean;
}
export function Toggle({
  label,
  value,
  set,
  disabled,
}: {
  label: string;
  value: boolean;
  set: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={s.row}>
      <Text style={[s.text, s.grow]}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        disabled={disabled}
        onValueChange={set}
      />
    </View>
  );
}
export function Choice({
  values,
  value,
  set,
}: {
  values: Readonly<Record<string, string>>;
  value: string;
  set: (id: string) => void;
}) {
  return (
    <View style={s.wrap}>
      {Object.entries(values).map(([id, name]) => (
        <Chip
          key={id}
          title={name}
          selected={id === value}
          onPress={() => set(id)}
        />
      ))}
    </View>
  );
}
export function Binder({
  data,
  value,
  set,
}: {
  data: Snapshot;
  value: string;
  set: (id: string) => void;
}) {
  return (
    <View style={s.stack}>
      <Text style={s.label}>Binder</Text>
      {data.binders.length ? (
        <Choice
          values={Object.fromEntries(data.binders.map((b) => [b.id, b.name]))}
          value={value}
          set={set}
        />
      ) : (
        <Text style={s.meta}>Create a binder first.</Text>
      )}
    </View>
  );
}
export function useServerEmbedding(remote: Client["remote"]) {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    setEnabled(false);
    if (!remote) return;
    const request = new AbortController();
    remote.features(request.signal).then(
      (features) => {
        if (!request.signal.aborted)
          setEnabled(features.scanEmbedding === true);
      },
      () => {},
    );
    return () => request.abort();
  }, [remote]);
  return enabled;
}

export function useSaved<T>(context: Context, key: string, initial: T) {
  const [value, change] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    setReady(false);
    context.files.get(key, initial).then(
      (v) => {
        if (live) {
          change(v);
          setReady(true);
        }
      },
      (cause) => context.report({ error: message(cause) }),
    );
    return () => {
      live = false;
    };
  }, [key, context.files]);
  function save(next: T) {
    if (!ready) return;
    change(next);
    void context.files
      .put(key, next)
      .catch((cause) => context.report({ error: message(cause) }));
  }
  return [value, save, ready] as const;
}
export function Load<T>({
  id,
  load,
  children,
}: {
  id: string;
  load: (signal: AbortSignal) => Promise<T>;
  children: (data: T, retry: () => void) => ReactNode;
}) {
  const result = useLoad(id, load);
  return result.value === undefined ? (
    <Loading {...result} />
  ) : (
    <>{children(result.value, result.retry)}</>
  );
}
export function Confirm({
  title,
  action,
  disabled,
}: {
  title: string;
  action: () => void;
  disabled?: boolean;
}) {
  const [asking, ask] = useState(false);
  return asking ? (
    <View style={s.wrap}>
      <Button
        title={"Confirm " + title}
        disabled={disabled}
        onPress={() => {
          ask(false);
          action();
        }}
      />
      <Button quiet title="Cancel" onPress={() => ask(false)} />
    </View>
  ) : (
    <Button title={title} disabled={disabled} onPress={() => ask(true)} />
  );
}
