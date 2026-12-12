"use client";
import { controls } from "@tcg/client-runtime/parity.generated";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Card } from "@tcg/api-types";
import type {
  CardList,
  Change,
  Item,
  ListKind,
  Snapshot,
} from "@tcg/client-runtime";
import { Album, Check, Heart, Pencil } from "./icons";
import {
  Button,
  Chip,
  color,
  Field,
  games,
  palette,
  Row,
  styles as s,
} from "./ui";

export type Save = (change: Change, done: () => void) => void;
export const singular = (kind: ListKind) =>
  kind === "binders" ? "binder" : "wishlist";
export const count = (list: CardList) =>
  list.cards.reduce((n, row) => n + row.quantity, 0);
export function ListRow({
  list,
  kind,
  open,
}: {
  list: CardList;
  kind: ListKind;
  open: () => void;
}) {
  const n = count(list),
    Icon = kind === "binders" ? Album : Heart;
  const hex = list.colorHex?.replace(/^#/, "");
  const tint =
    hex && /^([a-f\d]{3}|[a-f\d]{6})$/i.test(hex) ? "#" + hex : color.blue;
  const owned = list.cards.reduce(
    (sum, item) => sum + Math.min(item.quantity, item.owned ?? 0),
    0,
  );
  return (
    <Row
      title={list.name}
      detail={
        kind === "binders"
          ? n + (n === 1 ? " card" : " cards")
          : owned + " of " + n + " collected"
      }
      onPress={open}
      icon={
        <View
          style={{
            backgroundColor: tint,
            width: 43,
            height: 50,
            justifyContent: "center",
            alignItems: "center",
            borderRadius: 8,
            borderLeftWidth: 4,
            borderLeftColor: "#ffffff40",
          }}
        >
          <Icon color="white" size={20} />
        </View>
      }
    />
  );
}
export function EditList({
  kind,
  list,
  save,
  done,
  busy,
}: {
  kind: ListKind;
  list?: CardList;
  save: Save;
  done: () => void;
  busy: boolean;
}) {
  const [original] = useState(list?.name);
  const [name, setName] = useState(list?.name ?? "");
  const renamed = original !== list?.name;
  const [tint, setTint] = useState(palette[0]);
  const label = kind === "binders" ? "Binder name" : "Wishlist name";
  return (
    <View style={s.panel}>
      <Field
        testID={
          kind === "binders"
            ? controls.inputCollectionsName
            : controls.inputWishlistsName
        }
        autoFocus
        label={label}
        value={name}
        onChangeText={setName}
        maxLength={120}
        placeholder="Give it a name"
      />
      {renamed && (
        <Text accessibilityRole="alert" style={s.text}>
          The name changed to {list?.name}. Go back and reopen to rename it.
        </Text>
      )}
      {!list && (
        <View style={s.wrap}>
          {palette.map((hex, i) => (
            <Pressable
              key={hex}
              accessibilityRole="button"
              accessibilityLabel={
                ["Blue", "Violet", "Coral", "Teal", "Gold", "Slate"][i]
              }
              accessibilityState={{ selected: hex === tint }}
              onPress={() => setTint(hex)}
              style={{
                backgroundColor: "#" + hex,
                borderRadius: 20,
                width: 38,
                height: 38,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {hex === tint && <Check size={22} color="white" />}
            </Pressable>
          ))}
        </View>
      )}
      <Button
        testID={
          list
            ? undefined
            : kind === "binders"
              ? controls.actionCollectionsConfirmCreate
              : controls.actionWishlistsConfirmCreate
        }
        disabled={busy || renamed || !name.trim()}
        title={list ? "Save name" : "Create " + singular(kind)}
        onPress={() =>
          save(
            list
              ? { type: "rename", kind, id: list.id, name: name.trim() }
              : { type: "create", kind, name: name.trim(), colorHex: tint },
            done,
          )
        }
      />
    </View>
  );
}
export function CardRow({
  card,
  item,
  settings,
  open,
}: {
  card: Card;
  item?: Item;
  settings: Snapshot["preferences"];
  open: () => void;
}) {
  const detail = [
    games[card.tcg] ?? card.tcg,
    card.setName ?? card.setCode,
    settings.showCardNumbers && card.collectorNumber
      ? "#" + card.collectorNumber
      : null,
    card.rarity,
    card.language,
  ]
    .filter(Boolean)
    .join(" · ");
  const art = card.imageUrlSmall ?? card.imageUrl;
  return (
    <Row
      title={card.name}
      onPress={open}
      detail={detail}
      image={art}
      icon={
        art?.startsWith("https://") ? undefined : (
          <View style={s.cover}>
            <Album size={21} color={color.muted} />
          </View>
        )
      }
      suffix={
        item
          ? item.owned === undefined
            ? "× " + item.quantity
            : Math.min(item.owned, item.quantity) + " / " + item.quantity
          : undefined
      }
    />
  );
}
export function Contents({
  data,
  kind,
  list,
  open,
  rename,
  search,
}: {
  data: Snapshot;
  kind: ListKind;
  list: CardList;
  open: (item: Item) => void;
  rename: () => void;
  search: () => void;
}) {
  const [filter, setFilter] = useState("");
  const [limit, more] = useState(50);
  const filtered = list.cards.filter((row) =>
    [row.card.name, row.card.setName, row.card.setCode]
      .join(" ")
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  return (
    <>
      <View style={s.wrap}>
        <Button title="Add cards" onPress={search} />
        <Button
          quiet
          title="Rename"
          icon={<Pencil size={15} color={color.muted} />}
          onPress={rename}
        />
      </View>
      {list.cards.length > 0 && (
        <Field
          label="Filter cards"
          value={filter}
          onChangeText={setFilter}
          placeholder="Card name or set"
        />
      )}
      <View>
        {filtered.slice(0, limit).map((row) => (
          <CardRow
            key={row.id}
            item={row}
            settings={data.preferences}
            card={row.card}
            open={() => open(row)}
          />
        ))}
        {!filtered.length && (
          <Text style={s.meta}>
            {filter ? "No matches." : "This " + singular(kind) + " is empty."}
          </Text>
        )}
      </View>
      {filtered.length > limit && (
        <Button title="Show more" quiet onPress={() => more(limit + 50)} />
      )}
    </>
  );
}
export function AddCard({
  card,
  data,
  save,
  done,
  busy,
  initial,
  create,
}: {
  card: Card;
  data: Snapshot;
  save: Save;
  done: () => void;
  busy: boolean;
  initial?: { kind: ListKind; id: string };
  create: (kind: ListKind) => void;
}) {
  const [kind, setKind] = useState<ListKind>(initial?.kind ?? "binders");
  const [selected, setSelected] = useState(initial?.id);
  const [quantity, setQuantity] = useState("1");
  const [notes, setNotes] = useState("");
  const target = data[kind].find((l) => l.id === selected);
  return (
    <View style={s.panel}>
      <Text style={s.heading}>Save to</Text>
      <View style={s.wrap}>
        {(["binders", "wishlists"] as const).map((k) => (
          <Chip
            key={k}
            title={k === "binders" ? "Binder" : "Wishlist"}
            selected={kind === k}
            onPress={() => {
              setKind(k);
              setSelected(undefined);
            }}
          />
        ))}
      </View>
      <View style={s.wrap}>
        {data[kind].map((list) => (
          <Chip
            key={list.id}
            title={list.name}
            selected={selected === list.id}
            onPress={() => setSelected(list.id)}
          />
        ))}
        <Button
          quiet
          title={"New " + singular(kind)}
          onPress={() => create(kind)}
        />
      </View>
      <Field
        label="Quantity"
        value={quantity}
        onChangeText={setQuantity}
        keyboardType="number-pad"
        maxLength={2}
      />
      <Field
        label="Notes"
        value={notes}
        onChangeText={setNotes}
        placeholder="Optional"
      />
      <Button
        title={"Add to " + singular(kind)}
        disabled={busy || !target || !/^[1-9]\d?$/.test(quantity)}
        onPress={() =>
          target &&
          save(
            {
              type: "add",
              kind,
              id: target.id,
              quantity: Number(quantity),
              notes: notes.trim() || undefined,
              card,
            },
            done,
          )
        }
      />
    </View>
  );
}
