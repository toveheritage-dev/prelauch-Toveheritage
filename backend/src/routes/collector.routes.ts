import { Router } from 'express'
import * as portfolioController from '../controllers/portfolio.controller'
import * as userController from '../controllers/user.controller'
import {
  authenticate,
  requireQuotationCreatorRole,
} from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import {
  changePasswordSchema,
  collectorProfileUpdateSchema,
  lookupCollectorQuerySchema,
} from '../validators/user.validator'

const router = Router()

router.use(authenticate)

router.get(
  '/lookup',
  requireQuotationCreatorRole,
  validate({ query: lookupCollectorQuerySchema }),
  userController.lookupCollector
)

router.get('/galleries', portfolioController.getGalleries)
router.get('/entitlement', portfolioController.getEntitlement)

router.get('/profile', userController.getCollectorProfile)
router.patch(
  '/profile',
  validate({ body: collectorProfileUpdateSchema }),
  userController.updateCollectorProfile
)
router.post(
  '/change-password',
  validate({ body: changePasswordSchema }),
  userController.changeOwnPassword
)

export default router
