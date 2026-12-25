import { Router } from 'express'
import * as artistController from '../controllers/artist.controller'
import { authenticate, requireRole } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import { createArtistSchema, updateArtistSchema } from '../validators/artist.validator'

const router = Router()

router.get('/', artistController.listArtists)
router.get('/:idOrSlug', artistController.getArtist)

router.post(
  '/',
  authenticate,
  requireRole('BACKOFFICE'),
  validate({ body: createArtistSchema }),
  artistController.createArtist
)

router.patch(
  '/:id',
  authenticate,
  requireRole('BACKOFFICE'),
  validate({ body: updateArtistSchema }),
  artistController.updateArtist
)

router.delete(
  '/:id',
  authenticate,
  requireRole('BACKOFFICE'),
  artistController.deleteArtist
)

export default router
