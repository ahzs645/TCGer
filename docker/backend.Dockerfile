# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS base
WORKDIR /app

# Install OpenSSL for Prisma
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Copy monorepo root + workspace package files for dependency resolution
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/client-runtime/package.json ./packages/client-runtime/
COPY packages/client-ui/package.json ./packages/client-ui/
COPY apps/mobile/package.json ./apps/mobile/
COPY packages/api-types/package.json ./packages/api-types/
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/
COPY convex-backend/package.json ./convex-backend/
COPY cloudflare/pricing/package.json ./cloudflare/pricing/
COPY packages/pack-core/package.json ./packages/pack-core/
COPY marketing-site/package.json ./marketing-site/
COPY docs/package.json ./docs/

# Install the locked server dependencies without unrelated root tooling.
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    export GLOBAL_AGENT_HTTP_PROXY="$HTTP_PROXY" GLOBAL_AGENT_HTTPS_PROXY="$HTTPS_PROXY"; \
    npm install --global pnpm@12.29.0 --no-audit --no-fund \
    && ONNXRUNTIME_NODE_INSTALL=skip pnpm install --frozen-lockfile --filter '@tcg/server...'

# Copy workspace sources
COPY packages/api-types ./packages/api-types
COPY apps/server ./apps/server
COPY docs ./docs
COPY data/catalog ./data/catalog
COPY tsconfig.base.json ./

# --- Development target ---
FROM base AS dev
WORKDIR /app/apps/server
CMD ["pnpm", "run", "dev"]

# --- Build target ---
FROM base AS build
ARG GIT_SHA=""
ARG IMAGE_TAG=""
# Build shared types first, then backend
RUN pnpm --filter @tcg/api-types run build
WORKDIR /app/apps/server
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    export GLOBAL_AGENT_HTTP_PROXY="$HTTP_PROXY" GLOBAL_AGENT_HTTPS_PROXY="$HTTPS_PROXY"; \
    pnpm exec prisma generate && pnpm exec tsc -p tsconfig.build.json --skipLibCheck && test -f dist/server.js

# --- Production target ---
FROM node:24-bookworm-slim AS production
ARG GIT_SHA=""
ARG IMAGE_TAG=""
WORKDIR /app
ENV NODE_ENV=production
ENV TCGER_BUILD_GIT_SHA=${GIT_SHA}
ENV TCGER_BUILD_IMAGE_TAG=${IMAGE_TAG}

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# Copy monorepo structure for workspace resolution
COPY --from=build /app/package.json ./
COPY --from=build /app/packages/api-types ./packages/api-types
COPY --from=build /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/server/package.json ./apps/server/
COPY --from=build /app/apps/server/prisma ./apps/server/prisma
COPY --from=build /app/node_modules ./node_modules
COPY docs ./docs
COPY --from=build /app/data/catalog ./data/catalog

WORKDIR /app/apps/server
EXPOSE 3000
CMD ["sh", "-c", "if [ \"${BACKEND_MODE:-hybrid}\" != \"convex\" ]; then ./node_modules/.bin/prisma migrate deploy; fi && node dist/server.js"]
