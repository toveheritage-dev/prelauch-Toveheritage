import type { Request, Response } from 'express'
import { asyncHandler } from '../utils/asyncHandler'
import * as authService from '../services/auth.service'

export const checkUsername = asyncHandler(async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store')
  const result = await authService.checkUsernameAvailability(
    String(req.query.username || ''),
    req.user?.sub
  )
  res.status(200).json({ success: true, data: result })
})

export const register = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.registerUser(req.body)
  res.status(201).json({ success: true, data: result })
})

export const verifyEmail = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.verifyRegistrationEmail(req.body)
  res.status(200).json({ success: true, data: result })
})

export const resendVerificationCode = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await authService.resendRegistrationCode(req.body)
    res.status(200).json({ success: true, data: result })
  }
)

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.loginUser(req.body)
  res.status(200).json({ success: true, data: result })
})

export const freighterChallenge = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.createFreighterChallenge(req.body.publicKey)
  res.status(200).json({ success: true, data: result })
})

export const freighterVerify = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.verifyFreighterChallenge(req.body)
  res.status(200).json({ success: true, data: result })
})

export const getMe = asyncHandler(async (req: Request, res: Response) => {
  const profile = await authService.getCurrentUserProfile(req.user!.sub)
  res.status(200).json({ success: true, data: profile })
})
