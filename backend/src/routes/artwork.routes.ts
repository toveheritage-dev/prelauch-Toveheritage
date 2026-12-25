import { Router } from 'express'
import * as artworkController from '../controllers/artwork.controller'
import { authenticate, requireRole } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import {
  createArtworkSchema,
  listArtworksQuerySchema,
  updateArtworkSchema,
} from '../validators/artwork.validator'
import { askArtworkSchema } from '../validators/quotation.validator'

const router = Router()

router.get(
  '/',
  validate({ query: listArtworksQuerySchema }),
  artworkController.listArtworks
)

router.get(
  '/asks/logs',
  authenticate,
  requireRole('BACKOFFICE'),
  artworkController.listAskLogs
)

router.get('/:id', artworkController.getArtwork)

router.post(
  '/:id/ask',
  authenticate,
  validate({ body: askArtworkSchema }),
  artworkController.recordAsk
)

router.post(
  '/',
  authenticate,
  requireRole('BACKOFFICE'),
  validate({ body: createArtworkSchema }),
  artworkController.createArtwork
)

router.patch(
  '/:id',
  authenticate,
  requireRole('BACKOFFICE'),
  validate({ body: updateArtworkSchema }),
  artworkController.updateArtwork
)

router.delete(
  '/:id',
  authenticate,
  requireRole('BACKOFFICE'),
  artworkController.deleteArtwork
)

export default router
