import { Router } from 'express'
import * as userController from '../controllers/user.controller'
import {
  authenticate,
  requireQuotationCreatorRole,
  requireRole,
} from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import {
  kycApprovalSchema,
  kycQueueQuerySchema,
  searchBuyersQuerySchema,
  submitKycSchema,
  updateProfileSchema,
} from '../validators/user.validator'

const router = Router()

router.get(
  '/search-buyers',
  authenticate,
  requireQuotationCreatorRole,
  validate({ query: searchBuyersQuerySchema }),
  userController.searchBuyers
)

router.patch(
  '/me/profile',
  authenticate,
  validate({ body: updateProfileSchema }),
  userController.updateProfile
)

router.post(
  '/me/kyc',
  authenticate,
  validate({ body: submitKycSchema }),
  userController.submitKyc
)

router.get(
  '/',
  authenticate,
  requireRole('BACKOFFICE'),
  validate({ query: kycQueueQuerySchema }),
  userController.getKycQueue
)

router.get(
  '/kyc-queue',
  authenticate,
  requireRole('BACKOFFICE'),
  validate({ query: kycQueueQuerySchema }),
  userController.getKycQueue
)

router.patch(
  '/:id/kyc',
  authenticate,
  requireRole('BACKOFFICE'),
  validate({ body: kycApprovalSchema }),
  userController.reviewKyc
)

export default router
