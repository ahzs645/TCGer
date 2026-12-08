import { Router } from 'express';
import multer from 'multer';
import { CARD_GEOMETRY_MAX_IMAGE_BYTES, CARD_GEOMETRY_MAX_IMAGE_PIXELS } from '@tcg/api-types';

import { cardGeometryService, CardGeometryServiceError } from '../../modules/card-scan/card-geometry.service';
import { asyncHandler } from '../../utils/async-handler';
import { admitCardScan, CardScanImageValidationError, validateCardScanImage } from '../middleware/card-scan-admission';

/** Mounted below scanRouter's requireAuth boundary. Capture bytes never reach disk. */
export const cardGeometryRouter = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CARD_GEOMETRY_MAX_IMAGE_BYTES, files: 1, fields: 0, parts: 1 },
}).single('image');

cardGeometryRouter.get('/', asyncHandler(async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(await cardGeometryService.availability());
}));

cardGeometryRouter.post('/', admitCardScan, (req, res, next) => {
  upload(req, res, (error) => {
    if (error) {
      res.status(error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
        .json({ error: 'INVALID_GEOMETRY_UPLOAD', message: 'Send one JPEG, PNG, or WebP image of at most 10 MiB in the image field.' });
      return;
    }
    next();
  });
}, asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!req.file?.buffer?.length) {
    res.status(400).json({ error: 'BAD_REQUEST', message: 'An image file is required in the image field.' });
    return;
  }
  const controller = new AbortController();
  const close = () => { if (!res.writableEnded) controller.abort(); };
  res.once('close', close);
  try {
    await validateCardScanImage(req.file.buffer, CARD_GEOMETRY_MAX_IMAGE_PIXELS);
    const geometry = await cardGeometryService.infer(req.file.buffer, 'application/octet-stream', controller.signal);
    if (!res.destroyed) res.json(geometry);
  } catch (error) {
    if (res.destroyed) return;
    if (error instanceof CardGeometryServiceError || error instanceof CardScanImageValidationError) {
      res.status(error.statusCode).json({
        error: error.statusCode < 500 ? 'INVALID_GEOMETRY_IMAGE' : 'GEOMETRY_UNAVAILABLE',
        message: error.message,
      });
      return;
    }
    throw error;
  } finally {
    res.removeListener('close', close);
    // Do not retain an uploaded frame beyond this request.
    if (req.file) req.file.buffer = Buffer.alloc(0);
  }
}));
