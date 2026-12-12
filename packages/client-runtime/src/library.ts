import { filterCardBack } from "./card-backs";
import { createLibraryState } from "./library-state";
import { SessionChangedError, SessionExpiredError } from "./transport";
import type {
  ServerOperation,
  NativeActions,
  InventoryCommand,
} from "./operations";
import type {
  DeckCheckoutSession,
  FinanceSummaryByCurrency,
  RealizedPerformance,
  UserProfile,
  UpdateProfileInput,
  ChangePasswordInput,
  Card,
  UserPreferences,
  PortableBackup,
} from "@tcg/api-types";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import type { FeatureAvailability } from "./api/health-features";
import type { Tool, ToolRow, ToolAction } from "./tools";

export type ListKind = "binders" | "wishlists";
export type Display = Pick<UserPreferences, "showPricing" | "showCardNumbers">;
export interface Copy {
  tags?: Array<{ id?: string; label: string }>;
  id: string;
  condition?: string;
  language?: string;
  notes?: string;
}
export interface Item {
  copies?: Copy[];
  id: string;
  card: Card;
  quantity: number;
  owned?: number;
  price?: number;
  notes?: string;
}
export interface CardList {
  id: string;
  name: string;
  colorHex?: string;
  cards: Item[];
}
export interface Snapshot {
  binders: CardList[];
  wishlists: CardList[];
  preferences: Display;
}
export type Change =
  | { type: "create"; kind: ListKind; name: string; colorHex: string }
  | { type: "rename"; kind: ListKind; id: string; name: string }
  | {
      type: "add";
      kind: ListKind;
      id: string;
      card: Card;
      quantity: number;
      notes?: string;
    }
  | {
      type: "editCopy";
      kind: "binders";
      id: string;
      copyId: string;
      targetId: string;
      notes: string;
      condition: string;
      language: string;
    }
  | { type: "removeCopy"; kind: "binders"; id: string; copyId: string }
  | { type: "preferences"; values: Partial<Display> }
  | { type: "removeWish"; id: string; itemId: string };

export class ClientError extends Data.TaggedError("ClientError")<{
  readonly message: string;
  readonly unauthorized?: boolean;
}> {}

export function attempt<A>(operation: (signal: AbortSignal) => Promise<A>) {
  return Effect.tryPromise({
    try: operation,
    catch: (cause) =>
      new ClientError({
        unauthorized:
          cause instanceof SessionExpiredError ||
          cause instanceof SessionChangedError,
        message: cause instanceof Error ? cause.message : "Request failed",
      }),
  });
}

export type Task<A> = Effect.Effect<A, ClientError>;
export type ScanOptions = {
  scanEngine?: "phash" | "embedding";
  setCodeHint?: string;
};
export type AppleRoute =
  | "scanner"
  | "packs"
  | "games"
  | "grading"
  | "operations"
  | "library"
  | "link"
  | "settings"
  | "prices"
  | "decks"
  | "pokedex"
  | "profile"
  | "collections";
export interface SimulationHistory {
  sessions: Array<{
    id: string;
    packLabel: string;
    openedAt: string;
    packs: Array<Array<{ name: string }>>;
  }>;
  favorites: Card[];
}
export type AccountCommand =
  | { type: "update"; data: UpdateProfileInput }
  | { type: "password"; data: ChangePasswordInput }
  | { type: "delete"; password: string };
export type CheckoutCommand =
  { type: "checkout"; note?: string } | { type: "checkin" };
export interface DeviceScanner {
  recognize(
    uri: string,
    game: string,
    setCode: string,
    options?: {
      signal: AbortSignal;
      file?: File;
      binder?: boolean;
      automatic?: boolean;
    },
  ): Promise<NativeActions["recognize"]>;
  diagnostics(
    install: string | null,
    verify: boolean,
    options?: { signal: AbortSignal; progress?: (message: string) => void },
  ): Promise<NativeActions["diagnostics"]>;
  footer?(
    photo: import("./operations").Photo,
    game: string,
    signal: AbortSignal,
  ): Promise<string>;
  remove?(game: string): Promise<void>;
}
export interface LibraryService {
  readonly scanner?: DeviceScanner;
  readonly localCommit?: (
    command: InventoryCommand,
  ) => Task<
    | import("@tcg/api-types").InventoryIntakeReceipt
    | import("@tcg/api-types").InventorySaleReceipt
  >;
  readonly apple?: {
    readonly invoke: <K extends keyof NativeActions>(
      name: K,
      parameters?: object,
    ) => Task<NativeActions[K]>;
    readonly present: (
      route: AppleRoute,
      url?: string,
    ) => Task<"done" | "closed">;
    readonly simulations?: Task<SimulationHistory>;
    readonly lock: (enabled: boolean) => Task<void>;
    readonly widgets: Task<void>;
  };
  readonly load: Task<Snapshot>;
  readonly watch?: (since?: string) => Task<string>;
  readonly change: (change: Change) => Task<void>;
  readonly search: (query: string, game?: string) => Task<Card[]>;
  readonly remote?: {
    readonly execute: <A>(operation: ServerOperation<A>) => Task<A>;
    readonly profile: Task<UserProfile>;
    readonly account: (command: AccountCommand) => Task<void>;
    readonly activeCheckout: (id: string) => Task<DeckCheckoutSession | null>;
    readonly checkout: (
      id: string,
      command: CheckoutCommand,
    ) => Task<DeckCheckoutSession>;
    readonly finances: Task<{
      summary: FinanceSummaryByCurrency;
      performance: RealizedPerformance;
    }>;
    readonly features: Task<FeatureAvailability>;
    readonly browse: (tool: Tool) => Task<ToolRow[]>;
    readonly set: (game: string, code: string) => Task<Card[]>;
    readonly prints: (card: Card) => Task<Card[]>;
    readonly scan: (
      file: File,
      game?: string,
      options?: ScanOptions,
    ) => Task<Card[]>;
    readonly perform: (action: ToolAction) => Task<void>;
    readonly readActivity: Task<void>;
    readonly follow: (slug: string) => Task<void>;
  };
  readonly backup?: {
    readonly export: Task<PortableBackup>;
    readonly merge: (input: unknown) => Task<void>;
  };
}

export class Library extends Context.Service<Library, LibraryService>()(
  "@tcg/Library",
) {}

// The client is owned by one mounted account. Closing interrupts its fibers,
// including concurrent reads. Commands are never implicitly retried.
export function openClient(
  service: LibraryService,
  options?: { demo?: boolean; active?: boolean },
) {
  const runtime = ManagedRuntime.make(Layer.succeed(Library, service));
  function run<A>(
    action: (library: LibraryService) => Task<A>,
    signal?: AbortSignal,
  ) {
    return runtime.runPromise(Effect.flatMap(Library, action), { signal });
  }
  const state = createLibraryState(
    service,
    (loop, signal) => {
      runtime.runFork(loop, { signal });
    },
    options,
  );
  return {
    state,
    load: (signal?: AbortSignal) => run((library) => library.load, signal),
    change: (change: Change) =>
      run((library) => library.change(change)).then(state.refresh),
    search: (query: string, game?: string, signal?: AbortSignal) =>
      run((library) => library.search(query.trim(), game), signal),
    localCommit:
      service.localCommit &&
      ((command: InventoryCommand) => run((lib) => lib.localCommit!(command))),
    scanner: (service.apple || service.scanner) && {
      recognize: (
        input: import("./scanner").ScanRequest & { uri: string },
        signal?: AbortSignal,
        file?: File,
      ) =>
        run(
          (lib) =>
            lib.apple
              ? lib.apple.invoke("recognize", input)
              : attempt((cancel) =>
                  lib.scanner!.recognize(input.uri, input.game, input.setCode, {
                    file,
                    signal: cancel,
                    binder: input.binder,
                    automatic: input.automatic,
                  }),
                ),
          signal,
        ).then(filterCardBack),
      footer:
        (service.apple || service.scanner?.footer) &&
        ((
          photo: import("./operations").Photo,
          game: string,
          signal: AbortSignal,
        ) =>
          run(
            (lib) =>
              lib.apple
                ? lib.apple.invoke("scanFooter", { uri: photo.uri, game })
                : attempt((cancel) =>
                    lib.scanner!.footer!(photo, game, cancel),
                  ),
            signal,
          )),
      remove:
        service.scanner?.remove &&
        ((game: string) =>
          run((lib) => attempt(() => lib.scanner!.remove!(game)))),
      diagnostics: (
        input: { game?: string; refresh?: boolean; kind?: string },
        signal?: AbortSignal,
        progress?: (message: string) => void,
      ) =>
        run(
          (lib) =>
            lib.apple
              ? lib.apple.invoke("diagnostics", input)
              : attempt((cancel) =>
                  lib.scanner!.diagnostics(
                    input.refresh ? (input.game ?? null) : null,
                    input.kind === "verify",
                    { signal: cancel, progress },
                  ),
                ),
          signal,
        ),
    },
    apple: service.apple && {
      invoke: <K extends keyof NativeActions>(
        name: K,
        parameters?: object,
        signal?: AbortSignal,
      ) => run((lib) => lib.apple!.invoke(name, parameters), signal),
      present: (route: AppleRoute, url?: string) =>
        run((library) => library.apple!.present(route, url)),
      simulations:
        service.apple.simulations &&
        ((signal?: AbortSignal) =>
          run((library) => library.apple!.simulations!, signal)),
      lock: (enabled: boolean) =>
        run((library) => library.apple!.lock(enabled)),
      widgets: () => run((library) => library.apple!.widgets),
    },
    remote: service.remote && {
      execute: <A>(operation: ServerOperation<A>, signal?: AbortSignal) =>
        run((lib) => lib.remote!.execute(operation), signal),
      profile: (signal?: AbortSignal) =>
        run((library) => library.remote!.profile, signal),
      account: (command: AccountCommand) =>
        run((library) => library.remote!.account(command)),
      activeCheckout: (id: string, signal?: AbortSignal) =>
        run((library) => library.remote!.activeCheckout(id), signal),
      checkout: (id: string, command: CheckoutCommand) =>
        run((library) => library.remote!.checkout(id, command)),
      finances: (signal?: AbortSignal) =>
        run((library) => library.remote!.finances, signal),
      features: (signal?: AbortSignal) =>
        run((library) => library.remote!.features, signal),
      browse: (tool: Tool, signal?: AbortSignal) =>
        run((library) => library.remote!.browse(tool), signal),
      set: (game: string, code: string, signal?: AbortSignal) =>
        run((library) => library.remote!.set(game, code), signal),
      prints: (card: Card, signal?: AbortSignal) =>
        run((library) => library.remote!.prints(card), signal),
      scan: (
        file: File,
        game?: string,
        signal?: AbortSignal,
        options?: ScanOptions,
      ) => run((library) => library.remote!.scan(file, game, options), signal),
      perform: (action: ToolAction) =>
        run((library) => library.remote!.perform(action)),
      readActivity: () => run((library) => library.remote!.readActivity),
      follow: (slug: string) => run((library) => library.remote!.follow(slug)),
    },
    backup: service.backup && {
      export: () => run((library) => library.backup!.export),
      merge: (input: unknown) => run((library) => library.backup!.merge(input)),
    },
    close: () => {
      state.close();
      return runtime.dispose();
    },
  };
}
export type Client = ReturnType<typeof openClient>;
