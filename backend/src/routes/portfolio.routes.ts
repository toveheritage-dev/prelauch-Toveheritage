import { Router } from 'express'
import * as portfolioController from '../controllers/portfolio.controller'
import { authenticate, requireRole } from '../middlewares/auth.middleware'
import { validate } from '../middlewares/validate.middleware'
import { toggleAskSchema } from '../validators/quotation.validator'

const router = Router()

router.use(authenticate)

router.get('/', portfolioController.getPortfolio)

router.patch(
  '/:artworkId/ask',
  requireRole('COLLECTOR'),
  validate({ body: toggleAskSchema }),
  portfolioController.toggleArtworkAsk
)

export default router
