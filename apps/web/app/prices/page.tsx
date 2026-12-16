// @tcger-feature {"id":"prices.browse","platform":"web","status":"implemented"}

"use client";

import { gameLabel } from "@/lib/utils";

import { Link } from "@/lib/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  RefreshCw,
  WalletCards,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { TrackedPriceItem, TrackedPriceResult } from "@tcg/api-types";

import { AppShell } from "@/components/layout/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { getPriceMovers, getTrackedCardPrices } from "@/lib/api/pricing";
import { GAME_LABELS, type SupportedGame } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth";
import { useCollectionsStore } from "@/stores/collections";
import { useGameFilterStore } from "@/stores/game-filter";
import { useModuleStore } from "@/stores/preferences";

import { useShallow } from "zustand/react/shallow";
import { formatMoney } from "@/lib/format-money";
import { GameBadge } from "@/components/cards/game-badge";
import { PriceAlertDialog } from "@/components/prices/price-alert-dialog";
import {
  collectionPriceLots,
  trackedPriceLookupKey,
} from "@/lib/pricing/collection-price-lots";
type SortKey = "price" | "30d" | "owned";
const PRICE_REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;

interface OwnedPrice {
  key: string;
  externalId: string;
  name: string;
  tcg: string;
  setName?: string;
  rarity?: string;
  finishCode?: string;
  finishLabel?: string;
  price: number;
  currency: string;
  source?: string;
  owned: number;
  change30d: number | null;
  quoteStatus: "fresh" | "stale" | "missing" | "failed" | "low-confidence";
  quoteMessage?: string;
}

function tcgLabel(tcg: string): string {
  return gameLabel(tcg as SupportedGame) ?? tcg;
}

export default function PricesPage() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("price");
  const [sortAsc, setSortAsc] = useState(false);
  const forceNextRefresh = useRef(false);

  const { token, isAuthenticated } = useAuthStore();
  const selectedGame = useGameFilterStore((state) => state.selectedGame);
  const { enabledGames, showPricing, priceSource, hydratePriceSource } =
    useModuleStore(
      useShallow((state) => ({
        enabledGames: state.enabledGames,
        showPricing: state.showPricing,
        priceSource: state.priceSource,
        hydratePriceSource: state.hydratePriceSource,
      })),
    );

  useEffect(() => hydratePriceSource(), [hydratePriceSource]);

  const { collections, fetchCollections, isLoading, hasFetched, error } =
    useCollectionsStore(
      useShallow((state) => ({
        collections: state.collections,
        fetchCollections: state.fetchCollections,
        isLoading: state.isLoading,
        hasFetched: state.hasFetched,
        error: state.error,
      })),
    );

  useEffect(() => {
    if (!isAuthenticated || !token) return;
    if (!hasFetched && !isLoading) void fetchCollections(token);
  }, [fetchCollections, hasFetched, isAuthenticated, isLoading, token]);

  const moversQuery = useQuery({
    queryKey: ["prices", "movers", selectedGame],
    queryFn: () =>
      getPriceMovers(
        token!,
        selectedGame === "all" ? undefined : selectedGame,
        30,
      ),
    enabled: mounted && isAuthenticated && !!token && showPricing,
    staleTime: 1000 * 60 * 5,
  });

  const trackedItems = useMemo<TrackedPriceItem[]>(() => {
    const byKey = new Map<string, TrackedPriceItem>();
    for (const binder of collections) {
      for (const card of binder.cards) {
        if (enabledGames[card.tcg as keyof typeof enabledGames] === false)
          continue;
        if (selectedGame !== "all" && card.tcg !== selectedGame) continue;
        const externalId = card.externalId ?? card.cardId;
        for (const lot of collectionPriceLots(card)) {
          const item = {
            tcg: card.tcg,
            externalId,
            finishCode: lot.finishCode,
          };
          byKey.set(
            trackedPriceLookupKey(item.tcg, item.externalId, item.finishCode),
            item,
          );
        }
      }
    }
    return Array.from(byKey.values()).sort((left, right) =>
      trackedPriceLookupKey(
        left.tcg,
        left.externalId,
        left.finishCode,
      ).localeCompare(
        trackedPriceLookupKey(right.tcg, right.externalId, right.finishCode),
      ),
    );
  }, [collections, enabledGames, selectedGame]);

  const trackedPricesQuery = useQuery({
    queryKey: ["prices", "tracked", priceSource, trackedItems],
    queryFn: async () => {
      const force = forceNextRefresh.current;
      forceNextRefresh.current = false;
      return getTrackedCardPrices(token!, trackedItems, force, priceSource);
    },
    enabled:
      mounted &&
      isAuthenticated &&
      !!token &&
      showPricing &&
      trackedItems.length > 0,
    staleTime: PRICE_REFRESH_INTERVAL_MS,
    refetchInterval: (query) => {
      const refreshAfter = query.state.data?.refreshAfter;
      return refreshAfter
        ? Math.max(60_000, new Date(refreshAfter).getTime() - Date.now())
        : PRICE_REFRESH_INTERVAL_MS;
    },
    refetchIntervalInBackground: false,
  });

  const marketPriceByCard = useMemo(() => {
    const map = new Map<string, TrackedPriceResult>();
    for (const result of trackedPricesQuery.data?.prices ?? []) {
      map.set(
          trackedPriceLookupKey(
            result.tcg,
            result.externalId,
            result.finishCode,
          ),
          result,
        );
    }
    return map;
  }, [trackedPricesQuery.data]);

  const changeByCard = useMemo(() => {
    const map = new Map<string, number>();
    const movers = moversQuery.data;
    if (!movers) return map;
    for (const c of [...movers.gainers, ...movers.losers]) {
      map.set(`${c.tcg}:${c.externalId}`, c.percentChange);
    }
    return map;
  }, [moversQuery.data]);

  const owned = useMemo<OwnedPrice[]>(() => {
    const byKey = new Map<string, OwnedPrice>();
    const quoteFreshnessCutoff =
      Date.parse(
        trackedPricesQuery.data?.refreshedAt ?? "1970-01-01T00:00:00.000Z",
      ) -
      48 * 60 * 60 * 1000;
    for (const binder of collections) {
      for (const card of binder.cards) {
        if (enabledGames[card.tcg as keyof typeof enabledGames] === false)
          continue;
        if (selectedGame !== "all" && card.tcg !== selectedGame) continue;
        const externalId = card.externalId ?? card.cardId;
        const cardChangeKey = `${card.tcg}:${externalId}`;
        for (const lot of collectionPriceLots(card)) {
          const key = trackedPriceLookupKey(
            card.tcg,
            externalId,
            lot.finishCode,
          );
          const market = marketPriceByCard.get(key);
          const existing = byKey.get(key);
          if (existing) {
            existing.owned += lot.quantity;
          } else {
            byKey.set(key, {
              key,
              externalId,
              name: card.name,
              tcg: card.tcg,
              setName: card.setName,
              rarity: card.rarity,
              finishCode: lot.finishCode,
              finishLabel: lot.finishLabel,
              price: market?.price ?? lot.storedPrice ?? card.price ?? 0,
              currency: market?.currency ?? "USD",
              source: market?.source,
              owned: lot.quantity,
              change30d: changeByCard.get(cardChangeKey) ?? null,
              quoteStatus: market?.error
                ? "failed"
                : market?.price === undefined
                  ? "missing"
                  : market.provenance?.match && (market.provenance.match.ambiguous || market.provenance.match.confidence < 0.8)
                    ? "low-confidence"
                    : market.updatedAt && Date.parse(market.updatedAt) < quoteFreshnessCutoff
                      ? "stale"
                      : "fresh",
              quoteMessage: market?.error,
            });
          }
        }
      }
    }
    return Array.from(byKey.values());
  }, [
    collections,
    enabledGames,
    selectedGame,
    changeByCard,
    marketPriceByCard,
    trackedPricesQuery.data?.refreshedAt,
  ]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = owned.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.setName ?? "").toLowerCase().includes(q) ||
        tcgLabel(p.tcg).toLowerCase().includes(q)
      );
    });
    return list.sort((a, b) => {
      let diff = 0;
      if (sortBy === "price") diff = b.price - a.price;
      else if (sortBy === "owned") diff = b.owned - a.owned;
      else diff = (b.change30d ?? -Infinity) - (a.change30d ?? -Infinity);
      return sortAsc ? -diff : diff;
    });
  }, [owned, search, sortBy, sortAsc]);

  const portfolioValues = useMemo(() => {
    const totals = new Map<string, number>();
    for (const card of owned) {
      totals.set(
        card.currency,
        (totals.get(card.currency) ?? 0) + card.price * card.owned,
      );
    }
    return Array.from(totals).sort(([left], [right]) =>
      left.localeCompare(right),
    );
  }, [owned]);
  const changedCards = owned.filter((p) => p.change30d !== null);
  const avgChange =
    changedCards.length > 0
      ? changedCards.reduce((s, p) => s + (p.change30d ?? 0), 0) /
        changedCards.length
      : null;
  const mostValuable = owned.reduce<OwnedPrice | null>(
    (best, p) => (!best || p.price > best.price ? p : best),
    null,
  );

  const handleSort = (key: SortKey) => {
    if (sortBy === key) setSortAsc((v) => !v);
    else {
      setSortBy(key);
      setSortAsc(false);
    }
  };

  const handleRefresh = async () => {
    forceNextRefresh.current = true;
    await trackedPricesQuery.refetch();
  };

  const sortIndicator = (key: SortKey) => {
    if (sortBy !== key)
      return <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden />;
    return sortAsc ? (
      <ArrowUp className="h-3 w-3" aria-hidden />
    ) : (
      <ArrowDown className="h-3 w-3" aria-hidden />
    );
  };
  const ariaSort = (key: SortKey): "ascending" | "descending" | "none" =>
    sortBy !== key ? "none" : sortAsc ? "ascending" : "descending";

  const loading = mounted && isAuthenticated && !hasFetched;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-heading font-semibold">
              Price Tracker
            </h1>
            <p className="text-sm text-muted-foreground">
              Collection cards are checked on the server&apos;s refresh schedule
              while this page is open. Source:{" "}
              {priceSource === "automatic" ? "best available" : priceSource}.
            </p>
            {trackedPricesQuery.data && (
              <p className="mt-1 text-xs text-muted-foreground">
                Last checked{" "}
                {new Date(trackedPricesQuery.data.refreshedAt).toLocaleString()}
                {" · "}next check after{" "}
                {new Date(
                  trackedPricesQuery.data.refreshAfter,
                ).toLocaleString()}
              </p>
            )}
          </div>
          {mounted && isAuthenticated && showPricing && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild><Link href="/prices/grading">Grading planner</Link></Button>
              <Button variant="outline" size="sm" asChild>
                <Link href="/prices/cost-returns">
                  <WalletCards className="mr-2 h-4 w-4" aria-hidden />
                  Cost &amp; Returns
                </Link>
              </Button>
              {trackedItems.length > 0 ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleRefresh()}
                  disabled={trackedPricesQuery.isFetching}
                >
                  <RefreshCw
                    className={`mr-2 h-4 w-4 ${trackedPricesQuery.isFetching ? "animate-spin" : ""}`}
                    aria-hidden
                  />
                  Refresh prices
                </Button>
              ) : null}
            </div>
          )}
        </div>

        {trackedPricesQuery.error && (
          <p role="alert" className="text-sm text-destructive">
            Live prices could not be refreshed. Stored collection prices are
            still shown.
          </p>
        )}

        {trackedPricesQuery.data?.health && (
          <div className={`rounded-lg border p-4 text-sm ${trackedPricesQuery.data.health.status === "healthy" ? "border-emerald-300 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30" : trackedPricesQuery.data.health.status === "unsafe" ? "border-destructive/50 bg-destructive/5" : "border-amber-300 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/30"}`} role={trackedPricesQuery.data.health.status === "healthy" ? undefined : "alert"}>
            <div className="flex flex-wrap items-center gap-2"><span className="font-medium">Pricing health: {trackedPricesQuery.data.health.status}</span><Badge variant="outline">{trackedPricesQuery.data.health.coverage}% fresh</Badge><span className="text-muted-foreground">{trackedPricesQuery.data.health.fresh} fresh · {trackedPricesQuery.data.health.stale} stale · {trackedPricesQuery.data.health.missing} missing · {trackedPricesQuery.data.health.failed} failed · {trackedPricesQuery.data.health.lowConfidence} low-confidence</span></div>
            <p className="mt-1 text-muted-foreground">{trackedPricesQuery.data.health.message}{trackedPricesQuery.data.health.status === "unsafe" ? " Portfolio history capture is paused until coverage recovers." : ""}</p>
          </div>
        )}

        {mounted && !isAuthenticated ? (
          <Card role="alert">
            <CardHeader>
              <CardTitle asChild>
                <h2>Sign in required</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Sign in to track prices for cards in your collection.
            </CardContent>
          </Card>
        ) : !showPricing ? (
          <div className="rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
            Pricing is hidden in your preferences. Enable pricing from the
            account menu to use the price tracker.
          </div>
        ) : error ? (
          <Card role="alert">
            <CardHeader>
              <CardTitle asChild>
                <h2>Couldn&apos;t load your collection</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p>{error}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => token && void fetchCollections(token)}
              >
                Try again
              </Button>
            </CardContent>
          </Card>
        ) : loading ? (
          <div role="status" aria-label="Loading prices" aria-busy="true">
            <PricesSkeleton />
          </div>
        ) : owned.length === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle asChild>
                <h2>No tracked cards yet</h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <p>
                Add cards to a binder
                {selectedGame !== "all"
                  ? ` for ${tcgLabel(selectedGame)}`
                  : ""}{" "}
                to start tracking their prices here.
              </p>
              <Button asChild size="sm">
                <Link href="/collections">Add cards</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Summary */}
            <div className="grid grid-cols-2 gap-3 md:gap-6 xl:grid-cols-4">
              <SummaryCard title="Portfolio Value">
                <div className="space-y-0.5 text-lg md:text-2xl font-semibold">
                  {portfolioValues.map(([currency, value]) => (
                    <div key={currency}>{formatMoney(value, { currency })}</div>
                  ))}
                </div>
              </SummaryCard>
              <SummaryCard title="Tracked Cards">
                <div className="text-xl md:text-3xl font-semibold">
                  {owned.length}
                </div>
              </SummaryCard>
              <SummaryCard title="Avg 30d Change">
                <div
                  className={`text-xl md:text-3xl font-semibold ${
                    avgChange === null
                      ? ""
                      : avgChange >= 0
                        ? "text-green-500"
                        : "text-red-500"
                  }`}
                >
                  {avgChange === null
                    ? "—"
                    : `${avgChange >= 0 ? "+" : ""}${avgChange.toFixed(1)}%`}
                </div>
              </SummaryCard>
              <SummaryCard title="Most Valuable">
                <div className="text-sm md:text-lg font-semibold truncate">
                  {mostValuable?.name ?? "—"}
                </div>
                {mostValuable && (
                  <p className="text-xs text-muted-foreground">
                    {formatMoney(mostValuable.price, {
                      currency: mostValuable.currency,
                    })}
                  </p>
                )}
              </SummaryCard>
            </div>

            {/* Search */}
            <div className="relative max-w-sm">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search cards..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
                aria-label="Search tracked cards"
              />
            </div>

            {/* Price table */}
            <Card>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/50">
                        <th className="p-3 text-left font-medium text-muted-foreground">
                          Card
                        </th>
                        <th className="p-3 text-left font-medium text-muted-foreground">
                          Game
                        </th>
                        <th className="p-3 text-left font-medium text-muted-foreground hidden md:table-cell">
                          Set
                        </th>
                        <SortableTh
                          label="Owned"
                          align="center"
                          className="hidden sm:table-cell"
                          ariaSort={ariaSort("owned")}
                          onClick={() => handleSort("owned")}
                          indicator={sortIndicator("owned")}
                        />
                        <SortableTh
                          label="Price"
                          align="right"
                          ariaSort={ariaSort("price")}
                          onClick={() => handleSort("price")}
                          indicator={sortIndicator("price")}
                        />
                        <th className="p-3 text-right font-medium text-muted-foreground">Watch</th>
                        <SortableTh
                          label="30d"
                          align="right"
                          ariaSort={ariaSort("30d")}
                          onClick={() => handleSort("30d")}
                          indicator={sortIndicator("30d")}
                        />
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((p) => (
                        <tr
                          key={p.key}
                          className="border-b last:border-0 hover:bg-muted/30 transition-colors"
                        >
                          <td className="p-3">
                            <span className="font-medium">{p.name}</span>
                            {p.finishLabel && (
                              <Badge
                                variant="outline"
                                className="ml-2 text-[10px] font-normal"
                              >
                                {p.finishLabel}
                              </Badge>
                            )}
                            {p.rarity && (
                              <span className="ml-2 text-xs text-muted-foreground hidden xl:inline">
                                {p.rarity}
                              </span>
                            )}
                          </td>
                          <td className="p-3">
                            <GameBadge game={p.tcg} />
                          </td>
                          <td className="p-3 text-muted-foreground hidden md:table-cell">
                            {p.setName ?? "—"}
                          </td>
                          <td className="p-3 text-center hidden sm:table-cell">
                            {p.owned}
                          </td>
                          <td className="p-3 text-right font-semibold">
                            {p.price > 0
                              ? formatMoney(p.price, { currency: p.currency })
                              : "—"}
                            {p.source && (
                              <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                                {p.source}
                              </span>
                            )}
                            {p.quoteStatus !== "fresh" && <Badge variant="outline" className="ml-2 text-[10px]" title={p.quoteMessage}>{p.quoteStatus}</Badge>}
                          </td>
                          <td className="p-3 text-right"><PriceAlertDialog compact card={{ externalId: p.externalId, tcg: p.tcg, name: p.name, finishCode: p.finishCode, currency: p.currency }} currentPrice={p.price || undefined} /></td>
                          <td className="p-3 text-right">
                            {p.change30d === null ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <span
                                className={
                                  p.change30d >= 0
                                    ? "text-green-500"
                                    : "text-red-500"
                                }
                              >
                                {p.change30d >= 0 ? "+" : ""}
                                {p.change30d.toFixed(1)}%
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {filtered.length === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="p-6 text-center text-sm text-muted-foreground"
                          >
                            No cards match your search.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </AppShell>
  );
}

function SummaryCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="p-3 pb-1 md:p-6 md:pb-4">
        <CardTitle className="text-xs md:text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-3 pt-0 md:p-6 md:pt-0">{children}</CardContent>
    </Card>
  );
}

function SortableTh({
  label,
  align,
  className,
  ariaSort,
  onClick,
  indicator,
}: {
  label: string;
  align: "right" | "center" | "left";
  className?: string;
  ariaSort: "ascending" | "descending" | "none";
  onClick: () => void;
  indicator: React.ReactNode;
}) {
  const justify =
    align === "right"
      ? "justify-end"
      : align === "center"
        ? "justify-center"
        : "justify-start";
  const textAlign =
    align === "right"
      ? "text-right"
      : align === "center"
        ? "text-center"
        : "text-left";
  return (
    <th
      className={`p-3 font-medium text-muted-foreground ${textAlign} ${className ?? ""}`}
      aria-sort={ariaSort}
    >
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex w-full items-center gap-1 ${justify} hover:text-foreground`}
      >
        {label}
        {indicator}
      </button>
    </th>
  );
}

function PricesSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:gap-6 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <Card key={idx}>
            <CardHeader className="p-3 md:p-6">
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent className="p-3 pt-0 md:p-6 md:pt-0">
              <Skeleton className="h-8 w-20" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Skeleton className="h-9 w-full max-w-sm" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
