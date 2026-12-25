import type { Request, Response } from 'express'
import { asyncHandler } from '../utils/asyncHandler'
import * as portfolioService from '../services/portfolio.service'

export const getPortfolio = asyncHandler(async (req: Request, res: Response) => {
  const data = await portfolioService.getCollectorPortfolio(req.user!.sub)
  res.status(200).json({ success: true, data })
})

export const getGalleries = asyncHandler(async (req: Request, res: Response) => {
  const data = await portfolioService.getCollectorGalleries(req.user!.sub)
  res.status(200).json({ success: true, data })
})

export const getEntitlement = asyncHandler(async (req: Request, res: Response) => {
  const data = await portfolioService.getCollectorEntitlement(req.user!.sub)
  res.status(200).json({ success: true, data })
})

export const toggleArtworkAsk = asyncHandler(async (req: Request, res: Response) => {
  const artwork = await portfolioService.toggleArtworkAsk(
    req.user!.sub,
    req.params.artworkId,
    req.body.askStatus
  )
  res.status(200).json({ success: true, data: artwork })
})
