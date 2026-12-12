"use client";
import { useRef, useState, useEffect } from "react";
import {
  Animated,
  Image,
  Linking,
  PanResponder,
  Platform,
  Text,
  View,
} from "react-native";
import {
  sets,
  PACK_VARIANTS,
  simulate,
  bestPull,
  printing,
  packOddsReference,
  possiblePackCards,
  type Opening,
  type PulledCard,
} from "@tcg/client-runtime/packs";
import type { Intake } from "@tcg/client-runtime/operations";
import { Button, Row, Field, styles as s, message } from "./ui";
import { Choice, Confirm, Toggle, useSaved, type Context } from "./toolkit";
import { InventoryReview } from "./transactions";

type Cache = Record<string, { key: string; images: Record<string, string> }>;
const motion = { useNativeDriver: Platform.OS !== "web", duration: 280 };
function Wrapper({
  art,
  title,
  variant,
  open,
}: {
  art?: string;
  title: string;
  variant: (typeof PACK_VARIANTS)[number];
  open: () => void;
}) {
  const tear = useRef(new Animated.Value(0)).current;
  const started = useRef(false);
  const animate = (toValue: number) => {
    if (started.current) return;
    started.current = !!toValue;
    Animated.timing(tear, { ...motion, toValue }).start(({ finished }) => {
      if (finished && toValue) open();
    });
  };
  const pan = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderMove: (_, g) => {
      if (!started.current) tear.setValue(Math.min(1, Math.abs(g.dx) / 190));
    },
    onPanResponderTerminate: () => animate(0),
    onPanResponderRelease: (_, g) => animate(Math.abs(g.dx) > 75 ? 1 : 0),
  });
  const p = variant.palette;
  return (
    <View style={s.stack}>
      <View
        style={{ width: 222, alignSelf: "center", marginVertical: 25 }}
        {...pan.panHandlers}
      >
        <Animated.View
          style={{
            backgroundColor: p.top,
            borderColor: p.accent,
            borderBottomWidth: 2,
            borderStyle: "dashed",
            padding: 12,
            transform: [
              { translateX: Animated.multiply(tear, 145) },
              { translateY: Animated.multiply(tear, -54) },
              {
                rotate: tear.interpolate({
                  inputRange: [0, 1],
                  outputRange: ["0deg", "27deg"],
                }),
              },
            ],
          }}
        >
          <Text
            style={{ textAlign: "center", color: p.accent, letterSpacing: 4 }}
          >
            TEAR HERE →
          </Text>
        </Animated.View>
        <View
          style={{
            height: 248,
            backgroundColor: p.mid,
            justifyContent: "center",
            alignItems: "center",
            overflow: "hidden",
            borderBottomColor: p.bottom,
            borderBottomWidth: 18,
          }}
        >
          {art ? (
            <Image source={{ uri: art }} style={{ width: 222, height: 172 }} />
          ) : (
            <View
              style={{
                width: 135,
                height: 135,
                backgroundColor: p.bottom,
                borderRadius: 38,
                borderWidth: 4,
                borderColor: p.accent,
                transform: [{ rotate: "45deg" }],
                justifyContent: "center",
                marginBottom: 20,
              }}
            >
              <Text
                style={{
                  color: p.accent,
                  fontWeight: "800",
                  fontSize: 23,
                  textAlign: "center",
                  transform: [{ rotate: "-45deg" }],
                }}
              >
                {variant.name}
              </Text>
            </View>
          )}
          <Text style={{ fontSize: 19, fontWeight: "700", color: "white" }}>
            {title}
          </Text>
        </View>
      </View>
      <Button title="Tear pack" onPress={() => animate(1)} />
    </View>
  );
}
function Reveal({
  value,
  url,
  backwards,
  zoom,
  next,
}: {
  value: PulledCard;
  url: string;
  backwards: boolean;
  zoom: boolean;
  next?: () => void;
}) {
  const [back, flip] = useState(backwards);
  const x = useRef(new Animated.Value(0)).current;
  const turn = useRef(new Animated.Value(0)).current;
  const slide = () =>
    Animated.timing(x, { ...motion, toValue: 360 }).start((result) => {
      if (result.finished) next?.();
    });
  const swipe = PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      !!next && Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy),
    onPanResponderMove: (_, g) => x.setValue(g.dx),
    onPanResponderRelease: (_, g) =>
      Math.abs(g.dx) > 70 ? slide() : x.setValue(0),
    onPanResponderTerminate: () => x.setValue(0),
  });
  return (
    <>
      <Animated.View
        {...swipe.panHandlers}
        style={{
          height: zoom ? 530 : 300,
          alignSelf: "center",
          aspectRatio: 0.716,
          maxWidth: "100%",
          justifyContent: "center",
          backgroundColor: "#182858",
          borderRadius: 14,
          transform: [
            { perspective: 820 },
            { translateX: x },
            {
              rotateY: turn.interpolate({
                inputRange: [0, 1],
                outputRange: ["0deg", "90deg"],
              }),
            },
          ],
        }}
      >
        {back ? (
          <Text
            style={{
              color: "white",
              fontSize: 25,
              textAlign: "center",
              letterSpacing: 5,
            }}
          >
            TCGer
          </Text>
        ) : (
          <Image
            resizeMode="contain"
            style={{ width: "100%", height: "100%" }}
            source={{ uri: url }}
          />
        )}
      </Animated.View>
      <Text style={s.heading}>
        {back
          ? "Face down"
          : value.name + " · " + value.rarity + " #" + value.localId}
      </Text>
      <View style={s.wrap}>
        <Button
          quiet
          title="Flip card"
          onPress={() =>
            Animated.timing(turn, {
              ...motion,
              duration: 120,
              toValue: 1,
            }).start(() => {
              flip(!back);
              Animated.timing(turn, {
                ...motion,
                duration: 120,
                toValue: 0,
              }).start();
            })
          }
        />
        {next && <Button title="Next card" onPress={slide} />}
      </View>
    </>
  );
}
export function Packs({ ctx }: { ctx: Context }) {
  const [pool, setPool] = useState("swsh7"),
    [count, choose] = useState("1"),
    [mode, setMode] = useState("normal"),
    [backwards, reverse] = useState(false);
  const [variant, select] = useState(PACK_VARIANTS[0]),
    [art, upload] = useState<string>();
  const [search, filter] = useState(""),
    [only, toggle] = useState(false),
    [query, find] = useState(""),
    [rarity, scope] = useState(""),
    [limit, more] = useState(15);
  const [screen, go] = useState("sets"),
    [session, load] = useState<Opening>(),
    [index, reveal] = useState(0),
    [inspect, focus] = useState<PulledCard>(),
    [zoom, enlarge] = useState(false);
  const [history, save, ready] = useSaved<Opening[]>(ctx, "simulations", []);
  const [favorites, star] = useSaved<PulledCard[]>(ctx, "favorite-pulls", []);
  const [cache, store, cached] = useSaved<Cache>(ctx, "pack-art", {});
  const [physical, stage] = useState<Intake["rows"]>([]);
  const [progress, update] = useState(""),
    [error, report] = useState("");
  const download = useRef<AbortController | null>(null);
  useEffect(() => () => download.current?.abort(), []);
  const cards = possiblePackCards(pool),
    odds = packOddsReference(pool);
  const images = cache[pool]?.images;
  const image = (card: PulledCard) =>
    images?.[card.imageUrlSmall] ?? card.imageUrl;
  const all = session?.packs.flat() ?? [];
  const matches = cards.filter(
    (c) =>
      (!rarity || c.rarity === rarity) &&
      (c.localId + " " + c.name).toLowerCase().includes(query.toLowerCase()),
  );
  const home = () => {
    go("sets");
    focus(undefined);
    reveal(0);
    scope("");
    find("");
    more(15);
  };
  const local = ctx.client.apple && !ctx.remote;
  function open() {
    const opening = simulate(pool, +count, ctx.io.id());
    load(opening);
    save([opening, ...history].slice(0, 100));
    reveal(0);
    if (local)
      ctx.perform(
        async () => {
          await ctx.client.apple!.invoke("saveSimulation", opening);
        },
        () => {},
      );
    go(mode === "quick" ? "summary" : "reveal");
  }
  async function fetchArt() {
    const key = ctx.io.id(),
      controller = new AbortController();
    download.current = controller;
    const urls = [...new Set(cards.map((c) => c.imageUrlSmall))];
    report("");
    update("Starting download…");
    try {
      const downloaded = await ctx.io.cache(
        key,
        urls,
        (n) => update(n + " of " + urls.length),
        controller.signal,
      );
      if (controller.signal.aborted) {
        await ctx.io.clear(key);
        return;
      }
      store({ ...cache, [pool]: { key, images: downloaded } });
    } catch (e) {
      if (!controller.signal.aborted) report(message(e));
    } finally {
      update("");
      download.current = null;
    }
  }
  if (inspect)
    return (
      <>
        <Button title="Back to results" onPress={() => focus(undefined)} />
        <Reveal
          value={inspect}
          url={image(inspect)}
          zoom={zoom}
          backwards={false}
        />
        <Button
          title={zoom ? "Zoom out" : "Zoom in"}
          quiet
          onPress={() => enlarge(!zoom)}
        />
        <Button
          title="Share pull"
          onPress={() =>
            ctx.perform(
              () =>
                ctx.io.share(
                  inspect.name +
                    " · " +
                    inspect.setName +
                    " #" +
                    inspect.localId +
                    " " +
                    inspect.imageUrl,
                ),
              () => {},
            )
          }
        />
        <Button
          title="Favorite pull"
          disabled={favorites.some((c) => c.id === inspect.id)}
          onPress={() =>
            ctx.perform(
              async () => {
                if (local)
                  await ctx.client.apple!.invoke("favorite", printing(inspect));
              },
              () => star([inspect, ...favorites]),
            )
          }
        />
        {!ctx.demo &&
          ctx.data.wishlists.map((list) => (
            <Confirm
              key={list.id}
              title={"Add to " + list.name}
              action={() =>
                ctx.perform(
                  () =>
                    ctx.client.change({
                      type: "add",
                      kind: "wishlists",
                      id: list.id,
                      card: printing(inspect),
                      quantity: 1,
                    }),
                  () => {
                    ctx.report({ notice: "Added to wishlist." });
                  },
                )
              }
            />
          ))}
      </>
    );
  const back = <Button quiet title="Back to pack studio" onPress={home} />;
  if (screen === "tear")
    return (
      <>
        {back}
        <Wrapper variant={variant} title={sets[pool]} art={art} open={open} />
      </>
    );
  if (screen === "reveal")
    return (
      <>
        <Text style={s.label}>
          Card {index + 1} of {all.length}
        </Text>
        <Reveal
          key={index}
          value={all[index]}
          url={image(all[index])}
          zoom={false}
          backwards={backwards}
          next={() =>
            index + 1 === all.length ? go("summary") : reveal(index + 1)
          }
        />
        <Button title="Show all" onPress={() => go("summary")} />
      </>
    );
  if (screen === "summary" && session)
    return (
      <>
        {back}
        <Text style={s.heading}>Best pull · {bestPull(all).name}</Text>
        <Text style={s.meta}>
          Simulation · {all.length} cards · Inventory unchanged
        </Text>
        {session.packs.map((pack, i) => (
          <View key={i} style={s.panel}>
            <Text style={s.label}>
              Pack {i + 1} · {session.packClasses[i].label}
            </Text>
            {pack.map((card, j) => (
              <Row
                key={j}
                title={card.name}
                detail={card.rarity + " · #" + card.localId}
                image={image(card)}
                onPress={() => focus(card)}
              />
            ))}
          </View>
        ))}
      </>
    );
  if (screen === "history")
    return (
      <>
        {back}
        <Text style={s.heading}>Favorite pulls</Text>
        {favorites.map((c) => (
          <Row
            key={c.id}
            title={c.name}
            detail={c.setName}
            onPress={() => focus(c)}
          />
        ))}
        <Text style={s.heading}>Recent simulations</Text>
        {history.map((h) => (
          <Row
            key={h.id}
            title={h.packLabel + " × " + h.packs.length}
            detail={new Date(h.openedAt).toLocaleString()}
            onPress={() => {
              load(h);
              setPool(h.pool);
              go("summary");
            }}
          />
        ))}
      </>
    );
  if (screen === "cards" || screen === "physical")
    return (
      <>
        {back}
        <Text style={s.heading}>
          {screen === "physical"
            ? "Record cards you opened in person"
            : "Possible pulls"}{" "}
          · {sets[pool]}
        </Text>
        <Field label="Find a card" value={query} onChangeText={find} />
        <Choice
          values={{
            "": "All rarities",
            ...Object.fromEntries(cards.map((c) => [c.rarity, c.rarity])),
          }}
          value={rarity}
          set={scope}
        />
        {matches.slice(0, limit).map((card) => (
          <Row
            key={card.id}
            title={card.name + " · #" + card.localId}
            detail={card.rarity}
            image={image(card)}
            onPress={() =>
              screen === "physical"
                ? stage([
                    ...physical,
                    { rowId: ctx.io.id(), card: printing(card), quantity: 1 },
                  ])
                : focus(card)
            }
          />
        ))}
        {limit < matches.length && (
          <Button title="More cards" onPress={() => more(limit + 15)} />
        )}
        {screen === "physical" && (
          <>
            <Button
              quiet
              title="Undo last selection"
              disabled={!physical.length}
              onPress={() => stage(physical.slice(0, -1))}
            />
            <InventoryReview
              ctx={ctx}
              source="physical-opening"
              rows={physical}
              done={(confirmed) =>
                stage((staged) =>
                  staged.filter((row) => !confirmed.has(row.rowId)),
                )
              }
            />
          </>
        )}
      </>
    );
  const available = Object.entries(sets).filter(
    ([id, name]) =>
      (!only || cache[id]) && name.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <Text style={s.meta}>
        Simulations stay in pack history. Record physical openings separately.
      </Text>
      <Button quiet title="Simulation history" onPress={() => go("history")} />
      <Field label="Search sets" value={search} onChangeText={filter} />
      <Toggle label="Downloaded sets only" value={only} set={toggle} />
      {progress ? (
        <Button
          quiet
          title={"Cancel download · " + progress}
          onPress={() => download.current?.abort()}
        />
      ) : (
        <Choice
          values={Object.fromEntries(available)}
          value={pool}
          set={setPool}
        />
      )}
      {!available.length && <Text style={s.meta}>No matching sets</Text>}
      {available.some(([id]) => id === pool) && (
        <>
          <Text style={s.heading}>{sets[pool]}</Text>
          <Choice
            values={Object.fromEntries(
              PACK_VARIANTS.map((v) => [v.id, v.name]),
            )}
            value={variant.id}
            set={(id) => {
              select(PACK_VARIANTS.find((v) => v.id === id)!);
              upload(undefined);
            }}
          />
          <Button
            quiet
            title={art ? "Remove custom art" : "Use custom artwork"}
            onPress={() =>
              art
                ? upload(undefined)
                : ctx.perform(
                    async () => {
                      const [photo] = await ctx.io.photos(false);
                      if (photo) upload(photo.uri);
                    },
                    () => {},
                  )
            }
          />
          <Choice
            values={{ 1: "1 pack", 5: "5 packs", 10: "10 packs" }}
            value={count}
            set={choose}
          />
          <Choice
            values={{ normal: "Animated", quick: "Quick open" }}
            value={mode}
            set={setMode}
          />
          {mode === "normal" && (
            <Toggle label="Start face down" value={backwards} set={reverse} />
          )}
          <Button
            disabled={!ready || !!progress}
            title="Simulate opening"
            onPress={() => (mode === "quick" ? open() : go("tear"))}
          />
          <Button quiet title="Possible pulls" onPress={() => go("cards")} />
          {!ctx.demo && (
            <Button
              title="Record physical opening"
              onPress={() => {
                stage([]);
                go("physical");
              }}
            />
          )}
          <View style={s.panel}>
            <Text style={s.heading}>
              Pull odds · {odds.sampleSize.toLocaleString()} samples
            </Text>
            <Text style={s.meta}>{odds.note}</Text>
            <Button
              title={odds.title}
              quiet
              onPress={() =>
                ctx.perform(
                  async () => {
                    await Linking.openURL(odds.url);
                  },
                  () => {},
                )
              }
            />
          </View>
          {!progress &&
            (images ? (
              <Confirm
                title="Remove downloaded artwork"
                action={() =>
                  ctx.perform(
                    async () => {
                      await ctx.io.clear(cache[pool].key);
                    },
                    () => {
                      const next = { ...cache };
                      delete next[pool];
                      store(next);
                    },
                  )
                }
              />
            ) : (
              <Button
                title={
                  error ? "Retry download" : "Download artwork for offline use"
                }
                disabled={!cached}
                onPress={() => void fetchArt()}
              />
            ))}
          {error && <Text style={s.meta}>{error}</Text>}
        </>
      )}
    </>
  );
}
