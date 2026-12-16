// Builds the route table from the app/ directory: `app/a/[id]/page.tsx` serves
// `/a/:id`, and every `layout.tsx` above a page wraps it. Pages load on demand.
import { useEffect, type ComponentType, type ReactNode } from "react";
import { createBrowserRouter, Outlet, ScrollRestoration, useParams, useRouteError, type RouteObject } from "react-router";

import RootLayout from "../../app/layout";
import { NotFoundError } from "@/lib/navigation";
import { resolveTitle, type Metadata } from "@/lib/metadata";
import { NotFoundPage, RouteErrorPage } from "./status-pages";

type RouteParams = Record<string, string>;
interface PageModule {
  default: ComponentType<{ params: RouteParams }>;
  metadata?: Metadata;
}
interface LayoutModule {
  default: ComponentType<{ children: ReactNode }>;
  metadata?: Metadata;
}

const pages = import.meta.glob<PageModule>("../../app/**/page.tsx");
const layouts = import.meta.glob<LayoutModule>(["../../app/**/layout.tsx", "!../../app/layout.tsx"]);
const APP = "../../app";

function routePath(directory: string): string {
  const segments = directory.split("/").filter(Boolean).map((segment) => {
    const catchAll = /^\[\.\.\.(.+)\]$/.exec(segment);
    if (catchAll) return "*";
    const dynamic = /^\[(.+)\]$/.exec(segment);
    return dynamic ? `:${dynamic[1]}` : segment;
  });
  return `/${segments.join("/")}`;
}

/** Layout files between the root layout and the page, outermost first. */
function layoutLoaders(directory: string) {
  const segments = directory.split("/").filter(Boolean);
  const loaders: Array<{ depth: number; load: () => Promise<LayoutModule> }> = [];
  for (let depth = 1; depth <= segments.length; depth++) {
    const file = `${APP}/${segments.slice(0, depth).join("/")}/layout.tsx`;
    if (file in layouts) loaders.push({ depth, load: layouts[file] });
  }
  return loaders;
}

function DocumentTitle({ title }: { title: string }) {
  useEffect(() => {
    document.title = title;
  }, [title]);
  return null;
}

function RouteError() {
  const error = useRouteError();
  return error instanceof NotFoundError ? <NotFoundPage /> : <RouteErrorPage error={error} />;
}

const pageRoutes: RouteObject[] = Object.entries(pages).map(([file, loadPage]) => {
  const directory = file.slice(APP.length, -"/page.tsx".length);
  const loadLayouts = layoutLoaders(directory);
  return {
    path: routePath(directory),
    ErrorBoundary: RouteError,
    lazy: async () => {
      const [page, ...wrappers] = await Promise.all([loadPage(), ...loadLayouts.map(({ load }) => load())]);
      const Page = page.default;
      const title = resolveTitle(
        wrappers.map((layout, index) => ({ depth: loadLayouts[index].depth, metadata: layout.metadata })),
        { depth: directory.split("/").filter(Boolean).length, metadata: page.metadata },
      );
      function Component() {
        const params = useParams() as RouteParams;
        const content = wrappers.reduceRight<ReactNode>(
          (children, { default: Layout }) => <Layout>{children}</Layout>,
          <Page params={params} />,
        );
        return (
          <>
            <DocumentTitle title={title} />
            {content}
          </>
        );
      }
      return { Component };
    },
  };
});

function Root() {
  return (
    <RootLayout>
      <Outlet />
      <ScrollRestoration />
    </RootLayout>
  );
}

export function createAppRouter() {
  return createBrowserRouter(
    [
      {
        Component: Root,
        HydrateFallback: () => null,
        children: [...pageRoutes, { path: "*", Component: NotFoundPage }],
      },
    ],
    { basename: process.env.NEXT_PUBLIC_BASE_PATH || undefined },
  );
}
