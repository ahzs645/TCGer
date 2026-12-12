"use client";
import { useState } from "react";
import { Text, View } from "react-native";
import type { Card } from "@tcg/api-types";
import {
  restrictions,
  tools,
  type Client,
  type ScanOptions,
  type Display,
  type Tool,
  type ToolRow,
  type Snapshot,
} from "@tcg/client-runtime";
import {
  Button,
  Chip,
  color,
  Field,
  games,
  Loading,
  Row,
  styles as s,
  useLoad,
} from "./ui";
import { DeckCheckout, Finance } from "./workflows";
import { Storage } from "./storage";
import { CardRow } from "./collection";
import { Camera, Search } from "./icons";
import { supportsServerScan } from "@tcg/client-runtime/api/scan";
import { useServerEmbedding } from "./toolkit";
import { Market } from "./market";
type Remote = NonNullable<Client["remote"]>;
export type PickPhoto = (source: "camera" | "library") => Promise<File | null>;
export type Perform = (
  work: () => Promise<void>,
  onSuccess: () => void,
) => void;

export function Results({
  market,
  load,
  requestId,
  settings,
  open,
}: {
  market?: Client;
  load: (signal: AbortSignal) => Promise<Card[]>;
  requestId: string;
  settings: Display;
  open: (card: Card) => void;
}) {
  const result = useLoad(requestId, load);
  const [limit, more] = useState(40);
  const [filter, setFilter] = useState("");
  if (!result.value) return <Loading {...result} />;
  const terms = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = terms.length
    ? result.value.filter((card) => {
        const text = [
          card.name,
          card.setCode,
          card.setName,
          card.collectorNumber,
          card.rarity,
          card.language,
          card.id,
        ]
          .join(" ")
          .toLowerCase();
        return terms.every((term) => text.includes(term));
      })
    : result.value;
  return (
    <View>
      <Text style={s.meta}>
        {result.value.length
          ? matches.length + " of " + result.value.length + " results"
          : "No matches. Try another name or game."}
      </Text>
      {result.value.length > 1 && (
        <Field
          label="Filter printings"
          value={filter}
          placeholder="Set, number, rarity or language"
          onChangeText={setFilter}
        />
      )}
      {settings.showPricing && market && (
        <Market client={market} cards={matches.slice(0, limit)} />
      )}
      {matches.slice(0, limit).map((card, i) => (
        <CardRow
          key={card.tcg + ":" + card.id + ":" + i}
          card={card}
          settings={settings}
          open={() => open(card)}
        />
      ))}
      {matches.length > limit && (
        <Button quiet title="Show more" onPress={() => more(limit + 40)} />
      )}
    </View>
  );
}
export function Explorer({
  market,
  client,
  settings,
  open,
  pick,
  initial,
  submit,
  manual,
}: {
  market?: Client;
  client: Client;
  settings: Display;
  open: (card: Card) => void;
  pick?: PickPhoto;
  initial?: { query: string; game?: string };
  submit: (query: string, game?: string) => void;
  manual?: () => void;
}) {
  const [query, setQuery] = useState(initial?.query ?? "");
  const [game, setGame] = useState(initial?.game);
  const embedding =
    useServerEmbedding(pick ? client.remote : undefined) && game === "pokemon";
  const [preferred, choose] = useState<ScanOptions["scanEngine"]>();
  const engine =
    preferred === "embedding" && !embedding ? undefined : preferred;
  const [hint, scope] = useState("");
  const [photo, setPhoto] = useState<{
    file: File;
    options: ScanOptions;
    game?: string;
    sequence: number;
  }>();
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  async function capture(source: "camera" | "library") {
    if (!pick || picking) return;
    setPicking(true);
    setError("");
    try {
      const file = await pick(source);
      if (file)
        setPhoto({
          file,
          game,
          options: {
            scanEngine: engine,
            setCodeHint: hint.trim() || undefined,
          },
          sequence: (photo?.sequence ?? 0) + 1,
        });
    } catch {
      setError("The photo could not be opened. Check your device permissions.");
    } finally {
      setPicking(false);
    }
  }
  function search() {
    if (!query.trim()) return;
    setPhoto(undefined);
    submit(query.trim(), game);
  }
  return (
    <>
      <Field
        label="Card name"
        value={query}
        onChangeText={setQuery}
        returnKeyType="search"
        onSubmitEditing={search}
        placeholder="Search by name or set"
      />
      <View style={s.wrap}>
        <Chip
          title="All games"
          selected={!game}
          onPress={() => setGame(undefined)}
        />
        {Object.entries(games).map(([id, name]) => (
          <Chip
            key={id}
            title={name}
            selected={game === id}
            onPress={() => setGame(id)}
          />
        ))}
      </View>
      <View style={s.wrap}>
        <Button
          title="Search cards"
          icon={<Search color="white" size={17} />}
          onPress={search}
          disabled={!query.trim()}
        />
        {manual && <Button title="Enter manually" quiet onPress={manual} />}
      </View>
      {manual && (
        <Text style={s.meta}>
          {client.apple
            ? "Search your installed game catalogs or enter a new printing."
            : "Search this device’s saved cards or enter a new printing."}
        </Text>
      )}
      {pick && client.remote && !supportsServerScan(game) && (
        <Text style={s.meta}>
          Photo matching is available for Pokémon, Magic and Yu-Gi-Oh! You can
          search this game by name.
        </Text>
      )}
      {pick && client.remote && supportsServerScan(game) && (
        <View style={s.stack}>
          <Text style={s.meta}>
            Send a card photo to your server for matching. Review the printing
            before saving.
          </Text>
          <View style={s.wrap}>
            <Chip
              title="Automatic"
              selected={!engine}
              onPress={() => choose(undefined)}
            />
            <Chip
              title="Image hash"
              selected={engine === "phash"}
              onPress={() => choose("phash")}
            />
            {embedding && (
              <Chip
                title="Embedding"
                selected={engine === "embedding"}
                onPress={() => choose("embedding")}
              />
            )}
          </View>
          <Field
            label="Set code hint (optional)"
            autoCorrect={false}
            value={hint}
            onChangeText={scope}
          />
          <View style={s.wrap}>
            <Button
              quiet
              icon={<Camera size={17} color={color.ink} />}
              title="Take photo"
              disabled={picking}
              onPress={() => void capture("camera")}
            />
            <Button
              quiet
              title="Choose photo"
              disabled={picking}
              onPress={() => void capture("library")}
            />
          </View>
          {!!error && <Text style={{ color: color.danger }}>{error}</Text>}
        </View>
      )}
      {photo && client.remote ? (
        <Results
          market={market}
          key={"photo-" + photo.sequence}
          requestId={"photo-" + photo.sequence}
          load={(signal) =>
            client.remote!.scan(photo.file, photo.game, signal, photo.options)
          }
          settings={settings}
          open={open}
        />
      ) : (
        initial && (
          <Results
            market={market}
            key={JSON.stringify(initial)}
            requestId={JSON.stringify(initial)}
            load={(signal) =>
              client.search(initial.query, initial.game, signal)
            }
            settings={settings}
            open={open}
          />
        )
      )}
    </>
  );
}

export function Manual({ open }: { open: (card: Card) => void }) {
  const [name, setName] = useState(""),
    [tcg, setGame] = useState("pokemon"),
    [code, setCode] = useState(""),
    [number, setNumber] = useState(""),
    [id, setId] = useState("");
  return (
    <>
      <View style={s.wrap}>
        {Object.entries(games).map(([key, label]) => (
          <Chip
            key={key}
            title={label}
            selected={tcg === key}
            onPress={() => setGame(key)}
          />
        ))}
      </View>
      <Field label="Card name" value={name} onChangeText={setName} />
      <Field
        label="Set code"
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
      />
      <Field label="Collector number" value={number} onChangeText={setNumber} />
      <Field
        label="Printing ID"
        value={id}
        onChangeText={setId}
        autoCapitalize="none"
        placeholder="Provider identifier for this printing"
      />
      <Button
        title="Review card"
        disabled={!name.trim() || !id.trim()}
        onPress={() =>
          open({
            id: id.trim(),
            tcg,
            name: name.trim(),
            setCode: code.trim() || undefined,
            collectorNumber: number.trim() || undefined,
          })
        }
      />
    </>
  );
}
export function ToolMenu({
  remote,
  open,
  pricing,
  allowed,
}: {
  allowed?: readonly Tool[];
  remote: Remote;
  open: (tool: Tool) => void;
  pricing: boolean;
}) {
  const result = useLoad("features", remote.features);
  if (!result.value) return <Loading {...result} />;
  return (
    <View>
      {(Object.keys(tools) as Tool[]).map((tool) => {
        if (allowed && !allowed.includes(tool)) return null;
        const flag = restrictions[tool];
        if (flag && result.value?.[flag] === false) return null;
        if (!pricing && (tool === "analytics" || tool === "alerts"))
          return null;
        return (
          <Row key={tool} title={tools[tool]} onPress={() => open(tool)} />
        );
      })}
    </View>
  );
}
export function ToolPage({
  remote,
  tool,
  snapshot,
  refresh,
  perform,
  busy,
  open,
}: {
  remote: Remote;
  tool: Tool;
  snapshot: Snapshot;
  refresh: () => void;
  perform: Perform;
  busy: boolean;
  open: (set: NonNullable<ToolRow["set"]>, title: string) => void;
}) {
  const result = useLoad(tool, (signal) => remote.browse(tool, signal));
  const [expanded, expand] = useState(""),
    [limit, more] = useState(40),
    [query, filter] = useState("");
  if (!result.value) return <Loading {...result} />;
  if (tool === "storage")
    return (
      <Storage
        snapshot={snapshot}
        rows={result.value}
        busy={busy}
        commit={(action) => perform(() => remote.perform(action), result.retry)}
      />
    );
  const rows = result.value.filter((row) =>
    (row.title + " " + row.detail).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <>
      {tool === "finance" && snapshot.preferences.showPricing && (
        <Finance remote={remote} />
      )}
      {tool === "notifications" && result.value.length > 0 && (
        <Button
          quiet
          disabled={busy}
          title="Mark all read"
          onPress={() => perform(remote.readActivity, result.retry)}
        />
      )}
      {result.value.length > 10 && (
        <Field label="Filter" value={query} onChangeText={filter} />
      )}
      {!rows.length && (
        <Text style={s.meta}>{query ? "No matches." : "No entries yet."}</Text>
      )}
      <View>
        {rows.slice(0, limit).map((row) => (
          <View key={row.id}>
            <Row
              title={row.title}
              detail={row.detail}
              image={row.image}
              onPress={
                row.set
                  ? () => open(row.set!, row.title)
                  : tool === "decks" || row.lines?.length
                    ? () => expand(expanded === row.id ? "" : row.id)
                    : undefined
              }
            />
            {expanded === row.id &&
              row.lines?.map((line, i) => (
                <Text
                  selectable
                  style={[s.text, { paddingVertical: 6 }]}
                  key={i}
                >
                  {line}
                </Text>
              ))}
            {expanded === row.id && tool === "decks" && (
              <DeckCheckout
                id={row.id}
                remote={remote}
                snapshot={snapshot}
                busy={busy}
                perform={perform}
              />
            )}
            {row.canUndo &&
              (expanded === row.id ? (
                <View style={s.stack}>
                  <Text style={s.meta}>
                    Undo this change only if the affected copies have stayed the
                    same?
                  </Text>
                  <Button
                    title="Confirm undo"
                    disabled={busy}
                    onPress={() =>
                      perform(
                        () => remote.perform({ type: "undo", id: row.id }),
                        () => {
                          result.retry();
                          refresh();
                        },
                      )
                    }
                  />
                  <Button
                    quiet
                    title="Cancel"
                    disabled={busy}
                    onPress={() => expand("")}
                  />
                </View>
              ) : (
                <Button
                  quiet
                  title="Undo change"
                  disabled={busy}
                  onPress={() => expand(row.id)}
                />
              ))}
            {row.follow && (
              <Button
                quiet
                title="Follow guide"
                disabled={busy}
                onPress={() =>
                  perform(() => remote.follow(row.follow!), result.retry)
                }
              />
            )}
          </View>
        ))}
      </View>
      {rows.length > limit && (
        <Button quiet title="Show more" onPress={() => more(limit + 40)} />
      )}
    </>
  );
}
