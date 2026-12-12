jest.mock('../../config/env', () => ({
  env: {
    NODE_ENV: 'test',
    BACKEND_MODE: 'convex',
  },
}));

import { env } from '../../config/env';
import { getHealthResponse } from './health.router';

const mockedEnv = env as typeof env & { BACKEND_MODE: 'hybrid' | 'convex' };

describe('getHealthResponse', () => {
  test('offers embedding only with all three server assets configured', () => {
    const overrides = {
      CARD_SCAN_EMBEDDING_MODEL_PATH: '/models/encoder',
      CARD_SCAN_EMBEDDING_INDEX_PATH: '/models/index',
      CARD_SCAN_EMBEDDING_META_PATH: ' ',
    };
    const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, Reflect.get(env, key)]));
    try {
      Object.assign(env, overrides);
      expect(getHealthResponse().features.scanEmbedding).toBe(false);
      Object.assign(env, { CARD_SCAN_EMBEDDING_META_PATH: '/models/metadata' });
      expect(getHealthResponse().features.scanEmbedding).toBe(true);
    } finally {
      Object.assign(env, previous);
    }
  });

  test('reports Convex-native feature availability', () => {
    mockedEnv.BACKEND_MODE = 'convex';

    expect(getHealthResponse()).toEqual({
      status: 'ok',
      env: 'test',
      mode: 'convex',
      features: {
        decks: true,
        onlineCodes: true,
        finance: true,
        sealed: true,
        analytics: true,
        trades: true,
        prices: true,
        notifications: true,
        alerts: true,
        shops: false,
        automations: true,
        shipments: false,
        public: true,
        atomicSales: true,
        atomicIntake: true,
        tradeSettlement: true,
        linkedAcquisitions: true,
        binderPageRevisionGuards: true,
        scanEmbedding: false,
        emailDelivery: false,
      },
    });
  });

  test('reports legacy browsing separately from unavailable atomic operations', () => {
    mockedEnv.BACKEND_MODE = 'hybrid';

    expect(getHealthResponse()).toEqual({
      status: 'ok',
      env: 'test',
      mode: 'hybrid',
      features: {
        decks: true,
        onlineCodes: true,
        finance: true,
        sealed: true,
        analytics: true,
        trades: true,
        prices: true,
        notifications: true,
        alerts: true,
        shops: true,
        automations: true,
        shipments: true,
        public: true,
        atomicSales: false,
        atomicIntake: false,
        tradeSettlement: false,
        linkedAcquisitions: false,
        binderPageRevisionGuards: true,
        scanEmbedding: false,
        emailDelivery: false,
      },
    });
  });
});
