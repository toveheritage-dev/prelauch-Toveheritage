import { Router } from 'express'
import * as portfolioController from '../controllers/portfolio.controller'
import * as userController from '../controllers/user.controller'
import { authenticate } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import {
  changePasswordSchema,
  collectorProfileUpdateSchema,
} from '../validators/user.validator'

const router = Router()

router.use(authenticate)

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
