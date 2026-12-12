"use client";
import { useEffect, useRef, useState } from "react";
import { AppState, Image, Platform, Text, View } from "react-native";
import type { Card } from "@tcg/api-types";
import type { Photo, Quad, ScanChoice } from "@tcg/client-runtime/operations";
import {
  bounds,
  recoverOrientation,
  collectorSuggestion,
  grid,
  pageGrid,
  identify,
  observe,
  outlines,
  safeQuad,
  type Consensus,
  type Engine,
  type Entry,
  type Frame,
  type Pocket,
  type Recording,
  type Settings,
} from "@tcg/client-runtime/scanner";
import { serverScanGames } from "@tcg/client-runtime/api/scan";
import { Button, Field, Row, games, message, styles as s } from "./ui";
import {
  Choice,
  Confirm,
  Load,
  Toggle,
  useSaved,
  useServerEmbedding,
  type Context,
} from "./toolkit";
import { OutlineEditor, Pages } from "./binder-camera";
import { Market } from "./market";
import { InventoryReview } from "./transactions";
import { ScannerAssets, TestInputs } from "./diagnostics";

function SharedSession({
  ctx,
  entries,
  language,
}: {
  ctx: Context;
  entries: Entry[];
  language: string;
}) {
  const [code, enter] = useState(""),
    [id, set] = useState(""),
    [tick, reload] = useState(0);
  const remote = ctx.remote!;
  return (
    <View style={s.panel}>
      <Text style={s.heading}>Shared web session</Text>
      <Field label="Join code" value={code} onChangeText={enter} />
      <Confirm
        title="Send selected results"
        disabled={!code.trim() || !entries.length || ctx.busy}
        action={() =>
          ctx.perform(
            async () => {
              for (const entry of entries) {
                const {
                  id: externalId,
                  name,
                  tcg,
                  setCode,
                  setName,
                  rarity,
                  imageUrl,
                } = entry.card;
                await remote.execute((api) =>
                  api.share({
                    code: code.trim(),
                    externalId,
                    name,
                    tcg,
                    setCode,
                    setName,
                    rarity,
                    imageUrl,
                    language: entry.language,
                    confidence: entry.confidence,
                    clientEventId: entry.rowId,
                  }),
                );
              }
            },
            () => {
              reload(tick + 1);
              ctx.report({ notice: "Results sent." });
            },
          )
        }
      />
      <Button
        quiet
        title="Create session"
        disabled={ctx.busy}
        onPress={() =>
          ctx.perform(
            async () => {
              const session = await remote.execute((api) =>
                api.createSession(language),
              );
              set(session.id);
              enter(session.code);
            },
            () => {},
          )
        }
      />
      {id && (
        <Load
          id={id + tick}
          load={(signal) => remote.execute((api) => api.received(id), signal)}
        >
          {(items, retry) => (
            <>
              {items.map((item) => (
                <Row
                  key={item.id}
                  title={item.name}
                  detail={item.language + " · " + item.externalId}
                />
              ))}
              <Button title="Refresh received cards" onPress={retry} />
            </>
          )}
        </Load>
      )}
    </View>
  );
}

function Tray({
  ctx,
  entries,
  save,
  language,
}: {
  ctx: Context;
  entries: Entry[];
  save: (change: (entries: Entry[]) => Entry[]) => void;
  language: string;
}) {
  const selected = entries.filter((e) => e.selected);
  return (
    <>
      <Text style={s.heading}>
        Session tray · {selected.length} of {entries.length} selected
      </Text>
      {entries.map((entry) => (
        <View key={entry.rowId} style={s.panel}>
          <Toggle
            label={
              entry.card.name +
              " · " +
              (entry.card.setCode ?? entry.card.id) +
              " · " +
              entry.language
            }
            value={entry.selected}
            set={(on) =>
              save((current) =>
                current.map((e) =>
                  e.rowId === entry.rowId ? { ...e, selected: on } : e,
                ),
              )
            }
          />
          <Button
            quiet
            title="Remove card"
            onPress={() =>
              save((current) => current.filter((e) => e.rowId !== entry.rowId))
            }
          />
        </View>
      ))}
      {!!entries.length && (
        <View style={s.wrap}>
          <Button
            quiet
            title="Select all"
            onPress={() =>
              save((current) => current.map((e) => ({ ...e, selected: true })))
            }
          />
          <Confirm title="Clear tray" action={() => save(() => [])} />
        </View>
      )}
      {ctx.data.preferences.showPricing && (
        <Market client={ctx.client} cards={selected.map((e) => e.card)} />
      )}
      <InventoryReview
        ctx={ctx}
        source="scanner"
        rows={selected.map(({ rowId, card, language }) => ({
          rowId,
          card,
          language,
          quantity: 1,
        }))}
      />
      {ctx.remote && (
        <SharedSession ctx={ctx} entries={selected} language={language} />
      )}
    </>
  );
}
export function Scanner({ ctx }: { ctx: Context }) {
  const { io, client, remote } = ctx;
  const embedding = useServerEmbedding(remote);
  const [localGames, setLocalGames] = useState(serverScanGames);
  useEffect(() => {
    if (!client.scanner) return;
    const request = new AbortController();
    client.scanner.diagnostics({}, request.signal).then(
      (models) => {
        if (!request.signal.aborted) setLocalGames(Object.keys(models));
      },
      () => {},
    );
    return () => request.abort();
  }, [client.scanner]);
  const [saved, save, ready] = useSaved<Settings>(ctx, "scan-settings", {
    game: "pokemon",
    language: "en",
    engine: Platform.OS !== "web" && client.scanner ? "local" : "phash",
    autoOpen: true,
    setCode: "",
    interval: 1200,
  });
  const available =
    saved.engine === "local" && client.scanner ? localGames : serverScanGames;
  const game = available.includes(saved.game) ? saved.game : "pokemon";
  const settings: Settings = {
    ...saved,
    game,
    engine:
      saved.engine === "embedding" && (!embedding || game !== "pokemon")
        ? "phash"
        : saved.engine,
  };
  const [tray, setTray] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let revision = 0;
    setLoaded(false);
    function refresh() {
      const current = ++revision;
      ctx.files.get<Entry[]>("tray", []).then(
        (items) => {
          if (revision === current) {
            setTray(items);
            setLoaded(true);
          }
        },
        (cause) => ctx.report({ error: message(cause) }),
      );
    }
    const unsubscribe = ctx.files.subscribe("tray", refresh);
    refresh();
    return () => {
      revision++;
      unsubscribe();
    };
  }, [ctx.files]);
  function store(change: (entries: Entry[]) => Entry[]) {
    return ctx.files.update<Entry[]>("tray", [], change);
  }
  const [testing] = useSaved(ctx, "testing", false);
  const [camera, mount] = useState(false),
    [torch, light] = useState(false),
    [automatic, auto] = useState(false),
    [capture, trigger] = useState(0);
  const [binder, mode] = useState(false),
    [precision, detect] = useState(false),
    [dimensions, resize] = useState("3");
  const [pageCorners, align] = useState<Quad>();
  const [photo, set] = useState<Photo>(),
    [pockets, review] = useState<Pocket[]>([]),
    [active, select] = useState(0),
    [crop, preview] = useState<Photo>();
  const [queue, pending] = useState<{ image: Photo; row?: Pocket }[]>([]),
    [expanded, open] = useState(true),
    [progress, status] = useState(""),
    [error, report] = useState("");
  const [record, recording] = useState(false),
    [attempts, include] = useState(false),
    [upload, send] = useState(false),
    [frames, log] = useState<Frame[]>([]);
  const [sent, markSent] = useState<string[]>([]);
  const [processing, wait] = useState(false),
    [waiting, request] = useState(false);
  const controller = useRef<AbortController | null>(null),
    consensus = useRef<Consensus | undefined>(undefined);
  const pocket = pockets[active];
  const [retrySeconds, setRetrySeconds] = useState(0);
  const options = {
    ...settings,
    record,
    attempts,
    upload,
    binder,
    automatic,
    onRateLimit: setRetrySeconds,
  };
  const hasEngine = !!remote || !!client.scanner;
  const supported = settings.engine === "local" ? !!client.scanner : !!remote;
  const awaitingCapture = useRef(false);
  const Camera = io.camera;
  function stop() {
    awaitingCapture.current = false;
    controller.current?.abort();
    auto(false);
    mount(false);
    light(false);
    request(false);
    consensus.current = undefined;
  }
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (value) => {
      if (value !== "active" && camera) stop();
    });
    return () => {
      subscription.remove();
      controller.current?.abort();
    };
  }, [camera]);
  function snap() {
    awaitingCapture.current = true;
    request(true);
    trigger((v) => v + 1);
  }
  useEffect(() => {
    if (!camera || !automatic || waiting || processing || ctx.busy) return;
    const timer = setTimeout(snap, settings.interval);
    return () => clearTimeout(timer);
  }, [camera, automatic, waiting, processing, ctx.busy, settings.interval]);
  function adjust(next: Partial<Settings>) {
    stop();
    const updated = { ...settings, ...next };
    if (updated.engine === "embedding" && updated.game !== "pokemon")
      updated.engine = "phash";
    if (
      updated.engine !== settings.engine ||
      updated.game !== settings.game ||
      updated.setCode !== settings.setCode
    ) {
      preview(undefined);
      review((rows) =>
        rows.map(({ quad, index, rotation }) => ({ quad, index, rotation })),
      );
      pending((items) => items.map(({ image }) => ({ image })));
      status("");
    }
    save(updated);
  }
  function entry(card: Card, choice: ScanChoice): Entry {
    return {
      rowId: io.id(),
      card,
      language: settings.language,
      confidence: choice.confidence,
      selected: true,
    };
  }
  function restore(source: Photo, rows: Pocket[]) {
    align(undefined);
    markSent([]);
    set(source);
    review(rows);
    select(0);
    preview(undefined);
    open(true);
  }
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    report("");
    wait(true);
    try {
      await work(current.signal);
    } catch (e) {
      if (!current.signal.aborted) {
        report(message(e));
        auto(false);
      }
    } finally {
      if (current.signal.aborted) status("");
      setRetrySeconds(0);
      controller.current = null;
      wait(false);
      request(false);
    }
  }
  async function cropInput(source: Photo, quad: Quad, signal: AbortSignal) {
    const corrected = JSON.stringify(quad) !== JSON.stringify(bounds);
    return !corrected
      ? source
      : client.apple
        ? await io.decode(
            await client.apple.invoke(
              "crop",
              { uri: source.uri, quad },
              signal,
            ),
          )
        : await io.crop(source, quad);
  }
  async function analyze(
    source: Photo,
    rows: Pocket[],
    signal: AbortSignal,
    retry?: number,
  ) {
    const next = [...rows],
      evidence = [...frames];
    for (let i = 0; i < rows.length; i++) {
      if (retry !== undefined && i !== retry) continue;
      const p = rows[i];
      if (signal.aborted) return;
      status("Analyzing " + (i + 1) + " of " + rows.length);
      const start = Date.now();
      try {
        const quad = safeQuad(p.quad);
        const corrected = JSON.stringify(quad) !== JSON.stringify(bounds);
        const upright = await cropInput(source, quad, signal);
        let rotation = p.rotation ?? 0;
        let input = rotation ? await io.rotate(upright, rotation) : upright;
        if (signal.aborted) return;
        if (retry !== undefined) preview(input);
        if (!supported) {
          status("Crop preview");
          return;
        }
        let result = await identify(
          client,
          input,
          { ...options, corrected },
          signal,
        );
        if (signal.aborted) return;
        if (
          settings.engine === "local" &&
          !automatic &&
          !binder &&
          retry === undefined &&
          !record
        ) {
          const recovered = await recoverOrientation(
            result,
            async (degrees) => {
              status("Checking orientation…");
              const rotated = await io.rotate(upright, degrees);
              return identify(
                client,
                rotated,
                { ...options, corrected },
                signal,
              );
            },
            signal,
          );
          if (recovered.rotation) {
            rotation = recovered.rotation;
            result = recovered.choice;
            input = await io.rotate(upright, rotation);
            if (signal.aborted) return;
            preview(input);
          }
        }
        const duration = Date.now() - start;
        next[i] = { index: p.index, quad, choice: result, rotation };
        if (record) {
          const image = await io.encode(input);
          if (signal.aborted) return;
          const frame = {
            image,
            game: settings.game,
            binder,
            automatic,
            setCode: settings.setCode,
            actual: result.cards[0]?.id,
            duration,
            quad,
            diagnostics: result.diagnostics,
          };
          if (
            evidence.length >= 60 ||
            JSON.stringify(evidence).length + JSON.stringify(frame).length >
              64000000
          ) {
            recording(false);
            throw new Error("Recording full. Save or clear it to continue.");
          }
          evidence.push(frame);
          log([...evidence]);
        }
        if (automatic) {
          const observation = observe(consensus.current, result);
          consensus.current = observation;
          if (observation.accept) {
            const staged = entry(result.cards[0], result);
            await store((current) => [...current, staged]);
            if (signal.aborted) return;
          }
          status(
            (observation.accept
              ? "Added to tray"
              : observation.held
                ? "Remove the card to scan another"
                : observation.frames
                  ? "Stable frames " + observation.frames
                  : "Looking for a card") +
              " · " +
              duration +
              " ms",
          );
        } else
          status(
            (result.cards.length
              ? result.cards[0].name
              : "No confident match") +
              " · " +
              duration +
              " ms",
          );
      } catch (e) {
        if (signal.aborted) return;
        next[i] = { ...p, error: message(e) };
        if (!binder) {
          review(next);
          throw e;
        }
      }
      review([...next]);
    }
    open(settings.autoOpen || binder);
  }
  function process(source: Photo, signal: AbortSignal) {
    return (async () => {
      const quads = binder ? grid(+dimensions, +dimensions) : [bounds];
      let rows: Pocket[] = quads.map((quad, index) => ({ index, quad }));
      restore(source, rows);
      if (precision && remote && settings.engine !== "local") {
        const result = await remote.execute(
          (api, cancel) => api.outlines(source.file, cancel),
          signal,
        );
        if (signal.aborted) return;
        rows = outlines(source, result)
          .slice(0, binder ? 100 : 1)
          .map((quad, index) => ({ index, quad }));
        review(rows);
      }
      if (supported) await analyze(source, rows, signal);
    })();
  }
  function photos() {
    void run(async (signal) => {
      const items = await io.photos(true);
      if (signal.aborted || !items.length) return;
      if (items.length === 1 || binder || !supported || precision || record) {
        pending(items.slice(1).map((image) => ({ image })));
        await process(items[0], signal);
        return;
      }
      const batch: { image: Photo; row: Pocket }[] = [];
      for (const image of items) {
        if (signal.aborted) return;
        status("Identifying " + (batch.length + 1) + " of " + items.length);
        const row: Pocket = { index: 0, quad: bounds };
        try {
          row.choice = await identify(client, image, options, signal);
        } catch (e) {
          row.error = message(e);
        }
        batch.push({ image, row });
      }
      if (signal.aborted) return;
      restore(batch[0].image, [batch[0].row]);
      pending(batch.slice(1));
      status("Review " + batch.length + " imported photos.");
    });
  }
  function update(change: Partial<Pocket>) {
    review(pockets.map((p, i) => (active === i ? { ...p, ...change } : p)));
  }
  function slotKey(p: Pocket) {
    return JSON.stringify([p.index, p.selected?.tcg, p.selected?.id]);
  }
  async function add() {
    const chosen = pockets.flatMap((p) =>
      p.selected && p.choice && !sent.includes(slotKey(p))
        ? [entry(p.selected, p.choice)]
        : [],
    );
    await store((current) => [...current, ...chosen]);
    if (!binder) review(pockets.map((p) => ({ ...p, selected: undefined })));
    if (binder)
      markSent([...sent, ...pockets.filter((p) => p.selected).map(slotKey)]);
    status(chosen.length + " added to tray.");
  }
  const busy = ctx.busy || processing || waiting;
  if (!ready || !loaded) return <Text style={s.meta}>Loading scanner…</Text>;
  if (ctx.demo) return <TestInputs />;
  return (
    <>
      {hasEngine ? (
        <>
          <Choice
            values={{
              ...(client.scanner ? { local: "On device" } : {}),
              ...(remote
                ? {
                    phash: "Server hash",
                    ...(embedding && game === "pokemon"
                      ? { embedding: "Server embedding" }
                      : {}),
                  }
                : {}),
            }}
            value={settings.engine}
            set={(engine) => adjust({ engine: engine as Engine })}
          />
          <Text style={s.meta}>
            {!supported
              ? "Select an available engine to identify cards. Only crop previews are available with the saved engine."
              : settings.engine === "local"
                ? "Recognition stays on this device."
                : "Recognition sends each selected image or automatic frame to your server."}
          </Text>
        </>
      ) : (
        <Text style={s.meta}>
          Connect a recognition server to identify cards. You can frame and crop
          photos here.
        </Text>
      )}
      <Choice
        values={Object.fromEntries(
          available.map((key) => [key, games[key] ?? key]),
        )}
        value={settings.game}
        set={(game) => adjust({ game })}
      />
      {settings.engine === "local" && client.scanner && (
        <ScannerAssets ctx={ctx} game={settings.game} />
      )}
      <Field
        label="Set code hint"
        value={settings.setCode}
        onChangeText={(setCode) => adjust({ setCode })}
      />
      <Field
        label="Assumed language"
        maxLength={16}
        value={settings.language}
        onChangeText={(language) => adjust({ language })}
      />
      <Toggle
        label="Open results automatically"
        value={settings.autoOpen}
        set={(autoOpen) => adjust({ autoOpen })}
      />
      <Toggle
        label="Binder page"
        value={binder}
        set={(on) => {
          stop();
          mode(on);
          align(undefined);
          set(undefined);
          review([]);
          pending([]);
        }}
      />
      {binder && (
        <Choice
          values={{ 2: "2 × 2", 3: "3 × 3", 4: "4 × 4" }}
          value={dimensions}
          set={resize}
        />
      )}
      {remote && settings.engine !== "local" && (
        <Toggle
          label="Precision outlines · YOLO11s and Cardstream"
          value={precision}
          set={detect}
        />
      )}
      {testing && (
        <View style={s.panel}>
          <Text style={s.heading}>Scanner testing</Text>
          <Choice
            values={{
              500: "0.5 seconds",
              1200: "1.2 seconds",
              3000: "3 seconds",
            }}
            value={String(settings.interval)}
            set={(n) => adjust({ interval: +n })}
          />
          {remote && settings.engine !== "local" && (
            <Toggle
              label="Keep debug photos and analysis on server"
              value={upload}
              disabled={busy}
              set={send}
            />
          )}
          <Toggle
            label="Record analyzed frames on device"
            value={record}
            disabled={busy}
            set={recording}
          />
          {record && client.apple && (
            <Toggle
              label="Include attempt images"
              value={attempts}
              set={include}
            />
          )}
          <Text style={s.meta}>
            {frames.length} frames · {record ? "Recording" : "Paused"}
          </Text>
          {!!frames.length && (
            <>
              <Button
                title="Save recording"
                disabled={busy}
                onPress={() =>
                  ctx.perform(
                    async () => {
                      const id = io.id();
                      const recordings = await ctx.files.get<Recording[]>(
                        "recordings",
                        [],
                      );
                      await ctx.files.put("recordings", [
                        { id, createdAt: new Date().toISOString(), frames },
                        ...recordings,
                      ]);
                    },
                    () => {
                      recording(false);
                      log([]);
                      ctx.report({ notice: "Recording saved." });
                    },
                  )
                }
              />
              <Button
                quiet
                title="Export frames"
                onPress={() =>
                  ctx.perform(
                    () => io.exportFile(JSON.stringify({ frames })),
                    () => {},
                  )
                }
              />
              <Confirm title="Clear recording" action={() => log([])} />
              {frames.slice(-5).map((f, i) => (
                <Text key={i} style={s.meta}>
                  {f.game} · {f.actual ?? "miss"} · {f.duration} ms
                </Text>
              ))}
            </>
          )}
        </View>
      )}
      {!camera ? (
        <View style={s.wrap}>
          <Button title="Import photos" disabled={busy} onPress={photos} />
          <Button
            title="Open camera"
            disabled={busy}
            onPress={() => mount(true)}
          />
        </View>
      ) : (
        <>
          <Camera
            torch={torch}
            capture={capture}
            fail={(reason) => {
              stop();
              report(reason);
            }}
            onPhoto={(p) => {
              request(false);
              if (!awaitingCapture.current) return;
              awaitingCapture.current = false;
              void run((signal) => process(p, signal));
            }}
          />
          <Toggle label="Flashlight" value={torch} set={light} />
          {!binder && supported && (
            <Toggle
              label="Automatic · require three matching frames"
              value={automatic}
              set={(v) => {
                if (!v) {
                  awaitingCapture.current = false;
                  controller.current?.abort();
                }
                consensus.current = undefined;
                auto(v);
              }}
            />
          )}
          <View style={s.wrap}>
            <Button
              title="Capture"
              disabled={busy || automatic}
              onPress={snap}
            />
            <Button quiet title="Close camera" onPress={stop} />
          </View>
        </>
      )}
      {!!progress && <Text style={s.notice}>{progress}</Text>}
      {!!retrySeconds && (
        <Text style={s.meta}>
          Server busy. Retrying this image after {retrySeconds} seconds.
        </Text>
      )}
      {processing && !camera && (
        <Button
          quiet
          title="Cancel scan"
          onPress={() => controller.current?.abort()}
        />
      )}
      {!!error && <Text style={s.meta}>{error}</Text>}
      {!!queue.length && (
        <Button
          title={"Next photo · " + queue.length + " remaining"}
          disabled={busy}
          onPress={() => {
            pending(queue.slice(1));
            const next = queue[0];
            if (next.row) restore(next.image, [next.row]);
            else void run((signal) => process(next.image, signal));
          }}
        />
      )}
      {automatic && testing && photo && pocket && (
        <OutlineEditor
          photo={photo}
          pockets={pockets}
          active={active}
          select={select}
          change={(quad) => {
            stop();
            update({
              quad,
              choice: undefined,
              selected: undefined,
              rotation: 0,
              suggestedId: undefined,
            });
          }}
        />
      )}
      {photo && binder && pageCorners && !automatic && (
        <View style={s.panel}>
          <Text style={s.heading}>Align binder grid</Text>
          <Text style={s.meta}>
            Tap the four outer corners of the cards, starting at the top left
            and moving clockwise. Leave out the rings and page margins.
          </Text>
          <OutlineEditor
            photo={photo}
            pockets={[{ index: 0, quad: pageCorners }]}
            active={0}
            change={align}
            select={() => {}}
            pageSize={+dimensions}
          />
          <Button
            title="Scan aligned pockets"
            disabled={busy}
            onPress={() =>
              void run(async (signal) => {
                const rows = pageGrid(+dimensions, pageCorners).map(
                  (quad, index) => ({ quad, index }),
                );
                restore(photo, rows);
                if (supported) await analyze(photo, rows, signal);
              })
            }
          />
          <Button
            quiet
            title="Cancel alignment"
            disabled={busy}
            onPress={() => align(undefined)}
          />
        </View>
      )}
      {photo && pocket && !automatic && !pageCorners && (
        <>
          {binder && !sent.length && !pockets.some((row) => row.selected) && (
            <Button
              title="Align binder grid"
              disabled={busy}
              onPress={() => align(bounds)}
            />
          )}
          <OutlineEditor
            photo={photo}
            pockets={pockets}
            active={active}
            select={(i) => {
              select(i);
              preview(undefined);
            }}
            change={(quad) =>
              update({
                quad,
                choice: undefined,
                selected: undefined,
                rotation: 0,
                suggestedId: undefined,
              })
            }
          />
          <Button
            quiet
            title="Rotate 90° and retry"
            disabled={busy}
            onPress={() =>
              void run((signal) =>
                analyze(
                  photo,
                  pockets.map((p, i) =>
                    i === active
                      ? {
                          index: p.index,
                          quad: p.quad,
                          rotation: ((p.rotation ?? 0) + 90) % 360,
                        }
                      : p,
                  ),
                  signal,
                  active,
                ),
              )
            }
          />
          {!!pocket.rotation && (
            <Text style={s.meta}>
              Reviewed angle · {pocket.rotation}° clockwise
            </Text>
          )}
          <Button
            title="Retry corrected crop"
            disabled={busy}
            onPress={() =>
              void run((signal) => analyze(photo, pockets, signal, active))
            }
          />
          {crop && (
            <Image
              source={{ uri: crop.uri }}
              resizeMode="contain"
              style={{ height: 180 }}
            />
          )}
          {!!pocket.error && <Text style={s.meta}>{pocket.error}</Text>}
          {!expanded && (
            <Button title="Review matches" onPress={() => open(true)} />
          )}
          {expanded && pocket.choice && (
            <>
              <Text style={s.label}>
                Choose the exact printing ·{" "}
                {Math.round(pocket.choice.confidence * 100)}%
                {settings.engine === "local" && Platform.OS === "web"
                  ? " similarity"
                  : ""}
              </Text>
              {pocket.choice.reviewRequired &&
                pocket.choice.cards.length > 0 && (
                  <Text style={s.meta}>
                    Check the set and collector number before adding.
                  </Text>
                )}
              {settings.engine === "local" &&
                client.scanner?.footer &&
                pocket.choice.cards.length > 1 && (
                  <Button
                    quiet
                    title="Read collector number"
                    disabled={busy}
                    onPress={() =>
                      void run(async (signal) => {
                        const cards = pocket.choice!.cards;
                        const game = cards[0].tcg;
                        status("Reading the card footer on this device…");
                        const source = await cropInput(
                          photo,
                          safeQuad(pocket.quad),
                          signal,
                        );
                        const input = pocket.rotation
                          ? await io.rotate(source, pocket.rotation)
                          : source;
                        const text = await client.scanner!.footer!(
                          input,
                          game,
                          signal,
                        );
                        if (signal.aborted) return;
                        const suggestedId = collectorSuggestion(cards, text);
                        update({ suggestedId });
                        status(
                          suggestedId
                            ? "Collector number matched one printing. Check it before adding."
                            : "No unique collector number. Choose a printing manually.",
                        );
                      })
                    }
                  />
                )}
              {pocket.choice.cards.map((c) => (
                <Row
                  key={c.tcg + c.id}
                  title={(pocket.selected?.id === c.id ? "✓ " : "") + c.name}
                  image={c.imageUrl}
                  detail={[
                    pocket.suggestedId === c.id ? "Collector number match" : "",
                    c.setName,
                    c.setCode,
                    c.collectorNumber,
                    c.id,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  onPress={() =>
                    update({
                      selected: pocket.selected?.id === c.id ? undefined : c,
                    })
                  }
                />
              ))}
              {testing && (
                <Text selectable style={s.meta}>
                  {JSON.stringify(
                    pocket.choice.diagnostics,
                    (k, v) => (k === "images" ? v.length + " images" : v),
                    2,
                  )}
                </Text>
              )}
            </>
          )}
          <Button
            title="Add selections to tray"
            disabled={
              busy ||
              !pockets.some((p) => p.selected && !sent.includes(slotKey(p)))
            }
            onPress={() => void run(add)}
          />
        </>
      )}
      {binder && !pageCorners && (
        <Pages ctx={ctx} pockets={pockets} photo={photo} restore={restore} />
      )}
      <Tray
        ctx={ctx}
        entries={tray}
        save={(change) =>
          void store(change).catch((cause) =>
            ctx.report({ error: message(cause) }),
          )
        }
        language={settings.language}
      />
    </>
  );
}
