"use client";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { StorageContainerKind } from "@tcg/api-types";
import type { Snapshot, ToolAction, ToolRow } from "@tcg/client-runtime";
import { Button, Chip, Field, Row, styles as s } from "./ui";

export function Storage({
  rows,
  snapshot,
  busy,
  commit,
}: {
  rows: ToolRow[];
  snapshot: Snapshot;
  busy: boolean;
  commit: (action: ToolAction) => void;
}) {
  const [containerId, selectContainer] = useState("");
  const [compartmentId, selectCompartment] = useState("");
  const [name, rename] = useState("");
  const [kind, setKind] = useState<StorageContainerKind>("box");
  const [height, setHeight] = useState("3");
  const [width, setWidth] = useState("3");
  const [slot, setSlot] = useState("");
  const [query, search] = useState("");
  const [choice, choose] = useState("");
  const [limit, more] = useState(20);
  const entries = useMemo(
    () =>
      new Map(
        snapshot.binders.flatMap((b) =>
          b.cards.flatMap((item) =>
            (item.copies ?? []).map(
              (copy) =>
                [
                  copy.id,
                  {
                    title: item.card.name,
                    detail: [
                      b.name,
                      item.card.setCode,
                      item.card.collectorNumber,
                      copy.language,
                      copy.condition,
                      copy.notes,
                      copy.id,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  },
                ] as const,
            ),
          ),
        ),
      ),
    [snapshot],
  );
  const placed = useMemo(
    () =>
      new Set(
        rows.flatMap(
          (r) =>
            r.storage?.compartments.flatMap((c) =>
              c.placements.map((p) => p.collectionEntryId),
            ) ?? [],
        ),
      ),
    [rows],
  );
  const container = rows.find((r) => r.id === containerId)?.storage;
  const compartment = container?.compartments.find(
    (c) => c.id === compartmentId,
  );
  const locked = container?.locked || compartment?.locked;
  const selected = entries.get(choice);
  const available = [...entries].filter(
    ([id, info]) =>
      !placed.has(id) &&
      (info.title + " " + info.detail)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const index = Number(slot) - 1;
  const validSlot =
    compartment &&
    /^\d+$/.test(slot) &&
    index >= 0 &&
    index < compartment.rows * compartment.columns &&
    !compartment.placements.some((p) => p.slotIndex === index);
  function reset() {
    rename("");
    choose("");
    setSlot("");
    search("");
    more(20);
  }
  return (
    <>
      <Text style={s.meta}>
        Track where a physical copy is stored. Removing a placement keeps the
        copy in your binder.
      </Text>
      <View style={s.wrap}>
        <Chip
          title="New container"
          selected={!container}
          onPress={() => {
            reset();
            selectContainer("");
            selectCompartment("");
          }}
        />
        {rows.map((row) => (
          <Chip
            key={row.id}
            title={row.title}
            selected={container?.id === row.id}
            onPress={() => {
              reset();
              selectContainer(row.id);
              selectCompartment("");
            }}
          />
        ))}
      </View>
      {!container ? (
        <View style={s.panel}>
          <Field
            label="Container name"
            value={name}
            onChangeText={rename}
            maxLength={120}
          />
          <View style={s.wrap}>
            {(["box", "case", "binder", "other"] as const).map((k) => (
              <Chip
                key={k}
                title={k}
                selected={kind === k}
                onPress={() => setKind(k)}
              />
            ))}
          </View>
          <Button
            title="Create container"
            disabled={busy || !name.trim()}
            onPress={() =>
              commit({ type: "container", name: name.trim(), kind })
            }
          />
        </View>
      ) : (
        <>
          <Text style={s.heading}>{container.name}</Text>
          <View style={s.wrap}>
            <Chip
              title="Container details"
              selected={!compartment}
              onPress={() => {
                reset();
                selectCompartment("");
              }}
            />
            {container.compartments.map((c) => (
              <Chip
                key={c.id}
                title={c.label}
                selected={compartment?.id === c.id}
                onPress={() => {
                  reset();
                  selectCompartment(c.id);
                }}
              />
            ))}
          </View>
          {locked ? (
            <Text style={s.meta}>Locked for editing.</Text>
          ) : (
            <View style={s.panel}>
              <Field
                label={compartment ? "New compartment name" : "New name"}
                value={name}
                onChangeText={rename}
                maxLength={120}
              />
              <Button
                quiet
                title={compartment ? "Rename compartment" : "Rename container"}
                disabled={busy || !name.trim()}
                onPress={() =>
                  commit(
                    compartment
                      ? {
                          type: "renameCompartment",
                          id: compartment.id,
                          label: name.trim(),
                        }
                      : {
                          type: "renameContainer",
                          id: container.id,
                          name: name.trim(),
                        },
                  )
                }
              />
            </View>
          )}
          {!compartment && !locked && (
            <NewCompartment
              height={height}
              width={width}
              setHeight={setHeight}
              setWidth={setWidth}
              busy={busy}
              create={(label) =>
                commit({
                  type: "compartment",
                  containerId: container.id,
                  label,
                  order:
                    Math.max(
                      -1,
                      ...container.compartments.map((c) => c.order),
                    ) + 1,
                  rows: Number(height),
                  columns: Number(width),
                })
              }
            />
          )}
          {compartment && (
            <>
              <Text style={s.heading}>
                {compartment.label} · {compartment.rows} × {compartment.columns}
              </Text>
              {compartment.placements.map((p) => (
                <View key={p.id} style={s.stack}>
                  <Row
                    title={
                      "Slot " +
                      (p.slotIndex + 1) +
                      " · " +
                      (entries.get(p.collectionEntryId)?.title ??
                        p.collectionEntryId)
                    }
                    detail={
                      entries.get(p.collectionEntryId)?.detail ??
                      p.collectionEntryId
                    }
                  />
                  {!locked && (
                    <Button
                      quiet
                      title="Remove placement"
                      disabled={busy}
                      onPress={() => commit({ type: "unplace", id: p.id })}
                    />
                  )}
                </View>
              ))}
              {!locked && (
                <View style={s.panel}>
                  <Text style={s.heading}>Place a copy</Text>
                  <Field
                    label={
                      "Empty slot (1–" +
                      compartment.rows * compartment.columns +
                      ")"
                    }
                    value={slot}
                    keyboardType="number-pad"
                    onChangeText={setSlot}
                  />
                  {!!slot && !validSlot && (
                    <Text style={s.meta}>
                      Choose an unoccupied slot within this compartment.
                    </Text>
                  )}
                  {selected ? (
                    <>
                      <Row title={selected.title} detail={selected.detail} />
                      <Button
                        quiet
                        title="Choose another copy"
                        onPress={() => choose("")}
                      />
                      <Button
                        title="Place in slot"
                        disabled={busy || !validSlot || placed.has(choice)}
                        onPress={() =>
                          commit({
                            type: "place",
                            collectionEntryId: choice,
                            compartmentId: compartment.id,
                            slotIndex: index,
                          })
                        }
                      />
                    </>
                  ) : (
                    <>
                      <Field
                        label="Find an unplaced copy"
                        value={query}
                        onChangeText={search}
                      />
                      {!available.length && (
                        <Text style={s.meta}>No matching unplaced copies.</Text>
                      )}
                      {available.slice(0, limit).map(([id, info]) => (
                        <Row key={id} {...info} onPress={() => choose(id)} />
                      ))}
                      {available.length > limit && (
                        <Button
                          quiet
                          title="Show more"
                          onPress={() => more(limit + 20)}
                        />
                      )}
                    </>
                  )}
                </View>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}

function NewCompartment({
  height,
  width,
  setHeight,
  setWidth,
  create,
  busy,
}: {
  height: string;
  width: string;
  setHeight: (value: string) => void;
  setWidth: (value: string) => void;
  create: (name: string) => void;
  busy: boolean;
}) {
  const [label, setLabel] = useState("");
  const valid = [height, width].every((n) => /^[1-9]\d?$/.test(n));
  return (
    <View style={s.panel}>
      <Field
        label="Compartment name"
        value={label}
        maxLength={120}
        onChangeText={setLabel}
      />
      <Field
        label="Rows"
        value={height}
        keyboardType="number-pad"
        onChangeText={setHeight}
      />
      <Field
        label="Columns"
        value={width}
        keyboardType="number-pad"
        onChangeText={setWidth}
      />
      <Button
        title="Add compartment"
        disabled={busy || !valid || !label.trim()}
        onPress={() => create(label.trim())}
      />
    </View>
  );
}
