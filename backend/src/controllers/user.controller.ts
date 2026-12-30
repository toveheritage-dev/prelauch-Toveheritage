import type { Request, Response } from 'express'
import type { KycStatus, UserRole } from '@prisma/client'
import { asyncHandler } from '../utils/asyncHandler'
import * as userService from '../services/user.service'

export const getCollectorProfile = asyncHandler(async (req: Request, res: Response) => {
  const profile = await userService.getOwnCollectorProfile(req.user!.sub)
  res.status(200).json({ success: true, data: profile })
})

export const getProfile = getCollectorProfile

export const updateCollectorProfile = asyncHandler(async (req: Request, res: Response) => {
  const profile = await userService.updateOwnCollectorProfile(req.user!.sub, req.body)
  res.status(200).json({ success: true, data: profile })
})

export const updateProfileSettings = asyncHandler(async (req: Request, res: Response) => {
  const profile = await userService.updateOwnProfileSettings(req.user!.sub, req.body)
  res.status(200).json({ success: true, data: profile })
})

export const changeOwnPassword = asyncHandler(async (req: Request, res: Response) => {
  const result = await userService.changeOwnPassword(req.user!.sub, {
    currentPassword: req.body.currentPassword,
    newPassword: req.body.newPassword,
  })
  res.status(200).json({ success: true, data: result })
})

export const updateProfile = asyncHandler(async (req: Request, res: Response) => {
  const user = await userService.updateOwnProfile(req.user!.sub, req.body)
  res.status(200).json({ success: true, data: user })
})

export const submitKyc = asyncHandler(async (req: Request, res: Response) => {
  const user = await userService.submitOwnKyc(req.user!.sub, req.body)
  res.status(200).json({ success: true, data: user })
})

export const getKycQueue = asyncHandler(async (req: Request, res: Response) => {
  const users = await userService.listKycQueue({
    kycStatus: req.query.kycStatus as KycStatus | undefined,
    role: req.query.role as UserRole | undefined,
    search: req.query.search as string | undefined,
  })
  res.status(200).json({ success: true, data: users })
})

export const reviewKyc = asyncHandler(async (req: Request, res: Response) => {
  const user = await userService.reviewUserKyc(
    req.params.id,
    req.user!.sub,
    req.body.status,
    req.body.kycRevisionNote
  )
  res.status(200).json({ success: true, data: user })
})

export const searchBuyers = asyncHandler(async (req: Request, res: Response) => {
  const buyers = await userService.searchBuyers({
    q: req.query.q as string | undefined,
    artworkId: req.query.artworkId as string | undefined,
    requesterId: req.user!.sub,
    requesterRole: req.user!.role,
    limit: req.query.limit ? Number(req.query.limit) : undefined,
  })
  res.status(200).json({ success: true, data: buyers })
})
