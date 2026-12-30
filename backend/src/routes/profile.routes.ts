import { Router } from 'express'
import * as userController from '../controllers/user.controller'
import { authenticate } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import { profileUpdateSchema } from '../validators/user.validator'

const router = Router()

router.use(authenticate)

router.get('/', userController.getProfile)
router.patch('/', validate({ body: profileUpdateSchema }), userController.updateProfileSettings)

export default router
