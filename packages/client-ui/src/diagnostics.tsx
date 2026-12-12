"use client";
import { useState } from "react";
import { Image, Text, View } from "react-native";
import { DEMO_CARDS } from "@tcg/client-runtime/demo-cards";
import type {
  CardScanDebugCaptureSummary,
  CardScanReviewTag,
} from "@tcg/client-runtime/api/scan";
import {
  identify,
  readRecording,
  type Engine,
  type Recording,
} from "@tcg/client-runtime/scanner";
import { Button, Field, Row, styles as s } from "./ui";
import {
  Choice,
  Confirm,
  Load,
  Toggle,
  useSaved,
  type Context,
} from "./toolkit";

export function ScannerAssets({ ctx, game }: { ctx: Context; game?: string }) {
  const apple = ctx.client.apple!;
  return (
    <Load
      id="models"
      load={(signal) =>
        apple.invoke("diagnostics", game ? {} : { kind: "verify" }, signal)
      }
    >
      {(models, retry) => (
        <>
          {game && !models[game] && (
            <Text style={s.meta}>
              No downloadable recognition assets available for this game.
            </Text>
          )}
          {Object.entries(models)
            .filter(([name]) => !game || name === game)
            .map(([name, details]) => (
              <View key={name} style={s.panel}>
                <Text style={s.heading}>{name} recognition</Text>
                <Text selectable style={s.meta}>
                  {JSON.stringify(details, null, 2)}
                </Text>
                <Confirm
                  title={"Download and verify " + name + " model"}
                  disabled={ctx.busy}
                  action={() =>
                    ctx.perform(async () => {
                      await apple.invoke("diagnostics", {
                        game: name,
                        refresh: true,
                      });
                    }, retry)
                  }
                />
              </View>
            ))}
        </>
      )}
    </Load>
  );
}
export function TestInputs() {
  const [size, set] = useState("1"),
    [answer, pick] = useState("");
  const cards = DEMO_CARDS.slice(0, +size);
  return (
    <View style={s.panel}>
      <Text style={s.heading}>Scanner practice</Text>
      <Text style={s.meta}>
        Fixed demo results for reviewing printings. No photos are sent or cards
        added.
      </Text>
      <Choice
        values={{ 1: "Demo card", 9: "Demo page" }}
        value={size}
        set={(id) => {
          set(id);
          pick("");
        }}
      />
      {cards.map((card, i) => (
        <Row
          key={card.id}
          title={"Slot " + (i + 1) + " · " + card.name}
          detail={card.setName + " · " + card.id}
          onPress={() => pick(card.id)}
        />
      ))}
      {!!answer && <Text style={s.notice}>Reviewed {answer}</Text>}
    </View>
  );
}
const tags: CardScanReviewTag[] = [
  "wrong_printing",
  "wrong_species",
  "bad_crop",
  "blur",
  "glare",
  "multiple_cards",
  "energy_or_trainer",
  "no_card_present",
];
function Capture({
  ctx,
  capture: c,
  retry,
}: {
  ctx: Context;
  capture: CardScanDebugCaptureSummary;
  retry: () => void;
}) {
  const [status, choose] = useState(c.feedbackStatus),
    [labels, mark] = useState(c.reviewTags ?? []),
    [expected, edit] = useState(c.expectedExternalId ?? ""),
    [notes, change] = useState(c.notes ?? "");
  const urls = [
    c.sourceImageUrl,
    ...Object.entries(c.artifactImages ?? {})
      .filter(([name]) => name.endsWith("Url"))
      .map(([, v]) => v),
  ].filter((s): s is string => !!s);
  return (
    <View style={s.panel}>
      <Load
        id={c.id}
        load={(signal) =>
          ctx.remote!.execute(
            async (api) =>
              urls.flatMap((url) => {
                try {
                  return [
                    api.asset(new URL(url, "https://unused.invalid").pathname),
                  ];
                } catch {
                  return [];
                }
              }),
            signal,
          )
        }
      >
        {(photos) => (
          <View style={s.wrap}>
            {photos.map((uri) => (
              <Image
                key={uri}
                style={{ width: 145, height: 200 }}
                resizeMode="contain"
                source={{ uri }}
              />
            ))}
          </View>
        )}
      </Load>
      <Text selectable style={s.meta}>
        {JSON.stringify(
          { match: c.bestMatch, pipeline: c.pipeline, evidence: c.diagnostics },
          null,
          2,
        )}
      </Text>
      <Choice
        values={{
          correct: "Correct",
          incorrect: "Incorrect",
          needs_review: "Needs review",
        }}
        value={status}
        set={(id) => choose(id as typeof status)}
      />
      {tags.map((tag) => (
        <Toggle
          key={tag}
          label={tag.replaceAll("_", " ")}
          value={labels.includes(tag)}
          set={(on) =>
            mark(on ? [...labels, tag] : labels.filter((t) => t !== tag))
          }
        />
      ))}
      <Field
        label="Expected printing ID"
        value={expected}
        onChangeText={edit}
      />
      <Field label="Review notes" value={notes} onChangeText={change} />
      <Button
        title="Save feedback"
        disabled={ctx.busy || status === "unreviewed"}
        onPress={() =>
          ctx.perform(async () => {
            await ctx.remote!.execute((api) =>
              api.label({
                captureId: c.id,
                feedbackStatus: status,
                reviewTags: labels,
                notes,
                expectedExternalId: expected || undefined,
              }),
            );
          }, retry)
        }
      />
    </View>
  );
}
function Recordings({ ctx }: { ctx: Context }) {
  const [sessions, save, ready] = useSaved<Recording[]>(ctx, "recordings", []);
  const [id, select] = useState(""),
    [index, move] = useState(0),
    [engine, choose] = useState<Engine | "dinov2">(
      ctx.client.apple ? "local" : "embedding",
    ),
    [scores, compare] = useState<string[]>([]);
  const session = sessions.find((s) => s.id === id),
    frame = session?.frames[index];
  const images = (frame?.diagnostics as { images?: unknown })?.images;
  function selectSession(id: string) {
    select(id);
    move(0);
    compare([]);
  }
  return (
    <>
      <Text style={s.heading}>Recordings and reference sets</Text>
      <Text style={s.meta}>
        Exports include private photos and scan evidence. Label each reference
        with its expected printing ID before replay.
      </Text>
      <Button
        title="Import recording"
        disabled={!ready || ctx.busy}
        onPress={() =>
          ctx.perform(
            async () => {
              const json = await ctx.io.importFile();
              if (json) {
                const value = readRecording(json, ctx.io.id());
                save([value, ...sessions]);
                selectSession(value.id);
              }
            },
            () => {},
          )
        }
      />
      {sessions.map((session) => (
        <Row
          key={session.id}
          title={new Date(session.createdAt).toLocaleString()}
          detail={
            session.frames.length +
            " frames · " +
            session.frames.filter((f) => f.expected).length +
            " labeled"
          }
          onPress={() => selectSession(session.id)}
        />
      ))}
      {session && frame && (
        <View style={s.panel}>
          <Choice
            values={Object.fromEntries(
              session.frames.map((f, i) => [i, String(i + 1)]),
            )}
            value={String(index)}
            set={(v) => move(+v)}
          />
          <Image
            source={{ uri: frame.image }}
            resizeMode="contain"
            style={{ height: 230 }}
          />
          <Text style={s.text}>
            {frame.game} · {frame.duration} ms · {frame.actual ?? "No match"}
          </Text>
          <Field
            label="Reference printing ID"
            value={frame.expected ?? ""}
            onChangeText={(expected) => {
              compare([]);
              save(
                sessions.map((s) =>
                  s === session
                    ? {
                        ...session,
                        frames: s.frames.map((f, i) =>
                          i === index ? { ...f, expected } : f,
                        ),
                      }
                    : s,
                ),
              );
            }}
          />
          <Text selectable style={s.meta}>
            {JSON.stringify(
              frame.diagnostics,
              (k, v) => (k === "images" ? "See crops below" : v),
              2,
            )}
          </Text>
          {Array.isArray(images) &&
            images
              .filter(
                (img) => typeof img === "string" && img.startsWith("/9j/"),
              )
              .map((img, i) => (
                <Image
                  style={{ height: 180 }}
                  resizeMode="contain"
                  key={i}
                  source={{ uri: "data:image/jpeg;base64," + img }}
                />
              ))}
          <Choice
            values={{
              ...(ctx.client.apple
                ? { local: "ArcFace", dinov2: "DINOv2 · bundled test index" }
                : {}),
              ...(ctx.remote
                ? { embedding: "Server embedding", phash: "Server hash" }
                : {}),
            }}
            value={engine}
            set={(e) => choose(e as typeof engine)}
          />
          {(ctx.remote || ctx.client.apple) && (
            <Confirm
              title={
                engine === "local" || engine === "dinov2"
                  ? "Replay locally"
                  : "Send frames to server for replay"
              }
              disabled={ctx.busy}
              action={() =>
                ctx.perform(
                  async () => {
                    const output: string[] = [];
                    for (const [i, f] of session.frames.entries()) {
                      const result = await identify(
                        ctx.client,
                        await ctx.io.decode(f.image),
                        {
                          engine: engine === "dinov2" ? "local" : engine,
                          model: engine === "dinov2" ? "dinov2" : undefined,
                          record: true,
                          game: f.game,
                          setCode: "",
                          interval: 0,
                          language: "en",
                          autoOpen: false,
                        },
                      );
                      const actual = result.reviewRequired
                        ? undefined
                        : result.cards[0]?.id;
                      const expected = f.expected || f.actual;
                      output.push(
                        "Frame " +
                          (i + 1) +
                          " · " +
                          (expected
                            ? expected === actual
                              ? "Match"
                              : "Expected " + expected
                            : "Unlabeled") +
                          " · " +
                          (actual ?? "No match"),
                      );
                      compare([...output]);
                    }
                  },
                  () => {},
                )
              }
            />
          )}
          {scores.map((result, i) => (
            <Text style={s.text} key={i}>
              {result}
            </Text>
          ))}
          <Confirm
            title="Export recording"
            action={() =>
              ctx.perform(
                () => ctx.io.exportFile(JSON.stringify(session)),
                () => {},
              )
            }
          />
          <Confirm
            title="Delete recording"
            action={() => {
              save(sessions.filter((s) => s !== session));
              selectSession("");
            }}
          />
        </View>
      )}
    </>
  );
}
export function Diagnostics({ ctx }: { ctx: Context }) {
  const [enabled, set, ready] = useSaved(ctx, "testing", false);
  const [selected, pick] = useState("");
  return (
    <>
      <Toggle
        label="Scanner testing"
        value={enabled}
        disabled={!ready}
        set={set}
      />
      {enabled && (
        <>
          <Button
            title="Open live scanner"
            onPress={() => ctx.show("scanner")}
          />
          <TestInputs />
          {ctx.client.apple && (
            <>
              <ScannerAssets ctx={ctx} />
              <Text style={s.heading}>iOS scanner settings</Text>
              <Text style={s.meta}>
                Settings apply to the native recognition pipeline. Camera
                startup and shutter settings apply to the native iOS camera.
              </Text>
              <Load
                id="settings"
                load={(signal) =>
                  ctx.client.apple!.invoke("scannerSettings", {}, signal)
                }
              >
                {(values, retry) => (
                  <>
                    {Object.entries(values)
                      .sort()
                      .map(([key, value]) => (
                        <Toggle
                          key={key}
                          label={key
                            .replace(/^scanner(Perf)?/, "")
                            .replace(/([a-z])([A-Z])/g, "$1 $2")}
                          value={value}
                          disabled={ctx.busy}
                          set={(on) =>
                            ctx.perform(async () => {
                              await ctx.client.apple!.invoke(
                                "scannerSettings",
                                { key, value: on },
                              );
                            }, retry)
                          }
                        />
                      ))}
                  </>
                )}
              </Load>
            </>
          )}
          <Recordings ctx={ctx} />
          {ctx.remote && (
            <Load
              id="captures"
              load={(signal) =>
                ctx.remote!.execute((api) => api.captures(), signal)
              }
            >
              {({ captures }, retry) => (
                <>
                  <Text style={s.heading}>Server captures</Text>
                  <Button title="Refresh captures" onPress={retry} />
                  {captures.map((c) => (
                    <View key={c.id}>
                      <Row
                        title={c.bestMatch?.name ?? "No match"}
                        detail={c.createdAt + " · " + c.feedbackStatus}
                        onPress={() => pick(c.id === selected ? "" : c.id)}
                      />
                      {selected === c.id && (
                        <Capture ctx={ctx} capture={c} retry={retry} />
                      )}
                    </View>
                  ))}
                </>
              )}
            </Load>
          )}
        </>
      )}
    </>
  );
}
