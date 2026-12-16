# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS base
WORKDIR /app

# Copy monorepo root + workspace package files for dependency resolution
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/client-runtime/package.json ./packages/client-runtime/
COPY packages/client-ui/package.json ./packages/client-ui/
COPY apps/mobile/package.json ./apps/mobile/
COPY packages/api-types/package.json ./packages/api-types/
COPY packages/pack-core/package.json ./packages/pack-core/
COPY apps/web/package.json ./apps/web/
COPY apps/server/package.json ./apps/server/
COPY convex-backend/package.json ./convex-backend/
COPY cloudflare/pricing/package.json ./cloudflare/pricing/
COPY marketing-site/package.json ./marketing-site/
COPY docs/package.json ./docs/

# Install workspace dependencies
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    export GLOBAL_AGENT_HTTP_PROXY="$HTTP_PROXY" GLOBAL_AGENT_HTTPS_PROXY="$HTTPS_PROXY"; \
    npm install --global pnpm@12.29.0 --no-audit --no-fund \
    && pnpm install --frozen-lockfile --filter '@tcg/web...'

# --- Development target ---
FROM base AS dev
# Keep source copies in the stages that need them. The production build uses
# one install/build layer and a cache of downloaded packages.
COPY packages ./packages
COPY apps/web ./apps/web
COPY tsconfig.base.json ./
# The development command checks the shared source contract before starting.
COPY .github ./.github
COPY apps/server ./apps/server
COPY convex-backend ./convex-backend
COPY docs ./docs
COPY marketing-site ./marketing-site
COPY mobile-apps ./mobile-apps
COPY mobile-parity ./mobile-parity
COPY tools ./tools
RUN pnpm --filter @tcg/api-types run build
WORKDIR /app/apps/web
CMD ["pnpm", "run", "dev", "--host", "0.0.0.0", "--port", "3000"]

# --- Build target ---
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY . .
# NEXT_PUBLIC_* values are compiled into the browser bundle. The server reads
# the same values, plus BACKEND_API_ORIGIN, as defaults that runtime
# environment variables override.
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:3000/api
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}
ARG NEXT_PUBLIC_CONVEX_URL=http://localhost:3210
ENV NEXT_PUBLIC_CONVEX_URL=${NEXT_PUBLIC_CONVEX_URL}
ARG NEXT_PUBLIC_CONVEX_SITE_URL=http://localhost:3211
ENV NEXT_PUBLIC_CONVEX_SITE_URL=${NEXT_PUBLIC_CONVEX_SITE_URL}
ARG BACKEND_API_ORIGIN=http://backend:3000
ENV BACKEND_API_ORIGIN=${BACKEND_API_ORIGIN}
ARG NEXT_PUBLIC_CATALOG_BASE_URL=https://assets.tcger.ahmadjalil.com/catalogs
ENV NEXT_PUBLIC_CATALOG_BASE_URL=${NEXT_PUBLIC_CATALOG_BASE_URL}
ARG NEXT_PUBLIC_SCAN_INDEX_BASE_URL=https://assets.tcger.ahmadjalil.com/scan-index
ENV NEXT_PUBLIC_SCAN_INDEX_BASE_URL=${NEXT_PUBLIC_SCAN_INDEX_BASE_URL}
# Build, then keep only what the server needs: the static bundle, the server
# itself and the three modules it imports. It has no runtime dependencies.
# Cache package downloads between source changes; the optional session CA
# applies only to build-time requests.
RUN --mount=type=secret,id=proxy_ca --mount=type=cache,target=/pnpm/store \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    export GLOBAL_AGENT_HTTP_PROXY="$HTTP_PROXY" GLOBAL_AGENT_HTTPS_PROXY="$HTTPS_PROXY"; \
    npm install --global pnpm@12.29.0 --no-audit --no-fund \
    && pnpm config set store-dir /pnpm/store \
    && pnpm install --frozen-lockfile --filter '@tcg/web...' \
    && pnpm --filter @tcg/web run build \
    && mkdir -p /app/standalone/apps/web/src/lib \
    && cp -r apps/web/dist apps/web/server /app/standalone/apps/web/ \
    && cp apps/web/src/lib/app-associations.mjs apps/web/src/lib/app-links.mjs apps/web/src/lib/release-identities.json /app/standalone/apps/web/src/lib/ \
    && rm -rf node_modules apps/*/node_modules packages/*/node_modules

# --- Production target ---
FROM node:24-bookworm-slim AS production
WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=build --chown=node:node /app/standalone ./
USER node
EXPOSE 3000
CMD ["node", "apps/web/server/index.mjs"]
