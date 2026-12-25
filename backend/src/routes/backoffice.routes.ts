import { Router } from 'express'
import * as artworkController from '../controllers/artwork.controller'
import * as backofficeController from '../controllers/backoffice.controller'
import { authenticate, requireRole } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import {
  archiveLegacyOrderSchema,
  backofficeArtworkProvenanceQuerySchema,
  buildSettlementXdrSchema,
  confirmBackofficeSettlementSchema,
  updateArtworkPositionSchema,
} from '../validators/backoffice.validator'
import { kycQueueQuerySchema } from '../validators/user.validator'

const router = Router()

router.use(authenticate, requireRole('BACKOFFICE'))

router.get('/overview', backofficeController.getOverview)
router.get(
  '/users',
  validate({ query: kycQueueQuerySchema }),
  backofficeController.listUsers
)
router.get(
  '/collectors',
  validate({ query: kycQueueQuerySchema }),
  backofficeController.listCollectors
)
router.get('/artworks', artworkController.listAdminArtworks)
router.get(
  '/artworks/provenance',
  validate({ query: backofficeArtworkProvenanceQuerySchema }),
  backofficeController.getArtworksProvenance
)
router.patch(
  '/artworks/:artworkId/position',
  validate({ body: updateArtworkPositionSchema }),
  backofficeController.updateArtworkPosition
)
router.get('/stellar-health', backofficeController.getStellarHealth)
router.get('/wallet/overview', backofficeController.getWalletOverview)
router.post(
  '/orders/:orderId/build-settlement-xdr',
  validate({ body: buildSettlementXdrSchema }),
  backofficeController.buildOrderSettlementXdr
)
router.post(
  '/orders/:orderId/confirm-settlement',
  validate({ body: confirmBackofficeSettlementSchema }),
  backofficeController.confirmOrderSettlement
)
router.patch(
  '/orders/:orderId/archive',
  validate({ body: archiveLegacyOrderSchema }),
  backofficeController.archiveLegacyOrder
)

export default router
