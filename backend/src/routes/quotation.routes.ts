import { Router } from 'express'
import * as quotationController from '../controllers/quotation.controller'
import {
  authenticate,
  requireCollectorQuotationCreatorRole,
  requireQuotationCreatorRole,
  requireRole,
} from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import {
  backofficeCreateQuotationSchema,
  collectorCreateQuotationSchema,
  manageQuotationSchema,
  previewQuotationBreakdownSchema,
  respondQuotationSchema,
  unifiedCreateQuotationSchema,
} from '../validators/quotation.validator'

const router = Router()

router.use(authenticate)

router.get('/', quotationController.listQuotations)

router.get('/code/:code', quotationController.getQuotationByCode)

router.post(
  '/preview-breakdown',
  requireQuotationCreatorRole,
  validate({ body: previewQuotationBreakdownSchema }),
  quotationController.previewBreakdown
)

router.post(
  '/',
  requireQuotationCreatorRole,
  validate({ body: unifiedCreateQuotationSchema }),
  quotationController.createUnifiedQuotation
)

router.post(
  '/collector',
  requireCollectorQuotationCreatorRole,
  validate({ body: collectorCreateQuotationSchema }),
  quotationController.createCollectorQuotation
)

router.post(
  '/backoffice',
  requireRole('BACKOFFICE'),
  validate({ body: backofficeCreateQuotationSchema }),
  quotationController.createBackofficeQuotation
)

router.patch(
  '/:id/manage',
  requireRole('COLLECTOR', 'BACKOFFICE'),
  validate({ body: manageQuotationSchema }),
  quotationController.manageQuotation
)

router.delete(
  '/:id',
  requireRole('COLLECTOR', 'BACKOFFICE'),
  quotationController.deleteDraftQuotation
)

router.patch(
  '/:id/respond',
  requireRole('COLLECTOR'),
  validate({ body: respondQuotationSchema }),
  quotationController.respondQuotation
)

export default router
