import { z } from 'zod';

/** Versioned outer-card geometry. Coordinates refer to the EXIF-oriented image. */
export const CARD_GEOMETRY_PIPELINE = 'yolo11s-cardstream-v1' as const;
export const CARD_GEOMETRY_PROPOSAL_SHA256 = '0f5bc3e2509c98837b4c57745af55b75f5acac5739a76d68122c46f0b9995327';
export const CARD_GEOMETRY_REFINER_SHA256 = '49ed13661765c7a09118000e5f2f6fa3e59071d1e4676ed0b2523b60e052ba2d';
export const CARD_GEOMETRY_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const CARD_GEOMETRY_MAX_IMAGE_PIXELS = 24_000_000;

export const cardGeometryPointSchema = z.object({
  x: z.number().finite().min(-0.25).max(1.25),
  y: z.number().finite().min(-0.25).max(1.25),
});

export const cardGeometryQuadSchema = z.tuple([
  cardGeometryPointSchema, cardGeometryPointSchema, cardGeometryPointSchema, cardGeometryPointSchema,
]).superRefine((quad, ctx) => {
  const signedArea = quad.reduce((sum, p, i) => {
    const next = quad[(i + 1) % 4];
    return sum + p.x * next.y - next.x * p.y;
  }, 0) / 2;
  const clockwiseConvex = quad.every((p, i) => {
    const q = quad[(i + 1) % 4], r = quad[(i + 2) % 4];
    return (q.x - p.x) * (r.y - q.y) - (q.y - p.y) * (r.x - q.x) > 1e-10;
  });
  if (signedArea < 0.001 - 1e-10 || !clockwiseConvex) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Expected a convex clockwise outer-card quad of sufficient area.' });
  }
});

export const cardGeometryDetectionSchema = z.object({
  id: z.string().min(1).max(100),
  confidence: z.number().finite().min(0).max(1),
  quad: cardGeometryQuadSchema,
});

export const cardGeometryResponseSchema = z.object({
  schemaVersion: z.literal(1),
  pipeline: z.literal(CARD_GEOMETRY_PIPELINE),
  image: z.object({ width: z.number().int().positive().max(24_000), height: z.number().int().positive().max(24_000) }),
  detections: z.array(cardGeometryDetectionSchema).max(100),
  timings: z.object({
    proposalMs: z.number().finite().nonnegative(),
    refinementMs: z.number().finite().nonnegative(),
    totalMs: z.number().finite().nonnegative(),
  }),
  models: z.object({
    proposalSha256: z.literal(CARD_GEOMETRY_PROPOSAL_SHA256),
    refinerSha256: z.literal(CARD_GEOMETRY_REFINER_SHA256),
  }),
  // A geometric corner cycle does not determine the card's printed top.
  printedOrientationKnown: z.literal(false),
}).superRefine((response, ctx) => {
  if (response.image.width * response.image.height > CARD_GEOMETRY_MAX_IMAGE_PIXELS) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Image exceeds the geometry pixel limit.' });
  }
  if (new Set(response.detections.map(d => d.id)).size !== response.detections.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Geometry detection IDs must be unique.' });
  }
});

export const cardGeometryAvailabilitySchema = z.object({
  available: z.boolean(),
  pipeline: z.literal(CARD_GEOMETRY_PIPELINE),
  reason: z.enum(['not_configured', 'starting', 'unavailable']).optional(),
});

export type CardGeometryPoint = z.infer<typeof cardGeometryPointSchema>;
export type CardGeometryQuad = z.infer<typeof cardGeometryQuadSchema>;
export type CardGeometryDetection = z.infer<typeof cardGeometryDetectionSchema>;
export type CardGeometryResponse = z.infer<typeof cardGeometryResponseSchema>;
export type CardGeometryAvailability = z.infer<typeof cardGeometryAvailabilitySchema>;
