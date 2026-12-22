"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  BackHandler,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import type { Card } from "@tcg/api-types";
import { controls, screens } from "@tcg/client-runtime/parity.generated";
import {
  openClient,
  parseLibraryLink,
  type AppleRoute,
  tools,
  type LibraryService,
  type Client,
  type Display,
  type ListKind,
  type Change,
  type Tool,
} from "@tcg/client-runtime";
import {
  Album,
  ArrowLeft,
  Heart,
  House,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "./icons";
import {
  Brand,
  Button,
  color,
  games,
  Loading,
  message,
  Row,
  styles as s,
} from "./ui";
import { Copies } from "./copies";
import {
  AddCard,
  Contents,
  EditList,
  ListRow,
  singular,
  type Save,
} from "./collection";
import {
  Explorer,
  Manual,
  Results,
  ToolMenu,
  ToolPage,
  type Perform,
  type PickPhoto,
} from "./explorer";
import { Account, Grading, AppleTools, Simulations } from "./workflows";
import { Home } from "./home";

import { Market } from "./market";
import { PanelMenu, WorkspacePanel } from "./panels";
import { panels, type Panel, type WorkspaceIO } from "./toolkit";
export interface WorkspaceProps {
  active?: boolean;
  observeNetwork?: (refresh: () => void) => () => void;
  onSnapshot?: (preferences: Display) => void;
  io?: WorkspaceIO;
  scope?: string;
  demo?: boolean;
  service: LibraryService;
  security?: {
    enabled: boolean;
    toggle: (
      value: boolean,
      sync?: (value: boolean) => Promise<void>,
    ) => Promise<void>;
  };
  link?: string;
  consumeLink?: () => void;
  accountClosed?: () => void;
  previousLibrary?: () => Promise<unknown>;
  source: string;
  availableTools?: readonly Tool[];
  exit: () => void;
  exitLabel: string;
  pick?: PickPhoto;
  importFile?: () => Promise<unknown | null>;
  exportFile?: (json: string) => Promise<void>;
  onChanged?: (change: Change) => void;
}
const tabIDs = {
  home: controls.navHome,
  binders: controls.navCollections,
  wishlists: controls.navWishlists,
  search: controls.navSearch,
  more: "nav.more",
};
const screenIDs: Record<string, string> = {
  home: screens.homeDashboard,
  binders: screens.collectionsBrowse,
  wishlists: screens.wishlistsBrowse,
  search: screens.cardsSearch,
  settings: screens.settingsBrowse,
};
const tabs = [
  { key: "home", label: "Home", icon: House },
  { key: "binders", label: "Binders", icon: Album },
  { key: "search", label: "Search", icon: Search },
  { key: "wishlists", label: "Wishlists", icon: Heart },
  { key: "more", label: "More", icon: SlidersHorizontal },
] as const;
type Target = { kind: ListKind; id: string };
type Page =
  | { screen: "panel"; panel: Panel }
  | {
      screen:
        | "home"
        | "more"
        | "settings"
        | "manual"
        | "account"
        | "grading"
        | "simulations";
    }
  | { screen: ListKind }
  | { screen: "list"; target: Target }
  | { screen: "edit"; kind: ListKind; id?: string }
  | {
      screen: "search";
      initial?: { query: string; game?: string };
      target?: Target;
    }
  | { screen: "card"; card: Card; itemId?: string; target?: Target }
  | { screen: "prints"; card: Card; target?: Target }
  | { screen: "tool"; tool: Tool }
  | { screen: "set"; title: string; game: string; code: string };

export function Workspace(props: WorkspaceProps) {
  const [active, set] = useState<{ service: LibraryService; client: Client }>();
  useEffect(() => {
    const client = openClient(props.service, {
      demo: props.demo,
      active: false,
    });
    set({ service: props.service, client });
    return () => {
      void client.close();
    };
  }, [props.service, props.demo]);
  useEffect(() => {
    active?.client.state.setActive(props.active ?? true);
  }, [active, props.active]);
  useEffect(() => {
    if (active && !props.demo)
      return props.observeNetwork?.(active.client.state.refresh);
  }, [active, props.observeNetwork, props.demo]);
  return active?.service === props.service ? (
    <Shell {...props} client={active.client} />
  ) : null;
}

function Shell({
  io,
  scope,
  demo = false,
  client,
  source,
  availableTools,
  exit,
  exitLabel,
  pick,
  importFile,
  exportFile,
  onChanged,
  onSnapshot,
  security,
  link,
  consumeLink,
  accountClosed,
  previousLibrary,
}: WorkspaceProps & { client: Client }) {
  const wide = useWindowDimensions().width >= 800;
  const [stack, setStack] = useState<Page[]>([{ screen: "home" }]);
  const [status, report] = useState<{ error?: string; notice?: string }>({});
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const page = stack[stack.length - 1];
  const root = stack[0].screen;
  const snapshot = useSyncExternalStore(
    client.state.subscribe,
    client.state.read,
  );
  const data = snapshot.value;
  useEffect(() => {
    if (data) onSnapshot?.(data.preferences);
  }, [data, onSnapshot]);
  const show = (panel: Panel) => push({ screen: "panel", panel });
  function navigate(next: Page[]) {
    report({});
    setStack(next);
  }
  function push(next: Page) {
    navigate([...stack, next]);
  }
  function back() {
    if (stack.length > 1) navigate(stack.slice(0, -1));
  }
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (writing.current) return true;
      if (stack.length > 1) {
        back();
        return true;
      }
      if (root !== "home") {
        navigate([{ screen: "home" }]);
        return true;
      }
      return false;
    });
    return () => handler.remove();
  }, [stack]);

  const perform: Perform = async (work, success) => {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    report({});
    try {
      await work();
      success();
    } catch (error) {
      report({ error: message(error) });
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };
  const apple = client.apple;
  function present(route: AppleRoute, url?: string) {
    if (!apple) return;
    let closed = false;
    perform(
      async () => {
        closed = (await apple.present(route, url)) === "closed";
      },
      () => {
        if (closed) exit();
        else client.state.refresh();
      },
    );
  }
  useEffect(() => {
    if (!data || busy || !link) return;
    consumeLink?.();
    const next = parseLibraryLink(link);
    if (!next) return;
    const { route, id, query } = next;
    if (
      route === "binder" ||
      route === "collections" ||
      route === "wishlist" ||
      route === "wishlists"
    ) {
      const kind = route.startsWith("wish") ? "wishlists" : "binders";
      const pages: Page[] = [{ screen: kind }];
      if (id) pages.push({ screen: "list", target: { kind, id } });
      navigate(pages);
    } else if (
      io &&
      (route === "scan" || route === "packs" || route === "pokedex") &&
      !query &&
      !id
    ) {
      navigate([
        { screen: "more" },
        {
          screen: "panel",
          panel:
            route === "scan"
              ? "scanner"
              : route === "pokedex"
                ? "dex"
                : "packs",
        },
      ]);
    } else if (route === "search" || (route === "scan" && !apple)) {
      navigate([{ screen: "search", initial: query ? { query } : undefined }]);
    } else if (route === "home" || route === "settings")
      navigate([{ screen: route }]);
    else if (apple) present("link", link);
    else report({ notice: "This link needs the iOS build with native tools." });
  }, [link, busy, data]);
  useEffect(() => {
    if (apple && client.remote && data && !security?.enabled) {
      void apple.widgets().catch(() =>
        report({
          notice: "Could not update widgets. Refresh the library to try again.",
        }),
      );
    }
  }, [client, data, security?.enabled]);
  const save: Save = (change, done) =>
    perform(
      () => client.change(change),
      () => {
        onChanged?.(change);
        done();
        report({
          notice: change.type === "add" ? "Card saved." : "Changes saved.",
        });
      },
    );
  const search = (target?: Target) => push({ screen: "search", target });
  const showList = (kind: ListKind, list: { id: string }) =>
    push({ screen: "list", target: { kind, id: list.id } });
  const selected =
    page.screen === "list" && data
      ? data[page.target.kind].find((l) => l.id === page.target.id)
      : undefined;
  const title = () => {
    switch (page.screen) {
      case "panel":
        return panels[page.panel];
      case "home":
        return "Dashboard";
      case "binders":
        return "Binders";
      case "wishlists":
        return "Wishlists";
      case "list":
        return selected?.name ?? "Collection";
      case "edit":
        return (page.id ? "Rename " : "New ") + singular(page.kind);
      case "card":
        return page.card.name;
      case "search":
        return "Card search";
      case "manual":
        return "Enter a printing";
      case "more":
        return "More";
      case "account":
        return "Account";
      case "grading":
        return "Grading calculator";
      case "simulations":
        return "Simulation history";
      case "settings":
        return "Settings";
      case "prints":
        return "Printings";
      case "tool":
        return tools[page.tool];
      case "set":
        return page.title;
    }
  };
  const remote = client.remote;
  const backup = client.backup;
  function content() {
    if (snapshot.phase === "unauthorized")
      return (
        <View style={s.stack}>
          <Text accessibilityRole="alert" style={{ color: color.danger }}>
            {snapshot.error}
          </Text>
          <Button title="Sign in again" onPress={accountClosed ?? exit} />
        </View>
      );
    if (!data)
      return <Loading error={snapshot.error} retry={client.state.refresh} />;
    if (page.screen === "panel" && io)
      return (
        <WorkspacePanel
          key={page.panel}
          panel={page.panel}
          scope={scope}
          ctx={{
            client,
            io,
            demo,
            data,
            perform,
            report,
            show,
            busy,
            remote: demo ? undefined : client.remote,
            updated: client.state.refresh,
          }}
        />
      );
    switch (page.screen) {
      case "home":
        return (
          <Home
            data={data}
            open={showList}
            search={() => search()}
            go={(kind) =>
              navigate(
                data[kind].length
                  ? [{ screen: kind }]
                  : [{ screen: kind }, { screen: "edit", kind }],
              )
            }
          />
        );
      case "binders":
      case "wishlists": {
        const kind = page.screen;
        return (
          <>
            <Button
              testID={
                kind === "binders"
                  ? controls.actionCollectionsCreate
                  : controls.actionWishlistsCreate
              }
              title={"New " + singular(kind)}
              onPress={() => push({ screen: "edit", kind })}
            />
            <View>
              {data[kind].map((list) => (
                <ListRow
                  kind={kind}
                  list={list}
                  open={() => showList(kind, list)}
                  key={list.id}
                />
              ))}
            </View>
            {!data[kind].length && <Text style={s.meta}>No {kind} yet.</Text>}
          </>
        );
      }
      case "edit":
        if (page.id && !data[page.kind].some((list) => list.id === page.id))
          return <Text style={s.meta}>List no longer available.</Text>;
        return (
          <EditList
            kind={page.kind}
            list={data[page.kind].find((l) => l.id === page.id)}
            save={save}
            busy={busy}
            done={back}
          />
        );
      case "list":
        return selected ? (
          <Contents
            list={selected}
            data={data}
            kind={page.target.kind}
            open={(item) =>
              push({
                screen: "card",
                card: item.card,
                itemId: item.id,
                target: page.target,
              })
            }
            search={() => search(page.target)}
            rename={() => push({ screen: "edit", ...page.target })}
          />
        ) : (
          <Text style={s.meta}>List no longer available.</Text>
        );
      case "search":
        return (
          <>
            {io && (
              <Button title="Scan cards" onPress={() => show("scanner")} />
            )}
            {apple && (
              <Button
                title="Open iOS scanner"
                disabled={busy}
                onPress={() => present("scanner")}
              />
            )}
            <Explorer
              market={demo ? undefined : client}
              client={client}
              settings={data.preferences}
              pick={pick}
              initial={page.initial}
              manual={backup ? () => push({ screen: "manual" }) : undefined}
              submit={(query, game) =>
                navigate([
                  ...stack.slice(0, -1),
                  { ...page, initial: { query, game } },
                ])
              }
              open={(card) =>
                push({ screen: "card", card, target: page.target })
              }
            />
          </>
        );
      case "manual":
        return <Manual open={(card) => push({ screen: "card", card })} />;
      case "card": {
        const { card, itemId, target } = page;
        const item =
          itemId && target
            ? data[target.kind]
                .find((list) => list.id === target.id)
                ?.cards.find((entry) => entry.id === itemId)
            : undefined;
        if (itemId && !item)
          return <Text style={s.meta}>Card no longer in this list.</Text>;
        return (
          <>
            {!demo && data.preferences.showPricing && (
              <Market client={client} cards={[card]} />
            )}
            {card.imageUrl?.startsWith("https://") && (
              <Image
                source={{ uri: card.imageUrl }}
                style={{ width: "100%", height: 240 }}
                resizeMode="contain"
              />
            )}
            <View style={s.stack}>
              <Text style={s.text}>
                {[
                  games[card.tcg] ?? card.tcg,
                  card.setName,
                  card.setCode,
                  data.preferences.showCardNumbers
                    ? card.collectorNumber
                    : null,
                  card.rarity,
                  card.language,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
              <Text selectable style={s.meta}>
                {card.printingKey ?? card.id}
              </Text>
              {item && (
                <Text style={s.text}>
                  {item.quantity}{" "}
                  {target?.kind === "wishlists" ? "wanted" : "owned"}
                  {data.preferences.showPricing && item.price != null
                    ? " · " + item.price.toFixed(2) + " per copy"
                    : ""}
                </Text>
              )}
              {!!item?.notes && <Text style={s.meta}>{item.notes}</Text>}
            </View>
            {remote && (
              <Button
                quiet
                title="Other printings"
                onPress={() => push({ screen: "prints", card, target })}
              />
            )}
            {item?.copies?.length && target?.kind === "binders" ? (
              <Copies
                item={item}
                data={data}
                binderId={target.id}
                save={save}
                done={back}
                busy={busy}
              />
            ) : null}
            <AddCard
              card={card}
              data={data}
              busy={busy}
              save={save}
              initial={target}
              done={back}
              create={(kind) => push({ screen: "edit", kind })}
            />
            {target?.kind === "wishlists" && item && (
              <Button
                quiet
                disabled={busy}
                title="Remove from wishlist"
                onPress={() =>
                  save(
                    { type: "removeWish", id: target.id, itemId: item.id },
                    back,
                  )
                }
              />
            )}
          </>
        );
      }
      case "grading":
        return data.preferences.showPricing && <Grading />;
      case "account":
        return (
          remote &&
          accountClosed && (
            <Account
              remote={remote}
              end={accountClosed}
              busy={busy}
              perform={perform}
            />
          )
        );
      case "simulations":
        return apple?.simulations && <Simulations load={apple.simulations} />;
      case "more":
        return (
          <>
            <Row
              testID={controls.navSettings}
              title="Settings"
              detail={source}
              onPress={() => push({ screen: "settings" })}
            />
            {data.preferences.showPricing && (
              <Row
                title="Grading calculator"
                detail="Compare graded prices and fees with a raw sale"
                onPress={() => push({ screen: "grading" })}
              />
            )}
            {io && (
              <PanelMenu
                show={show}
                remote={!!remote && !demo}
                pricing={data.preferences.showPricing}
                apple={!!apple}
                demo={demo}
              />
            )}
            {apple && (
              <AppleTools
                local={!remote}
                pricing={data.preferences.showPricing}
                open={present}
                history={() => push({ screen: "simulations" })}
              />
            )}
            {remote && (
              <>
                <Text style={s.label}>Library tools</Text>
                <ToolMenu
                  allowed={availableTools}
                  remote={remote}
                  pricing={data.preferences.showPricing}
                  open={(tool) => push({ screen: "tool", tool })}
                />
              </>
            )}
            <Button quiet title={exitLabel} disabled={busy} onPress={exit} />
          </>
        );
      case "settings":
        return (
          <>
            <Text style={s.meta}>{source}</Text>
            {remote && accountClosed && (
              <Row
                title="Account"
                detail="Profile, password and account deletion"
                onPress={() => push({ screen: "account" })}
              />
            )}
            {security && (
              <View style={s.panel}>
                <View style={s.row}>
                  <Text style={[s.text, s.grow]}>
                    Require device authentication
                  </Text>
                  <Switch
                    accessibilityLabel="Require device authentication"
                    disabled={busy}
                    value={security.enabled}
                    onValueChange={(next) =>
                      perform(
                        () => security.toggle(next, apple?.lock),
                        client.state.refresh,
                      )
                    }
                  />
                </View>
                <Text style={s.meta}>
                  Lock when backgrounded and hide library details from widgets.
                </Text>
              </View>
            )}
            {previousLibrary && backup && (
              <View style={s.panel}>
                <Text style={s.meta}>
                  Merge the original preview database on this device. Matching
                  IDs use the imported records.
                </Text>
                <Button
                  quiet
                  disabled={busy}
                  title="Merge earlier preview data"
                  onPress={() =>
                    perform(
                      async () => backup.merge(await previousLibrary()),
                      client.state.refresh,
                    )
                  }
                />
              </View>
            )}
            <View style={s.panel}>
              {(["showCardNumbers", "showPricing"] as (keyof Display)[]).map(
                (key) => {
                  const label =
                    key === "showPricing"
                      ? "Show pricing"
                      : "Show card numbers";
                  return (
                    <View key={key} style={s.row}>
                      <Text style={[s.text, s.grow]}>{label}</Text>
                      <Switch
                        accessibilityLabel={label}
                        value={data.preferences[key]}
                        disabled={busy}
                        onValueChange={(value) =>
                          save(
                            { type: "preferences", values: { [key]: value } },
                            () => {},
                          )
                        }
                      />
                    </View>
                  );
                },
              )}
            </View>
            {backup && importFile && exportFile && (
              <View style={s.stack}>
                <Text style={s.heading}>Portable backup</Text>
                <Text style={s.meta}>
                  Import merges records by ID. Matching records use the imported
                  details. Export a copy before merging.
                </Text>
                <Button
                  quiet
                  title="Export backup"
                  disabled={busy}
                  onPress={() =>
                    perform(
                      async () =>
                        exportFile(JSON.stringify(await backup.export())),
                      () => {},
                    )
                  }
                />
                <Button
                  title="Merge backup"
                  disabled={busy}
                  onPress={() =>
                    perform(async () => {
                      const input = await importFile();
                      if (input !== null) {
                        await backup.merge(input);
                        report({ notice: "Backup merged." });
                      }
                    }, client.state.refresh)
                  }
                />
              </View>
            )}
            <Button quiet title={exitLabel} disabled={busy} onPress={exit} />
          </>
        );
      case "prints":
        return (
          remote && (
            <Results
              requestId={page.card.tcg + ":" + page.card.id}
              load={(signal) => remote.prints(page.card, signal)}
              settings={data.preferences}
              open={(card) =>
                push({ screen: "card", card, target: page.target })
              }
            />
          )
        );
      case "tool":
        return (
          remote && (
            <ToolPage
              remote={remote}
              tool={page.tool}
              snapshot={data}
              refresh={client.state.refresh}
              perform={perform}
              busy={busy}
              open={(set, title) => push({ screen: "set", ...set, title })}
            />
          )
        );
      case "set":
        return (
          remote && (
            <Results
              requestId={page.game + ":" + page.code}
              load={(signal) => remote.set(page.game, page.code, signal)}
              settings={data.preferences}
              open={(card) => push({ screen: "card", card })}
            />
          )
        );
    }
  }
  const nav = (
    <View
      style={
        wide
          ? {
              width: 218,
              padding: 16,
              gap: 5,
              borderRightWidth: 1,
              borderRightColor: color.stroke,
            }
          : {
              flexDirection: "row",
              borderTopWidth: 1,
              borderTopColor: color.stroke,
              paddingVertical: 6,
              backgroundColor: color.panel,
            }
      }
    >
      {wide && (
        <View style={{ marginBottom: 25, padding: 10 }}>
          <Brand />
        </View>
      )}
      {tabs.map(({ key, label, icon: Icon }) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ selected: root === key }}
          testID={tabIDs[key]}
          disabled={busy}
          onPress={() => navigate([{ screen: key }])}
          style={[
            wide
              ? {
                  flexDirection: "row",
                  padding: 13,
                  borderRadius: 10,
                  gap: 12,
                  backgroundColor: root === key ? color.selected : undefined,
                }
              : { flex: 1, paddingVertical: 6, gap: 4 },
            { alignItems: "center" },
          ]}
        >
          <Icon size={20} color={root === key ? color.accent : color.muted} />
          <Text
            style={{
              color: root === key ? color.accent : color.muted,
              fontWeight: "600",
              fontSize: wide ? 15 : 11,
            }}
          >
            {label}
          </Text>
        </Pressable>
      ))}
      {wide && (
        <View style={{ marginTop: "auto", gap: 12 }}>
          <Text style={s.meta}>{source}</Text>
          <Button quiet title={exitLabel} onPress={exit} disabled={busy} />
        </View>
      )}
    </View>
  );
  return (
    <View style={[s.root, { flexDirection: wide ? "row" : "column" }]}>
      {wide && nav}
      <View style={s.grow}>
        <View
          style={[
            s.row,
            {
              paddingHorizontal: 20,
              paddingVertical: 12,
              borderBottomWidth: 1,
              borderBottomColor: color.stroke,
            },
          ]}
        >
          {stack.length > 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={10}
              disabled={busy}
              onPress={back}
            >
              <ArrowLeft color={color.ink} size={22} />
            </Pressable>
          ) : !wide ? (
            <Brand />
          ) : null}
          <Text numberOfLines={1} style={[s.meta, s.grow]}>
            {wide ? "Collection workspace" : source}
          </Text>
          <Pressable
            accessibilityLabel="Refresh"
            accessibilityRole="button"
            disabled={busy}
            onPress={client.state.refresh}
            hitSlop={10}
          >
            <RefreshCw size={18} color={color.muted} />
          </Pressable>
        </View>
        <ScrollView
          key={stack.length + page.screen}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.body}
        >
          <Text
            accessibilityRole="header"
            testID={screenIDs[page.screen]}
            style={s.title}
          >
            {snapshot.phase === "unauthorized" ? "Session expired" : title()}
          </Text>
          {data && snapshot.phase === "stale" && (
            <View style={s.stack}>
              <Text accessibilityRole="alert" style={{ color: color.danger }}>
                Showing the last saved library. {snapshot.error}
              </Text>
              <Button quiet title="Try again" onPress={client.state.refresh} />
            </View>
          )}
          {snapshot.phase !== "unauthorized" && !!status.error && (
            <Text accessibilityRole="alert" style={{ color: color.danger }}>
              {status.error}
            </Text>
          )}
          {snapshot.phase !== "unauthorized" && !!status.notice && (
            <Text accessibilityLiveRegion="polite" style={s.notice}>
              {status.notice}
            </Text>
          )}
          {content()}
        </ScrollView>
      </View>
      {!wide && nav}
    </View>
  );
}
