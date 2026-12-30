import bcrypt from 'bcryptjs'
import type { KycStatus, Prisma, UserRole } from '@prisma/client'
import { QUOTATION_CREATOR_FORBIDDEN_MESSAGE } from '../middlewares/auth.middleware'
import { AppError } from '../utils/AppError'
import { prisma } from '../utils/prisma'
import {
  sanitizeBackofficeUser,
  sanitizeUser,
  serializeCollectorProfile,
} from '../utils/serializers'
import { logActivity, logActivityAsync } from './audit.service'

export async function getOwnCollectorProfile(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) {
    throw new AppError('Collector profile not found', 404, 'USER_NOT_FOUND')
  }
  return serializeCollectorProfile(user)
}

export async function updateOwnCollectorProfile(
  userId: string,
  input: {
    profilePhoto?: string
    fullName?: string
    phoneNumber?: string
    whatsappLink?: string
    contactLink?: string
    country?: string
    kycDocumentUrl?: string
    kycSelfieUrl?: string
  }
) {
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      kycStatus: true,
    },
  })

  if (!existing) {
    throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
  }

  if (
    existing.kycStatus === 'VERIFIED' &&
    input.fullName !== undefined &&
    input.fullName.trim() !== existing.fullName
  ) {
    throw new AppError(
      'Full Name is locked after KYC verification and cannot be altered',
      403,
      'FULL_NAME_LOCKED'
    )
  }

  const submittingKycDocs =
    input.kycDocumentUrl !== undefined || input.kycSelfieUrl !== undefined
  const kycUploadAllowed =
    existing.kycStatus === 'NOT_SUBMITTED' ||
    existing.kycStatus === 'REJECTED' ||
    existing.kycStatus === 'REQUIRES_REVISION'

  if (submittingKycDocs && !kycUploadAllowed) {
    throw new AppError(
      `KYC documents cannot be edited while KYC status is ${existing.kycStatus}`,
      403,
      'KYC_DOCUMENTS_LOCKED'
    )
  }

  const resolvedContactLink = input.whatsappLink ?? input.contactLink
  const data: Prisma.UserUpdateInput = {}

  if (input.profilePhoto !== undefined) data.profilePhoto = input.profilePhoto
  if (input.fullName !== undefined && existing.kycStatus !== 'VERIFIED') {
    data.fullName = input.fullName.trim()
  }
  if (input.phoneNumber !== undefined) data.phoneNumber = input.phoneNumber
  if (resolvedContactLink !== undefined) data.whatsappLink = resolvedContactLink
  if (input.country !== undefined) data.country = input.country
  if (submittingKycDocs && kycUploadAllowed) {
    if (input.kycDocumentUrl !== undefined) data.kycDocumentUrl = input.kycDocumentUrl
    if (input.kycSelfieUrl !== undefined) data.kycSelfieUrl = input.kycSelfieUrl
    data.kycStatus = 'UNDER_REVIEW'
    data.kycRevisionNote = null
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data,
  })

  logActivityAsync({
    actorId: updated.id,
    actorRole: updated.role,
    actorName: updated.fullName,
    action: submittingKycDocs ? 'KYC_RESUBMITTED_VIA_PROFILE' : 'COLLECTOR_PROFILE_UPDATED',
    entityType: 'USER',
    entityId: updated.id,
    summary: `Updated self-service profile (${updated.email})`,
  })

  return serializeCollectorProfile(updated)
}

export async function updateOwnProfileSettings(
  userId: string,
  input: {
    username?: string
    email?: string
    contactLink?: string
    whatsappLink?: string
  }
) {
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      username: true,
      fullName: true,
      role: true,
    },
  })

  if (!existing) {
    throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
  }

  if (input.username !== undefined) {
    const duplicateUsername = await prisma.user.findFirst({
      where: {
        username: input.username,
        NOT: { id: userId },
      },
      select: { id: true },
    })
    if (duplicateUsername) {
      throw new AppError(
        'That username is already taken by another collector',
        409,
        'USERNAME_IN_USE'
      )
    }
  }

  if (input.email !== undefined) {
    const duplicateEmail = await prisma.user.findFirst({
      where: {
        email: input.email,
        NOT: { id: userId },
      },
      select: { id: true },
    })
    if (duplicateEmail) {
      throw new AppError(
        'That email address is already registered to another account',
        409,
        'EMAIL_ALREADY_EXISTS'
      )
    }
  }

  const data: Prisma.UserUpdateInput = {}
  if (input.username !== undefined) {
    data.username = input.username
  }
  if (input.email !== undefined) {
    data.email = input.email
  }
  const nextContact =
    input.contactLink !== undefined ? input.contactLink : input.whatsappLink
  if (nextContact !== undefined) {
    data.whatsappLink = nextContact === '' ? null : nextContact
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data,
  })

  logActivityAsync({
    actorId: updated.id,
    actorRole: updated.role,
    actorName: updated.fullName,
    action: 'PROFILE_UPDATED',
    entityType: 'USER',
    entityId: updated.id,
    summary: `Updated profile settings (@${updated.username || updated.email.split('@')[0]}, ${updated.email})`,
  })

  return serializeCollectorProfile(updated)
}

export async function changeOwnPassword(
  userId: string,
  input: { currentPassword: string; newPassword: string }
) {
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      passwordHash: true,
    },
  })

  if (!existing) {
    throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
  }

  const validCurrent = await bcrypt.compare(
    input.currentPassword,
    existing.passwordHash
  )
  if (!validCurrent) {
    throw new AppError(
      'Current password verification failed',
      400,
      'INVALID_CURRENT_PASSWORD'
    )
  }

  const nextHash = await bcrypt.hash(input.newPassword, 10)
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash: nextHash },
  })

  logActivityAsync({
    actorId: existing.id,
    actorRole: existing.role,
    actorName: existing.fullName,
    action: 'PASSWORD_CHANGED_SELF',
    entityType: 'USER',
    entityId: existing.id,
    summary: `User ${existing.email} changed their own password`,
  })

  return {
    changed: true,
    updatedAt: new Date().toISOString(),
  }
}

export async function updateOwnProfile(
  userId: string,
  input: {
    fullName?: string
    profilePhoto?: string
    country?: string
    phoneNumber?: string
    whatsappLink?: string
    stellarPublicKey?: string
  }
) {
  if (input.stellarPublicKey) {
    const existingWallet = await prisma.user.findFirst({
      where: {
        stellarPublicKey: input.stellarPublicKey,
        NOT: { id: userId },
      },
      select: { id: true },
    })
    if (existingWallet) {
      throw new AppError(
        'Stellar public key is already bound to another account',
        409,
        'STELLAR_KEY_IN_USE'
      )
    }
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: input,
  })

  await logActivity({
    actorId: updated.id,
    actorRole: updated.role,
    actorName: updated.fullName,
    action: input.stellarPublicKey ? 'WALLET_BOUND' : 'PROFILE_UPDATED',
    entityType: 'USER',
    entityId: updated.id,
    summary: input.stellarPublicKey
      ? `Updated profile & bound Stellar wallet ${input.stellarPublicKey.slice(0, 6)}...`
      : `Updated Collector profile (${updated.email})`,
  })

  return sanitizeUser(updated)
}

export async function submitOwnKyc(
  userId: string,
  input: {
    fullName?: string
    profilePhoto?: string
    country?: string
    phoneNumber?: string
    whatsappLink?: string
    stellarPublicKey?: string
    kycDocumentUrl: string
    kycSelfieUrl?: string
  }
) {
  if (input.stellarPublicKey) {
    const existingWallet = await prisma.user.findFirst({
      where: {
        stellarPublicKey: input.stellarPublicKey,
        NOT: { id: userId },
      },
      select: { id: true },
    })
    if (existingWallet) {
      throw new AppError(
        'Stellar public key is already bound to another account',
        409,
        'STELLAR_KEY_IN_USE'
      )
    }
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      ...input,
      kycStatus: 'UNDER_REVIEW',
      kycRevisionNote: null,
    },
  })

  await logActivity({
    actorId: updated.id,
    actorRole: updated.role,
    actorName: updated.fullName,
    action: 'KYC_SUBMITTED',
    entityType: 'USER',
    entityId: updated.id,
    summary: `Submitted KYC verification documents for review (${updated.email})`,
  })

  return sanitizeUser(updated)
}

export async function listKycQueue(filters: {
  kycStatus?: KycStatus
  role?: UserRole
  search?: string
}) {
  const queryText = filters.search?.trim()
  const users = await prisma.user.findMany({
    where: {
      ...(filters.kycStatus ? { kycStatus: filters.kycStatus } : {}),
      ...(filters.role ? { role: filters.role } : {}),
      ...(queryText
        ? {
            OR: [
              { fullName: { contains: queryText, mode: 'insensitive' } },
              { email: { contains: queryText, mode: 'insensitive' } },
              { memberCode: { contains: queryText, mode: 'insensitive' } },
              { phoneNumber: { contains: queryText, mode: 'insensitive' } },
              { country: { contains: queryText, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    include: {
      _count: {
        select: {
          ownedArtworks: true,
          buyerQuotations: true,
          sellerQuotations: true,
        },
      },
    },
    orderBy: [{ createdAt: 'desc' }, { updatedAt: 'desc' }],
  })

  return users.map((user) => sanitizeBackofficeUser(user))
}

export async function reviewUserKyc(
  targetUserId: string,
  actorId: string,
  status: Extract<KycStatus, 'VERIFIED' | 'REJECTED' | 'REQUIRES_REVISION'>,
  kycRevisionNote?: string
) {
  const existing = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, email: true, fullName: true, kycStatus: true },
  })

  if (!existing) {
    throw new AppError('Applicant user not found', 404, 'USER_NOT_FOUND')
  }

  const updated = await prisma.user.update({
    where: { id: targetUserId },
    data: {
      kycStatus: status,
      kycRevisionNote: status === 'VERIFIED' ? null : kycRevisionNote ?? null,
    },
  })

  await logActivity({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'KYC_STATUS_CHANGED',
    entityType: 'USER',
    entityId: updated.id,
    summary: `KYC status changed ${existing.kycStatus} -> ${status} for ${updated.email}`,
    metadata: {
      previousStatus: existing.kycStatus,
      nextStatus: status,
      kycRevisionNote: kycRevisionNote ?? null,
    },
  })

  return sanitizeBackofficeUser(updated)
}

export async function searchBuyers(params: {
  q?: string
  artworkId?: string
  requesterId: string
  requesterRole: UserRole
  limit?: number
}) {
  if (params.requesterRole !== 'BACKOFFICE') {
    if (params.requesterRole !== 'COLLECTOR') {
      throw new AppError(QUOTATION_CREATOR_FORBIDDEN_MESSAGE, 403, 'FORBIDDEN')
    }
    const ownedCount = await prisma.artwork.count({
      where: {
        currentOwnerType: 'COLLECTOR',
        currentOwnerId: params.requesterId,
      },
    })
    if (ownedCount === 0) {
      throw new AppError(
        QUOTATION_CREATOR_FORBIDDEN_MESSAGE,
        403,
        'COLLECTOR_OWNER_REQUIRED'
      )
    }
  }

  let excludedOwnerId: string | null = null
  if (params.artworkId) {
    const artwork = await prisma.artwork.findUnique({
      where: { id: params.artworkId },
      select: { currentOwnerType: true, currentOwnerId: true },
    })
    if (artwork?.currentOwnerType === 'COLLECTOR' && artwork.currentOwnerId) {
      excludedOwnerId = artwork.currentOwnerId
    }
  }

  const excludedIds = Array.from(
    new Set(
      [
        excludedOwnerId,
        params.requesterRole === 'COLLECTOR' ? params.requesterId : null,
      ].filter((id): id is string => Boolean(id))
    )
  )

  const query = params.q?.trim() || ''
  const buyers = await prisma.user.findMany({
    where: {
      role: 'COLLECTOR',
      ...(excludedIds.length > 0 ? { id: { notIn: excludedIds } } : {}),
      ...(query
        ? {
            OR: [
              { fullName: { contains: query, mode: 'insensitive' } },
              { email: { contains: query, mode: 'insensitive' } },
              { username: { contains: query, mode: 'insensitive' } },
              { memberCode: { contains: query, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      fullName: true,
      username: true,
      email: true,
      memberCode: true,
      country: true,
      kycStatus: true,
    },
    orderBy: [{ kycStatus: 'desc' }, { fullName: 'asc' }],
    take: Math.min(Math.max(params.limit ?? 12, 1), 30),
  })

  return buyers.map((u) => ({
    id: u.id,
    fullName: u.fullName,
    username: u.username || u.email.split('@')[0],
    email: u.email,
    memberCode: u.memberCode || `TH-${u.id.slice(-4).toUpperCase()}`,
    country: u.country,
    kycStatus: u.kycStatus,
  }))
}
