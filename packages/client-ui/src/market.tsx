"use client";
import { useState } from "react";
import { Text, View } from "react-native";
import type {
  Card,
  TrackedPriceResult,
  PricingHealthSummary,
} from "@tcg/api-types";
import { Button, Row, styles as s } from "./ui";
import { Load, type Context } from "./toolkit";

export function Market({
  client,
  cards,
}: {
  client: Context["client"];
  cards: Card[];
}) {
  const [open, set] = useState(false),
    [selected, choose] = useState("");
  const items = Array.from(
    new Map(
      cards.map((c) => [
        c.tcg + ":" + c.id,
        {
          tcg: c.tcg,
          externalId: c.id,
          language: c.language,
          lookupHint: {
            name: c.name,
            setCode: c.setCode,
            setName: c.setName,
            collectorNumber: c.collectorNumber,
          },
        },
      ]),
    ).values(),
  );
  async function quotes(
    signal: AbortSignal,
  ): Promise<{ prices: TrackedPriceResult[]; health?: PricingHealthSummary }> {
    if (client.remote)
      return client.remote.execute((api) => api.prices(items), signal);
    return { prices: await client.apple!.invoke("market", { items }, signal) };
  }
  if (!items.length || (!client.apple && !client.remote)) return null;
  return (
    <View style={s.stack}>
      <Button
        quiet
        title={open ? "Hide market prices" : "Show market prices"}
        onPress={() => set(!open)}
      />
      {open && (
        <Load id={JSON.stringify(items)} load={quotes}>
          {({ prices, health }, retry) => {
            const totals: Record<string, number> = {};
            const rows = cards.map((card, i) => {
              const p = prices.find(
                (p) =>
                  p.externalId.toLowerCase() === card.id.toLowerCase() &&
                  p.tcg === card.tcg,
              );
              if (p?.price !== undefined && p.currency)
                totals[p.currency] = (totals[p.currency] ?? 0) + p.price;
              return (
                <View key={i}>
                  <Row
                    title={
                      card.name +
                      " · " +
                      (p?.price === undefined
                        ? "Unpriced"
                        : p.price.toFixed(2) + " " + p.currency)
                    }
                    detail={[p?.source, p?.updatedAt, p?.error]
                      .filter(Boolean)
                      .join(" · ")}
                    onPress={() =>
                      choose(selected === String(i) ? "" : String(i))
                    }
                  />
                  {selected === String(i) && (
                    <Text selectable style={s.meta}>
                      {p?.provenance
                        ? JSON.stringify(p.provenance, null, 2)
                        : "No quote provenance provided."}
                    </Text>
                  )}
                </View>
              );
            });
            return (
              <>
                <Text style={s.heading}>
                  {Object.entries(totals)
                    .map(([unit, total]) => total.toFixed(2) + " " + unit)
                    .join(" · ")}
                </Text>
                {health && (
                  <Text style={s.meta}>
                    {health.priced} of {health.total} printings priced ·{" "}
                    {health.stale} stale · {health.status}
                  </Text>
                )}
                {rows}
                <Button quiet title="Refresh quotes" onPress={retry} />
              </>
            );
          }}
        </Load>
      )}
    </View>
  );
}
