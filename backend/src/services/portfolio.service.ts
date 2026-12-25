import type { AskStatus } from '@prisma/client'
import { env } from '../config/env'
import { AppError } from '../utils/AppError'
import { prisma } from '../utils/prisma'
import { maskPersonName, maskWalletAddress } from '../utils/serializers'
import { logActivityAsync } from './audit.service'
import {
  formatCollectorPositionLabel,
  type RoyaltyDistributionResult,
} from './royalty.service'

export async function getCollectorPortfolio(userId: string) {
  const [
    user,
    ownedArtworks,
    ownershipRecords,
    buyerTransactions,
    sellerTransactions,
    allTransactions,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        stellarPublicKey: true,
      },
    }),
    prisma.artwork.findMany({
      where: {
        currentOwnerId: userId,
      },
      select: {
        id: true,
        artistId: true,
        currentOwnerType: true,
        currentOwnerId: true,
        title: true,
        medium: true,
        year: true,
        dimension: true,
        uniqueness: true,
        artMovement: true,
        imageUrl: true,
        askStatus: true,
        isLockedForTransaction: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        artist: { select: { id: true, name: true, slug: true } },
        certificate: true,
        ownershipHistory: {
          orderBy: { collectorPosition: 'asc' },
          select: {
            collectorPosition: true,
            previousOwnerLabel: true,
            transactionId: true,
            currentRoyaltyPercent: true,
            acquiredAt: true,
            ownerId: true,
            owner: {
              select: {
                id: true,
                fullName: true,
                stellarPublicKey: true,
              },
            },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.ownershipHistory.findMany({
      where: { ownerId: userId },
      include: {
        artwork: {
          select: {
            id: true,
            title: true,
            imageUrl: true,
            askStatus: true,
            isLockedForTransaction: true,
            artist: { select: { name: true } },
          },
        },
      },
      orderBy: { acquiredAt: 'desc' },
    }),
    prisma.transaction.findMany({
      where: {
        quotation: { buyerId: userId },
      },
      include: {
        quotation: {
          select: {
            id: true,
            quotationCode: true,
            currency: true,
            artwork: { select: { id: true, title: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.transaction.findMany({
      where: {
        quotation: { sellerId: userId },
      },
      select: {
        id: true,
        orderId: true,
        agreedPrice: true,
        currency: true,
        paymentStatus: true,
        settlementStatus: true,
        settlementTxHash: true,
        royaltyBreakdown: true,
        createdAt: true,
        quotation: {
          select: {
            id: true,
            quotationCode: true,
            currency: true,
            artwork: { select: { id: true, title: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.transaction.findMany({
      select: {
        id: true,
        orderId: true,
        currency: true,
        paymentStatus: true,
        settlementStatus: true,
        settlementTxHash: true,
        stellarTxHash: true,
        royaltyBreakdown: true,
        createdAt: true,
        quotation: {
          select: {
            quotationCode: true,
            artwork: { select: { id: true, title: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ])

  const royaltyReceipts: Array<{
    transactionId: string
    orderId: string
    artworkId: string
    artworkTitle: string
    currency: string
    amount: number
    royaltyPercent: number
    rateMechanism: string
    status: 'PENDING' | 'SETTLED' | 'SUCCEEDED' | 'FAILED_RETRYABLE'
    settlementTxHash: string | null
    date: Date
  }> = []

  for (const tx of allTransactions) {
    const breakdown = tx.royaltyBreakdown as unknown as RoyaltyDistributionResult | null
    const shares = breakdown?.collectorRoyalties ?? []
    for (const share of shares) {
      if (share.ownerId === userId) {
        royaltyReceipts.push({
          transactionId: tx.id,
          orderId: tx.orderId,
          artworkId: tx.quotation.artwork.id,
          artworkTitle: tx.quotation.artwork.title,
          currency: tx.currency,
          amount: Number(share.amount),
          royaltyPercent: Number(share.royaltyPercent),
          rateMechanism: share.rateMechanism,
          status: tx.settlementStatus,
          settlementTxHash: tx.settlementTxHash,
          date: tx.createdAt,
        })
      }
    }
  }

  const isSettledStatus = (status: string) =>
    status === 'SETTLED' || status === 'SUCCEEDED'

  const accumulatedRoyalty = Number(
    royaltyReceipts
      .filter((r) => isSettledStatus(r.status))
      .reduce((acc, r) => acc + r.amount, 0)
      .toFixed(2)
  )

  const pendingRoyaltyDistribution = Number(
    royaltyReceipts
      .filter((r) => !isSettledStatus(r.status))
      .reduce((acc, r) => acc + r.amount, 0)
      .toFixed(2)
  )

  const walletHistory = [
    ...buyerTransactions.map((tx) => ({
      id: `out-${tx.id}`,
      direction: 'OUTGOING' as const,
      label: `Escrow Purchase · ${tx.quotation.artwork.title}`,
      orderId: tx.orderId,
      amount: Number(tx.totalAmount),
      currency: tx.currency,
      status: tx.paymentStatus,
      txHash: tx.stellarTxHash,
      date: tx.createdAt,
    })),
    ...sellerTransactions.map((tx) => {
      const bd = tx.royaltyBreakdown as unknown as RoyaltyDistributionResult | null
      return {
        id: `in-${tx.id}`,
        direction: 'INCOMING' as const,
        label: `Sale Proceeds · ${tx.quotation.artwork.title}`,
        orderId: tx.orderId,
        amount: Number(bd?.netSellerProceeds ?? bd?.sellerAmount ?? tx.agreedPrice),
        currency: tx.currency,
        status: tx.settlementStatus,
        txHash: tx.settlementTxHash,
        date: tx.createdAt,
      }
    }),
    ...royaltyReceipts.map((r) => ({
      id: `roy-${r.transactionId}`,
      direction: 'ROYALTY_RECEIPTS' as const,
      label: `Royalty (${r.royaltyPercent}%) · ${r.artworkTitle}`,
      orderId: r.orderId,
      amount: r.amount,
      currency: r.currency,
      status: r.status,
      txHash: r.settlementTxHash,
      date: r.date,
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  const availableWalletProceeds = walletHistory
    .filter((w) => w.direction !== 'OUTGOING' && isSettledStatus(w.status))
    .reduce((acc, w) => acc + w.amount, 0)
  const pendingWalletProceeds = walletHistory
    .filter((w) => w.direction !== 'OUTGOING' && !isSettledStatus(w.status))
    .reduce((acc, w) => acc + w.amount, 0)

  const collectorDisplayOrders = new Map(
    ownedArtworks.map((art) => {
      const matchingTx =
        buyerTransactions.find(
          (tx) =>
            tx.quotation.artwork.id === art.id && tx.paymentStatus === 'PAYMENT_VERIFIED'
        ) ?? buyerTransactions.find((tx) => tx.quotation.artwork.id === art.id)
      const latestOwnerHistory = [...art.ownershipHistory]
        .reverse()
        .find((h) => h.ownerId === userId)

      const acquisitionDate =
        latestOwnerHistory?.acquiredAt ??
        matchingTx?.createdAt ??
        art.certificate?.ownershipTransferDate ??
        art.updatedAt
      const certificateStatus = art.certificate?.status ?? 'PENDING_ISSUANCE'

      let ownershipStatus = 'VERIFIED_OWNER'
      let ownershipBadge =
        certificateStatus === 'VERIFIED'
          ? 'OWNED · CERTIFICATE VERIFIED'
          : 'OWNED · IN VAULT'
      if (art.isLockedForTransaction) {
        ownershipStatus = 'IN_SETTLEMENT'
        ownershipBadge = 'OWNED · IN SETTLEMENT'
      }

      const collectorPosition = latestOwnerHistory?.collectorPosition ?? 1
      const collectorPositionLabel = formatCollectorPositionLabel(collectorPosition)
      const royaltyEntitlementPercent = Number(
        latestOwnerHistory?.currentRoyaltyPercent ??
          env.DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT
      )

      return [
        art.id,
        {
          acquisitionDate,
          certificateStatus,
          ownershipStatus,
          ownershipBadge,
          collectorPosition,
          collectorPositionLabel,
          royaltyEntitlementPercent,
        },
      ] as const
    })
  )

  const recordArtworkIds = new Set(ownershipRecords.map((r) => r.artworkId))
  const entitledPositions = [
    ...ownershipRecords.map((r) => ({
      id: r.id,
      artworkId: r.artworkId,
      artworkTitle: r.artwork.title,
      collectorPosition: r.collectorPosition,
      collectorPositionLabel: formatCollectorPositionLabel(r.collectorPosition),
      rateMechanism:
        r.collectorPosition === 1
          ? ('FIXED_RATE' as const)
          : ('PROGRESSIVE_REDUCTION' as const),
      royaltyPercent: Number(r.currentRoyaltyPercent),
      reductionPercent: Number(r.reductionPercent),
      acquiredAt: r.acquiredAt,
      enrollmentStatus: 'Enrolled' as const,
    })),
    ...ownedArtworks
      .filter((art) => !recordArtworkIds.has(art.id))
      .map((art) => {
        const meta = collectorDisplayOrders.get(art.id)!
        return {
          id: `owned-${art.id}`,
          artworkId: art.id,
          artworkTitle: art.title,
          collectorPosition: meta.collectorPosition,
          collectorPositionLabel: meta.collectorPositionLabel,
          rateMechanism:
            meta.collectorPosition === 1
              ? ('FIXED_RATE' as const)
              : ('PROGRESSIVE_REDUCTION' as const),
          royaltyPercent: meta.royaltyEntitlementPercent,
          reductionPercent: Math.max(
            0,
            Number(
              (
                env.DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT -
                meta.royaltyEntitlementPercent
              ).toFixed(2)
            )
          ),
          acquiredAt: meta.acquisitionDate,
          enrollmentStatus: 'Enrolled' as const,
        }
      }),
  ].sort((a, b) => a.collectorPosition - b.collectorPosition)

  const primaryPosition = entitledPositions[0] ?? null
  const isEnrolled = entitledPositions.length > 0

  return {
    ownedArtworks: ownedArtworks.map((art) => {
      const prdFields = collectorDisplayOrders.get(art.id)!
      return {
        ...art,
        ...prdFields,
        maskedProvenance: [
          {
            stage: 'ORIGINAL_ARTIST',
            label: art.artist.name,
            sublabel: 'Original Studio Creation',
            maskedWallet: null,
            timestamp: art.createdAt,
          },
          ...art.ownershipHistory.map((h) => ({
            stage:
              h.collectorPosition === 1
                ? 'INITIAL_OWNERSHIP'
                : h.ownerId === userId
                  ? 'CURRENT_OWNERSHIP'
                  : 'PREVIOUS_TRANSFER',
            collectorPosition: h.collectorPosition,
            label:
              h.ownerId === userId
                ? `${user?.fullName || 'You'} (Current Holder)`
                : `Collector #${String(h.collectorPosition).padStart(2, '0')} · ${maskPersonName(h.owner.fullName)}`,
            sublabel: h.previousOwnerLabel || 'Verified Provenance Transfer',
            maskedWallet: maskWalletAddress(h.owner.stellarPublicKey),
            royaltyPercent: Number(h.currentRoyaltyPercent),
            timestamp: h.acquiredAt,
            transactionId: h.transactionId,
          })),
        ],
      }
    }),
    entitlementSummary: {
      royaltyEligibility: isEnrolled,
      enrollmentStatus: isEnrolled ? ('Enrolled' as const) : ('Not Yet Enrolled' as const),
      royaltyWeight: primaryPosition
        ? `${primaryPosition.collectorPositionLabel} — ${primaryPosition.royaltyPercent.toFixed(2)}%${
            primaryPosition.collectorPosition === 1 ? ' (Fixed Rate)' : ''
          }`
        : 'Acquire First Provenance Artwork',
      accumulatedRoyalty,
      pendingDistribution: pendingRoyaltyDistribution,
      availableBalance: accumulatedRoyalty,
      currency: 'XLM',
      entitledPositions,
    },
    royaltyRecords: ownershipRecords,
    royaltyReceipts,
    walletSummary: {
      connectedAddress: user?.stellarPublicKey ?? null,
      currency: 'XLM',
      totalBalance: Number((availableWalletProceeds + pendingWalletProceeds).toFixed(2)),
      availableBalance: Number(availableWalletProceeds.toFixed(2)),
      pendingBalance: Number(pendingWalletProceeds.toFixed(2)),
      transactions: walletHistory,
    },
    buyerTransactions,
  }
}

export async function getCollectorGalleries(userId: string) {
  const portfolio = await getCollectorPortfolio(userId)
  return portfolio.ownedArtworks
}

export async function getCollectorEntitlement(userId: string) {
  const portfolio = await getCollectorPortfolio(userId)
  return {
    entitlementSummary: portfolio.entitlementSummary,
    royaltyRecords: portfolio.royaltyRecords,
    royaltyReceipts: portfolio.royaltyReceipts,
  }
}

export async function toggleArtworkAsk(
  userId: string,
  artworkId: string,
  askStatus: AskStatus
) {
  const artwork = await prisma.artwork.findUnique({
    where: { id: artworkId },
    select: {
      id: true,
      title: true,
      currentOwnerType: true,
      currentOwnerId: true,
      isLockedForTransaction: true,
      askStatus: true,
    },
  })

  if (!artwork) {
    throw new AppError('Artwork not found', 404, 'ARTWORK_NOT_FOUND')
  }

  if (artwork.currentOwnerType !== 'COLLECTOR' || artwork.currentOwnerId !== userId) {
    throw new AppError(
      'Only the current Collector owner can toggle Artwork Ask status',
      403,
      'FORBIDDEN'
    )
  }

  if (artwork.isLockedForTransaction) {
    throw new AppError(
      'ASK status cannot be changed while this artwork has an active settlement transaction',
      409,
      'ARTWORK_LOCKED_IN_TRANSACTION'
    )
  }

  const updated = await prisma.artwork.update({
    where: { id: artworkId },
    data: { askStatus },
    include: {
      artist: { select: { id: true, name: true, slug: true } },
      certificate: true,
    },
  })

  logActivityAsync({
    actorId: userId,
    actorRole: 'COLLECTOR',
    action: 'ASK_STATUS_TOGGLED',
    entityType: 'ARTWORK',
    entityId: updated.id,
    summary: `Collector toggled ASK status for "${artwork.title}" to ${askStatus}`,
  })

  return updated
}
