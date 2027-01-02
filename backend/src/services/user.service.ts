import bcrypt from 'bcryptjs'
import { StrKey } from '@stellar/stellar-sdk'
import { Prisma, type KycStatus, type UserRole } from '@prisma/client'
import { QUOTATION_CREATOR_FORBIDDEN_MESSAGE } from '../middlewares/auth.middleware'
import { AppError } from '../utils/AppError'
import { prisma } from '../utils/prisma'
import {
  sanitizeBackofficeUser,
  sanitizeUser,
  serializeCollectorProfile,
} from '../utils/serializers'
import { logActivity, logActivityAsync } from './audit.service'
import { issueEmailOtp, verifyAndConsumeEmailOtp } from './otp.service'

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
        username: { equals: input.username, mode: 'insensitive' },
        NOT: { id: userId },
      },
      select: { id: true },
    })
    if (duplicateUsername) {
      throw new AppError(
        'This username is already taken.',
        409,
        'USERNAME_IN_USE'
      )
    }
  }

  if (
    input.email !== undefined &&
    input.email.toLowerCase() !== existing.email.toLowerCase()
  ) {
    throw new AppError(
      'Email changes require 6-digit OTP verification via the Change Email modal.',
      400,
      'EMAIL_CHANGE_REQUIRES_OTP'
    )
  }

  const data: Prisma.UserUpdateInput = {}
  if (input.username !== undefined) {
    data.username = input.username
    data.fullName = input.username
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
    actorName: updated.username || updated.fullName,
    action: 'PROFILE_UPDATED',
    entityType: 'USER',
    entityId: updated.id,
    summary: `Updated profile settings (@${updated.username || updated.email.split('@')[0]})`,
  })

  return serializeCollectorProfile(updated)
}

export async function requestAccountEmailChange(
  userId: string,
  rawNewEmail: string
) {
  const newEmail = rawNewEmail.trim().toLowerCase()
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, username: true },
  })
  if (!existing) {
    throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
  }

  if (newEmail === existing.email.toLowerCase()) {
    throw new AppError(
      'New email address must be different from your current email.',
      400,
      'EMAIL_UNCHANGED'
    )
  }

  const duplicateEmail = await prisma.user.findFirst({
    where: {
      email: { equals: newEmail, mode: 'insensitive' },
      NOT: { id: userId },
    },
    select: { id: true },
  })
  if (duplicateEmail) {
    throw new AppError(
      'This email address is already registered to another account.',
      409,
      'EMAIL_ALREADY_EXISTS'
    )
  }

  const { cooldownSeconds } = await issueEmailOtp({
    purpose: 'CHANGE_EMAIL',
    targetEmail: newEmail,
    userId,
    username: existing.username,
    enforceCooldown: true,
  })

  return {
    sent: true,
    newEmail,
    cooldownSeconds,
  }
}

export async function verifyAccountEmailChange(
  userId: string,
  rawNewEmail: string,
  code: string
) {
  const newEmail = rawNewEmail.trim().toLowerCase()
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, username: true, role: true },
  })
  if (!existing) {
    throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
  }

  const duplicateEmail = await prisma.user.findFirst({
    where: {
      email: { equals: newEmail, mode: 'insensitive' },
      NOT: { id: userId },
    },
    select: { id: true },
  })
  if (duplicateEmail) {
    throw new AppError(
      'This email address is already registered to another account.',
      409,
      'EMAIL_ALREADY_EXISTS'
    )
  }

  await verifyAndConsumeEmailOtp({
    purpose: 'CHANGE_EMAIL',
    targetEmail: newEmail,
    code,
    expectedUserId: userId,
  })

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      email: newEmail,
      emailVerified: true,
    },
  })

  logActivityAsync({
    actorId: updated.id,
    actorRole: updated.role,
    actorName: updated.username || updated.email,
    action: 'ACCOUNT_EMAIL_UPDATED',
    entityType: 'USER',
    entityId: updated.id,
    summary: `Verified & updated account email (${existing.email} -> ${updated.email})`,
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

async function resolvePermanentWalletBinding(
  userId: string,
  rawKey: string | null | undefined
): Promise<
  | { action: 'NONE' }
  | { action: 'IDEMPOTENT'; publicKey: string }
  | { action: 'BIND'; publicKey: string }
> {
  if (rawKey === undefined) {
    return { action: 'NONE' }
  }

  if (rawKey === null || rawKey.trim() === '') {
    throw new AppError(
      'A bound Stellar wallet is permanent and cannot be disconnected.',
      403,
      'WALLET_IMMUTABLE'
    )
  }

  const normalizedKey = rawKey.trim().toUpperCase()
  if (!StrKey.isValidEd25519PublicKey(normalizedKey)) {
    throw new AppError(
      'Invalid Stellar public key format (expected G... 56 chars)',
      400,
      'INVALID_STELLAR_KEY'
    )
  }

  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, stellarPublicKey: true },
  })
  if (!currentUser) {
    throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
  }

  if (currentUser.stellarPublicKey) {
    if (currentUser.stellarPublicKey === normalizedKey) {
      return { action: 'IDEMPOTENT', publicKey: normalizedKey }
    }
    throw new AppError(
      'Your account already has a permanently bound Stellar wallet and it cannot be changed.',
      409,
      'WALLET_ALREADY_BOUND'
    )
  }

  const existingOther = await prisma.user.findFirst({
    where: {
      stellarPublicKey: normalizedKey,
      NOT: { id: userId },
    },
    select: { id: true },
  })
  if (existingOther) {
    throw new AppError(
      'This Stellar wallet is already permanently bound to another account.',
      409,
      'STELLAR_KEY_IN_USE'
    )
  }

  return { action: 'BIND', publicKey: normalizedKey }
}

function rethrowUniqueWalletConstraint(err: unknown): never {
  if (
    err instanceof Prisma.PrismaClientKnownRequestError &&
    err.code === 'P2002'
  ) {
    throw new AppError(
      'This Stellar wallet is already permanently bound to another account.',
      409,
      'STELLAR_KEY_IN_USE'
    )
  }
  throw err
}

export async function updateOwnProfile(
  userId: string,
  input: {
    fullName?: string
    profilePhoto?: string
    country?: string
    phoneNumber?: string
    whatsappLink?: string
    stellarPublicKey?: string | null
  }
) {
  const walletDecision = await resolvePermanentWalletBinding(
    userId,
    input.stellarPublicKey
  )

  const { stellarPublicKey: _ignoredWallet, ...otherFields } = input
  const data: Prisma.UserUpdateInput = { ...otherFields }
  if (walletDecision.action === 'BIND') {
    data.stellarPublicKey = walletDecision.publicKey
  }

  if (Object.keys(data).length === 0 && walletDecision.action === 'IDEMPOTENT') {
    const existing = await prisma.user.findUnique({ where: { id: userId } })
    if (!existing) {
      throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
    }
    return sanitizeUser(existing)
  }

  let updated
  try {
    updated = await prisma.user.update({
      where: { id: userId },
      data,
    })
  } catch (err) {
    rethrowUniqueWalletConstraint(err)
  }

  await logActivity({
    actorId: updated.id,
    actorRole: updated.role,
    actorName: updated.fullName,
    action: walletDecision.action === 'BIND' ? 'WALLET_PERMANENTLY_BOUND' : 'PROFILE_UPDATED',
    entityType: 'USER',
    entityId: updated.id,
    summary:
      walletDecision.action === 'BIND'
        ? `Permanently bound Stellar wallet ${walletDecision.publicKey.slice(0, 6)}...`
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
    stellarPublicKey?: string | null
    kycDocumentUrl: string
    kycSelfieUrl?: string
  }
) {
  const walletDecision = await resolvePermanentWalletBinding(
    userId,
    input.stellarPublicKey
  )

  const { stellarPublicKey: _ignoredWallet, ...otherFields } = input
  const data: Prisma.UserUpdateInput = {
    ...otherFields,
    kycStatus: 'UNDER_REVIEW',
    kycRevisionNote: null,
  }
  if (walletDecision.action === 'BIND') {
    data.stellarPublicKey = walletDecision.publicKey
  }

  let updated
  try {
    updated = await prisma.user.update({
      where: { id: userId },
      data,
    })
  } catch (err) {
    rethrowUniqueWalletConstraint(err)
  }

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

export type BuyerMatchedBy = 'username' | 'email' | 'address'

export interface ExactBuyerLookupResult {
  id: string
  username: string | null
  email: string
  stellarAddress: string | null
  matchedBy: BuyerMatchedBy
}

const STELLAR_KEY_REGEX = /^G[A-Z2-7]{55}$/

async function assertQuotationBuyerLookupAccess(
  requesterId: string,
  requesterRole: UserRole
) {
  if (requesterRole === 'BACKOFFICE') return
  if (requesterRole !== 'COLLECTOR') {
    throw new AppError(QUOTATION_CREATOR_FORBIDDEN_MESSAGE, 403, 'FORBIDDEN')
  }
  const ownedCount = await prisma.artwork.count({
    where: {
      currentOwnerType: 'COLLECTOR',
      currentOwnerId: requesterId,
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

export async function lookupBuyerExact(params: {
  q: string
  artworkId?: string
  requesterId: string
  requesterRole: UserRole
}): Promise<ExactBuyerLookupResult | null> {
  await assertQuotationBuyerLookupAccess(params.requesterId, params.requesterRole)

  const rawQuery = params.q.trim()
  if (!rawQuery) return null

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

  let matchedBy: BuyerMatchedBy
  let identifierFilter: Prisma.UserWhereInput

  if (STELLAR_KEY_REGEX.test(rawQuery)) {
    matchedBy = 'address'
    identifierFilter = { stellarPublicKey: rawQuery }
  } else if (rawQuery.includes('@')) {
    matchedBy = 'email'
    identifierFilter = { email: { equals: rawQuery.toLowerCase(), mode: 'insensitive' } }
  } else {
    matchedBy = 'username'
    identifierFilter = { username: { equals: rawQuery, mode: 'insensitive' } }
  }

  const buyer = await prisma.user.findFirst({
    where: {
      role: 'COLLECTOR',
      ...(excludedIds.length > 0 ? { id: { notIn: excludedIds } } : {}),
      ...identifierFilter,
    },
    select: {
      id: true,
      username: true,
      email: true,
      stellarPublicKey: true,
    },
  })

  if (!buyer) return null

  return {
    id: buyer.id,
    username: buyer.username ?? null,
    email: buyer.email,
    stellarAddress: buyer.stellarPublicKey ?? null,
    matchedBy,
  }
}

export async function searchBuyers(params: {
  q?: string
  artworkId?: string
  requesterId: string
  requesterRole: UserRole
  limit?: number
}): Promise<ExactBuyerLookupResult[]> {
  await assertQuotationBuyerLookupAccess(params.requesterId, params.requesterRole)

  const query = params.q?.trim() || ''
  if (!query) {
    return []
  }

  const exact = await lookupBuyerExact({
    q: query,
    artworkId: params.artworkId,
    requesterId: params.requesterId,
    requesterRole: params.requesterRole,
  })
  return exact ? [exact] : []
}
