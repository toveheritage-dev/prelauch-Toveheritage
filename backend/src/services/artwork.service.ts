import type {
  ArtworkOwnerType,
  ArtworkStatus,
  AskStatus,
  CertificateStatus,
  CustodyStatus,
} from '@prisma/client'
import { AppError } from '../utils/AppError'
import { prisma } from '../utils/prisma'
import {
  buildPublicOwnerSummary,
  buildPublicPreviousOwnerSummary,
  maskPersonName,
  maskWalletAddress,
  omitArtworkPricing,
  resolvePublicUsername,
} from '../utils/serializers'
import { logActivity, logActivityAsync } from './audit.service'
import {
  formatOrdinalCollectorSequence,
  previewNextBuyerEntitlement,
} from './royalty.service'
import { deriveCertificateAssetCode, getPublicThWalletKey } from './stellar.service'

function buildWhatsappOrTelegramUrl(params: {
  whatsappLink?: string | null
  contactNumber?: string | null
  preferredChannel: 'WHATSAPP' | 'TELEGRAM'
  message: string
}) {
  const encodedMsg = encodeURIComponent(params.message)

  if (params.preferredChannel === 'WHATSAPP' && params.whatsappLink) {
    const clean = params.whatsappLink.trim()
    const separator = clean.includes('?') ? '&' : '?'
    return {
      channel: 'WHATSAPP' as const,
      contactTarget: clean,
      redirectUrl: clean.includes('text=') ? clean : `${clean}${separator}text=${encodedMsg}`,
    }
  }

  if (params.contactNumber) {
    const digits = params.contactNumber.replace(/[^0-9]/g, '')
    if (digits.length >= 6) {
      return {
        channel: 'WHATSAPP' as const,
        contactTarget: `+${digits}`,
        redirectUrl: `https://wa.me/${digits}?text=${encodedMsg}`,
      }
    }
  }

  if (params.whatsappLink) {
    const clean = params.whatsappLink.trim()
    const separator = clean.includes('?') ? '&' : '?'
    return {
      channel: clean.includes('t.me') ? ('TELEGRAM' as const) : ('WHATSAPP' as const),
      contactTarget: clean,
      redirectUrl: `${clean}${separator}text=${encodedMsg}`,
    }
  }

  return {
    channel: 'WHATSAPP' as const,
    contactTarget: 'https://wa.me/41445001800',
    redirectUrl: `https://wa.me/41445001800?text=${encodedMsg}`,
  }
}

export async function listArtworks(filters: {
  search?: string
  artistId?: string
  artistSlug?: string
  status?: ArtworkStatus
  askStatus?: AskStatus
}) {
  const artworks = await prisma.artwork.findMany({
    where: {
      ...(filters.artistId ? { artistId: filters.artistId } : {}),
      ...(filters.artistSlug ? { artist: { slug: filters.artistSlug } } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.askStatus ? { askStatus: filters.askStatus } : {}),
      ...(filters.search
        ? {
            OR: [
              { title: { contains: filters.search, mode: 'insensitive' } },
              { medium: { contains: filters.search, mode: 'insensitive' } },
              { artMovement: { contains: filters.search, mode: 'insensitive' } },
              { artist: { name: { contains: filters.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    },
    orderBy: [{ year: 'desc' }, { createdAt: 'desc' }],
    include: {
      artist: {
        select: {
          id: true,
          name: true,
          slug: true,
          portraitUrl: true,
          stellarPublicKey: true,
          whatsappLink: true,
          contactNumber: true,
        },
      },
      currentOwner: {
        select: {
          id: true,
          fullName: true,
          username: true,
          email: true,
          memberCode: true,
          stellarPublicKey: true,
          whatsappLink: true,
        },
      },
      certificate: true,
    },
  })

  return artworks.map((art) => {
    const ownerSummary = buildPublicOwnerSummary({
      currentOwnerType: art.currentOwnerType,
      artist: art.artist,
      currentOwner: art.currentOwner,
    })
    const { currentOwner: _rawOwner, ...rest } = art
    return omitArtworkPricing({
      ...rest,
      ownerSummary,
    })
  })
}

export async function listAdminArtworks() {
  const artworks = await prisma.artwork.findMany({
    orderBy: [{ year: 'desc' }, { createdAt: 'desc' }],
    include: {
      artist: {
        select: {
          id: true,
          name: true,
          slug: true,
          portraitUrl: true,
          stellarPublicKey: true,
        },
      },
      currentOwner: {
        select: {
          id: true,
          fullName: true,
          stellarPublicKey: true,
          whatsappLink: true,
        },
      },
      certificate: true,
    },
  })

  return artworks.map((art) => {
    const ownerSummary = buildPublicOwnerSummary({
      currentOwnerType: art.currentOwnerType,
      artist: art.artist,
      currentOwner: art.currentOwner,
    })
    const { currentOwner: _rawOwner, ...rest } = art
    const storyImages = Array.isArray(art.detailImages)
      ? (art.detailImages as string[]).filter((s) => typeof s === 'string' && s.trim().length > 0)
      : []
    return {
      ...rest,
      detailImages: storyImages,
      storyImages,
      ownerSummary,
    }
  })
}

export async function getArtworkById(artworkId: string) {
  const artwork = await prisma.artwork.findUnique({
    where: { id: artworkId },
    include: {
      artist: true,
      currentOwner: {
        select: {
          id: true,
          fullName: true,
          username: true,
          email: true,
          memberCode: true,
          stellarPublicKey: true,
          whatsappLink: true,
        },
      },
      certificate: true,
      ownershipHistory: {
        orderBy: { collectorPosition: 'asc' },
        include: {
          owner: {
            select: {
              id: true,
              fullName: true,
              username: true,
              email: true,
              memberCode: true,
              stellarPublicKey: true,
            },
          },
        },
      },
    },
  })

  if (!artwork) {
    throw new AppError('Artwork not found', 404, 'ARTWORK_NOT_FOUND')
  }

  const nextBuyerEntitlement = previewNextBuyerEntitlement(
    artwork.ownershipHistory.length
  )

  const artistWithFallbackWallet = {
    ...artwork.artist,
    stellarPublicKey: artwork.artist.stellarPublicKey || getPublicThWalletKey(),
  }

  const ownerSummary = buildPublicOwnerSummary({
    currentOwnerType: artwork.currentOwnerType,
    artist: artistWithFallbackWallet,
    currentOwner: artwork.currentOwner,
  })

  const previousOwnerSummary = buildPublicPreviousOwnerSummary({
    currentOwnerType: artwork.currentOwnerType,
    artist: artistWithFallbackWallet,
    ownershipHistory: artwork.ownershipHistory,
  })

  const maskedProvenance = [
    {
      stage: 'ORIGINAL_ARTIST',
      label: artwork.artist.name,
      sublabel: 'Original Studio Creation',
      username: artwork.artist.slug,
      walletAddress: artwork.artist.stellarPublicKey || getPublicThWalletKey(),
      maskedWallet: maskWalletAddress(
        artwork.artist.stellarPublicKey || getPublicThWalletKey()
      ),
      timestamp: artwork.createdAt,
      certificateRef: artwork.certificate?.certificateId ?? null,
    },
    ...artwork.ownershipHistory.map((h) => ({
      stage:
        h.collectorPosition === 1
          ? 'INITIAL_OWNERSHIP'
          : h.collectorPosition === artwork.ownershipHistory.length &&
              artwork.currentOwnerType === 'COLLECTOR'
            ? 'CURRENT_OWNERSHIP'
            : 'PREVIOUS_TRANSFER',
      collectorPosition: h.collectorPosition,
      label: `Collector #${String(h.collectorPosition).padStart(2, '0')} · ${maskPersonName(h.owner.fullName)}`,
      sublabel: h.previousOwnerLabel || 'Private Provenance Transfer',
      username: resolvePublicUsername(h.owner),
      walletAddress: h.owner.stellarPublicKey ?? null,
      maskedWallet: maskWalletAddress(h.owner.stellarPublicKey),
      royaltyPercent: Number(h.currentRoyaltyPercent),
      timestamp: h.acquiredAt,
      transactionId: h.transactionId,
      certificateRef: artwork.certificate?.certificateId ?? null,
    })),
  ]

  const sanitizedOwnershipHistory = artwork.ownershipHistory.map(({ owner, ...h }) => ({
    ...h,
    owner: {
      id: owner.id,
      fullName: maskPersonName(owner.fullName),
      username: resolvePublicUsername(owner),
      stellarPublicKey: owner.stellarPublicKey,
    },
  }))

  const { currentOwner: _rawOwner, ownershipHistory: _rawHistory, ...restArtwork } = artwork

  return omitArtworkPricing({
    ...restArtwork,
    ownershipHistory: sanitizedOwnershipHistory,
    ownerSummary,
    previousOwnerSummary,
    maskedProvenance,
    nextBuyerEntitlement,
    stellarAssetCode: deriveCertificateAssetCode(artwork.id),
  })
}

export async function recordAndResolveAsk(
  artworkId: string,
  requesterId: string,
  input: { message?: string; preferredChannel?: 'WHATSAPP' | 'TELEGRAM' }
) {
  const [artwork, requester] = await Promise.all([
    prisma.artwork.findUnique({
      where: { id: artworkId },
      include: {
        artist: true,
        currentOwner: {
          select: {
            id: true,
            fullName: true,
            whatsappLink: true,
            phoneNumber: true,
          },
        },
      },
    }),
    prisma.user.findUnique({
      where: { id: requesterId },
      select: { id: true, fullName: true, email: true },
    }),
  ])

  if (!artwork) {
    throw new AppError('Artwork not found', 404, 'ARTWORK_NOT_FOUND')
  }

  if (!requester) {
    throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
  }

  if (artwork.isLockedForTransaction) {
    throw new AppError(
      'This artwork is currently locked in an active Stellar settlement transaction',
      409,
      'ARTWORK_LOCKED'
    )
  }

  if (artwork.askStatus !== 'ACTIVE') {
    throw new AppError(
      'ASK inquiries are currently turned INACTIVE by the current owner',
      400,
      'ARTWORK_ASK_INACTIVE'
    )
  }

  if (artwork.currentOwnerType === 'COLLECTOR' && artwork.currentOwnerId === requesterId) {
    throw new AppError(
      'You cannot trigger an ASK inquiry on an artwork you already own',
      400,
      'SELF_INQUIRY_NOT_ALLOWED'
    )
  }

  const defaultTemplate = `Hello, I am ${requester.fullName} (Collector at Tove Heritage). I would like to inquire about "${artwork.title}" by ${artwork.artist.name}.`
  const prefilledMessage = input.message?.trim()
    ? `${defaultTemplate} Note: ${input.message.trim()}`
    : defaultTemplate

  const ownerType = artwork.currentOwnerType
  const ownerDisplayName =
    ownerType === 'COLLECTOR' && artwork.currentOwner
      ? `Verified Collector (${maskPersonName(artwork.currentOwner.fullName)})`
      : `${artwork.artist.name} (Gallery Desk)`

  const contact = buildWhatsappOrTelegramUrl({
    whatsappLink:
      ownerType === 'COLLECTOR' && artwork.currentOwner
        ? artwork.currentOwner.whatsappLink || artwork.artist.whatsappLink
        : artwork.artist.whatsappLink,
    contactNumber:
      ownerType === 'COLLECTOR' && artwork.currentOwner
        ? artwork.currentOwner.phoneNumber || artwork.artist.contactNumber
        : artwork.artist.contactNumber,
    preferredChannel: input.preferredChannel ?? 'WHATSAPP',
    message: prefilledMessage,
  })

  const askLog = await prisma.askLog.create({
    data: {
      artworkId: artwork.id,
      requesterId: requester.id,
      ownerType,
      ownerCollectorId: ownerType === 'COLLECTOR' ? artwork.currentOwnerId : null,
      ownerArtistId: artwork.artistId,
      contactChannel: contact.channel,
      contactTarget: contact.contactTarget,
      prefilledMessage,
      status: 'REDIRECTED',
    },
  })

  await logActivity({
    actorId: requester.id,
    actorRole: 'COLLECTOR',
    actorName: requester.fullName,
    action: 'ASK_LOGGED',
    entityType: 'ARTWORK',
    entityId: artwork.id,
    summary: `Collector ${requester.fullName} initiated ASK via ${contact.channel} for "${artwork.title}"`,
    metadata: { askLogId: askLog.id, ownerType, ownerDisplayName },
  })

  return {
    askLogId: askLog.id,
    artworkId: artwork.id,
    artworkTitle: artwork.title,
    ownerType,
    ownerDisplayName,
    channel: contact.channel,
    contactTarget: contact.contactTarget,
    prefilledMessage,
    redirectUrl: contact.redirectUrl,
  }
}

export async function listAskLogs() {
  return prisma.askLog.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      artwork: {
        select: {
          id: true,
          title: true,
          artist: { select: { name: true } },
        },
      },
      requester: {
        select: { id: true, fullName: true, email: true },
      },
      ownerCollector: {
        select: { id: true, fullName: true, email: true },
      },
      ownerArtist: {
        select: { id: true, name: true },
      },
    },
    take: 150,
  })
}

export async function createArtwork(
  actorId: string,
  input: {
    artistId: string
    currentOwnerType?: ArtworkOwnerType
    currentOwnerId?: string | null
    title: string
    medium: string
    year: number
    dimension: string
    uniqueness: string
    artMovement: string
    priceUsdc?: number
    imageUrl: string
    storyText: string
    detailImages?: string[]
    storyImages?: string[]
    askStatus: AskStatus
    status: ArtworkStatus
    certificate?: {
      certificateId: string
      tokenStandard: string
      network: string
      contractAddress?: string
      tokenId: string
      issueDate?: Date
      issuer: string
      status: CertificateStatus
    }
  }
) {
  const artist = await prisma.artistProfile.findUnique({
    where: { id: input.artistId },
    select: { id: true, name: true },
  })
  if (!artist) {
    throw new AppError('Artist profile not found', 404, 'ARTIST_NOT_FOUND')
  }

  const resolvedOwnerType: ArtworkOwnerType =
    input.currentOwnerId ? 'COLLECTOR' : input.currentOwnerType ?? 'ARTIST'

  if (resolvedOwnerType === 'COLLECTOR' && input.currentOwnerId) {
    const owner = await prisma.user.findUnique({
      where: { id: input.currentOwnerId },
      select: { id: true },
    })
    if (!owner) {
      throw new AppError('Specified Collector owner not found', 404, 'OWNER_NOT_FOUND')
    }
  }

  const resolvedStoryImages = (input.storyImages ?? input.detailImages ?? [])
    .map((u) => u.trim())
    .filter(Boolean)

  const created = await prisma.artwork.create({
    data: {
      artistId: input.artistId,
      currentOwnerType: resolvedOwnerType,
      currentOwnerId: resolvedOwnerType === 'COLLECTOR' ? input.currentOwnerId ?? null : null,
      title: input.title,
      medium: input.medium,
      year: input.year,
      dimension: input.dimension,
      uniqueness: input.uniqueness,
      artMovement: input.artMovement,
      priceUsdc: input.priceUsdc ?? 0,
      imageUrl: input.imageUrl,
      storyText: input.storyText,
      detailImages: resolvedStoryImages.length > 0 ? resolvedStoryImages : [input.imageUrl],
      askStatus: input.askStatus,
      status: input.status,
      ...(input.certificate
        ? {
            certificate: {
              create: {
                certificateId: input.certificate.certificateId,
                artworkTitleSnapshot: input.title,
                artistNameSnapshot: artist.name,
                tokenStandard: input.certificate.tokenStandard,
                network: input.certificate.network,
                contractAddress:
                  input.certificate.contractAddress?.trim() || getPublicThWalletKey(),
                tokenId: input.certificate.tokenId,
                issueDate: input.certificate.issueDate,
                issuer: input.certificate.issuer,
                status: input.certificate.status,
              },
            },
          }
        : {}),
    },
    include: {
      artist: true,
      certificate: true,
    },
  })

  await logActivity({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'BACKOFFICE_ARTWORK_CREATED',
    entityType: 'ARTWORK',
    entityId: created.id,
    summary: `Backoffice cataloged artwork "${created.title}" (${artist.name})`,
  })

  return created
}

export async function updateArtwork(
  actorId: string,
  artworkId: string,
  input: Partial<{
    artistId: string
    currentOwnerType: ArtworkOwnerType
    currentOwnerId: string | null
    title: string
    medium: string
    year: number
    dimension: string
    uniqueness: string
    artMovement: string
    priceUsdc: number
    imageUrl: string
    storyText: string
    detailImages: string[]
    storyImages: string[]
    askStatus: AskStatus
    status: ArtworkStatus
    certificate: Partial<{
      certificateId: string
      tokenStandard: string
      network: string
      contractAddress: string
      tokenId: string
      issueDate: Date
      issuer: string
      status: CertificateStatus
    }>
  }>
) {
  const existing = await prisma.artwork.findUnique({
    where: { id: artworkId },
    include: { certificate: true },
  })

  if (!existing) {
    throw new AppError('Artwork not found', 404, 'ARTWORK_NOT_FOUND')
  }

  const { certificate, storyImages, detailImages, ...artworkFields } = input
  const resolvedImagesInput = storyImages ?? detailImages
  const normalizedImages =
    resolvedImagesInput !== undefined
      ? resolvedImagesInput.map((u) => u.trim()).filter(Boolean)
      : undefined

  const updated = await prisma.artwork.update({
    where: { id: artworkId },
    data: {
      ...artworkFields,
      ...(normalizedImages !== undefined ? { detailImages: normalizedImages } : {}),
      ...(certificate && existing.certificate
        ? {
            certificate: {
              update: certificate,
            },
          }
        : {}),
    },
    include: {
      artist: true,
      certificate: true,
    },
  })

  await logActivity({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'BACKOFFICE_ARTWORK_UPDATED',
    entityType: 'ARTWORK',
    entityId: updated.id,
    summary: `Backoffice updated artwork "${updated.title}"`,
  })

  return updated
}

export async function deleteArtwork(actorId: string, artworkId: string) {
  const existing = await prisma.artwork.findUnique({
    where: { id: artworkId },
    select: { id: true, title: true },
  })
  if (!existing) {
    throw new AppError('Artwork not found', 404, 'ARTWORK_NOT_FOUND')
  }

  await prisma.artwork.delete({ where: { id: artworkId } })

  await logActivity({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'BACKOFFICE_ARTWORK_DELETED',
    entityType: 'ARTWORK',
    entityId: artworkId,
    summary: `Backoffice removed artwork "${existing.title}"`,
  })

  return { deleted: true, id: artworkId }
}

function projectArtworkProvenanceRecord(art: {
  id: string
  title: string
  medium: string
  year: number
  dimension: string
  imageUrl: string
  currentOwnerType: ArtworkOwnerType
  currentOwnerId: string | null
  askStatus: AskStatus
  custodyStatus: CustodyStatus
  currentLocation: string | null
  lastAcquiredAt: Date | null
  createdAt: Date
  artist: { id: string; name: string; slug: string }
  currentOwner: {
    id: string
    fullName: string
    email: string
    country: string | null
  } | null
  certificate: {
    certificateId: string
    status: CertificateStatus
    mintTxHash: string | null
    ownershipTransferDate: Date | null
  } | null
  ownershipHistory: Array<{
    id: string
    ownerId: string
    collectorPosition: number
    previousOwnerLabel: string | null
    fromOwnerName: string | null
    toOwnerName: string | null
    collectorSequence: string | null
    orderId: string | null
    agreedPrice: unknown
    currency: string | null
    certificateTxHash: string | null
    transferredAt: Date | null
    transactionId: string | null
    acquiredAt: Date
    owner: {
      id: string
      fullName: string
      email: string
      country: string | null
    }
  }>
  quotations: Array<{
    id: string
    agreedPrice: unknown
    currency: string
    seller: { fullName: string } | null
    transaction: {
      orderId: string
      agreedPrice: unknown
      currency: string
      paymentStatus: string
      settlementStatus: string
      stellarTxHash: string | null
      settlementTxHash: string | null
      certificateTxHash: string | null
      completedAt: Date | null
      createdAt: Date
    } | null
  }>
}) {
  const txByOrderId = new Map<
    string,
    {
      orderId: string
      agreedPrice: number
      currency: string
      sellerName: string | null
      txHash: string | null
      date: Date
    }
  >()
  for (const q of art.quotations) {
    if (!q.transaction) continue
    txByOrderId.set(q.transaction.orderId, {
      orderId: q.transaction.orderId,
      agreedPrice: Number(q.transaction.agreedPrice ?? q.agreedPrice ?? 0),
      currency: q.transaction.currency || q.currency || 'XLM',
      sellerName: q.seller?.fullName || null,
      txHash:
        q.transaction.certificateTxHash ||
        q.transaction.settlementTxHash ||
        q.transaction.stellarTxHash,
      date: q.transaction.completedAt || q.transaction.createdAt,
    })
  }

  const latestHistory =
    art.ownershipHistory.length > 0
      ? art.ownershipHistory[art.ownershipHistory.length - 1]
      : null
  const collectorPosition =
    art.currentOwnerType === 'COLLECTOR'
      ? latestHistory?.collectorPosition || 1
      : 0
  const collectorSequenceLabel =
    art.currentOwnerType === 'COLLECTOR'
      ? latestHistory?.collectorSequence ||
        formatOrdinalCollectorSequence(collectorPosition)
      : 'Artist Studio'

  const currentOwnerName =
    art.currentOwnerType === 'COLLECTOR' && art.currentOwner
      ? art.currentOwner.fullName
      : art.artist.name

  const effectiveCustodyStatus: CustodyStatus =
    art.currentOwnerType === 'COLLECTOR' &&
    art.custodyStatus === 'WITH_ARTIST' &&
    !art.currentLocation?.trim()
      ? 'WITH_COLLECTOR'
      : art.custodyStatus

  const currentLocation =
    art.currentLocation?.trim() ||
    (art.currentOwnerType === 'COLLECTOR'
      ? art.currentOwner?.country
        ? `${art.currentOwner.country} — Collector Custody`
        : 'Collector Custody'
      : `${art.artist.name} Studio`)

  const lastAcquiredAt =
    art.lastAcquiredAt ||
    latestHistory?.transferredAt ||
    latestHistory?.acquiredAt ||
    null

  const latestHistoryOrder = latestHistory?.orderId || latestHistory?.transactionId
  const matchedLatestTx = latestHistoryOrder
    ? txByOrderId.get(latestHistoryOrder)
    : undefined

  const latestCertificateTxHash =
    art.certificate?.mintTxHash ||
    latestHistory?.certificateTxHash ||
    matchedLatestTx?.txHash ||
    null

  const transferHistory = art.ownershipHistory.map((h, idx) => {
    const refOrderId = h.orderId || h.transactionId || null
    const matchedTx = refOrderId ? txByOrderId.get(refOrderId) : undefined
    const priorEntry = idx > 0 ? art.ownershipHistory[idx - 1] : null
    const inferredFrom =
      h.fromOwnerName ||
      matchedTx?.sellerName ||
      (idx === 0
        ? `${art.artist.name} (Original Artist)`
        : priorEntry?.owner.fullName || h.previousOwnerLabel || 'Prior Collector')

    return {
      id: h.id,
      collectorPosition: h.collectorPosition,
      collectorSequence:
        h.collectorSequence || formatOrdinalCollectorSequence(h.collectorPosition),
      fromOwnerName: inferredFrom,
      toOwnerName: h.toOwnerName || h.owner.fullName,
      toOwnerEmail: h.owner.email,
      orderId: refOrderId,
      agreedPrice:
        h.agreedPrice !== null && h.agreedPrice !== undefined
          ? Number(h.agreedPrice)
          : matchedTx?.agreedPrice ?? null,
      currency: h.currency || matchedTx?.currency || 'XLM',
      certificateTxHash: h.certificateTxHash || matchedTx?.txHash || null,
      transferredAt: (h.transferredAt || h.acquiredAt).toISOString(),
    }
  })

  return {
    id: art.id,
    title: art.title,
    medium: art.medium,
    year: art.year,
    dimension: art.dimension,
    imageUrl: art.imageUrl,
    artist: art.artist,
    currentOwnerType: art.currentOwnerType,
    currentOwnerId: art.currentOwnerId,
    currentOwnerName,
    currentOwnerEmail: art.currentOwner?.email || null,
    collectorPosition,
    collectorSequenceLabel,
    custodyStatus: effectiveCustodyStatus,
    currentLocation,
    lastAcquiredAt: lastAcquiredAt ? lastAcquiredAt.toISOString() : null,
    askStatus: art.askStatus,
    certificateStatus: art.certificate?.status || 'PENDING_ISSUANCE',
    certificateId: art.certificate?.certificateId || null,
    latestCertificateTxHash,
    transferCount: transferHistory.length,
    transferHistory,
  }
}

const BACKOFFICE_PROVENANCE_INCLUDE = {
  artist: { select: { id: true, name: true, slug: true } },
  currentOwner: { select: { id: true, fullName: true, email: true, country: true } },
  certificate: {
    select: {
      certificateId: true,
      status: true,
      mintTxHash: true,
      ownershipTransferDate: true,
    },
  },
  ownershipHistory: {
    orderBy: { collectorPosition: 'asc' as const },
    include: {
      owner: { select: { id: true, fullName: true, email: true, country: true } },
    },
  },
  quotations: {
    where: { transaction: { isNot: null } },
    select: {
      id: true,
      agreedPrice: true,
      currency: true,
      seller: { select: { fullName: true } },
      transaction: {
        select: {
          orderId: true,
          agreedPrice: true,
          currency: true,
          paymentStatus: true,
          settlementStatus: true,
          stellarTxHash: true,
          settlementTxHash: true,
          certificateTxHash: true,
          completedAt: true,
          createdAt: true,
        },
      },
    },
  },
} as const

export async function getBackofficeArtworksProvenance(filters: {
  search?: string
  custodyStatus?: 'ALL' | CustodyStatus
  ownerType?: 'ALL' | 'ARTIST' | 'COLLECTOR'
}) {
  const allRows = await prisma.artwork.findMany({
    orderBy: [{ lastAcquiredAt: 'desc' }, { updatedAt: 'desc' }],
    include: BACKOFFICE_PROVENANCE_INCLUDE,
  })

  const projectedAll = allRows.map(projectArtworkProvenanceRecord)

  const summary = {
    totalArtworks: projectedAll.length,
    acquiredByCollectors: projectedAll.filter(
      (a) => a.currentOwnerType === 'COLLECTOR'
    ).length,
    heldByArtistOrVault: projectedAll.filter(
      (a) => a.currentOwnerType === 'ARTIST' || a.custodyStatus === 'TOVE_VAULT'
    ).length,
    totalOwnershipTransfers: projectedAll.reduce(
      (sum, a) => sum + a.transferCount,
      0
    ),
  }

  const normalizedQuery = filters.search?.trim().toLowerCase() || ''
  const filtered = projectedAll.filter((item) => {
    if (
      filters.custodyStatus &&
      filters.custodyStatus !== 'ALL' &&
      item.custodyStatus !== filters.custodyStatus
    ) {
      return false
    }
    if (
      filters.ownerType &&
      filters.ownerType !== 'ALL' &&
      item.currentOwnerType !== filters.ownerType
    ) {
      return false
    }
    if (!normalizedQuery) return true
    return (
      item.title.toLowerCase().includes(normalizedQuery) ||
      item.artist.name.toLowerCase().includes(normalizedQuery) ||
      item.currentOwnerName.toLowerCase().includes(normalizedQuery) ||
      item.currentLocation.toLowerCase().includes(normalizedQuery)
    )
  })

  return { summary, artworks: filtered }
}

export async function updateArtworkPosition(
  artworkId: string,
  actorId: string,
  input: { custodyStatus: CustodyStatus; currentLocation: string }
) {
  const existing = await prisma.artwork.findUnique({
    where: { id: artworkId },
    select: { id: true, title: true },
  })
  if (!existing) {
    throw new AppError('Artwork not found', 404, 'ARTWORK_NOT_FOUND')
  }

  const updated = await prisma.artwork.update({
    where: { id: artworkId },
    data: {
      custodyStatus: input.custodyStatus,
      currentLocation: input.currentLocation.trim(),
    },
    include: BACKOFFICE_PROVENANCE_INCLUDE,
  })

  logActivityAsync({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'ARTWORK_POSITION_UPDATED',
    entityType: 'ARTWORK',
    entityId: updated.id,
    summary: `Backoffice updated custody position for "${updated.title}": ${input.custodyStatus} (${input.currentLocation.trim()})`,
    metadata: {
      custodyStatus: input.custodyStatus,
      currentLocation: input.currentLocation.trim(),
    },
  })

  return projectArtworkProvenanceRecord(updated)
}
