import { Router } from 'express'
import * as transactionController from '../controllers/transaction.controller'
import { authenticate, requireRole } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import {
  confirmEscrowSchema,
  initiateTransactionSchema,
  verifyPaymentSchema,
} from '../validators/transaction.validator'

const router = Router()

router.get('/stellar-config', transactionController.getStellarConfig)

router.use(authenticate)

router.get('/', transactionController.listTransactions)

router.post(
  '/initiate',
  requireRole('COLLECTOR'),
  validate({ body: initiateTransactionSchema }),
  transactionController.initiateTransaction
)

router.post(
  '/verify-payment',
  validate({ body: verifyPaymentSchema }),
  transactionController.verifyPayment
)

router.patch(
  '/:id/confirm-escrow',
  requireRole('BACKOFFICE'),
  validate({ body: confirmEscrowSchema }),
  transactionController.confirmEscrow
)

router.patch(
  '/:id/sync-ownership',
  requireRole('BACKOFFICE'),
  transactionController.syncOwnership
)

router.patch(
  '/:id/distribute',
  requireRole('BACKOFFICE'),
  transactionController.distributeFunds
)

router.patch(
  '/:id/release-settlement',
  requireRole('BACKOFFICE'),
  transactionController.distributeFunds
)

router.patch(
  '/:id/retry-settlement',
  requireRole('BACKOFFICE'),
  transactionController.retrySettlement
)

router.patch(
  '/:id/retry-certificate',
  requireRole('BACKOFFICE'),
  transactionController.retryCertificate
)

export default router
