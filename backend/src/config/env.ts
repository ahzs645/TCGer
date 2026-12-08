import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const DEVELOPMENT_BRIDGE_SECRET = 'tcger-local-convex-bridge-secret-2026';

const booleanEnv = z
  .enum(['true', 'false'])
  .optional()
  .default('false')
  .transform((value) => value === 'true');

const optionalSecretEnv = z.preprocess(
  (value) => (typeof value === 'string' && value.trim().length === 0 ? undefined : value),
  z.string().trim().min(1).optional(),
);

const optionalPositiveNumberEnv = z.preprocess(
  (value) => (typeof value === 'string' && value.trim().length === 0 ? undefined : value),
  z.coerce.number().positive().optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  BACKEND_MODE: z.enum(['hybrid', 'convex']).default('hybrid'),
  DATABASE_URL: z.string().url().optional(),
  CARD_SCAN_STORE: z.enum(['auto', 'file', 'prisma']).default('auto'),
  CARD_SCAN_DATA_DIR: z.string().default('/tmp/tcger-card-scan'),
  CARD_SCAN_EMBEDDING_MODEL_PATH: z.string().optional(),
  CARD_SCAN_EMBEDDING_INDEX_PATH: z.string().optional(),
  CARD_SCAN_EMBEDDING_META_PATH: z.string().optional(),
  CARD_GEOMETRY_URL: z.preprocess(
    (value) => typeof value === 'string' && !value.trim() ? undefined : value,
    z.string().url().optional(),
  ),
  CARD_GEOMETRY_SERVICE_TOKEN: optionalSecretEnv,
  CARD_GEOMETRY_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(45_000),
  CARD_SCAN_CATALOG_TOTAL_MAGIC: z.coerce.number().int().nonnegative().optional(),
  CARD_SCAN_CATALOG_TOTAL_POKEMON: z.coerce.number().int().nonnegative().optional(),
  CARD_SCAN_CATALOG_TOTAL_YUGIOH: z.coerce.number().int().nonnegative().optional(),
  APP_ORIGIN: z.string().url().optional(),
  COLLECTIONS_BACKEND: z.enum(['prisma', 'convex']).default('prisma'),
  WISHLISTS_BACKEND: z.enum(['prisma', 'convex']).default('prisma'),
  CONVEX_HTTP_ORIGIN: z.string().url().optional(),
  TCGER_BRIDGE_SECRET: z.string().trim().min(32).optional(),
  SCRYDEX_API_KEY: z.string().optional(),
  SCRYDEX_TEAM_ID: z.string().optional(),
  SCRYFALL_API_BASE_URL: z.string().url().default('https://api.scryfall.com'),
  YGO_API_BASE_URL: z.string().url().default('https://db.ygoprodeck.com/api/v7'),
  POKEMON_API_BASE_URL: z.string().url().default('https://api.scrydex.com'),
  TCGDEX_API_BASE_URL: z.string().url().default('https://api.tcgdex.net/v2/en'),
  JUSTTCG_API_BASE_URL: z.string().url().default('https://api.justtcg.com/v1'),
  JUSTTCG_API_KEY: optionalSecretEnv,
  POKEWALLET_API_BASE_URL: z.string().url().default('https://api.pokewallet.io'),
  POKEWALLET_API_KEY: optionalSecretEnv,
  POKEWALLET_PROXY_SECRET: optionalSecretEnv,
  // FX conversion is deliberately disabled unless the rate, source and date are
  // all supplied. Quotes must never silently depend on a timeless default rate.
  PRICE_USD_TO_EUR: optionalPositiveNumberEnv,
  PRICE_FX_SOURCE: optionalSecretEnv,
  PRICE_FX_AS_OF: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value, z.string().datetime({ offset: true }).optional()),
  PROVIDER_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  SCRYFALL_MIN_INTERVAL_MS: z.coerce.number().int().min(0).default(120),
  TCGCSV_API_BASE_URL: z.string().url().default('https://tcgcsv.com/tcgplayer'),
  TCGCSV_MIN_INTERVAL_MS: z.coerce.number().int().min(100).default(100),
  PSA_API_BASE_URL: z.string().url().default('https://api.psacard.com/publicapi'),
  PSA_API_TOKEN: optionalSecretEnv,
  PSA_MIN_INTERVAL_MS: z.coerce.number().int().min(0).default(350),
  PSA_CACHE_TTL_MS: z.coerce
    .number()
    .int()
    .min(60_000)
    .default(7 * 24 * 60 * 60 * 1000),
  POKEMON_PRICE_TRACKER_API_BASE_URL: z
    .string()
    .url()
    .default('https://www.pokemonpricetracker.com/api/v2'),
  POKEMON_PRICE_TRACKER_API_KEY: optionalSecretEnv,
  POKEMON_PRICE_TRACKER_LICENSE_ACK: booleanEnv,
  POKEMON_PRICE_TRACKER_MIN_INTERVAL_MS: z.coerce.number().int().min(0).default(250),
  EBAY_CLIENT_ID: optionalSecretEnv,
  EBAY_CLIENT_SECRET: optionalSecretEnv,
  EBAY_MARKETPLACE_ID: z.string().trim().min(1).default('EBAY_US'),
  EBAY_USE_SANDBOX: booleanEnv,
  PRICE_REFRESH_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(60_000)
    .default(12 * 60 * 60 * 1000),
  PRICE_FORCE_REFRESH_COOLDOWN_MS: z.coerce
    .number()
    .int()
    .min(10_000)
    .default(5 * 60 * 1000),
  ONEPIECE_API_BASE_URL: z.string().url().default('https://optcgapi.com/api'),
  LORCANA_API_BASE_URL: z.string().url().default('https://api.lorcast.com/v0'),
  APITCG_API_BASE_URL: z.string().url().default('https://api.apitcg.com'),
  APITCG_API_KEY: z.string().min(1).optional(),
  SINGLE_USER_MODE: booleanEnv,
  SINGLE_USER_ID: z.string().default('single-user'),
  SINGLE_USER_EMAIL: z.string().email().default('local@tcger.test'),
  SINGLE_USER_USERNAME: z.string().default('tcger-local'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Failed to load environment variables');
}

if (
  parsed.data.NODE_ENV !== 'test' &&
  parsed.data.BACKEND_MODE !== 'convex' &&
  !parsed.data.DATABASE_URL
) {
  console.error('Invalid environment configuration:', {
    DATABASE_URL: ['DATABASE_URL is required when NODE_ENV is not test'],
  });
  throw new Error('Failed to load environment variables');
}

if (parsed.data.NODE_ENV !== 'test' && !parsed.data.CONVEX_HTTP_ORIGIN) {
  console.error('Invalid environment configuration:', {
    CONVEX_HTTP_ORIGIN: ['CONVEX_HTTP_ORIGIN is required for Convex-backed auth and bridge routes'],
  });
  throw new Error('Failed to load environment variables');
}

if (parsed.data.NODE_ENV === 'production' && !parsed.data.TCGER_BRIDGE_SECRET) {
  console.error('Invalid environment configuration:', {
    TCGER_BRIDGE_SECRET: ['TCGER_BRIDGE_SECRET is required in production'],
  });
  throw new Error('Failed to load environment variables');
}

export const env = {
  ...parsed.data,
  TCGER_BRIDGE_SECRET: parsed.data.TCGER_BRIDGE_SECRET ?? DEVELOPMENT_BRIDGE_SECRET,
};
