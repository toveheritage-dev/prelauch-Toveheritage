import { Router } from 'express'
import * as userController from '../controllers/user.controller'
import { authenticate } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import {
  requestEmailChangeSchema,
  verifyEmailChangeSchema,
} from '../validators/auth.validator'

const router = Router()

router.use(authenticate)

router.post(
  '/email/request-change',
  validate({ body: requestEmailChangeSchema }),
  userController.requestEmailChange
)

router.post(
  '/email/verify-change',
  validate({ body: verifyEmailChangeSchema }),
  userController.verifyEmailChange
)

export default router
