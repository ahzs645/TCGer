import { Router } from 'express';

import * as Effect from 'effect/Effect';
import { operation, serve } from '../../utils/service-runtime';
import { env } from '../../config/env';

export const healthRouter = Router();

export function getHealthResponse() {
  const supportsLegacyFeatures = env.BACKEND_MODE !== 'convex';

  return {
    status: 'ok' as const,
    env: env.NODE_ENV,
    mode: env.BACKEND_MODE,
    features: {
      decks: true,
      finance: true,
      sealed: true,
      analytics: true,
      trades: true,
      onlineCodes: true,
      prices: true,
      notifications: true,
      alerts: true,
      shops: supportsLegacyFeatures,
      automations: true,
      shipments: supportsLegacyFeatures,
      public: true,
      atomicSales: !supportsLegacyFeatures,
      atomicIntake: !supportsLegacyFeatures,
      tradeSettlement: !supportsLegacyFeatures,
      linkedAcquisitions: !supportsLegacyFeatures,
      binderPageRevisionGuards: true,
      scanEmbedding: [
        env.CARD_SCAN_EMBEDDING_MODEL_PATH,
        env.CARD_SCAN_EMBEDDING_INDEX_PATH,
        env.CARD_SCAN_EMBEDDING_META_PATH,
      ].every((value) => !!value?.trim()),
      emailDelivery: false,
    },
  };
}

healthRouter.get('/', (_req, res) => {
  res.json(getHealthResponse());
});

healthRouter.get('/ready', async (_req, res) => {
  try {
    const database = operation(async () => {
      if (env.BACKEND_MODE === 'convex') return;
      const { prisma } = await import('../../lib/prisma');
      await prisma.$queryRaw`SELECT 1`;
    });
    const upstream = operation(async (signal) => {
      const response = await fetch(new URL('/health', env.CONVEX_HTTP_ORIGIN), { signal });
      if (!response.ok) throw new Error(`Convex returned ${response.status}`);
    });
    await serve(_req, res, Effect.all([database, upstream], { concurrency: 2 }).pipe(
      Effect.timeout('8 seconds'),
      Effect.tap(() => Effect.sync(() => res.json({ status: 'ready' }))),
    ));
  } catch (_error) {
    res.status(503).json({
      status: 'not_ready',
      message:
        env.BACKEND_MODE === 'convex'
          ? 'Convex backend unavailable'
          : 'One or more backing services are unavailable',
    });
  }
});
