"use client";
import { useState } from "react";
import { Image, Text, View, Pressable } from "react-native";
import { Outline } from "./outline";
import type { BinderPage } from "@tcg/api-types";
import type { Photo, Quad } from "@tcg/client-runtime/operations";
import {
  pageGrid,
  pageInput,
  savedPocket,
  clamp,
  type Pocket,
} from "@tcg/client-runtime/scanner";
import { Button, Row, Field, styles as s } from "./ui";
import { Load, Binder, Choice, Confirm, type Context } from "./toolkit";

export function OutlineEditor({
  photo,
  pockets,
  active,
  change,
  select,
  pageSize,
}: {
  photo: Photo;
  pockets: Pocket[];
  active: number;
  change: (quad: Quad) => void;
  select: (i: number) => void;
  pageSize?: number;
}) {
  const [corner, set] = useState("0");
  const [area, layout] = useState({ width: 0, height: 0 });
  const pocket = pockets[active];
  if (!pocket) return null;
  const q = pocket.quad;
  let overlay = pockets;
  if (pageSize) {
    try {
      overlay = [
        ...pockets,
        ...pageGrid(pageSize, q).map((quad, i) => ({ index: i + 1, quad })),
      ];
    } catch {
      // Keep the handles usable while the user is correcting a crossed edge.
    }
  }
  function move(x: number, y: number) {
    change(
      q.map((p, i) =>
        i === +corner ? { x: clamp(p.x + x), y: clamp(p.y + y) } : p,
      ) as Quad,
    );
  }
  return (
    <View style={s.stack}>
      <View
        style={{
          width: "100%",
          maxWidth: 470,
          aspectRatio: photo.width / photo.height,
          alignSelf: "center",
        }}
      >
        <Image
          source={{ uri: photo.uri }}
          resizeMode="contain"
          style={{ width: "100%", height: "100%" }}
        />
        <Outline
          pockets={overlay}
          active={active}
          select={select}
          corner={+corner}
        />
        {pageSize && (
          <Pressable
            accessibilityLabel="Place selected page corner"
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
            }}
            onLayout={(event) => {
              const { width, height } = event.nativeEvent.layout;
              layout({ width, height });
            }}
            onPress={({ nativeEvent }) => {
              if (!area.width || !area.height) return;
              // React Native Web passes the DOM click from the transparent
              // overlay. A phone reports coordinates relative to the touch.
              const event = nativeEvent as typeof nativeEvent & {
                offsetX?: number;
                offsetY?: number;
              };
              const x = event.offsetX ?? event.locationX;
              const y = event.offsetY ?? event.locationY;
              if (!Number.isFinite(x) || !Number.isFinite(y)) return;
              move(
                x / area.width - q[+corner].x,
                y / area.height - q[+corner].y,
              );
              set(String((+corner + 1) % 4));
            }}
          />
        )}
      </View>
      {pageSize && overlay === pockets && (
        <Text style={s.meta}>Keep the corners clockwise and spread apart.</Text>
      )}
      {pockets.length > 1 && (
        <Choice
          values={Object.fromEntries(
            pockets.map((p, i) => [
              i,
              "Slot " + (p.index + 1) + (p.selected ? " ✓" : ""),
            ]),
          )}
          value={String(active)}
          set={(id) => select(+id)}
        />
      )}
      <Choice
        values={{
          0: "Top left",
          1: "Top right",
          2: "Bottom right",
          3: "Bottom left",
        }}
        value={corner}
        set={set}
      />
      <View style={s.wrap}>
        {[
          [-0.01, 0, "Left"],
          [0, -0.01, "Up"],
          [0, 0.01, "Down"],
          [0.01, 0, "Right"],
        ].map(([x, y, label]) => (
          <Button
            quiet
            key={label}
            title={String(label)}
            onPress={() => move(+x, +y)}
          />
        ))}
        <Button
          quiet
          title="Rotate"
          onPress={() => change([q[3], q[0], q[1], q[2]])}
        />
      </View>
    </View>
  );
}

export function Pages({
  ctx,
  pockets,
  photo,
  restore,
}: {
  ctx: Context;
  pockets: Pocket[];
  photo?: Photo;
  restore: (p: Photo, rows: Pocket[]) => void;
}) {
  const [binder, set] = useState(ctx.data.binders[0]?.id ?? ""),
    [number, edit] = useState("1");
  async function load(signal: AbortSignal) {
    if (ctx.remote)
      return ctx.remote.execute((api) => api.pages(binder), signal);
    if (ctx.client.apple)
      return ctx.client.apple.invoke("pages", { id: binder }, signal);
    return ctx.files.get<BinderPage[]>("pages." + binder, []);
  }
  return (
    <View style={s.panel}>
      <Text style={s.heading}>Binder photos</Text>
      <Binder data={ctx.data} value={binder} set={set} />
      {binder && (
        <Load id={binder} load={load}>
          {(pages, retry) => {
            const previous = pages.find((page) => page.pageNumber === +number);
            return (
              <>
                {pages.map((page) => (
                  <Row
                    key={page.id}
                    title={
                      "Page " + page.pageNumber + " · revision " + page.revision
                    }
                    detail={
                      page.placements.length + " cards · " + page.capturedAt
                    }
                    onPress={() =>
                      ctx.perform(
                        async () => {
                          if (!page.imageUrl)
                            throw new Error(
                              "No photo attached. Retake this page.",
                            );
                          const uri = ctx.remote
                            ? await ctx.remote.execute(async (api) =>
                                api.asset(page.imageUrl!),
                              )
                            : page.imageUrl;
                          const image = await ctx.io.decode(uri);
                          edit(String(page.pageNumber));
                          restore(image, page.placements.map(savedPocket));
                        },
                        () => {},
                      )
                    }
                  />
                ))}
                <Field
                  label="Page number"
                  keyboardType="number-pad"
                  value={number}
                  onChangeText={edit}
                />
                <Text style={s.meta}>
                  Saving replaces the photo and reviewed placements. Add cards
                  to inventory separately.
                </Text>
                <Confirm
                  key={number}
                  title={
                    previous ? "Replace page " + number : "Save page " + number
                  }
                  disabled={
                    ctx.busy || !photo || !pockets.some((p) => p.selected)
                  }
                  action={() =>
                    ctx.perform(
                      async () => {
                        const input = pageInput(
                          +number,
                          previous?.revision ?? 0,
                          pockets,
                        );
                        try {
                          if (ctx.remote)
                            await ctx.remote.execute((api) =>
                              api.page(binder, input, photo!.file),
                            );
                          else if (ctx.client.apple)
                            await ctx.client.apple.invoke("savePage", {
                              id: binder,
                              ...input,
                              uri: photo!.uri,
                            });
                          else {
                            const imageUrl = await ctx.io.encode(photo!);
                            const current = await ctx.files.get<BinderPage[]>(
                              "pages." + binder,
                              [],
                            );
                            if (
                              current.find((p) => p.pageNumber === +number)
                                ?.revision !== previous?.revision
                            )
                              throw new Error(
                                "Review the current revision before replacing.",
                              );
                            const next: BinderPage = {
                              id: previous?.id ?? ctx.io.id(),
                              binderId: binder,
                              pageNumber: +number,
                              imageUrl,
                              revision: (previous?.revision ?? 0) + 1,
                              capturedAt: input.capturedAt!,
                              updatedAt: input.capturedAt!,
                              createdAt:
                                previous?.createdAt ?? input.capturedAt!,
                              placements: input.placements,
                            };
                            await ctx.files.put("pages." + binder, [
                              ...current.filter(
                                (p) => p.pageNumber !== +number,
                              ),
                              next,
                            ]);
                          }
                        } finally {
                          retry();
                        }
                      },
                      () => ctx.report({ notice: "Page saved." }),
                    )
                  }
                />
                <Button quiet title="Reload pages" onPress={retry} />
              </>
            );
          }}
        </Load>
      )}
    </View>
  );
}
