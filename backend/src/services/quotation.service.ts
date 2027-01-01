import { randomBytes } from 'node:crypto'
import type {
  Prisma,
  QuotationStatus,
  SettlementMode,
  ShippingFeeRecipient,
  UserRole,
} from '@prisma/client'
import { QUOTATION_CREATOR_FORBIDDEN_MESSAGE } from '../middlewares/auth.middleware'
import { AppError } from '../utils/AppError'
import { prisma } from '../utils/prisma'
import { logActivityAsync } from './audit.service'
import { calculateRoyaltyDistribution } from './royalty.service'
import { calculateContractBreakdown } from './soroban.service'
import { getPublicThWalletKey } from './stellar.service'

const QUOTATION_INCLUDE = {
  artwork: {
    select: {
      id: true,
      artistId: true,
      title: true,
      medium: true,
      year: true,
      dimension: true,
      imageUrl: true,
      currentOwnerType: true,
      currentOwnerId: true,
      askStatus: true,
      isLockedForTransaction: true,
      status: true,
      artist: {
        select: {
          id: true,
          name: true,
          slug: true,
          stellarPublicKey: true,
        },
      },
      ownershipHistory: {
        orderBy: { collectorPosition: 'asc' },
        select: {
          ownerId: true,
          collectorPosition: true,
          transactionId: true,
          baseRoyaltyPercent: true,
          owner: { select: { id: true, fullName: true, stellarPublicKey: true } },
        },
      },
      certificate: true,
    },
  },
  buyer: {
    select: {
      id: true,
      fullName: true,
      username: true,
      memberCode: true,
      email: true,
      stellarPublicKey: true,
    },
  },
  seller: {
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      stellarPublicKey: true,
    },
  },
  sellerArtist: {
    select: {
      id: true,
      name: true,
      slug: true,
      stellarPublicKey: true,
    },
  },
  transaction: true,
} as const

function generateQuotationCode(): string {
  return `TH-QT-${randomBytes(3).toString('hex').toUpperCase()}`
}

function resolveDefaultExpirationDate(rawDate?: Date): Date {
  if (rawDate) return rawDate
  const dt = new Date()
  dt.setDate(dt.getDate() + 14)
  dt.setHours(23, 59, 59, 999)
  return dt
}

function resolveExpirationFromTime(
  expiresTime: string,
  tzOffsetMinutes?: number
): Date {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(expiresTime.trim())
  if (!match) {
    throw new AppError(
      'Expiration time must be in valid 24h HH:mm format',
      400,
      'INVALID_EXPIRATION_DATE'
    )
  }
  const hours = Number(match[1])
  const minutes = Number(match[2])
  const now = new Date()

  if (typeof tzOffsetMinutes === 'number' && Number.isFinite(tzOffsetMinutes)) {
    const localNow = new Date(now.getTime() - tzOffsetMinutes * 60_000)
    let targetUtcMs =
      Date.UTC(
        localNow.getUTCFullYear(),
        localNow.getUTCMonth(),
        localNow.getUTCDate(),
        hours,
        minutes,
        0,
        0
      ) +
      tzOffsetMinutes * 60_000

    if (targetUtcMs <= now.getTime()) {
      targetUtcMs += 24 * 60 * 60 * 1000
    }
    return new Date(targetUtcMs)
  }

  const candidate = new Date(now)
  candidate.setHours(hours, minutes, 0, 0)
  if (candidate.getTime() <= now.getTime()) {
    candidate.setDate(candidate.getDate() + 1)
  }
  return candidate
}

function resolveEffectiveExpirationDate(input: {
  expirationDate?: Date
  expiresAt?: Date
  expiresTime?: string
  tzOffsetMinutes?: number
}): Date {
  const explicitDate = input.expiresAt ?? input.expirationDate
  if (explicitDate) return explicitDate
  if (input.expiresTime) {
    return resolveExpirationFromTime(input.expiresTime, input.tzOffsetMinutes)
  }
  return resolveDefaultExpirationDate()
}

async function resolveBuyerAccount(input: {
  buyerId?: string
  buyerUsername?: string
  buyerEmail?: string
  buyerWalletAddress?: string
}) {
  const cleanId = input.buyerId?.trim()
  const cleanWallet = input.buyerWalletAddress?.trim()
  const cleanEmail = input.buyerEmail?.trim().toLowerCase()
  const cleanUsername = input.buyerUsername?.trim()

  let whereClause: Prisma.UserWhereInput | null = null
  if (cleanId) {
    whereClause = { id: cleanId }
  } else if (cleanWallet) {
    whereClause = { stellarPublicKey: cleanWallet }
  } else if (cleanEmail) {
    whereClause = { email: { equals: cleanEmail, mode: 'insensitive' } }
  } else if (cleanUsername) {
    whereClause = { username: { equals: cleanUsername, mode: 'insensitive' } }
  }

  const buyer = whereClause
    ? await prisma.user.findFirst({
        where: whereClause,
        select: { id: true, fullName: true, username: true, email: true, role: true },
      })
    : null

  if (!buyer) {
    throw new AppError(
      'Specified Buyer Collector account was not found',
      404,
      'BUYER_NOT_FOUND'
    )
  }
  if (buyer.role !== 'COLLECTOR') {
    throw new AppError(
      'Quotation buyer must be a registered Collector account',
      400,
      'INVALID_BUYER_ROLE'
    )
  }
  return buyer
}

async function computeArtworkSmartContractBreakdown(params: {
  artworkId: string
  agreedPrice: number
  shippingFee?: number
  shippingFeeRecipient?: ShippingFeeRecipient
  currency?: 'XLM' | 'USDC'
  isGalleryCollab?: boolean
  sellerSplitPct?: number
  gallerySplitPct?: number
  settlementMode?: SettlementMode
}) {
  const artwork = await prisma.artwork.findUnique({
    where: { id: params.artworkId },
    select: {
      id: true,
      artistId: true,
      title: true,
      currentOwnerType: true,
      currentOwnerId: true,
      isLockedForTransaction: true,
      artist: { select: { id: true, name: true, stellarPublicKey: true } },
      currentOwner: { select: { id: true, fullName: true, stellarPublicKey: true } },
      ownershipHistory: {
        orderBy: { collectorPosition: 'asc' },
        select: {
          ownerId: true,
          collectorPosition: true,
          baseRoyaltyPercent: true,
          owner: { select: { id: true, fullName: true, stellarPublicKey: true } },
        },
      },
    },
  })

  if (!artwork) {
    throw new AppError('Artwork not found', 404, 'ARTWORK_NOT_FOUND')
  }

  const isPrimarySale = artwork.currentOwnerType === 'ARTIST'
  const sellerId = isPrimarySale
    ? `ARTIST:${artwork.artistId}`
    : artwork.currentOwnerId || `ARTIST:${artwork.artistId}`
  const sellerPublicKey = isPrimarySale
    ? artwork.artist.stellarPublicKey
    : artwork.currentOwner?.stellarPublicKey

  const breakdown = await calculateContractBreakdown({
    agreedPrice: params.agreedPrice,
    shippingFee: params.shippingFee ?? 0,
    shippingFeeRecipient: params.shippingFeeRecipient ?? 'SELLER',
    currency: params.currency ?? 'XLM',
    settlementMode: params.settlementMode ?? 'IMMEDIATE',
    isPrimarySale,
    sellerId,
    sellerPublicKey,
    isGalleryCollab: Boolean(params.isGalleryCollab),
    sellerSplitPct: params.sellerSplitPct,
    gallerySplitPct: params.gallerySplitPct,
    ownershipHistory: artwork.ownershipHistory.map((h) => ({
      ownerId: h.ownerId,
      ownerName: h.owner.fullName,
      stellarPublicKey: h.owner.stellarPublicKey,
      collectorPosition: h.collectorPosition,
      baseRoyaltyPercent: Number(h.baseRoyaltyPercent),
    })),
  })

  return { artwork, breakdown }
}

async function assertActorCanCreateQuotationForArtwork(params: {
  actorId: string
  actorRole: UserRole
  artworkId: string
}) {
  if (params.actorRole === 'BACKOFFICE') {
    return { creatorName: 'Backoffice Admin', creatorStellarPublicKey: null as string | null }
  }

  if (params.actorRole !== 'COLLECTOR') {
    throw new AppError(QUOTATION_CREATOR_FORBIDDEN_MESSAGE, 403, 'FORBIDDEN')
  }

  const [userRecord, ownedArtworkCount, targetArtwork] = await Promise.all([
    prisma.user.findUnique({
      where: { id: params.actorId },
      select: { id: true, fullName: true, role: true, stellarPublicKey: true },
    }),
    prisma.artwork.count({
      where: {
        currentOwnerType: 'COLLECTOR',
        currentOwnerId: params.actorId,
      },
    }),
    prisma.artwork.findUnique({
      where: { id: params.artworkId },
      select: { id: true, currentOwnerType: true, currentOwnerId: true },
    }),
  ])

  if (!userRecord || userRecord.role !== 'COLLECTOR' || ownedArtworkCount === 0) {
    throw new AppError(
      QUOTATION_CREATOR_FORBIDDEN_MESSAGE,
      403,
      'COLLECTOR_OWNER_REQUIRED'
    )
  }

  if (!targetArtwork) {
    throw new AppError('Artwork not found', 404, 'ARTWORK_NOT_FOUND')
  }

  if (
    targetArtwork.currentOwnerType !== 'COLLECTOR' ||
    targetArtwork.currentOwnerId !== params.actorId
  ) {
    throw new AppError(
      QUOTATION_CREATOR_FORBIDDEN_MESSAGE,
      403,
      'COLLECTOR_OWNER_REQUIRED'
    )
  }

  return {
    creatorName: userRecord.fullName,
    creatorStellarPublicKey: userRecord.stellarPublicKey,
  }
}

export async function previewQuotationBreakdown(input: {
  actorId: string
  actorRole: UserRole
  artworkId: string
  agreedPrice: number
  shippingFee?: number
  shippingFeeRecipient?: ShippingFeeRecipient
  currency?: 'XLM' | 'USDC'
  isGalleryCollab?: boolean
  sellerSplitPct?: number
  gallerySplitPct?: number
  settlementMode?: SettlementMode
}) {
  await assertActorCanCreateQuotationForArtwork({
    actorId: input.actorId,
    actorRole: input.actorRole,
    artworkId: input.artworkId,
  })

  const { breakdown } = await computeArtworkSmartContractBreakdown(input)
  return breakdown
}

export async function createCollectorQuotation(
  collectorUserId: string,
  input: {
    artworkId: string
    buyerId?: string
    buyerUsername?: string
    buyerEmail?: string
    buyerWalletAddress?: string
    agreedPrice: number
    shippingFee?: number
    shippingFeeRecipient?: ShippingFeeRecipient
    currency: 'XLM' | 'USDC'
    isGalleryCollab?: boolean
    galleryName?: string
    galleryWalletAddress?: string
    sellerSplitPct?: number
    gallerySplitPct?: number
    settlementMode?: SettlementMode
    expirationDate?: Date
    expiresAt?: Date
    expiresTime?: string
    tzOffsetMinutes?: number
    additionalTerms?: string
    notes?: string
    status?: 'DRAFT' | 'SENT'
    sendImmediately?: boolean
  }
) {
  const effectiveExpirationDate = resolveEffectiveExpirationDate(input)
  if (effectiveExpirationDate <= new Date()) {
    throw new AppError(
      'Expiration date must be in the future',
      400,
      'INVALID_EXPIRATION_DATE'
    )
  }

  const targetStatus: QuotationStatus =
    input.status ?? (input.sendImmediately === false ? 'DRAFT' : 'SENT')

  const isGalleryCollab = Boolean(input.isGalleryCollab)
  const settlementMode: SettlementMode = input.settlementMode ?? 'IMMEDIATE'
  const sellerSplitPct = isGalleryCollab ? (input.sellerSplitPct ?? 100) : 100
  const gallerySplitPct = isGalleryCollab ? (input.gallerySplitPct ?? 0) : 0
  const galleryName = isGalleryCollab ? input.galleryName?.trim() || null : null
  const galleryWalletAddress =
    isGalleryCollab && input.galleryWalletAddress?.trim()
      ? input.galleryWalletAddress.trim()
      : null

  const [{ creatorName, creatorStellarPublicKey }, { artwork, breakdown }, buyer] =
    await Promise.all([
      assertActorCanCreateQuotationForArtwork({
        actorId: collectorUserId,
        actorRole: 'COLLECTOR',
        artworkId: input.artworkId,
      }),
      computeArtworkSmartContractBreakdown({
        artworkId: input.artworkId,
        agreedPrice: input.agreedPrice,
        shippingFee: input.shippingFee ?? 0,
        shippingFeeRecipient: input.shippingFeeRecipient ?? 'SELLER',
        currency: input.currency,
        isGalleryCollab,
        sellerSplitPct,
        gallerySplitPct,
        settlementMode,
      }),
      resolveBuyerAccount(input),
    ])

  if (artwork.isLockedForTransaction) {
    throw new AppError(
      'This artwork is currently locked in an active Stellar settlement transaction',
      409,
      'ARTWORK_LOCKED'
    )
  }

  if (buyer.id === collectorUserId) {
    throw new AppError(
      'Buyer cannot be the same as the current owner',
      400,
      'SELF_QUOTATION_NOT_ALLOWED'
    )
  }

  const quotation = await prisma.quotation.create({
    data: {
      quotationCode: generateQuotationCode(),
      artworkId: artwork.id,
      buyerId: buyer.id,
      sellerId: collectorUserId,
      sellerArtistId: null,
      sellerWalletAddress: creatorStellarPublicKey || getPublicThWalletKey(),
      createdByRole: 'COLLECTOR',
      status: targetStatus,
      agreedPrice: breakdown.artworkPrice,
      shippingFee: breakdown.shippingFee,
      shippingFeeRecipient: breakdown.shippingFeeRecipient,
      currency: input.currency,
      artistRoyaltyPercent: breakdown.artistRoyaltyPercent,
      artistRoyaltyAmount: breakdown.artistRoyaltyAmount,
      collectorRoyaltyPercent: breakdown.collectorRoyaltyPercent,
      collectorRoyaltyAmount: breakdown.totalCollectorRoyalties,
      platformFeePercent: breakdown.platformFeePercent,
      applicableFees: breakdown.platformFee,
      estimatedGasFee: breakdown.gasFeeEstimate,
      totalPayment: breakdown.totalPayment,
      isGalleryCollab,
      galleryName,
      galleryWalletAddress,
      sellerSplitPct,
      gallerySplitPct,
      settlementMode,
      breakdownSnapshot: breakdown as unknown as Prisma.InputJsonValue,
      quotationDate: new Date(),
      expirationDate: effectiveExpirationDate,
      additionalTerms: input.additionalTerms,
      notes: input.notes,
    },
    include: QUOTATION_INCLUDE,
  })

  logActivityAsync({
    actorId: collectorUserId,
    actorRole: 'COLLECTOR',
    actorName: creatorName,
    action: targetStatus === 'DRAFT' ? 'QUOTATION_DRAFT_SAVED' : 'QUOTATION_CREATED',
    entityType: 'QUOTATION',
    entityId: quotation.id,
    summary:
      targetStatus === 'DRAFT'
        ? `Collector ${creatorName} saved draft ${quotation.quotationCode} for "${artwork.title}" (not sent to buyer)`
        : `Collector ${creatorName} issued ${quotation.quotationCode} (${settlementMode}${isGalleryCollab ? `, Collab ${galleryName}` : ''}) for "${artwork.title}" to ${buyer.email}`,
  })

  return quotation
}

export async function createBackofficeQuotation(
  actorId: string,
  input: {
    artworkId: string
    buyerId?: string
    buyerUsername?: string
    buyerEmail?: string
    buyerWalletAddress?: string
    sellerWalletAddress?: string
    agreedPrice: number
    shippingFee?: number
    shippingFeeRecipient?: ShippingFeeRecipient
    currency: 'XLM' | 'USDC'
    isGalleryCollab?: boolean
    galleryName?: string
    galleryWalletAddress?: string
    sellerSplitPct?: number
    gallerySplitPct?: number
    settlementMode?: SettlementMode
    expirationDate?: Date
    expiresAt?: Date
    expiresTime?: string
    tzOffsetMinutes?: number
    additionalTerms?: string
    notes?: string
    status?: 'DRAFT' | 'SENT'
    sendImmediately?: boolean
  }
) {
  const effectiveExpirationDate = resolveEffectiveExpirationDate(input)
  if (effectiveExpirationDate <= new Date()) {
    throw new AppError(
      'Expiration date must be in the future',
      400,
      'INVALID_EXPIRATION_DATE'
    )
  }

  const targetStatus: QuotationStatus =
    input.status ?? (input.sendImmediately === false ? 'DRAFT' : 'SENT')

  const isGalleryCollab = Boolean(input.isGalleryCollab)
  const settlementMode: SettlementMode = input.settlementMode ?? 'IMMEDIATE'
  const sellerSplitPct = isGalleryCollab ? (input.sellerSplitPct ?? 100) : 100
  const gallerySplitPct = isGalleryCollab ? (input.gallerySplitPct ?? 0) : 0
  const galleryName = isGalleryCollab ? input.galleryName?.trim() || null : null
  const galleryWalletAddress =
    isGalleryCollab && input.galleryWalletAddress?.trim()
      ? input.galleryWalletAddress.trim()
      : null

  const [{ artwork, breakdown }, buyer] = await Promise.all([
    computeArtworkSmartContractBreakdown({
      artworkId: input.artworkId,
      agreedPrice: input.agreedPrice,
      shippingFee: input.shippingFee ?? 0,
      shippingFeeRecipient: input.shippingFeeRecipient ?? 'SELLER',
      currency: input.currency,
      isGalleryCollab,
      sellerSplitPct,
      gallerySplitPct,
      settlementMode,
    }),
    resolveBuyerAccount(input),
  ])

  if (artwork.isLockedForTransaction) {
    throw new AppError(
      'Artwork is currently locked in an active transaction and cannot receive new quotations',
      409,
      'ARTWORK_LOCKED'
    )
  }

  if (
    artwork.currentOwnerType === 'COLLECTOR' &&
    buyer.id === artwork.currentOwnerId
  ) {
    throw new AppError(
      'Buyer is already the current owner of this artwork',
      400,
      'SELF_QUOTATION_NOT_ALLOWED'
    )
  }

  const sellerId =
    artwork.currentOwnerType === 'COLLECTOR' ? artwork.currentOwnerId : null
  const sellerArtistId =
    artwork.currentOwnerType === 'ARTIST' ? artwork.artistId : null
  const resolvedSellerWallet =
    input.sellerWalletAddress ||
    (artwork.currentOwnerType === 'COLLECTOR'
      ? artwork.currentOwner?.stellarPublicKey
      : artwork.artist.stellarPublicKey) ||
    getPublicThWalletKey()

  const quotation = await prisma.quotation.create({
    data: {
      quotationCode: generateQuotationCode(),
      artworkId: artwork.id,
      buyerId: buyer.id,
      sellerId,
      sellerArtistId,
      sellerWalletAddress: resolvedSellerWallet,
      createdByRole: 'BACKOFFICE',
      status: targetStatus,
      agreedPrice: breakdown.artworkPrice,
      shippingFee: breakdown.shippingFee,
      shippingFeeRecipient: breakdown.shippingFeeRecipient,
      currency: input.currency,
      artistRoyaltyPercent: breakdown.artistRoyaltyPercent,
      artistRoyaltyAmount: breakdown.artistRoyaltyAmount,
      collectorRoyaltyPercent: breakdown.collectorRoyaltyPercent,
      collectorRoyaltyAmount: breakdown.totalCollectorRoyalties,
      platformFeePercent: breakdown.platformFeePercent,
      applicableFees: breakdown.platformFee,
      estimatedGasFee: breakdown.gasFeeEstimate,
      totalPayment: breakdown.totalPayment,
      isGalleryCollab,
      galleryName,
      galleryWalletAddress,
      sellerSplitPct,
      gallerySplitPct,
      settlementMode,
      breakdownSnapshot: breakdown as unknown as Prisma.InputJsonValue,
      quotationDate: new Date(),
      expirationDate: effectiveExpirationDate,
      additionalTerms: input.additionalTerms,
      notes: input.notes,
    },
    include: QUOTATION_INCLUDE,
  })

  logActivityAsync({
    actorId,
    actorRole: 'BACKOFFICE',
    action: targetStatus === 'DRAFT' ? 'QUOTATION_DRAFT_SAVED' : 'QUOTATION_CREATED',
    entityType: 'QUOTATION',
    entityId: quotation.id,
    summary:
      targetStatus === 'DRAFT'
        ? `Backoffice saved draft ${quotation.quotationCode} for "${artwork.title}" (not sent to buyer)`
        : `Backoffice issued ${quotation.quotationCode} (${settlementMode}${isGalleryCollab ? `, Collab ${galleryName}` : ''}) for "${artwork.title}" to ${buyer.email}`,
  })

  return quotation
}

export async function createUnifiedQuotation(
  actorId: string,
  actorRole: UserRole,
  input: Parameters<typeof createBackofficeQuotation>[1]
) {
  if (actorRole === 'BACKOFFICE') {
    return createBackofficeQuotation(actorId, input)
  }
  return createCollectorQuotation(actorId, input)
}

export async function manageQuotation(
  quotationId: string,
  actorId: string,
  actorRole: UserRole,
  input: {
    action: 'SEND' | 'CANCEL' | 'UPDATE_DRAFT'
    artworkId?: string
    buyerId?: string
    buyerUsername?: string
    buyerEmail?: string
    buyerWalletAddress?: string
    agreedPrice?: number
    shippingFee?: number
    shippingFeeRecipient?: ShippingFeeRecipient
    currency?: 'XLM' | 'USDC'
    expirationDate?: Date
    expiresAt?: Date
    expiresTime?: string
    tzOffsetMinutes?: number
    additionalTerms?: string
    notes?: string
  }
) {
  const quotation = await prisma.quotation.findUnique({
    where: { id: quotationId },
    include: {
      transaction: { select: { id: true, paymentStatus: true } },
      artwork: {
        select: { currentOwnerType: true, currentOwnerId: true, isLockedForTransaction: true },
      },
    },
  })

  if (!quotation) {
    throw new AppError('Quotation not found', 404, 'QUOTATION_NOT_FOUND')
  }

  if (
    actorRole !== 'BACKOFFICE' &&
    (quotation.sellerId !== actorId ||
      quotation.artwork.currentOwnerType !== 'COLLECTOR' ||
      quotation.artwork.currentOwnerId !== actorId)
  ) {
    throw new AppError(
      QUOTATION_CREATOR_FORBIDDEN_MESSAGE,
      403,
      'FORBIDDEN'
    )
  }

  if (
    quotation.transaction &&
    quotation.transaction.paymentStatus !== 'PENDING_PAYMENT' &&
    quotation.transaction.paymentStatus !== 'PAYMENT_FAILED' &&
    quotation.transaction.paymentStatus !== 'REFUNDED'
  ) {
    throw new AppError(
      'Cannot alter or cancel a quotation whose payment has already been submitted/verified',
      409,
      'PAYMENT_ALREADY_ACTIVE'
    )
  }

  if (input.action === 'CANCEL') {
    if (quotation.status === 'CANCELLED') {
      return prisma.quotation.findUniqueOrThrow({
        where: { id: quotationId },
        include: QUOTATION_INCLUDE,
      })
    }

    const updated = await prisma.quotation.update({
      where: { id: quotationId },
      data: { status: 'CANCELLED' },
      include: QUOTATION_INCLUDE,
    })

    logActivityAsync({
      actorId,
      actorRole,
      action: 'QUOTATION_CANCELLED',
      entityType: 'QUOTATION',
      entityId: quotation.id,
      summary: `${actorRole} cancelled quotation ${quotation.quotationCode}`,
    })

    return updated
  }

  if (input.action === 'UPDATE_DRAFT' && quotation.status !== 'DRAFT') {
    throw new AppError(
      `Only DRAFT quotations can be edited (${quotation.status})`,
      400,
      'INVALID_STATUS_TRANSITION'
    )
  }

  if (quotation.status !== 'DRAFT' && quotation.status !== 'SENT') {
    throw new AppError(
      `Only DRAFT or SENT quotations can be updated (${quotation.status})`,
      400,
      'INVALID_STATUS_TRANSITION'
    )
  }

  const hasExplicitExpiration = Boolean(
    input.expiresAt || input.expirationDate || input.expiresTime
  )
  const resolvedExpirationUpdate = hasExplicitExpiration
    ? resolveEffectiveExpirationDate(input)
    : undefined

  if (resolvedExpirationUpdate && resolvedExpirationUpdate <= new Date()) {
    throw new AppError(
      'Expiration date must be in the future',
      400,
      'INVALID_EXPIRATION_DATE'
    )
  }

  const targetArtworkId =
    quotation.status === 'DRAFT' && input.artworkId ? input.artworkId : quotation.artworkId

  if (quotation.status === 'DRAFT' && input.artworkId && input.artworkId !== quotation.artworkId) {
    await assertActorCanCreateQuotationForArtwork({
      actorId,
      actorRole,
      artworkId: targetArtworkId,
    })
  }

  let targetBuyerId = quotation.buyerId
  if (
    quotation.status === 'DRAFT' &&
    (input.buyerId || input.buyerUsername || input.buyerEmail || input.buyerWalletAddress)
  ) {
    const resolvedBuyer = await resolveBuyerAccount(input)
    targetBuyerId = resolvedBuyer.id
  }

  const nextPrice = input.agreedPrice ?? Number(quotation.agreedPrice)
  const nextShippingFee = input.shippingFee ?? Number(quotation.shippingFee ?? 0)
  const nextShippingRecipient =
    input.shippingFeeRecipient ?? quotation.shippingFeeRecipient ?? 'SELLER'
  const nextCurrency = (input.currency ?? quotation.currency) as 'XLM' | 'USDC'
  const { artwork: targetArtwork, breakdown } = await computeArtworkSmartContractBreakdown({
    artworkId: targetArtworkId,
    agreedPrice: nextPrice,
    shippingFee: nextShippingFee,
    shippingFeeRecipient: nextShippingRecipient,
    currency: nextCurrency,
    isGalleryCollab: quotation.isGalleryCollab,
    sellerSplitPct: Number(quotation.sellerSplitPct),
    gallerySplitPct: Number(quotation.gallerySplitPct),
    settlementMode: quotation.settlementMode,
  })

  if (targetArtwork.isLockedForTransaction) {
    throw new AppError(
      'This artwork is currently locked in an active transaction',
      409,
      'ARTWORK_LOCKED'
    )
  }

  if (
    targetArtwork.currentOwnerType === 'COLLECTOR' &&
    targetBuyerId === targetArtwork.currentOwnerId
  ) {
    throw new AppError(
      'Buyer cannot be the same as the current owner',
      400,
      'SELF_QUOTATION_NOT_ALLOWED'
    )
  }

  const updated = await prisma.quotation.update({
    where: { id: quotationId },
    data: {
      artworkId: targetArtworkId,
      buyerId: targetBuyerId,
      agreedPrice: breakdown.artworkPrice,
      shippingFee: breakdown.shippingFee,
      shippingFeeRecipient: breakdown.shippingFeeRecipient,
      currency: nextCurrency,
      artistRoyaltyPercent: breakdown.artistRoyaltyPercent,
      artistRoyaltyAmount: breakdown.artistRoyaltyAmount,
      collectorRoyaltyPercent: breakdown.collectorRoyaltyPercent,
      collectorRoyaltyAmount: breakdown.totalCollectorRoyalties,
      platformFeePercent: breakdown.platformFeePercent,
      applicableFees: breakdown.platformFee,
      estimatedGasFee: breakdown.gasFeeEstimate,
      totalPayment: breakdown.totalPayment,
      breakdownSnapshot: breakdown as unknown as Prisma.InputJsonValue,
      expirationDate: resolvedExpirationUpdate ?? quotation.expirationDate,
      additionalTerms: input.additionalTerms ?? quotation.additionalTerms,
      notes: input.notes ?? quotation.notes,
      status: input.action === 'SEND' ? 'SENT' : quotation.status,
    },
    include: QUOTATION_INCLUDE,
  })

  logActivityAsync({
    actorId,
    actorRole,
    action: input.action === 'SEND' ? 'QUOTATION_SENT' : 'QUOTATION_UPDATED',
    entityType: 'QUOTATION',
    entityId: quotation.id,
    summary: `${actorRole} updated quotation ${quotation.quotationCode} (${updated.status})`,
  })

  return updated
}

export async function deleteDraftQuotation(
  quotationId: string,
  actorId: string,
  actorRole: UserRole
) {
  const quotation = await prisma.quotation.findUnique({
    where: { id: quotationId },
    include: {
      transaction: { select: { id: true } },
      artwork: { select: { title: true, currentOwnerType: true, currentOwnerId: true } },
    },
  })

  if (!quotation) {
    throw new AppError('Quotation not found', 404, 'QUOTATION_NOT_FOUND')
  }

  if (
    actorRole !== 'BACKOFFICE' &&
    (quotation.sellerId !== actorId ||
      quotation.artwork.currentOwnerType !== 'COLLECTOR' ||
      quotation.artwork.currentOwnerId !== actorId)
  ) {
    throw new AppError(QUOTATION_CREATOR_FORBIDDEN_MESSAGE, 403, 'FORBIDDEN')
  }

  if (quotation.status !== 'DRAFT') {
    throw new AppError(
      'Only DRAFT quotations can be deleted. Use cancel for active quotations.',
      400,
      'ONLY_DRAFT_DELETABLE'
    )
  }

  if (quotation.transaction) {
    throw new AppError(
      'Cannot delete a quotation that already has a linked transaction record',
      409,
      'TRANSACTION_EXISTS'
    )
  }

  await prisma.quotation.delete({ where: { id: quotationId } })

  logActivityAsync({
    actorId,
    actorRole,
    action: 'QUOTATION_DRAFT_DELETED',
    entityType: 'QUOTATION',
    entityId: quotation.id,
    summary: `${actorRole} deleted draft quotation ${quotation.quotationCode} for "${quotation.artwork.title}"`,
  })

  return { deleted: true, id: quotationId }
}

export async function buyerRespondQuotation(
  quotationId: string,
  buyerId: string,
  input: {
    decision: 'ACCEPTED' | 'REJECTED'
    notes?: string
  }
) {
  const quotation = await prisma.quotation.findUnique({
    where: { id: quotationId },
    select: {
      id: true,
      quotationCode: true,
      artworkId: true,
      buyerId: true,
      sellerId: true,
      agreedPrice: true,
      shippingFee: true,
      shippingFeeRecipient: true,
      currency: true,
      status: true,
      isGalleryCollab: true,
      sellerSplitPct: true,
      gallerySplitPct: true,
      settlementMode: true,
      expirationDate: true,
      notes: true,
      artwork: {
        select: {
          title: true,
          currentOwnerType: true,
          currentOwnerId: true,
          isLockedForTransaction: true,
        },
      },
    },
  })

  if (!quotation) {
    throw new AppError('Quotation not found', 404, 'QUOTATION_NOT_FOUND')
  }

  if (quotation.buyerId !== buyerId) {
    throw new AppError(
      'Only the designated buyer Collector on this quotation may respond',
      403,
      'FORBIDDEN'
    )
  }

  if (
    quotation.expirationDate <= new Date() &&
    (quotation.status === 'SENT' || quotation.status === 'DRAFT')
  ) {
    void prisma.quotation
      .update({
        where: { id: quotation.id },
        data: { status: 'EXPIRED' },
      })
      .catch(() => {})
    throw new AppError(
      'This quotation has expired and can no longer be accepted',
      400,
      'QUOTATION_EXPIRED'
    )
  }

  if (quotation.status !== 'SENT') {
    throw new AppError(
      `Only SENT quotations can be responded to (current status: ${quotation.status})`,
      400,
      'INVALID_STATUS_TRANSITION'
    )
  }

  if (input.decision === 'ACCEPTED') {
    if (quotation.artwork.isLockedForTransaction) {
      throw new AppError(
        'This artwork is currently locked in another active checkout or settlement',
        409,
        'ARTWORK_LOCKED'
      )
    }

    const issuerMatchesOwner =
      (quotation.artwork.currentOwnerType === 'ARTIST' && quotation.sellerId === null) ||
      (quotation.artwork.currentOwnerType === 'COLLECTOR' &&
        quotation.sellerId === quotation.artwork.currentOwnerId)

    if (!issuerMatchesOwner) {
      throw new AppError(
        'Artwork ownership has changed since this quotation was issued',
        409,
        'OWNER_CHANGED'
      )
    }

    const activeCompetingTx = await prisma.transaction.findFirst({
      where: {
        quotation: {
          artworkId: quotation.artworkId,
          id: { not: quotation.id },
        },
        orderStatus: 'PENDING',
        paymentStatus: 'PAYMENT_SUBMITTED',
      },
      select: { id: true, orderId: true },
    })

    if (activeCompetingTx) {
      throw new AppError(
        `Another active transaction (${activeCompetingTx.orderId}) holds this artwork`,
        409,
        'COMPETING_ACTIVE_TRANSACTION'
      )
    }
  }

  const freshCalc =
    input.decision === 'ACCEPTED'
      ? await computeArtworkSmartContractBreakdown({
          artworkId: quotation.artworkId,
          agreedPrice: Number(quotation.agreedPrice),
          shippingFee: Number(quotation.shippingFee ?? 0),
          shippingFeeRecipient: quotation.shippingFeeRecipient ?? 'SELLER',
          currency: quotation.currency as 'XLM' | 'USDC',
          isGalleryCollab: quotation.isGalleryCollab,
          sellerSplitPct: Number(quotation.sellerSplitPct),
          gallerySplitPct: Number(quotation.gallerySplitPct),
          settlementMode: quotation.settlementMode,
        })
      : null

  const updated = await prisma.quotation.update({
    where: { id: quotationId },
    data: {
      status: input.decision,
      notes: input.notes ?? quotation.notes,
      ...(freshCalc
        ? {
            artistRoyaltyPercent: freshCalc.breakdown.artistRoyaltyPercent,
            artistRoyaltyAmount: freshCalc.breakdown.artistRoyaltyAmount,
            collectorRoyaltyPercent: freshCalc.breakdown.collectorRoyaltyPercent,
            collectorRoyaltyAmount: freshCalc.breakdown.totalCollectorRoyalties,
            platformFeePercent: freshCalc.breakdown.platformFeePercent,
            applicableFees: freshCalc.breakdown.platformFee,
            estimatedGasFee: freshCalc.breakdown.gasFeeEstimate,
            totalPayment: freshCalc.breakdown.totalPayment,
            breakdownSnapshot:
              freshCalc.breakdown as unknown as Prisma.InputJsonValue,
          }
        : {}),
    },
    include: QUOTATION_INCLUDE,
  })

  logActivityAsync({
    actorId: buyerId,
    actorRole: 'COLLECTOR',
    action: input.decision === 'ACCEPTED' ? 'QUOTATION_ACCEPTED' : 'QUOTATION_REJECTED',
    entityType: 'QUOTATION',
    entityId: quotation.id,
    summary: `Buyer ${input.decision} quotation ${quotation.quotationCode} for "${quotation.artwork.title}"`,
  })

  return updated
}

function reconcileQuotationFinancials<
  T extends {
    agreedPrice: unknown
    shippingFee?: unknown
    shippingFeeRecipient?: ShippingFeeRecipient
    artistRoyaltyPercent: unknown
    artistRoyaltyAmount: unknown
    collectorRoyaltyPercent: unknown
    collectorRoyaltyAmount: unknown
    platformFeePercent: unknown
    applicableFees: unknown
    estimatedGasFee: unknown
    totalPayment: unknown
    currency: string
    sellerId: string | null
    isGalleryCollab: boolean
    sellerSplitPct: unknown
    gallerySplitPct: unknown
    settlementMode: SettlementMode
    breakdownSnapshot: unknown
    transaction?: { orderId: string } | null
    artwork: {
      artistId: string
      currentOwnerId: string | null
      ownershipHistory?: Array<{
        ownerId: string
        collectorPosition: number
        transactionId: string | null
        baseRoyaltyPercent: unknown
        owner?: { id: string; fullName: string; stellarPublicKey: string | null }
      }>
    }
  },
>(row: T): T {
  const agreedPrice = Number(row.agreedPrice ?? 0)
  if (!Number.isFinite(agreedPrice) || agreedPrice <= 0) return row

  const shippingFee = Number(row.shippingFee ?? 0)
  const shippingFeeRecipient: ShippingFeeRecipient =
    row.shippingFeeRecipient === 'PLATFORM' ? 'PLATFORM' : 'SELLER'
  const artistAmt = Number(row.artistRoyaltyAmount ?? 0)
  const colAmt = Number(row.collectorRoyaltyAmount ?? 0)
  const platPct = Number(row.platformFeePercent ?? 10)
  const platAmt = Number(row.applicableFees ?? 0)
  const totalPay = Number(row.totalPayment ?? 0)

  const expectedSum = Number(
    (agreedPrice + shippingFee + artistAmt + colAmt + platAmt).toFixed(2)
  )
  const expectedPlat = Number(((agreedPrice * platPct) / 100).toFixed(2))
  const isConsistent =
    Math.abs(expectedSum - totalPay) < 0.05 &&
    Math.abs(expectedPlat - platAmt) < 0.05 &&
    platPct > 0 &&
    platAmt > 0

  if (isConsistent) return row

  const history = [...(row.artwork.ownershipHistory ?? [])].sort(
    (a, b) => a.collectorPosition - b.collectorPosition
  )
  const orderId = row.transaction?.orderId
  const priorHistory = orderId
    ? (() => {
        const idx = history.find((h) => h.transactionId === orderId)
        return idx ? history.filter((h) => h.collectorPosition < idx.collectorPosition) : history
      })()
    : history

  const isPrimarySale = row.sellerId === null && priorHistory.length === 0
  const canonical = calculateRoyaltyDistribution({
    saleAmount: agreedPrice,
    shippingFee,
    shippingFeeRecipient,
    isPrimarySale,
    sellerId: row.sellerId ?? `ARTIST:${row.artwork.artistId}`,
    isGalleryCollab: row.isGalleryCollab,
    sellerSplitPct: Number(row.sellerSplitPct ?? 100),
    gallerySplitPct: Number(row.gallerySplitPct ?? 0),
    ownershipHistory: priorHistory.map((h) => ({
      ownerId: h.ownerId,
      ownerName: h.owner?.fullName,
      stellarPublicKey: h.owner?.stellarPublicKey ?? null,
      collectorPosition: h.collectorPosition,
      baseRoyaltyPercent: Number(h.baseRoyaltyPercent ?? 1),
    })),
  })

  const gasEstimate = Number(row.estimatedGasFee ?? 0.0008)
  const existingSnap =
    row.breakdownSnapshot && typeof row.breakdownSnapshot === 'object'
      ? (row.breakdownSnapshot as Record<string, unknown>)
      : {}

  return {
    ...row,
    agreedPrice: canonical.artworkPrice,
    artistRoyaltyPercent: canonical.artistRoyaltyPercent,
    artistRoyaltyAmount: canonical.artistRoyaltyAmount,
    collectorRoyaltyPercent: canonical.collectorRoyaltyPercent,
    collectorRoyaltyAmount: canonical.totalCollectorRoyalties,
    platformFeePercent: canonical.platformFeePercent,
    applicableFees: canonical.platformFee,
    totalPayment: canonical.subtotalPayment,
    breakdownSnapshot: {
      ...existingSnap,
      ...canonical,
      currency: row.currency,
      settlementMode: row.settlementMode,
      gasFeeEstimate: gasEstimate,
      totalPayment: canonical.subtotalPayment,
      estimatedTotalWithGas: Number((canonical.subtotalPayment + gasEstimate).toFixed(6)),
    },
  }
}

export async function listQuotations(
  userId: string,
  role: UserRole,
  statusFilter?: QuotationStatus
) {
  const rows = await prisma.quotation.findMany({
    where: {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(role === 'BACKOFFICE'
        ? {}
        : {
            OR: [
              { sellerId: userId },
              {
                AND: [{ buyerId: userId }, { status: { not: 'DRAFT' } }],
              },
            ],
          }),
    },
    orderBy: { updatedAt: 'desc' },
    include: QUOTATION_INCLUDE,
  })

  const now = new Date()
  const newlyExpiredIds: string[] = []

  const projected = rows.map((row) => {
    const withExpiry =
      (row.status === 'DRAFT' || row.status === 'SENT') && row.expirationDate <= now
        ? { ...row, status: 'EXPIRED' as const }
        : row
    if (withExpiry.status === 'EXPIRED' && row.status !== 'EXPIRED') {
      newlyExpiredIds.push(row.id)
    }
    return reconcileQuotationFinancials(withExpiry)
  })

  if (newlyExpiredIds.length > 0) {
    void prisma.quotation
      .updateMany({
        where: { id: { in: newlyExpiredIds } },
        data: { status: 'EXPIRED' },
      })
      .catch(() => {})
  }

  return projected
}

export async function getQuotationByCode(
  rawCode: string,
  requesterId: string,
  requesterRole: UserRole
) {
  const normalizedCode = rawCode.trim().toUpperCase()
  const row = await prisma.quotation.findFirst({
    where: {
      quotationCode: { equals: normalizedCode, mode: 'insensitive' },
    },
    include: QUOTATION_INCLUDE,
  })

  if (!row) {
    throw new AppError(
      `Quotation with code ${normalizedCode} was not found`,
      404,
      'QUOTATION_NOT_FOUND'
    )
  }

  if (
    requesterRole !== 'BACKOFFICE' &&
    row.buyerId !== requesterId &&
    row.sellerId !== requesterId
  ) {
    throw new AppError(
      'You are not authorized to view this private Quotation',
      403,
      'FORBIDDEN'
    )
  }

  if (
    row.status === 'DRAFT' &&
    requesterRole !== 'BACKOFFICE' &&
    row.sellerId !== requesterId
  ) {
    throw new AppError(
      'This quotation is saved as a draft and has not been sent by the seller yet',
      403,
      'QUOTATION_DRAFT_PRIVATE'
    )
  }

  if ((row.status === 'DRAFT' || row.status === 'SENT') && row.expirationDate <= new Date()) {
    void prisma.quotation
      .update({
        where: { id: row.id },
        data: { status: 'EXPIRED' },
      })
      .catch(() => {})
    return reconcileQuotationFinancials({ ...row, status: 'EXPIRED' as const })
  }

  return reconcileQuotationFinancials(row)
}
