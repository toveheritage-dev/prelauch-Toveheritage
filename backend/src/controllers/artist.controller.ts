import type { Request, Response } from 'express'
import { asyncHandler } from '../utils/asyncHandler'
import * as artistService from '../services/artist.service'

export const listArtists = asyncHandler(async (req: Request, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined
  const artists = await artistService.listArtists(search)
  res.status(200).json({ success: true, data: artists })
})

export const getArtist = asyncHandler(async (req: Request, res: Response) => {
  const artist = await artistService.getArtistByIdOrSlug(req.params.idOrSlug)
  res.status(200).json({ success: true, data: artist })
})

export const createArtist = asyncHandler(async (req: Request, res: Response) => {
  const artist = await artistService.createArtist(req.user!.sub, req.body)
  res.status(201).json({ success: true, data: artist })
})

export const updateArtist = asyncHandler(async (req: Request, res: Response) => {
  const artist = await artistService.updateArtist(req.user!.sub, req.params.id, req.body)
  res.status(200).json({ success: true, data: artist })
})

export const deleteArtist = asyncHandler(async (req: Request, res: Response) => {
  const result = await artistService.deleteArtist(req.user!.sub, req.params.id)
  res.status(200).json({ success: true, data: result })
})
