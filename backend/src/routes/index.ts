import { Router } from 'express'
import authRoutes from './auth.routes'
import userRoutes from './user.routes'
import artistRoutes from './artist.routes'
import artworkRoutes from './artwork.routes'
import quotationRoutes from './quotation.routes'
import portfolioRoutes from './portfolio.routes'
import collectorRoutes from './collector.routes'
import profileRoutes from './profile.routes'
import accountRoutes from './account.routes'
import backofficeRoutes from './backoffice.routes'
import transactionRoutes from './transaction.routes'
import auditRoutes from './audit.routes'
import uploadRoutes from './upload.routes'
import * as userController from '../controllers/user.controller'
import {
  authenticate,
  requireQuotationCreatorRole,
} from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import { lookupCollectorQuerySchema } from '../validators/user.validator'
import { env } from '../config/env'
import { prisma } from '../utils/prisma'
import {
  authRateLimiter,
  quotationRateLimiter,
  transactionRateLimiter,
} from '../middlewares/rateLimit.middleware'

const router = Router()

router.get('/health', async (_req, res) => {
  const isTestEnv = process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test'
  let dbConnected = false

  if (!isTestEnv) {
    try {
      await Promise.race([
        prisma.$queryRaw`SELECT 1`,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('DB health timeout')), 22_000)
        ),
      ])
      dbConnected = true
    } catch {
      dbConnected = false
    }
  }

  const healthy = dbConnected || isTestEnv
  const statusCode = healthy ? 200 : 503

  res.status(statusCode).json({
    success: healthy,
    status: dbConnected || isTestEnv ? 'ok' : 'degraded',
    service: 'tove-heritage-backend',
    environment: env.NODE_ENV,
    database: dbConnected ? 'connected' : 'disconnected',
    stellarNetwork: env.STELLAR_NETWORK,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  })
})

router.use('/auth', authRateLimiter, authRoutes)
router.use('/users', userRoutes)
router.use('/artists', artistRoutes)
router.use('/artworks', artworkRoutes)
router.use('/quotations', quotationRateLimiter, quotationRoutes)
router.use('/portfolio', portfolioRoutes)
router.use('/dashboard', portfolioRoutes)
router.use('/profile', profileRoutes)
router.use('/account', accountRoutes)
router.use('/collector', collectorRoutes)
router.get(
  '/collectors/lookup',
  authenticate,
  requireQuotationCreatorRole,
  validate({ query: lookupCollectorQuerySchema }),
  userController.lookupCollector
)
router.use('/backoffice', backofficeRoutes)
router.use('/transactions', transactionRateLimiter, transactionRoutes)
router.use('/audit-logs', auditRoutes)
router.use('/uploads', uploadRoutes)

export default router
