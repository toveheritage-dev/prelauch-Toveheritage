import { Router } from 'express'
import * as auditController from '../controllers/audit.controller'
import { authenticate, requireRole } from '../middlewares/auth.middleware'

const router = Router()

router.get(
  '/',
  authenticate,
  requireRole('BACKOFFICE'),
  auditController.listLogs
)

export default router
