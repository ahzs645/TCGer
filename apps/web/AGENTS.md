# Web app

A Vite single-page app. There is no server rendering: every page and component
runs in the browser.

- **Routes** come from `app/`. `app/a/[id]/page.tsx` serves `/a/:id` and receives
  `params` as a plain object; each `layout.tsx` above a page wraps it. A page or
  layout may export `metadata` with a `title`. `src/router/routes.tsx` builds the
  table, so adding a route needs no registration.
- **Navigation** uses `@/lib/navigation` (`Link`, `useRouter`, `usePathname`,
  `useSearchParams`, `notFound`). Hrefs are plain strings. Do not import the
  router library elsewhere.
- **Images** use `@/components/ui/image`.
- **Server routes** (auth proxy, scan index proxy, app-link redirects,
  association files) live in `server/handlers.mjs`. The Vite dev server and
  `server/index.mjs` both call it; change behaviour there, not in either caller.
- **Environment**: client code reads `process.env.NEXT_PUBLIC_*`. The names
  predate Vite and are kept so existing `.env` files and deployments still apply.
- **Bundled assets** that must be byte-exact (the pinned OCR files) are copied to
  `public/ocr` by `scripts/sync-ocr-assets.mjs`, not imported.

Commands: `pnpm run dev`, `pnpm run build` (to `dist/`), `pnpm run start` (serves
`dist/`), `pnpm run build:demo` (static demo in `out/`), `pnpm run typecheck`.
