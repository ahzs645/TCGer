"use client";
import { useState } from "react";
import { Text, View } from "react-native";
import type { Copy, Item, Snapshot } from "@tcg/client-runtime";
import { Button, Chip, Field, Row, styles as s } from "./ui";
import type { Save } from "./collection";

export function Copies({
  item,
  binderId,
  data,
  busy,
  save,
  done,
}: {
  item: Item;
  binderId: string;
  data: Snapshot;
  busy: boolean;
  save: Save;
  done: () => void;
}) {
  const [original, remember] = useState<Copy>();
  const [selected, set] = useState<Copy>();
  const [confirm, ask] = useState(false);
  const [targetId, move] = useState(binderId);
  const [limit, more] = useState(10);
  const copies = item.copies ?? [];
  const latest = copies.find((copy) => copy.id === original?.id);
  const conflict =
    selected &&
    (!latest ||
      latest.condition !== original?.condition ||
      latest.language !== original?.language ||
      latest.notes !== original?.notes ||
      !data.binders.some((b) => b.id === targetId));
  return (
    <View style={s.panel}>
      <Text style={s.heading}>Physical copies</Text>
      {!selected ? (
        <>
          {copies.slice(0, limit).map((copy, i) => (
            <Row
              key={copy.id}
              title={"Copy " + (i + 1)}
              detail={
                [copy.condition, copy.language, copy.notes]
                  .filter(Boolean)
                  .join(" · ") || "Edit details or move"
              }
              onPress={() => {
                move(binderId);
                ask(false);
                remember(copy);
                set(copy);
              }}
            />
          ))}
          {copies.length > limit && (
            <Button
              title="Show more copies"
              quiet
              onPress={() => more(limit + 10)}
            />
          )}
        </>
      ) : (
        <>
          <Text selectable style={s.meta}>
            {selected.id}
          </Text>
          {conflict && (
            <Text accessibilityRole="alert" style={s.text}>
              This copy or destination changed. Cancel and select a copy again
              to review the latest details.
            </Text>
          )}
          <Field
            label="Condition"
            value={selected.condition ?? ""}
            autoCapitalize="characters"
            placeholder="NM"
            onChangeText={(condition) => set({ ...selected, condition })}
          />
          <Field
            label="Language"
            value={selected.language ?? ""}
            onChangeText={(language) => set({ ...selected, language })}
          />
          <Field
            label="Copy notes"
            value={selected.notes ?? ""}
            onChangeText={(notes) => set({ ...selected, notes })}
          />
          <Text style={s.meta}>Binder</Text>
          <View style={s.wrap}>
            {data.binders.map((b) => (
              <Chip
                title={b.name}
                key={b.id}
                selected={targetId === b.id}
                onPress={() => move(b.id)}
              />
            ))}
          </View>
          <Button
            disabled={busy || !!conflict}
            title={targetId === binderId ? "Save copy" : "Move this copy"}
            onPress={() =>
              save(
                {
                  type: "editCopy",
                  kind: "binders",
                  id: binderId,
                  copyId: selected.id,
                  targetId,
                  condition: selected.condition?.trim() ?? "",
                  language: selected.language?.trim() ?? "",
                  notes: selected.notes?.trim() ?? "",
                },
                done,
              )
            }
          />
          <Button
            quiet
            title="Cancel"
            onPress={() => set(undefined)}
            disabled={busy}
          />
          {confirm ? (
            <View style={s.stack}>
              <Text style={s.text}>
                Remove this physical copy of {item.card.name} from the
                collection?
              </Text>
              <Button
                disabled={busy || !!conflict}
                title="Confirm removal"
                onPress={() =>
                  save(
                    {
                      type: "removeCopy",
                      kind: "binders",
                      id: binderId,
                      copyId: selected.id,
                    },
                    done,
                  )
                }
              />
              <Button quiet title="Keep copy" onPress={() => ask(false)} />
            </View>
          ) : (
            <Button
              quiet
              disabled={busy || !!conflict}
              title="Remove copy"
              onPress={() => ask(true)}
            />
          )}
        </>
      )}
    </View>
  );
}
