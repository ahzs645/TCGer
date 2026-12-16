# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS base
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY convex-backend/package.json ./convex-backend/
COPY frontend/package.json ./frontend/
COPY backend/package.json ./backend/
COPY cloudflare/pricing/package.json ./cloudflare/pricing/
COPY packages/client-runtime/package.json ./packages/client-runtime/
COPY packages/client-ui/package.json ./packages/client-ui/
COPY mobile-apps/react-native/package.json ./mobile-apps/react-native/
COPY packages/api-types/package.json ./packages/api-types/
COPY packages/pack-core/package.json ./packages/pack-core/
COPY marketing-site/package.json ./marketing-site/
COPY docs/package.json ./docs/

RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    npm install --global pnpm@12.29.0 --no-audit --no-fund \
    && pnpm install --frozen-lockfile --filter '@tcg/convex-backend...'

COPY convex-backend ./convex-backend
COPY packages/api-types ./packages/api-types
COPY tsconfig.base.json ./
RUN pnpm --filter @tcg/api-types run build

FROM base AS dev
COPY tools/dev ./tools/dev
WORKDIR /app/convex-backend
CMD ["pnpm", "run", "dev:local"]

FROM base AS deploy
WORKDIR /app/convex-backend
CMD ["pnpm", "exec", "convex", "deploy"]
