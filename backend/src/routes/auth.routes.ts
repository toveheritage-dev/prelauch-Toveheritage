import { Router } from 'express'
import * as authController from '../controllers/auth.controller'
import * as userController from '../controllers/user.controller'
import { authenticate, optionalAuthenticate } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import {
  checkUsernameQuerySchema,
  freighterChallengeSchema,
  freighterVerifySchema,
  loginSchema,
  registerSchema,
  resendVerificationCodeSchema,
  verifyEmailOtpSchema,
} from '../validators/auth.validator'
import { changePasswordSchema } from '../validators/user.validator'

const router = Router()

router.get(
  '/check-username',
  optionalAuthenticate,
  validate({ query: checkUsernameQuerySchema }),
  authController.checkUsername
)
router.post('/register', validate({ body: registerSchema }), authController.register)
router.post(
  '/verify-email',
  validate({ body: verifyEmailOtpSchema }),
  authController.verifyEmail
)
router.post(
  '/resend-verification-code',
  validate({ body: resendVerificationCodeSchema }),
  authController.resendVerificationCode
)
router.post('/login', validate({ body: loginSchema }), authController.login)
router.post(
  '/freighter/challenge',
  validate({ body: freighterChallengeSchema }),
  authController.freighterChallenge
)
router.post(
  '/freighter/verify',
  validate({ body: freighterVerifySchema }),
  authController.freighterVerify
)
router.get('/me', authenticate, authController.getMe)
router.post(
  '/password',
  authenticate,
  validate({ body: changePasswordSchema }),
  userController.changeOwnPassword
)

export default router
