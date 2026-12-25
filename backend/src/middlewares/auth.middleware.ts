import type { NextFunction, Request, Response } from 'express'
import type { UserRole } from '@prisma/client'
import { AppError } from '../utils/AppError'
import { verifyAccessToken } from '../utils/jwt'
import { prisma } from '../utils/prisma'

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new AppError('Authentication token is required', 401, 'UNAUTHORIZED'))
    return
  }

  const token = authHeader.slice(7).trim()
  try {
    req.user = verifyAccessToken(token)
    next()
  } catch {
    next(new AppError('Invalid or expired access token', 401, 'INVALID_TOKEN'))
  }
}

export function optionalAuthenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next()
    return
  }

  const token = authHeader.slice(7).trim()
  try {
    req.user = verifyAccessToken(token)
  } catch {
    // Public routes proceed unauthenticated if optional token is malformed/expired
  }
  next()
}

export const QUOTATION_CREATOR_FORBIDDEN_MESSAGE =
  'Only verified Collectors who own the artwork or Backoffice admins can create quotations'

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'))
      return
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError(
          `Access denied. Required role: ${allowedRoles.join(' or ')}`,
          403,
          'FORBIDDEN'
        )
      )
      return
    }

    next()
  }
}

export function requireQuotationCreatorRole(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    next(new AppError('Authentication required', 401, 'UNAUTHORIZED'))
    return
  }

  if (req.user.role !== 'COLLECTOR' && req.user.role !== 'BACKOFFICE') {
    next(new AppError(QUOTATION_CREATOR_FORBIDDEN_MESSAGE, 403, 'FORBIDDEN'))
    return
  }

  next()
}

export function requireCollectorQuotationCreatorRole(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    next(new AppError('Authentication required', 401, 'UNAUTHORIZED'))
    return
  }

  if (req.user.role !== 'COLLECTOR') {
    next(new AppError(QUOTATION_CREATOR_FORBIDDEN_MESSAGE, 403, 'FORBIDDEN'))
    return
  }

  next()
}

export async function requireVerifiedKyc(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user) {
    next(new AppError('Authentication required', 401, 'UNAUTHORIZED'))
    return
  }

  const user = await prisma.user.findUnique({
    where: { id: req.user.sub },
    select: { kycStatus: true },
  })

  if (!user) {
    next(new AppError('User account not found', 404, 'USER_NOT_FOUND'))
    return
  }

  if (user.kycStatus !== 'VERIFIED') {
    next(
      new AppError(
        `KYC verification must be VERIFIED to perform this action (current: ${user.kycStatus})`,
        403,
        'KYC_NOT_VERIFIED'
      )
    )
    return
  }

  next()
}
