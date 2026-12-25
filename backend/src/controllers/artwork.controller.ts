import type { Request, Response } from 'express'
import type { ArtworkStatus, AskStatus } from '@prisma/client'
import { asyncHandler } from '../utils/asyncHandler'
import * as artworkService from '../services/artwork.service'

export const listArtworks = asyncHandler(async (req: Request, res: Response) => {
  const artworks = await artworkService.listArtworks({
    search: req.query.search as string | undefined,
    artistId: req.query.artistId as string | undefined,
    artistSlug: req.query.artistSlug as string | undefined,
    status: req.query.status as ArtworkStatus | undefined,
    askStatus: req.query.askStatus as AskStatus | undefined,
  })
  res.status(200).json({ success: true, data: artworks })
})

export const listAdminArtworks = asyncHandler(async (_req: Request, res: Response) => {
  const artworks = await artworkService.listAdminArtworks()
  res.status(200).json({ success: true, data: artworks })
})

export const getArtwork = asyncHandler(async (req: Request, res: Response) => {
  const artwork = await artworkService.getArtworkById(req.params.id)
  res.status(200).json({ success: true, data: artwork })
})

export const recordAsk = asyncHandler(async (req: Request, res: Response) => {
  const result = await artworkService.recordAndResolveAsk(
    req.params.id,
    req.user!.sub,
    req.body
  )
  res.status(201).json({ success: true, data: result })
})

export const listAskLogs = asyncHandler(async (_req: Request, res: Response) => {
  const logs = await artworkService.listAskLogs()
  res.status(200).json({ success: true, data: logs })
})

export const createArtwork = asyncHandler(async (req: Request, res: Response) => {
  const artwork = await artworkService.createArtwork(req.user!.sub, req.body)
  res.status(201).json({ success: true, data: artwork })
})

export const updateArtwork = asyncHandler(async (req: Request, res: Response) => {
  const artwork = await artworkService.updateArtwork(req.user!.sub, req.params.id, req.body)
  res.status(200).json({ success: true, data: artwork })
})

export const deleteArtwork = asyncHandler(async (req: Request, res: Response) => {
  const result = await artworkService.deleteArtwork(req.user!.sub, req.params.id)
  res.status(200).json({ success: true, data: result })
})
