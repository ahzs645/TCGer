"use client";
import { useState } from "react";
import { Image, Text, View } from "react-native";
import { Outline } from "./outline";
import type { BinderPage } from "@tcg/api-types";
import type { Photo, Quad } from "@tcg/client-runtime/operations";
import {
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
}: {
  photo: Photo;
  pockets: Pocket[];
  active: number;
  change: (quad: Quad) => void;
  select: (i: number) => void;
}) {
  const [corner, set] = useState("0");
  const pocket = pockets[active];
  if (!pocket) return null;
  const q = pocket.quad;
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
          pockets={pockets}
          active={active}
          select={select}
          corner={+corner}
        />
      </View>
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
