"use client";
import { Text, View } from "react-native";
import type { Snapshot, CardList, ListKind } from "@tcg/client-runtime";
import { DistributionBar } from "./distribution";
import { count, ListRow } from "./collection";
import { Button, color, games, palette, styles as s } from "./ui";
import { ArrowUpRight, CirclePlus } from "./icons";

export function Home({
  data,
  open,
  go,
  search,
}: {
  data: Snapshot;
  open: (kind: ListKind, list: CardList) => void;
  go: (kind: ListKind) => void;
  search: () => void;
}) {
  const counts = new Map<string, number>();
  for (const binder of data.binders)
    for (const item of binder.cards) {
      counts.set(
        item.card.tcg,
        (counts.get(item.card.tcg) ?? 0) + item.quantity,
      );
    }
  const total = data.binders.reduce((n, b) => n + count(b), 0);
  const breakdown = [...counts].sort((a, b) => b[1] - a[1]);
  return (
    <>
      <View style={[s.panel, { padding: 20, gap: 18 }]}>
        <View style={s.row}>
          <View style={s.grow}>
            <Text style={s.label}>Cards owned</Text>
            <Text style={[s.title, { fontSize: 40, letterSpacing: -1.6 }]}>
              {total.toLocaleString()}
            </Text>
          </View>
          <Button
            title="Add cards"
            onPress={search}
            icon={<CirclePlus size={17} color="white" />}
          />
        </View>
        {total > 0 ? (
          <View style={s.stack}>
            <DistributionBar
              background={color.stroke}
              label="Cards by game"
              segments={breakdown.map(([key, weight], i) => ({
                key,
                weight,
                color: "#" + palette[i % palette.length],
              }))}
            />
            <View style={[s.wrap, { columnGap: 18 }]}>
              {breakdown.map(([key, n], i) => (
                <View key={key} style={[s.row, { gap: 6 }]}>
                  <View
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: 6,
                      backgroundColor: "#" + palette[i % palette.length],
                    }}
                  />
                  <Text style={s.meta}>
                    {games[key] ?? key}{" "}
                    <Text style={s.text}>{n.toLocaleString()}</Text>
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : (
          <Text style={s.meta}>
            Start with a binder and add your first printing.
          </Text>
        )}
      </View>
      {(["binders", "wishlists"] as const).map((kind) => (
        <View key={kind}>
          <View style={s.row}>
            <Text style={[s.heading, s.grow]}>
              {kind === "binders" ? "Binders" : "Wishlists"}{" "}
              <Text style={s.meta}>{data[kind].length}</Text>
            </Text>
            <Button
              title={data[kind].length ? "View all" : "Create"}
              quiet
              icon={<ArrowUpRight color={color.accent} size={16} />}
              onPress={() => go(kind)}
            />
          </View>
          {data[kind].slice(0, 3).map((list) => (
            <ListRow
              kind={kind}
              list={list}
              key={list.id}
              open={() => open(kind, list)}
            />
          ))}
        </View>
      ))}
    </>
  );
}
