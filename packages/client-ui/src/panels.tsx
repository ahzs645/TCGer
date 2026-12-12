"use client";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { Card } from "@tcg/api-types";
import { scopedStore } from "@tcg/client-runtime/inventory";
import {
  buildPokedex,
  filterPokedex,
  POKEDEX_GENERATIONS,
  pokedexProgress,
  type PokedexOwnershipFilter,
} from "@tcg/client-runtime/pokedex";
import { Button, Field, Row, styles as s } from "./ui";
import {
  panels,
  Choice,
  Confirm,
  Load,
  useSaved,
  type Context,
  type Panel,
} from "./toolkit";
import { IntakePanel, FinancePanel, Audit } from "./transactions";
import { Packs } from "./packs";
import { Scanner } from "./scanner";
import { Diagnostics } from "./diagnostics";

export function PanelMenu({
  remote,
  pricing,
  apple,
  show,
  demo,
}: {
  remote: boolean;
  pricing: boolean;
  apple: boolean;
  show: Context["show"];
  demo: boolean;
}) {
  const visible: Panel[] = ["dex", "folders", "packs", "scanner"];
  if (remote) visible.push("intake", "audit");
  if (!demo && pricing) visible.push("finance");
  if (apple) visible.push("downloads");
  const [clicks, tap] = useState(0);
  return (
    <>
      <Text style={s.label}>Collection tools</Text>
      {visible.map((id) => (
        <Row key={id} title={panels[id]} onPress={() => show(id)} />
      ))}
      <Button quiet title="Workspace v1" onPress={() => tap((n) => n + 1)} />
      {clicks >= 7 && (
        <Row title={panels.debug} onPress={() => show("debug")} />
      )}
    </>
  );
}

type PartialContext = Omit<Context, "files">;
const transient = new WeakMap<Context["client"], Map<string, string>>();
export function WorkspacePanel({
  ctx,
  panel,
  scope,
}: {
  ctx: PartialContext;
  panel: Panel;
  scope?: string;
}) {
  return (
    <Load
      id={scope ?? "workspace"}
      load={async (signal) => {
        if (!ctx.remote) return ctx.client.apple ? "apple" : "device";
        const profile = await ctx.remote.profile(signal);
        if (!profile.id)
          throw new Error(
            "Cannot load this account’s workspace without a user ID.",
          );
        return JSON.stringify([scope, profile.id]);
      }}
    >
      {(key) => <Content ctx={ctx} panel={panel} identity={key} />}
    </Load>
  );
}
function Content({
  ctx: base,
  panel,
  identity,
}: {
  ctx: PartialContext;
  panel: Panel;
  identity: string;
}) {
  const { client, io, demo } = base;
  const files = useMemo(() => {
    if (!demo) return scopedStore(io.store, identity);
    const map = transient.get(client) ?? new Map<string, string>();
    transient.set(client, map);
    return scopedStore(
      {
        read: async (key) => map.get(key) ?? null,
        write: async (k, v) => {
          map.set(k, v);
        },
      },
      "demo",
    );
  }, [identity, client, io, demo]);
  const ctx = { ...base, files };
  const Component = {
    dex: Dex,
    folders: Folders,
    finance: FinancePanel,
    audit: Audit,
    intake: IntakePanel,
    packs: Packs,
    downloads: Downloads,
    scanner: Scanner,
    debug: Diagnostics,
  }[panel];
  return (
    <View style={s.stack}>
      <Component ctx={ctx} />
    </View>
  );
}
function Dex({ ctx }: { ctx: Context }) {
  const [query, set] = useState(""),
    [region, select] = useState("all"),
    [ownership, filter] = useState<PokedexOwnershipFilter>("all"),
    [limit, more] = useState(30),
    [open, toggle] = useState(0);
  const all = useMemo(
    () =>
      buildPokedex(
        [],
        ctx.data.binders.flatMap((b) =>
          b.cards.map((i) => ({ ...i.card, quantity: i.quantity })),
        ),
      ),
    [ctx.data],
  );
  const dex = filterPokedex(all, {
    generation: region === "all" ? "all" : Number(region),
  });
  const progress = pokedexProgress(dex);
  const rows = filterPokedex(dex, { query, ownership });
  return (
    <>
      <Text style={s.heading}>
        {progress.owned} of {progress.total} species owned
      </Text>
      <Choice
        values={{
          all: "National",
          ...Object.fromEntries(
            POKEDEX_GENERATIONS.map((g) => ["g" + g.id, g.label]),
          ),
        }}
        value={region === "all" ? region : "g" + region}
        set={(id) => select(id.replace(/^g/, ""))}
      />
      <Choice
        values={{ all: "All", owned: "Owned", missing: "Missing" }}
        value={ownership}
        set={(v) => filter(v as PokedexOwnershipFilter)}
      />
      <Field label="Name or Pokédex number" value={query} onChangeText={set} />
      {rows.slice(0, limit).map((r) => (
        <View key={r.number}>
          <Row
            title={"#" + r.number + " · " + r.name}
            detail={
              r.owned
                ? r.ownedQuantity +
                  " copies · " +
                  r.ownedPrintings +
                  " printings"
                : "Missing"
            }
            onPress={() => toggle(open === r.number ? 0 : r.number)}
          />
          {open === r.number &&
            r.printings.map((p) => (
              <Row
                key={p.id}
                title={p.name + " × " + p.ownedQuantity}
                detail={[p.setName, p.collectorNumber, p.rarity]
                  .filter(Boolean)
                  .join(" · ")}
                image={p.imageUrlSmall ?? p.imageUrl}
              />
            ))}
        </View>
      ))}
      {rows.length > limit && (
        <Button title="More species" onPress={() => more(limit + 30)} />
      )}
    </>
  );
}
type Filter = { name: string; condition: string; tag: string };
function Folders({ ctx }: { ctx: Context }) {
  const [folders, save, ready] = useSaved<Filter[]>(ctx, "folders", []);
  const [name, set] = useState(""),
    [condition, select] = useState(""),
    [tag, filter] = useState("");
  const copies = ctx.data.binders.flatMap((b) =>
    b.cards.flatMap((i) =>
      (i.copies ?? []).map((copy) => ({ copy, binder: b.name, card: i.card })),
    ),
  );
  const options = (items: string[]) =>
    Object.fromEntries([...new Set(items)].filter(Boolean).map((v) => [v, v]));
  const rows = copies.filter(
    ({ copy }) =>
      (!condition || copy.condition === condition) &&
      (!tag || copy.tags?.some((t) => t.label === tag)),
  );
  return (
    <>
      <Text style={s.meta}>
        Saved filters follow physical copies in every binder on this device.
      </Text>
      {folders.map((f) => (
        <Row
          key={f.name}
          title={f.name}
          detail={[f.condition, f.tag].filter(Boolean).join(" · ")}
          onPress={() => {
            set(f.name);
            select(f.condition);
            filter(f.tag);
          }}
        />
      ))}
      <Choice
        values={{
          "": "Any condition",
          ...options(copies.map((c) => c.copy.condition ?? "")),
        }}
        value={condition}
        set={select}
      />
      <Choice
        values={{
          "": "Any tag",
          ...options(
            copies.flatMap((c) => c.copy.tags?.map((t) => t.label) ?? []),
          ),
        }}
        value={tag}
        set={filter}
      />
      <Field label="Folder name" value={name} onChangeText={set} />
      <Button
        title="Save filter"
        disabled={!ready || !name.trim()}
        onPress={() =>
          save([
            ...folders.filter((f) => f.name !== name.trim()),
            { name: name.trim(), condition, tag },
          ])
        }
      />
      {folders.some((f) => f.name === name) && (
        <Confirm
          title="Delete filter"
          action={() => {
            save(folders.filter((f) => f.name !== name));
            set("");
          }}
        />
      )}
      <Text style={s.heading}>{rows.length} matching copies</Text>
      {rows.map(({ copy, binder, card }) => (
        <Row
          key={copy.id}
          title={card.name}
          detail={[
            binder,
            copy.condition,
            copy.tags?.map((t) => t.label).join(", "),
          ]
            .filter(Boolean)
            .join(" · ")}
          image={card.imageUrlSmall}
        />
      ))}
    </>
  );
}
function Downloads({ ctx }: { ctx: Context }) {
  const apple = ctx.client.apple!;
  const [url, set] = useState(""),
    [query, search] = useState(""),
    [results, list] = useState<Card[]>([]);
  return (
    <Load id="packages" load={(signal) => apple.invoke("packages", {}, signal)}>
      {(packages, retry) => (
        <>
          <Field
            label="Publisher manifest URL"
            value={url}
            autoCapitalize="none"
            onChangeText={set}
          />
          <Confirm
            title="Install verified catalog"
            disabled={ctx.busy || !url.trim()}
            action={() =>
              ctx.perform(async () => {
                await apple.invoke("install", { url: url.trim() });
              }, retry)
            }
          />
          <Button
            title="Check for updates"
            quiet
            onPress={() =>
              ctx.perform(async () => {
                await apple.invoke("packages", { refresh: true });
              }, retry)
            }
          />
          <Field
            label="Search installed cards"
            value={query}
            onChangeText={search}
          />
          {packages.map((pkg) => (
            <View key={pkg.id} style={s.panel}>
              <Text style={s.heading}>
                {pkg.name} · {pkg.version}
              </Text>
              {pkg.error && <Text style={s.meta}>{pkg.error}</Text>}
              <Button
                title={"Browse " + pkg.name}
                onPress={() =>
                  ctx.perform(
                    async () =>
                      list(
                        await apple.invoke("offlineSearch", {
                          id: pkg.id,
                          query,
                        }),
                      ),
                    () => {},
                  )
                }
              />
              {pkg.update && (
                <Confirm
                  title={"Update to " + pkg.update}
                  action={() =>
                    ctx.perform(async () => {
                      await apple.invoke("update", { id: pkg.id });
                    }, retry)
                  }
                />
              )}
              {pkg.capabilities.map((kind) => (
                <Button
                  key={kind}
                  quiet
                  title={"Download " + kind}
                  onPress={() =>
                    ctx.perform(async () => {
                      await apple.invoke("capability", { id: pkg.id, kind });
                    }, retry)
                  }
                />
              ))}
            </View>
          ))}
          {results.map((c) => (
            <Row
              key={c.id}
              title={c.name}
              detail={c.setName}
              image={c.imageUrlSmall}
            />
          ))}
        </>
      )}
    </Load>
  );
}
