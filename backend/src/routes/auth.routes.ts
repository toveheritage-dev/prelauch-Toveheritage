import { Router } from 'express'
import * as authController from '../controllers/auth.controller'
import * as userController from '../controllers/user.controller'
import { authenticate } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import { loginSchema, registerSchema } from '../validators/auth.validator'
import { changePasswordSchema } from '../validators/user.validator'

const router = Router()

router.post('/register', validate({ body: registerSchema }), authController.register)
router.post('/login', validate({ body: loginSchema }), authController.login)
router.get('/me', authenticate, authController.getMe)
router.post(
  '/password',
  authenticate,
  validate({ body: changePasswordSchema }),
  userController.changeOwnPassword
)

export default router
