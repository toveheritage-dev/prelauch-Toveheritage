import { randomBytes } from 'node:crypto'
import type { Prisma, UserRole } from '@prisma/client'
import { StrKey } from '@stellar/stellar-sdk'
import { env } from '../config/env'
import { AppError } from '../utils/AppError'
import { prisma } from '../utils/prisma'
import { maskPersonName } from '../utils/serializers'
import { logActivityAsync } from './audit.service'
import {
  calculateRoyaltyDistribution,
  formatOrdinalCollectorSequence,
  type RoyaltyDistributionResult,
} from './royalty.service'
import {
  calculateContractBreakdown,
  resolveValidatedPayoutPlan,
  type ValidatedPayoutPlan,
} from './soroban.service'
import {
  deriveCertificateAssetCode,
  executeAtomicDistributionOnHorizon,
  executeCombinedSettlementAndCertificateOnHorizon,
  formatQuotationShortCode,
  getBackofficeStellarHealth,
  getPublicThWalletKey,
  getStellarNetworkPassphrase,
  issueDigitalCertificate,
  verifyBackofficeSettlementTxOnHorizon,
  verifyIncomingPaymentOnHorizon,
  buildUnsignedEscrowSettlementXdr,
  type CertificateMintResult,
  type HorizonVerifyClient,
} from './stellar.service'

const TRANSACTION_DETAIL_INCLUDE = {
  quotation: {
    select: {
      id: true,
      quotationCode: true,
      artworkId: true,
      buyerId: true,
      sellerId: true,
      sellerArtistId: true,
      isGalleryCollab: true,
      galleryName: true,
      sellerSplitPct: true,
      gallerySplitPct: true,
      settlementMode: true,
      status: true,
      artwork: {
        select: {
          id: true,
          title: true,
          imageUrl: true,
          currentOwnerType: true,
          currentOwnerId: true,
          isLockedForTransaction: true,
          artist: { select: { id: true, name: true, slug: true, stellarPublicKey: true } },
          certificate: true,
          ownershipHistory: {
            orderBy: { collectorPosition: 'asc' },
            select: {
              ownerId: true,
              collectorPosition: true,
              transactionId: true,
              baseRoyaltyPercent: true,
              owner: {
                select: { id: true, fullName: true, stellarPublicKey: true },
              },
            },
          },
        },
      },
      buyer: {
        select: { id: true, fullName: true, email: true, country: true, stellarPublicKey: true },
      },
      seller: {
        select: { id: true, fullName: true, email: true, stellarPublicKey: true },
      },
      sellerArtist: {
        select: { id: true, name: true, slug: true, stellarPublicKey: true },
      },
    },
  },
} as const

function generateOrderId(): string {
  return `TH-ORD-${new Date().getFullYear()}-${randomBytes(3).toString('hex').toUpperCase()}`
}

async function validateQuotationCheckoutEligibility(quotationId: string) {
  const quotation = await prisma.quotation.findUnique({
    where: { id: quotationId },
    select: {
      id: true,
      quotationCode: true,
      artworkId: true,
      buyerId: true,
      sellerId: true,
      sellerArtistId: true,
      sellerWalletAddress: true,
      status: true,
      agreedPrice: true,
      shippingFee: true,
      shippingFeeRecipient: true,
      artistRoyaltyPercent: true,
      artistRoyaltyAmount: true,
      collectorRoyaltyPercent: true,
      collectorRoyaltyAmount: true,
      platformFeePercent: true,
      applicableFees: true,
      estimatedGasFee: true,
      totalPayment: true,
      currency: true,
      isGalleryCollab: true,
      galleryName: true,
      galleryWalletAddress: true,
      sellerSplitPct: true,
      gallerySplitPct: true,
      settlementMode: true,
      expirationDate: true,
      buyer: { select: { id: true, fullName: true, email: true, country: true, stellarPublicKey: true } },
      seller: { select: { id: true, fullName: true, email: true, stellarPublicKey: true } },
      sellerArtist: { select: { id: true, name: true, stellarPublicKey: true } },
      artwork: {
        select: {
          id: true,
          artistId: true,
          title: true,
          currentOwnerType: true,
          currentOwnerId: true,
          isLockedForTransaction: true,
          artist: { select: { id: true, name: true, slug: true, stellarPublicKey: true } },
          ownershipHistory: {
            orderBy: { collectorPosition: 'asc' },
            select: {
              ownerId: true,
              collectorPosition: true,
              transactionId: true,
              baseRoyaltyPercent: true,
              owner: {
                select: { id: true, fullName: true, stellarPublicKey: true },
              },
            },
          },
          certificate: true,
        },
      },
      transaction: true,
    },
  })

  if (!quotation) {
    throw new AppError('Quotation not found', 404, 'QUOTATION_NOT_FOUND')
  }

  const competingActiveTx = await prisma.transaction.findFirst({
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

  if (
    quotation.expirationDate <= new Date() &&
    quotation.status !== 'ACCEPTED' &&
    quotation.status !== 'COMPLETED'
  ) {
    void prisma.quotation
      .update({
        where: { id: quotation.id },
        data: { status: 'EXPIRED' },
      })
      .catch(() => {})
    throw new AppError('Quotation has expired and cannot be checked out', 400, 'QUOTATION_EXPIRED')
  }

  if (quotation.status === 'COMPLETED' || quotation.transaction?.paymentStatus === 'PAYMENT_VERIFIED') {
    throw new AppError(
      'This quotation has already been settled and completed',
      409,
      'PAYMENT_ALREADY_VERIFIED'
    )
  }

  if (quotation.status !== 'ACCEPTED') {
    throw new AppError(
      'Quotation must be ACCEPTED by the buyer before checkout',
      400,
      'QUOTATION_NOT_ACCEPTED'
    )
  }

  if (quotation.expirationDate <= new Date() && !quotation.transaction?.stellarTxHash) {
    throw new AppError('Quotation expiration window has elapsed before payment', 400, 'QUOTATION_EXPIRED')
  }

  const issuerMatchesCurrentOwner =
    (quotation.artwork.currentOwnerType === 'ARTIST' && quotation.sellerId === null) ||
    (quotation.artwork.currentOwnerType === 'COLLECTOR' &&
      quotation.sellerId === quotation.artwork.currentOwnerId)

  if (!issuerMatchesCurrentOwner) {
    throw new AppError(
      'Artwork ownership has changed since this quotation was issued',
      409,
      'OWNER_CHANGED'
    )
  }

  if (quotation.artwork.isLockedForTransaction && !quotation.transaction) {
    throw new AppError(
      'Artwork is currently locked by another active settlement transaction',
      409,
      'ARTWORK_LOCKED'
    )
  }

  if (competingActiveTx) {
    throw new AppError(
      `Artwork is locked in another active order (${competingActiveTx.orderId})`,
      409,
      'COMPETING_ACTIVE_TRANSACTION'
    )
  }

  return quotation
}

export const ARCHIVED_ORDER_LOG_PREFIX = '[ARCHIVED_LEGACY_ESCROW]'

export async function initiateTransaction(
  buyerId: string,
  input: {
    quotationId: string
    buyerWallet?: string
  }
) {
  const quotation = await validateQuotationCheckoutEligibility(input.quotationId)

  if (quotation.buyerId !== buyerId) {
    throw new AppError('Only the designated quotation buyer may checkout', 403, 'FORBIDDEN')
  }

  const buyerWallet =
    input.buyerWallet || quotation.buyer.stellarPublicKey || 'PENDING_BUYER_STELLAR_KEY'
  const sellerWallet =
    quotation.seller?.stellarPublicKey ||
    quotation.artwork.artist.stellarPublicKey ||
    quotation.sellerArtist?.stellarPublicKey ||
    getPublicThWalletKey()

  const isPrimarySale = quotation.sellerId === null && quotation.artwork.ownershipHistory.length === 0

  const contractBreakdown = await calculateContractBreakdown({
    agreedPrice: Number(quotation.agreedPrice),
    shippingFee: Number(quotation.shippingFee ?? 0),
    shippingFeeRecipient: quotation.shippingFeeRecipient ?? 'SELLER',
    currency: (quotation.currency as 'XLM' | 'USDC') || 'XLM',
    settlementMode: quotation.settlementMode,
    isPrimarySale,
    sellerId: quotation.sellerId ?? `ARTIST:${quotation.artwork.artistId}`,
    sellerPublicKey: sellerWallet,
    isGalleryCollab: quotation.isGalleryCollab,
    sellerSplitPct: Number(quotation.sellerSplitPct),
    gallerySplitPct: Number(quotation.gallerySplitPct),
    ownershipHistory: quotation.artwork.ownershipHistory.map((h) => ({
      ownerId: h.ownerId,
      ownerName: h.owner.fullName,
      stellarPublicKey: h.owner.stellarPublicKey,
      collectorPosition: h.collectorPosition,
      baseRoyaltyPercent: Number(h.baseRoyaltyPercent),
    })),
  })

  const payoutPlan = await resolveValidatedPayoutPlan({
    breakdown: contractBreakdown,
    settlementMode: quotation.settlementMode,
    sellerWallet,
    galleryWallet: quotation.galleryWalletAddress,
    galleryName: quotation.galleryName,
    artistWallet: quotation.artwork.artist.stellarPublicKey,
    artistName: quotation.artwork.artist.name,
    sellerName:
      quotation.seller?.fullName ||
      quotation.sellerArtist?.name ||
      quotation.artwork.artist.name,
  })

  const enrichedBreakdown = {
    ...contractBreakdown,
    payoutPlan,
  }

  const batchResult = await prisma.$transaction([
    prisma.quotation.update({
      where: { id: quotation.id },
      data: {
        artistRoyaltyPercent: contractBreakdown.artistRoyaltyPercent,
        artistRoyaltyAmount: contractBreakdown.artistRoyaltyAmount,
        collectorRoyaltyPercent: contractBreakdown.collectorRoyaltyPercent,
        collectorRoyaltyAmount: contractBreakdown.totalCollectorRoyalties,
        platformFeePercent: contractBreakdown.platformFeePercent,
        applicableFees: contractBreakdown.platformFee,
        estimatedGasFee: contractBreakdown.gasFeeEstimate,
        totalPayment: contractBreakdown.totalPayment,
        breakdownSnapshot: enrichedBreakdown as unknown as Prisma.InputJsonValue,
      },
    }),
    quotation.transaction
      ? prisma.transaction.update({
          where: { id: quotation.transaction.id },
          data: {
            buyerWallet,
            sellerWallet,
            agreedPrice: contractBreakdown.artworkPrice,
            shippingFee: contractBreakdown.shippingFee,
            shippingFeeRecipient: contractBreakdown.shippingFeeRecipient,
            artistRoyaltyPercent: contractBreakdown.artistRoyaltyPercent,
            artistRoyaltyAmount: contractBreakdown.artistRoyaltyAmount,
            collectorRoyaltyPercent: contractBreakdown.collectorRoyaltyPercent,
            collectorRoyaltyAmount: contractBreakdown.totalCollectorRoyalties,
            platformFeePercent: contractBreakdown.platformFeePercent,
            applicableFees: contractBreakdown.platformFee,
            estimatedGasFee: contractBreakdown.gasFeeEstimate,
            totalAmount: contractBreakdown.totalPayment,
            settlementMode: quotation.settlementMode,
            isGalleryCollab: quotation.isGalleryCollab,
            galleryName: quotation.galleryName,
            galleryWallet: quotation.galleryWalletAddress,
            sellerSplitPct: contractBreakdown.sellerSplitPct,
            gallerySplitPct: contractBreakdown.gallerySplitPct,
            sellerNetAmount: contractBreakdown.netSellerProceeds,
            galleryNetAmount: contractBreakdown.netGalleryProceeds,
            royaltyBreakdown: enrichedBreakdown as unknown as Prisma.InputJsonValue,
          },
          include: TRANSACTION_DETAIL_INCLUDE,
        })
      : prisma.transaction.create({
          data: {
            orderId: generateOrderId(),
            quotationId: quotation.id,
            buyerWallet,
            thEscrowWallet: getPublicThWalletKey(),
            sellerWallet,
            agreedPrice: contractBreakdown.artworkPrice,
            shippingFee: contractBreakdown.shippingFee,
            shippingFeeRecipient: contractBreakdown.shippingFeeRecipient,
            artistRoyaltyPercent: contractBreakdown.artistRoyaltyPercent,
            artistRoyaltyAmount: contractBreakdown.artistRoyaltyAmount,
            collectorRoyaltyPercent: contractBreakdown.collectorRoyaltyPercent,
            collectorRoyaltyAmount: contractBreakdown.totalCollectorRoyalties,
            platformFeePercent: contractBreakdown.platformFeePercent,
            applicableFees: contractBreakdown.platformFee,
            estimatedGasFee: contractBreakdown.gasFeeEstimate,
            totalAmount: contractBreakdown.totalPayment,
            currency: quotation.currency,
            settlementMode: quotation.settlementMode,
            isGalleryCollab: quotation.isGalleryCollab,
            galleryName: quotation.galleryName,
            galleryWallet: quotation.galleryWalletAddress,
            sellerSplitPct: contractBreakdown.sellerSplitPct,
            gallerySplitPct: contractBreakdown.gallerySplitPct,
            sellerNetAmount: contractBreakdown.netSellerProceeds,
            galleryNetAmount: contractBreakdown.netGalleryProceeds,
            orderStatus: 'PENDING',
            paymentStatus: 'PENDING_PAYMENT',
            settlementStatus: 'PENDING',
            certificateDeliveryStatus: 'PENDING',
            royaltyBreakdown: enrichedBreakdown as unknown as Prisma.InputJsonValue,
          },
          include: TRANSACTION_DETAIL_INCLUDE,
        }),
  ])

  const txRecord = batchResult[1] as Prisma.TransactionGetPayload<{
    include: typeof TRANSACTION_DETAIL_INCLUDE
  }>

  logActivityAsync({
    actorId: buyerId,
    actorRole: 'COLLECTOR',
    actorName: quotation.buyer.fullName,
    action: 'CHECKOUT_INITIATED',
    entityType: 'TRANSACTION',
    entityId: txRecord.id,
    summary: `Checkout order ${txRecord.orderId} initialized for ${quotation.quotationCode} (${contractBreakdown.contractSource})`,
  })

  return txRecord
}

export async function verifyIncomingPayment(
  userId: string,
  role: UserRole,
  input: { quotationId: string; txHash: string },
  options?: { horizonClient?: HorizonVerifyClient }
) {
  const normalizedTxHash = input.txHash.trim().toLowerCase()

  const [existingTxByHash, existingDistByHash, existingMintByHash, quotation] =
    await Promise.all([
      prisma.transaction.findUnique({
        where: { stellarTxHash: normalizedTxHash },
        select: { id: true },
      }),
      prisma.transaction.findUnique({
        where: { settlementTxHash: normalizedTxHash },
        select: { id: true },
      }),
      prisma.digitalCertificate.findUnique({
        where: { mintTxHash: normalizedTxHash },
        select: { id: true },
      }),
      validateQuotationCheckoutEligibility(input.quotationId),
    ])

  if (existingTxByHash || existingDistByHash || existingMintByHash) {
    throw new AppError(
      'This Stellar transaction hash has already been claimed by another record (replay rejected)',
      409,
      'TX_HASH_ALREADY_USED'
    )
  }

  if (role !== 'BACKOFFICE' && quotation.buyerId !== userId) {
    throw new AppError(
      'Only the quotation buyer or Backoffice can verify Stellar payment',
      403,
      'FORBIDDEN'
    )
  }

  const thEscrowWallet = getPublicThWalletKey()
  const shortCode = formatQuotationShortCode(quotation.id, quotation.quotationCode)
  const legacyShortId = quotation.id.slice(0, 28)

  const targetOrderId = quotation.transaction?.orderId ?? generateOrderId()
  const priorHistory = filterOwnershipHistoryBeforeOrder({
    ownershipHistory: quotation.artwork.ownershipHistory,
    orderId: targetOrderId,
    buyerId: quotation.buyerId,
    sellerId: quotation.sellerId,
    currentOwnerId: quotation.artwork.currentOwnerId,
  })

  const isPrimarySale = quotation.sellerId === null && priorHistory.length === 0
  const contractBreakdown = await calculateContractBreakdown({
    agreedPrice: Number(quotation.agreedPrice),
    shippingFee: Number(quotation.shippingFee ?? 0),
    shippingFeeRecipient: quotation.shippingFeeRecipient ?? 'SELLER',
    currency: (quotation.currency as 'XLM' | 'USDC') || 'XLM',
    settlementMode: quotation.settlementMode,
    isPrimarySale,
    sellerId: quotation.sellerId ?? `ARTIST:${quotation.artwork.artistId}`,
    sellerPublicKey: quotation.sellerWalletAddress,
    isGalleryCollab: quotation.isGalleryCollab,
    sellerSplitPct: Number(quotation.sellerSplitPct),
    gallerySplitPct: Number(quotation.gallerySplitPct),
    ownershipHistory: priorHistory.map((h) => ({
      ownerId: h.ownerId,
      ownerName: h.owner.fullName,
      stellarPublicKey: h.owner.stellarPublicKey,
      collectorPosition: h.collectorPosition,
      baseRoyaltyPercent: Number(h.baseRoyaltyPercent),
    })),
  })

  const persistedPlan = (
    quotation.transaction?.royaltyBreakdown as { payoutPlan?: ValidatedPayoutPlan } | null
  )?.payoutPlan

  const verified = await verifyIncomingPaymentOnHorizon({
    txHash: normalizedTxHash,
    expectedDestination: thEscrowWallet,
    expectedAmount: contractBreakdown.totalPayment,
    expectedOperations: persistedPlan?.operations?.map((op) => ({
      destination: op.destination,
      amount: op.amount,
    })),
    expectedMemoOptions: Array.from(new Set([quotation.quotationCode, shortCode, legacyShortId])),
    horizonClient: options?.horizonClient,
  })

  const certId =
    quotation.artwork.certificate?.certificateId ||
    `#COA-TH-${quotation.artworkId.slice(-6).toUpperCase()}`

  // Instant Digital Certificate issuance & VERIFIED provenance commit:
  // If TH_WALLET_SECRET_KEY is configured and buyer authorized Trustline, immediately issue SEP-41 token tx.
  // Otherwise, anchor certificate proof directly to the verified multi-op settlement TX hash.
  let certDeliveryStatus: 'SUCCEEDED' | 'FAILED_RETRYABLE' = 'SUCCEEDED'
  let certTxHash = verified.txHash
  let certMintOverride: CertificateMintResult = {
    tokenStandard: 'SEP-41',
    network: env.STELLAR_NETWORK === 'PUBLIC' ? 'Stellar Public' : 'Stellar Testnet',
    contractAddress: thEscrowWallet,
    tokenId: deriveCertificateAssetCode(quotation.artworkId),
    issuer: 'Tove Heritage',
    mintTxHash: verified.txHash,
  }
  let blockchainErrorLog: string | null = null

  const hasValidEscrowSecret =
    Boolean(env.TH_WALLET_SECRET_KEY) &&
    StrKey.isValidEd25519SecretSeed(env.TH_WALLET_SECRET_KEY!)

  if (hasValidEscrowSecret && !options?.horizonClient) {
    try {
      const issued = await issueDigitalCertificate({
        artworkId: quotation.artworkId,
        certificateId: certId,
        buyerPublicKey: verified.buyerWallet,
      })
      certMintOverride = issued
      certTxHash = issued.mintTxHash
    } catch (certErr) {
      // Fallback cleanly to buyer's verified on-chain settlement/COA proof if trustline was skipped,
      // keeping instantaneous VERIFIED ownership usable while logging notice.
      blockchainErrorLog =
        certErr instanceof Error ? `[Certificate Note] ${certErr.message}` : null
    }
  }

  const now = new Date()
  const payoutPlanSnapshot =
    persistedPlan ??
    (await resolveValidatedPayoutPlan({
      breakdown: contractBreakdown,
      settlementMode: quotation.settlementMode,
      sellerWallet: quotation.sellerWalletAddress,
      galleryWallet: quotation.galleryWalletAddress,
      galleryName: quotation.galleryName,
      artistWallet: quotation.artwork.artist.stellarPublicKey,
      artistName: quotation.artwork.artist.name,
      sellerName:
        quotation.seller?.fullName ||
        quotation.sellerArtist?.name ||
        quotation.artwork.artist.name,
      verifyDestinationsOnHorizon: false,
    }))

  const isImmediateSettlement = quotation.settlementMode === 'IMMEDIATE'
  const nextSettlementStatus = isImmediateSettlement ? 'SETTLED' : 'PENDING'
  const nextSettlementTxHash = isImmediateSettlement ? verified.txHash : null

  const enrichedBreakdown = {
    ...contractBreakdown,
    payoutPlan: payoutPlanSnapshot,
  }

  const { ops: ownershipOps } = buildAtomicOwnershipTransferOps({
    orderId: targetOrderId,
    thEscrowWallet,
    currency: quotation.currency,
    quotation,
    royaltyBreakdown: contractBreakdown,
    lockArtwork: false,
    certificateOverride: {
      mintResult: certMintOverride,
      status: 'VERIFIED',
    },
  })

  const batchResults = await prisma.$transaction([
    ...ownershipOps,
    prisma.quotation.update({
      where: { id: quotation.id },
      data: {
        status: 'COMPLETED',
        artistRoyaltyPercent: contractBreakdown.artistRoyaltyPercent,
        artistRoyaltyAmount: contractBreakdown.artistRoyaltyAmount,
        collectorRoyaltyPercent: contractBreakdown.collectorRoyaltyPercent,
        collectorRoyaltyAmount: contractBreakdown.totalCollectorRoyalties,
        platformFeePercent: contractBreakdown.platformFeePercent,
        applicableFees: contractBreakdown.platformFee,
        estimatedGasFee: contractBreakdown.gasFeeEstimate,
        totalPayment: contractBreakdown.totalPayment,
        breakdownSnapshot: enrichedBreakdown as unknown as Prisma.InputJsonValue,
      },
    }),
    quotation.transaction
      ? prisma.transaction.update({
          where: { id: quotation.transaction.id },
          data: {
            buyerWallet: verified.buyerWallet,
            thEscrowWallet,
            sellerWallet: quotation.sellerWalletAddress,
            agreedPrice: contractBreakdown.artworkPrice,
            shippingFee: contractBreakdown.shippingFee,
            shippingFeeRecipient: contractBreakdown.shippingFeeRecipient,
            artistRoyaltyPercent: contractBreakdown.artistRoyaltyPercent,
            artistRoyaltyAmount: contractBreakdown.artistRoyaltyAmount,
            collectorRoyaltyPercent: contractBreakdown.collectorRoyaltyPercent,
            collectorRoyaltyAmount: contractBreakdown.totalCollectorRoyalties,
            platformFeePercent: contractBreakdown.platformFeePercent,
            applicableFees: contractBreakdown.platformFee,
            estimatedGasFee: contractBreakdown.gasFeeEstimate,
            totalAmount: contractBreakdown.totalPayment,
            settlementMode: quotation.settlementMode,
            isGalleryCollab: quotation.isGalleryCollab,
            galleryName: quotation.galleryName,
            galleryWallet: quotation.galleryWalletAddress,
            sellerSplitPct: contractBreakdown.sellerSplitPct,
            gallerySplitPct: contractBreakdown.gallerySplitPct,
            sellerNetAmount: contractBreakdown.netSellerProceeds,
            galleryNetAmount: contractBreakdown.netGalleryProceeds,
            stellarTxHash: verified.txHash,
            orderStatus: 'COMPLETED',
            paymentStatus: 'PAYMENT_VERIFIED',
            settlementStatus: nextSettlementStatus,
            settlementTxHash: nextSettlementTxHash,
            certificateDeliveryStatus: certDeliveryStatus,
            certificateTxHash: certTxHash,
            completedAt: now,
            blockchainErrorLog,
            royaltyBreakdown: enrichedBreakdown as unknown as Prisma.InputJsonValue,
          },
          include: TRANSACTION_DETAIL_INCLUDE,
        })
      : prisma.transaction.create({
          data: {
            orderId: targetOrderId,
            quotationId: quotation.id,
            buyerWallet: verified.buyerWallet,
            thEscrowWallet,
            sellerWallet: quotation.sellerWalletAddress,
            agreedPrice: contractBreakdown.artworkPrice,
            shippingFee: contractBreakdown.shippingFee,
            shippingFeeRecipient: contractBreakdown.shippingFeeRecipient,
            artistRoyaltyPercent: contractBreakdown.artistRoyaltyPercent,
            artistRoyaltyAmount: contractBreakdown.artistRoyaltyAmount,
            collectorRoyaltyPercent: contractBreakdown.collectorRoyaltyPercent,
            collectorRoyaltyAmount: contractBreakdown.totalCollectorRoyalties,
            platformFeePercent: contractBreakdown.platformFeePercent,
            applicableFees: contractBreakdown.platformFee,
            estimatedGasFee: contractBreakdown.gasFeeEstimate,
            totalAmount: contractBreakdown.totalPayment,
            currency: quotation.currency,
            settlementMode: quotation.settlementMode,
            isGalleryCollab: quotation.isGalleryCollab,
            galleryName: quotation.galleryName,
            galleryWallet: quotation.galleryWalletAddress,
            sellerSplitPct: contractBreakdown.sellerSplitPct,
            gallerySplitPct: contractBreakdown.gallerySplitPct,
            sellerNetAmount: contractBreakdown.netSellerProceeds,
            galleryNetAmount: contractBreakdown.netGalleryProceeds,
            stellarTxHash: verified.txHash,
            orderStatus: 'COMPLETED',
            paymentStatus: 'PAYMENT_VERIFIED',
            settlementStatus: nextSettlementStatus,
            settlementTxHash: nextSettlementTxHash,
            certificateDeliveryStatus: certDeliveryStatus,
            certificateTxHash: certTxHash,
            completedAt: now,
            blockchainErrorLog,
            royaltyBreakdown: enrichedBreakdown as unknown as Prisma.InputJsonValue,
          },
          include: TRANSACTION_DETAIL_INCLUDE,
        }),
  ])

  const resultTx = batchResults[batchResults.length - 1] as Prisma.TransactionGetPayload<{
    include: typeof TRANSACTION_DETAIL_INCLUDE
  }>

  logActivityAsync({
    actorId: userId,
    actorRole: role,
    action: 'INSTANT_SETTLEMENT_COMPLETED',
    entityType: 'TRANSACTION',
    entityId: resultTx.id,
    summary: `Verified Stellar payment ${verified.txHash.slice(0, 12)}... & transferred COA ${certId} (VERIFIED) for "${quotation.artwork.title}" -> Collector #${contractBreakdown.nextCollectorPosition}`,
    metadata: {
      txHash: verified.txHash,
      certificateTxHash: certTxHash,
      paidAmount: verified.paidAmount,
      collectorPosition: contractBreakdown.nextCollectorPosition,
    },
  })

  return resultTx
}

export async function confirmEscrowFunds(
  actorId: string,
  transactionId: string,
  stellarTxHash: string
) {
  const existing = await prisma.transaction.findUnique({
    where: { id: transactionId },
    select: { id: true, paymentStatus: true, quotationId: true },
  })

  if (!existing) {
    throw new AppError('Transaction not found', 404, 'TRANSACTION_NOT_FOUND')
  }

  if (existing.paymentStatus !== 'PENDING_PAYMENT' && existing.paymentStatus !== 'PAYMENT_FAILED') {
    throw new AppError(
      `Cannot verify escrow funds when payment status is ${existing.paymentStatus}`,
      400,
      'INVALID_PAYMENT_STATE'
    )
  }

  return verifyIncomingPayment(actorId, 'BACKOFFICE', {
    quotationId: existing.quotationId,
    txHash: stellarTxHash.trim(),
  })
}

export function filterOwnershipHistoryBeforeOrder<
  T extends {
    ownerId: string
    collectorPosition: number
    transactionId?: string | null
  },
>(params: {
  ownershipHistory: T[]
  orderId: string
  buyerId: string
  sellerId: string | null
  currentOwnerId: string | null
}): T[] {
  const sorted = [...params.ownershipHistory].sort(
    (a, b) => a.collectorPosition - b.collectorPosition
  )
  const matchedForOrder = sorted.find((h) => h.transactionId === params.orderId)
  if (matchedForOrder) {
    return sorted.filter((h) => h.collectorPosition < matchedForOrder.collectorPosition)
  }

  const lastRow = sorted[sorted.length - 1]
  if (
    lastRow &&
    lastRow.ownerId === params.buyerId &&
    params.currentOwnerId === params.buyerId &&
    params.sellerId !== params.buyerId
  ) {
    return sorted.slice(0, -1)
  }

  return sorted
}

function buildAtomicOwnershipTransferOps(params: {
  orderId: string
  thEscrowWallet: string
  currency?: string | null
  quotation: {
    artworkId: string
    buyerId: string
    sellerId: string | null
    buyer: { fullName: string; country?: string | null }
    seller: { fullName: string } | null
    artwork: {
      title: string
      currentOwnerId: string | null
      artist: { name: string }
      certificate: {
        certificateId: string
        status: string
        transactionId: string | null
      } | null
    }
  }
  royaltyBreakdown: RoyaltyDistributionResult
  lockArtwork: boolean
  certificateOverride?: {
    mintResult: CertificateMintResult
    status: 'ISSUED' | 'VERIFIED'
  }
}) {
  const certId =
    params.quotation.artwork.certificate?.certificateId ||
    `#COA-TH-${params.quotation.artworkId.slice(-6).toUpperCase()}`
  const previousOwnerDisplay = params.quotation.seller
    ? maskPersonName(params.quotation.seller.fullName)
    : `${params.quotation.artwork.artist.name} (Original Artist)`
  const rawFromOwnerName = params.quotation.seller
    ? params.quotation.seller.fullName
    : `${params.quotation.artwork.artist.name} (Original Artist)`
  const rawToOwnerName = params.quotation.buyer.fullName
  const collectorSeqLabel = formatOrdinalCollectorSequence(
    params.royaltyBreakdown.nextCollectorPosition
  )
  const buyerCountry = params.quotation.buyer.country?.trim()
  const nextLocation = buyerCountry
    ? `${buyerCountry} — Collector Custody`
    : 'Collector Custody'
  const snapshotCertTxHash =
    params.certificateOverride?.mintResult.mintTxHash ?? null
  const now = new Date()
  const alreadyOwnedByBuyer =
    params.quotation.artwork.currentOwnerId === params.quotation.buyerId

  const existingCert = params.quotation.artwork.certificate
  const existingCertAlreadyVerifiedForOrder =
    existingCert &&
    existingCert.transactionId === params.orderId &&
    (existingCert.status === 'ISSUED' || existingCert.status === 'VERIFIED')

  const pendingCertSnapshot = {
    artworkTitleSnapshot: params.quotation.artwork.title,
    artistNameSnapshot: params.quotation.artwork.artist.name,
    currentOwnerNameSnapshot: maskPersonName(params.quotation.buyer.fullName),
    previousOwnerNameSnapshot: previousOwnerDisplay,
    transactionId: params.orderId,
    ownershipTransferDate: now,
  }

  const verifiedCertSnapshot = params.certificateOverride
    ? {
        certificateId: certId,
        ...pendingCertSnapshot,
        tokenStandard: params.certificateOverride.mintResult.tokenStandard,
        network: params.certificateOverride.mintResult.network,
        contractAddress: params.certificateOverride.mintResult.contractAddress,
        tokenId: params.certificateOverride.mintResult.tokenId,
        issuer: params.certificateOverride.mintResult.issuer,
        mintTxHash: params.certificateOverride.mintResult.mintTxHash,
        issueDate: now,
        verifiedAt: now,
        status: params.certificateOverride.status,
      }
    : null

  const defaultNetworkLabel =
    env.STELLAR_NETWORK === 'PUBLIC' ? 'Stellar Mainnet' : 'Stellar Testnet'

  const certOp = verifiedCertSnapshot
    ? existingCert
      ? prisma.digitalCertificate.update({
          where: { artworkId: params.quotation.artworkId },
          data: verifiedCertSnapshot,
        })
      : prisma.digitalCertificate.create({
          data: {
            artworkId: params.quotation.artworkId,
            ...verifiedCertSnapshot,
          },
        })
    : existingCert
      ? prisma.digitalCertificate.update({
          where: { artworkId: params.quotation.artworkId },
          data: {
            ...pendingCertSnapshot,
            ...(existingCertAlreadyVerifiedForOrder
              ? {}
              : {
                  mintTxHash: null,
                  issueDate: null,
                  verifiedAt: null,
                  status: 'PENDING_ISSUANCE' as const,
                }),
          },
        })
      : prisma.digitalCertificate.create({
          data: {
            artworkId: params.quotation.artworkId,
            certificateId: certId,
            ...pendingCertSnapshot,
            tokenStandard: 'SEP-41',
            network: defaultNetworkLabel,
            contractAddress: params.thEscrowWallet,
            tokenId: deriveCertificateAssetCode(params.quotation.artworkId),
            issuer: 'Tove Heritage',
            status: 'PENDING_ISSUANCE' as const,
          },
        })

  return {
    certId,
    ops: [
      prisma.user.update({
        where: { id: params.quotation.buyerId },
        data: { role: 'COLLECTOR' },
      }),
      prisma.artwork.update({
        where: { id: params.quotation.artworkId },
        data: {
          currentOwnerType: 'COLLECTOR',
          currentOwnerId: params.quotation.buyerId,
          status: 'SOLD',
          custodyStatus: 'WITH_COLLECTOR',
          currentLocation: nextLocation,
          lastAcquiredAt: now,
          isLockedForTransaction: params.lockArtwork,
          ...(!alreadyOwnedByBuyer ? { askStatus: 'INACTIVE' as const } : {}),
        },
      }),
      prisma.ownershipHistory.upsert({
        where: {
          artworkId_collectorPosition: {
            artworkId: params.quotation.artworkId,
            collectorPosition: params.royaltyBreakdown.nextCollectorPosition,
          },
        },
        update: {
          ownerId: params.quotation.buyerId,
          previousOwnerLabel: previousOwnerDisplay,
          fromOwnerName: rawFromOwnerName,
          toOwnerName: rawToOwnerName,
          collectorSequence: collectorSeqLabel,
          orderId: params.orderId,
          agreedPrice: params.royaltyBreakdown.artworkPrice,
          currency: params.currency ?? 'XLM',
          certificateTxHash: snapshotCertTxHash,
          transferredAt: now,
          transactionId: params.orderId,
          baseRoyaltyPercent: env.DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT,
          currentRoyaltyPercent: params.royaltyBreakdown.nextCollectorInitialPercent,
          reductionPercent: params.royaltyBreakdown.nextCollectorReductionPercent,
          acquiredAt: now,
        },
        create: {
          artworkId: params.quotation.artworkId,
          ownerId: params.quotation.buyerId,
          collectorPosition: params.royaltyBreakdown.nextCollectorPosition,
          previousOwnerLabel: previousOwnerDisplay,
          fromOwnerName: rawFromOwnerName,
          toOwnerName: rawToOwnerName,
          collectorSequence: collectorSeqLabel,
          orderId: params.orderId,
          agreedPrice: params.royaltyBreakdown.artworkPrice,
          currency: params.currency ?? 'XLM',
          certificateTxHash: snapshotCertTxHash,
          transferredAt: now,
          transactionId: params.orderId,
          baseRoyaltyPercent: env.DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT,
          currentRoyaltyPercent: params.royaltyBreakdown.nextCollectorInitialPercent,
          reductionPercent: params.royaltyBreakdown.nextCollectorReductionPercent,
          acquiredAt: now,
        },
      }),
      certOp,
    ] as Prisma.PrismaPromise<unknown>[],
  }
}

function buildSettlementDbCommitOperations(params: {
  txRecord: {
    id: string
    orderId: string
    agreedPrice: Prisma.Decimal
    sellerWallet: string
    thEscrowWallet: string
  }
  quotation: {
    id: string
    artworkId: string
    buyerId: string
    sellerId: string | null
    currency?: string | null
    buyer: { fullName: string; country?: string | null }
    seller: { fullName: string } | null
    artwork: {
      artistId: string
      title: string
      currentOwnerId: string | null
      artist: { name: string }
      certificate: {
        certificateId: string
        status: string
        transactionId: string | null
      } | null
    }
  }
  settlementTxHash: string
  resolvedSellerWallet: string
  royaltyBreakdown: RoyaltyDistributionResult
  mintResult: CertificateMintResult
}) {
  const { certId, ops: transferOps } = buildAtomicOwnershipTransferOps({
    orderId: params.txRecord.orderId,
    thEscrowWallet: params.txRecord.thEscrowWallet || getPublicThWalletKey(),
    currency: params.quotation.currency,
    quotation: params.quotation,
    royaltyBreakdown: params.royaltyBreakdown,
    lockArtwork: false,
    certificateOverride: {
      mintResult: params.mintResult,
      status: 'VERIFIED',
    },
  })

  return {
    certId,
    ops: [
      ...transferOps,
      prisma.quotation.update({
        where: { id: params.quotation.id },
        data: {
          status: 'COMPLETED',
          agreedPrice: params.royaltyBreakdown.artworkPrice,
          shippingFee: params.royaltyBreakdown.shippingFee,
          shippingFeeRecipient: params.royaltyBreakdown.shippingFeeRecipient,
          artistRoyaltyPercent: params.royaltyBreakdown.artistRoyaltyPercent,
          artistRoyaltyAmount: params.royaltyBreakdown.artistRoyaltyAmount,
          collectorRoyaltyPercent: params.royaltyBreakdown.collectorRoyaltyPercent,
          collectorRoyaltyAmount: params.royaltyBreakdown.totalCollectorRoyalties,
          platformFeePercent: params.royaltyBreakdown.platformFeePercent,
          applicableFees: params.royaltyBreakdown.platformFee,
          totalPayment: params.royaltyBreakdown.subtotalPayment,
        },
      }),
      prisma.transaction.update({
        where: { id: params.txRecord.id },
        data: {
          orderStatus: 'COMPLETED',
          settlementStatus: 'SETTLED',
          settlementTxHash: params.settlementTxHash,
          sellerWallet: params.resolvedSellerWallet,
          agreedPrice: params.royaltyBreakdown.artworkPrice,
          shippingFee: params.royaltyBreakdown.shippingFee,
          shippingFeeRecipient: params.royaltyBreakdown.shippingFeeRecipient,
          artistRoyaltyPercent: params.royaltyBreakdown.artistRoyaltyPercent,
          artistRoyaltyAmount: params.royaltyBreakdown.artistRoyaltyAmount,
          collectorRoyaltyPercent: params.royaltyBreakdown.collectorRoyaltyPercent,
          collectorRoyaltyAmount: params.royaltyBreakdown.totalCollectorRoyalties,
          platformFeePercent: params.royaltyBreakdown.platformFeePercent,
          applicableFees: params.royaltyBreakdown.platformFee,
          totalAmount: params.royaltyBreakdown.subtotalPayment,
          sellerNetAmount: params.royaltyBreakdown.netSellerProceeds,
          galleryNetAmount: params.royaltyBreakdown.netGalleryProceeds,
          certificateDeliveryStatus: 'SUCCEEDED',
          certificateTxHash: params.mintResult.mintTxHash,
          completedAt: new Date(),
          blockchainErrorLog: null,
          royaltyBreakdown: params.royaltyBreakdown as unknown as Prisma.InputJsonValue,
        },
        include: TRANSACTION_DETAIL_INCLUDE,
      }),
    ] as Prisma.PrismaPromise<unknown>[],
  }
}

async function fetchTransactionForSettlement(transactionIdOrOrderId: string) {
  const txRecord = await prisma.transaction.findFirst({
    where: {
      OR: [{ id: transactionIdOrOrderId }, { orderId: transactionIdOrOrderId }],
    },
    include: {
      quotation: {
        include: {
          buyer: { select: { id: true, fullName: true, country: true, stellarPublicKey: true } },
          seller: { select: { id: true, fullName: true, stellarPublicKey: true } },
          sellerArtist: { select: { id: true, name: true, stellarPublicKey: true } },
          artwork: {
            select: {
              id: true,
              artistId: true,
              title: true,
              currentOwnerType: true,
              currentOwnerId: true,
              isLockedForTransaction: true,
              artist: { select: { id: true, name: true, stellarPublicKey: true } },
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
        },
      },
    },
  })

  if (!txRecord) {
    throw new AppError('Transaction not found', 404, 'TRANSACTION_NOT_FOUND')
  }

  if (txRecord.paymentStatus !== 'PAYMENT_VERIFIED') {
    throw new AppError(
      'Payment must be PAYMENT_VERIFIED before settlement distribution',
      400,
      'PAYMENT_NOT_VERIFIED'
    )
  }

  return txRecord
}

function resolveWalletsAndRoyaltyForSettlement(
  txRecord: Awaited<ReturnType<typeof fetchTransactionForSettlement>>
) {
  const quotation = txRecord.quotation
  const buyerWallet =
    quotation.buyer.stellarPublicKey &&
    StrKey.isValidEd25519PublicKey(quotation.buyer.stellarPublicKey)
      ? quotation.buyer.stellarPublicKey
      : StrKey.isValidEd25519PublicKey(txRecord.buyerWallet)
        ? txRecord.buyerWallet
        : null

  const resolvedSellerWallet =
    (quotation.seller?.stellarPublicKey &&
      StrKey.isValidEd25519PublicKey(quotation.seller.stellarPublicKey) &&
      quotation.seller.stellarPublicKey) ||
    (quotation.sellerArtist?.stellarPublicKey &&
      StrKey.isValidEd25519PublicKey(quotation.sellerArtist.stellarPublicKey) &&
      quotation.sellerArtist.stellarPublicKey) ||
    (StrKey.isValidEd25519PublicKey(txRecord.sellerWallet)
      ? txRecord.sellerWallet
      : getPublicThWalletKey())

  const priorHistory = filterOwnershipHistoryBeforeOrder({
    ownershipHistory: quotation.artwork.ownershipHistory,
    orderId: txRecord.orderId,
    buyerId: quotation.buyerId,
    sellerId: quotation.sellerId,
    currentOwnerId: quotation.artwork.currentOwnerId,
  })

  const royaltyBreakdown = calculateRoyaltyDistribution({
    saleAmount: Number(txRecord.agreedPrice),
    shippingFee: Number(quotation.shippingFee ?? txRecord.shippingFee ?? 0),
    shippingFeeRecipient:
      quotation.shippingFeeRecipient ?? txRecord.shippingFeeRecipient ?? 'SELLER',
    isPrimarySale: quotation.sellerId === null && priorHistory.length === 0,
    sellerId: quotation.sellerId ?? `ARTIST:${quotation.artwork.artistId}`,
    isGalleryCollab: quotation.isGalleryCollab,
    sellerSplitPct: Number(quotation.sellerSplitPct),
    gallerySplitPct: Number(quotation.gallerySplitPct),
    ownershipHistory: priorHistory.map((h) => ({
      ownerId: h.ownerId,
      ownerName: h.owner.fullName,
      stellarPublicKey: h.owner.stellarPublicKey,
      collectorPosition: h.collectorPosition,
      baseRoyaltyPercent: Number(h.baseRoyaltyPercent),
    })),
  })

  return { quotation, buyerWallet, resolvedSellerWallet, royaltyBreakdown }
}

export async function syncVerifiedTransactionOwnership(
  transactionId: string,
  actorId: string
) {
  const txRecord = await fetchTransactionForSettlement(transactionId)
  const { quotation, royaltyBreakdown } = resolveWalletsAndRoyaltyForSettlement(txRecord)

  const thWallet = txRecord.thEscrowWallet || getPublicThWalletKey()
  const { ops: transferOps } = buildAtomicOwnershipTransferOps({
    orderId: txRecord.orderId,
    thEscrowWallet: thWallet,
    currency: quotation.currency,
    quotation,
    royaltyBreakdown,
    lockArtwork: false,
    certificateOverride: txRecord.stellarTxHash
      ? {
          status: 'VERIFIED',
          mintResult: {
            tokenStandard: 'SEP-41',
            network: env.STELLAR_NETWORK === 'PUBLIC' ? 'Stellar Public' : 'Stellar Testnet',
            contractAddress: thWallet,
            tokenId: deriveCertificateAssetCode(quotation.artworkId),
            issuer: 'Tove Heritage',
            mintTxHash: txRecord.certificateTxHash || txRecord.stellarTxHash,
          },
        }
      : undefined,
  })

  const results = await prisma.$transaction([
    ...transferOps,
    prisma.quotation.update({
      where: { id: quotation.id },
      data: { status: 'COMPLETED' },
    }),
    prisma.transaction.update({
      where: { id: txRecord.id },
      data: {
        orderStatus: 'COMPLETED',
        agreedPrice: royaltyBreakdown.artworkPrice,
        shippingFee: royaltyBreakdown.shippingFee,
        shippingFeeRecipient: royaltyBreakdown.shippingFeeRecipient,
        artistRoyaltyPercent: royaltyBreakdown.artistRoyaltyPercent,
        artistRoyaltyAmount: royaltyBreakdown.artistRoyaltyAmount,
        collectorRoyaltyPercent: royaltyBreakdown.collectorRoyaltyPercent,
        collectorRoyaltyAmount: royaltyBreakdown.totalCollectorRoyalties,
        platformFeePercent: royaltyBreakdown.platformFeePercent,
        applicableFees: royaltyBreakdown.platformFee,
        totalAmount: royaltyBreakdown.subtotalPayment,
        sellerNetAmount: royaltyBreakdown.netSellerProceeds,
        galleryNetAmount: royaltyBreakdown.netGalleryProceeds,
        completedAt: txRecord.completedAt ?? new Date(),
        royaltyBreakdown: royaltyBreakdown as unknown as Prisma.InputJsonValue,
      },
      include: TRANSACTION_DETAIL_INCLUDE,
    }),
  ])

  const syncedTx = results[results.length - 1] as Prisma.TransactionGetPayload<{
    include: typeof TRANSACTION_DETAIL_INCLUDE
  }>

  logActivityAsync({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'OWNERSHIP_SYNCED',
    entityType: 'TRANSACTION',
    entityId: transactionId,
    summary: `Synced verified ownership of "${quotation.artwork.title}" to buyer ${quotation.buyer.fullName} (${txRecord.orderId}, position #${royaltyBreakdown.nextCollectorPosition})`,
  })

  return syncedTx
}

export async function distributeFundsAndIssueCertificate(
  transactionId: string,
  actorId: string
) {
  const txRecord = await fetchTransactionForSettlement(transactionId)
  const { quotation, buyerWallet, resolvedSellerWallet, royaltyBreakdown } =
    resolveWalletsAndRoyaltyForSettlement(txRecord)

  const isAlreadySettled =
    (txRecord.settlementStatus === 'SETTLED' || txRecord.settlementStatus === 'SUCCEEDED') &&
    Boolean(txRecord.settlementTxHash)

  if (
    isAlreadySettled &&
    txRecord.certificateDeliveryStatus === 'SUCCEEDED' &&
    txRecord.certificateTxHash
  ) {
    const hydrated = await prisma.transaction.findUniqueOrThrow({
      where: { id: transactionId },
      include: TRANSACTION_DETAIL_INCLUDE,
    })
    return { ...hydrated, recoveryWarning: null as string | null }
  }

  if (isAlreadySettled) {
    return retryCertificateIssuance(transactionId, actorId)
  }

  if (!buyerWallet) {
    const errMsg = 'Buyer wallet address is missing or invalid'
    const updated = await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        settlementStatus: 'FAILED_RETRYABLE',
        certificateDeliveryStatus: 'FAILED_RETRYABLE',
        blockchainErrorLog: `[Settlement/Certificate] ${errMsg}`,
      },
      include: TRANSACTION_DETAIL_INCLUDE,
    })
    return { ...updated, recoveryWarning: errMsg }
  }

  const certId =
    quotation.artwork.certificate?.certificateId ||
    `#COA-TH-${quotation.artworkId.slice(-6).toUpperCase()}`

  try {
    const combined = await executeCombinedSettlementAndCertificateOnHorizon({
      shortCode: quotation.quotationCode,
      sellerPublicKey: resolvedSellerWallet,
      sellerAmount: royaltyBreakdown.totalSellerPayout,
      galleryPublicKey: quotation.isGalleryCollab ? quotation.galleryWalletAddress : undefined,
      galleryAmount: quotation.isGalleryCollab ? royaltyBreakdown.netGalleryProceeds : undefined,
      artistPublicKey: quotation.artwork.artist.stellarPublicKey,
      artistAmount: royaltyBreakdown.artistRoyaltyAmount,
      collectorRoyalties: royaltyBreakdown.collectorRoyalties,
      artworkId: quotation.artworkId,
      certificateId: certId,
      buyerPublicKey: buyerWallet,
    })

    if (combined.certificateIncluded && combined.certificateMintResult) {
      const { ops } = buildSettlementDbCommitOperations({
        txRecord,
        quotation,
        settlementTxHash: combined.distributionTxHash,
        resolvedSellerWallet,
        royaltyBreakdown,
        mintResult: combined.certificateMintResult,
      })

      const results = await prisma.$transaction(ops)
      const finalTx = results[results.length - 1] as Prisma.TransactionGetPayload<{
        include: typeof TRANSACTION_DETAIL_INCLUDE
      }>

      return { ...finalTx, recoveryWarning: null as string | null }
    }

    const { ops: partialOwnershipOps } = buildAtomicOwnershipTransferOps({
      orderId: txRecord.orderId,
      thEscrowWallet: txRecord.thEscrowWallet || getPublicThWalletKey(),
      currency: quotation.currency,
      quotation,
      royaltyBreakdown,
      lockArtwork: false,
    })

    const partialResults = await prisma.$transaction([
      ...partialOwnershipOps,
      prisma.transaction.update({
        where: { id: transactionId },
        data: {
          settlementStatus: 'SETTLED',
          settlementTxHash: combined.distributionTxHash,
          sellerWallet: resolvedSellerWallet,
          certificateDeliveryStatus: 'FAILED_RETRYABLE',
          blockchainErrorLog: `[Certificate] ${combined.missingTrustlineWarning}`,
          royaltyBreakdown: royaltyBreakdown as unknown as Prisma.InputJsonValue,
        },
        include: TRANSACTION_DETAIL_INCLUDE,
      }),
    ])
    const partialTx = partialResults[partialResults.length - 1] as Prisma.TransactionGetPayload<{
      include: typeof TRANSACTION_DETAIL_INCLUDE
    }>

    return { ...partialTx, recoveryWarning: combined.missingTrustlineWarning ?? null }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown Stellar settlement error'
    const updated = await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        settlementStatus: 'FAILED_RETRYABLE',
        blockchainErrorLog: `[Settlement] ${message}`,
      },
      include: TRANSACTION_DETAIL_INCLUDE,
    })

    return { ...updated, recoveryWarning: message }
  }
}

export async function retrySettlement(transactionId: string, actorId: string) {
  const txRecord = await fetchTransactionForSettlement(transactionId)
  if (
    (txRecord.settlementStatus === 'SETTLED' || txRecord.settlementStatus === 'SUCCEEDED') &&
    txRecord.settlementTxHash
  ) {
    const hydrated = await prisma.transaction.findUniqueOrThrow({
      where: { id: transactionId },
      include: TRANSACTION_DETAIL_INCLUDE,
    })
    return { ...hydrated, recoveryWarning: null as string | null }
  }

  const { quotation, resolvedSellerWallet, royaltyBreakdown } =
    resolveWalletsAndRoyaltyForSettlement(txRecord)

  try {
    const payoutResult = await executeAtomicDistributionOnHorizon({
      shortCode: quotation.quotationCode,
      sellerPublicKey: resolvedSellerWallet,
      sellerAmount: royaltyBreakdown.totalSellerPayout,
      galleryPublicKey: quotation.isGalleryCollab ? quotation.galleryWalletAddress : undefined,
      galleryAmount: quotation.isGalleryCollab ? royaltyBreakdown.netGalleryProceeds : undefined,
      artistPublicKey: quotation.artwork.artist.stellarPublicKey,
      artistAmount: royaltyBreakdown.artistRoyaltyAmount,
      collectorRoyalties: royaltyBreakdown.collectorRoyalties,
    })

    const updated = await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        settlementStatus: 'SETTLED',
        settlementTxHash: payoutResult.distributionTxHash,
        sellerWallet: resolvedSellerWallet,
        agreedPrice: royaltyBreakdown.artworkPrice,
        shippingFee: royaltyBreakdown.shippingFee,
        shippingFeeRecipient: royaltyBreakdown.shippingFeeRecipient,
        artistRoyaltyPercent: royaltyBreakdown.artistRoyaltyPercent,
        artistRoyaltyAmount: royaltyBreakdown.artistRoyaltyAmount,
        collectorRoyaltyPercent: royaltyBreakdown.collectorRoyaltyPercent,
        collectorRoyaltyAmount: royaltyBreakdown.totalCollectorRoyalties,
        platformFeePercent: royaltyBreakdown.platformFeePercent,
        applicableFees: royaltyBreakdown.platformFee,
        totalAmount: royaltyBreakdown.subtotalPayment,
        sellerNetAmount: royaltyBreakdown.netSellerProceeds,
        galleryNetAmount: royaltyBreakdown.netGalleryProceeds,
        blockchainErrorLog: null,
        royaltyBreakdown: royaltyBreakdown as unknown as Prisma.InputJsonValue,
      },
      include: TRANSACTION_DETAIL_INCLUDE,
    })

    logActivityAsync({
      actorId,
      actorRole: 'BACKOFFICE',
      action: 'ROYALTY_DISTRIBUTED',
      entityType: 'TRANSACTION',
      entityId: transactionId,
      summary: `Retry Stellar settlement succeeded for ${txRecord.orderId}`,
    })

    return { ...updated, recoveryWarning: null as string | null }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown Stellar settlement error'
    const updated = await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        settlementStatus: 'FAILED_RETRYABLE',
        blockchainErrorLog: `[Settlement] ${message}`,
      },
      include: TRANSACTION_DETAIL_INCLUDE,
    })
    return { ...updated, recoveryWarning: message }
  }
}

export async function retryCertificateIssuance(transactionId: string, actorId: string) {
  const txRecord = await fetchTransactionForSettlement(transactionId)
  if (txRecord.certificateDeliveryStatus === 'SUCCEEDED' && txRecord.certificateTxHash) {
    const hydrated = await prisma.transaction.findUniqueOrThrow({
      where: { id: transactionId },
      include: TRANSACTION_DETAIL_INCLUDE,
    })
    return { ...hydrated, recoveryWarning: null as string | null }
  }

  const { quotation, buyerWallet, resolvedSellerWallet, royaltyBreakdown } =
    resolveWalletsAndRoyaltyForSettlement(txRecord)

  if (!buyerWallet) {
    const errMsg = 'Buyer wallet address is missing or invalid'
    const updated = await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        certificateDeliveryStatus: 'FAILED_RETRYABLE',
        blockchainErrorLog: `[Certificate] ${errMsg}`,
      },
      include: TRANSACTION_DETAIL_INCLUDE,
    })
    return { ...updated, recoveryWarning: errMsg }
  }

  const certId =
    quotation.artwork.certificate?.certificateId ||
    `#COA-TH-${quotation.artworkId.slice(-6).toUpperCase()}`

  try {
    const mintResult = await issueDigitalCertificate({
      artworkId: quotation.artworkId,
      certificateId: certId,
      buyerPublicKey: buyerWallet,
    })

    const { ops } = buildSettlementDbCommitOperations({
      txRecord,
      quotation,
      settlementTxHash: txRecord.settlementTxHash || mintResult.mintTxHash,
      resolvedSellerWallet,
      royaltyBreakdown,
      mintResult,
    })

    const results = await prisma.$transaction(ops)
    const updatedTx = results[results.length - 1] as Prisma.TransactionGetPayload<{
      include: typeof TRANSACTION_DETAIL_INCLUDE
    }>

    logActivityAsync({
      actorId,
      actorRole: 'BACKOFFICE',
      action: 'CERTIFICATE_ISSUED',
      entityType: 'CERTIFICATE',
      entityId: certId,
      summary: `Digital Certificate ${certId} issued & verified on Stellar Testnet`,
    })

    return { ...updatedTx, recoveryWarning: null as string | null }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown Stellar certificate issuance error'
    const updated = await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        certificateDeliveryStatus: 'FAILED_RETRYABLE',
        blockchainErrorLog: `[Certificate] ${message}`,
      },
      include: TRANSACTION_DETAIL_INCLUDE,
    })
    return { ...updated, recoveryWarning: message }
  }
}

export function reconcileOrderFinancials<
  T extends {
    orderId: string
    agreedPrice: unknown
    shippingFee?: unknown
    shippingFeeRecipient?: string | null
    artistRoyaltyPercent: unknown
    artistRoyaltyAmount: unknown
    collectorRoyaltyPercent: unknown
    collectorRoyaltyAmount: unknown
    platformFeePercent: unknown
    applicableFees: unknown
    totalAmount: unknown
    sellerNetAmount?: unknown
    galleryNetAmount?: unknown
    royaltyBreakdown?: unknown
    quotation?: {
      buyerId: string
      sellerId: string | null
      shippingFee?: unknown
      shippingFeeRecipient?: string | null
      isGalleryCollab?: boolean
      sellerSplitPct?: unknown
      gallerySplitPct?: unknown
      artwork?: {
        artistId?: string
        currentOwnerId: string | null
        ownershipHistory?: Array<{
          ownerId: string
          collectorPosition: number
          transactionId?: string | null
          baseRoyaltyPercent: unknown
          owner?: { id: string; fullName: string; stellarPublicKey: string | null }
        }>
      }
    } | null
  },
>(tx: T): T {
  const agreedPrice = Number(tx.agreedPrice ?? 0)
  if (!Number.isFinite(agreedPrice) || agreedPrice <= 0) return tx

  const quotation = tx.quotation
  const shipFee = Number(quotation?.shippingFee ?? tx.shippingFee ?? 0)
  const shipRecipient: 'SELLER' | 'PLATFORM' =
    (quotation?.shippingFeeRecipient ?? tx.shippingFeeRecipient) === 'PLATFORM'
      ? 'PLATFORM'
      : 'SELLER'
  const artistAmt = Number(tx.artistRoyaltyAmount ?? 0)
  const colAmt = Number(tx.collectorRoyaltyAmount ?? 0)
  const platPct = Number(tx.platformFeePercent ?? env.PLATFORM_FEE_PERCENT)
  const platAmt = Number(tx.applicableFees ?? 0)
  const totalAmt = Number(tx.totalAmount ?? 0)

  const expectedSum = Number((agreedPrice + shipFee + artistAmt + colAmt + platAmt).toFixed(2))
  const expectedPlatformFee = Number(((agreedPrice * platPct) / 100).toFixed(2))
  const isConsistent =
    Math.abs(expectedSum - totalAmt) < 0.05 &&
    Math.abs(expectedPlatformFee - platAmt) < 0.05 &&
    Math.abs(Number(tx.shippingFee ?? 0) - shipFee) < 0.01 &&
    platPct > 0 &&
    platAmt > 0

  if (isConsistent) return tx

  const rawHistory = quotation?.artwork?.ownershipHistory ?? []
  const priorHistory = quotation
    ? filterOwnershipHistoryBeforeOrder({
        ownershipHistory: rawHistory,
        orderId: tx.orderId,
        buyerId: quotation.buyerId,
        sellerId: quotation.sellerId,
        currentOwnerId: quotation.artwork?.currentOwnerId ?? null,
      })
    : []

  const isPrimarySale = quotation ? quotation.sellerId === null && priorHistory.length === 0 : true
  const canonical = calculateRoyaltyDistribution({
    saleAmount: agreedPrice,
    shippingFee: shipFee,
    shippingFeeRecipient: shipRecipient,
    isPrimarySale,
    sellerId: quotation?.sellerId ?? `ARTIST:${quotation?.artwork?.artistId ?? 'STUDIO'}`,
    isGalleryCollab: Boolean(quotation?.isGalleryCollab),
    sellerSplitPct: quotation?.sellerSplitPct ? Number(quotation.sellerSplitPct) : 100,
    gallerySplitPct: quotation?.gallerySplitPct ? Number(quotation.gallerySplitPct) : 0,
    ownershipHistory: priorHistory.map((h) => ({
      ownerId: h.ownerId,
      ownerName: h.owner?.fullName,
      stellarPublicKey: h.owner?.stellarPublicKey ?? null,
      collectorPosition: h.collectorPosition,
      baseRoyaltyPercent: Number(h.baseRoyaltyPercent ?? 1),
    })),
  })

  const existingBd =
    tx.royaltyBreakdown && typeof tx.royaltyBreakdown === 'object'
      ? (tx.royaltyBreakdown as Record<string, unknown>)
      : {}

  return {
    ...tx,
    agreedPrice: canonical.artworkPrice,
    shippingFee: canonical.shippingFee,
    shippingFeeRecipient: canonical.shippingFeeRecipient,
    artistRoyaltyPercent: canonical.artistRoyaltyPercent,
    artistRoyaltyAmount: canonical.artistRoyaltyAmount,
    collectorRoyaltyPercent: canonical.collectorRoyaltyPercent,
    collectorRoyaltyAmount: canonical.totalCollectorRoyalties,
    platformFeePercent: canonical.platformFeePercent,
    applicableFees: canonical.platformFee,
    totalAmount: canonical.subtotalPayment,
    sellerNetAmount: canonical.netSellerProceeds,
    galleryNetAmount: canonical.netGalleryProceeds,
    royaltyBreakdown: {
      ...existingBd,
      ...canonical,
    },
  }
}

export async function listTransactions(userId: string, role: UserRole) {
  const rows = await prisma.transaction.findMany({
    where:
      role === 'BACKOFFICE'
        ? {}
        : {
            quotation: {
              OR: [{ buyerId: userId }, { sellerId: userId }],
            },
          },
    orderBy: { createdAt: 'desc' },
    include: TRANSACTION_DETAIL_INCLUDE,
  })
  return rows.map((row) => reconcileOrderFinancials(row))
}

export async function buildBackofficeSettlementXdr(
  orderIdOrTxId: string,
  signerPublicKey: string
) {
  const thWallet = getPublicThWalletKey().trim()
  const cleanSigner = signerPublicKey.trim()

  if (!thWallet || !StrKey.isValidEd25519PublicKey(thWallet)) {
    throw new AppError(
      'Escrow TH_WALLET_PUBLIC_KEY is not configured in backend',
      503,
      'STELLAR_ESCROW_UNCONFIGURED'
    )
  }

  if (cleanSigner !== thWallet) {
    throw new AppError(
      `Wallet Mismatch — Switch Freighter to Escrow account (${thWallet}) to sign distribution.`,
      403,
      'SIGNER_WALLET_MISMATCH'
    )
  }

  const txRecord = await fetchTransactionForSettlement(orderIdOrTxId)
  const { quotation, buyerWallet, resolvedSellerWallet, royaltyBreakdown } =
    resolveWalletsAndRoyaltyForSettlement(txRecord)

  const alreadySettled =
    (txRecord.settlementStatus === 'SETTLED' || txRecord.settlementStatus === 'SUCCEEDED') &&
    Boolean(txRecord.settlementTxHash) &&
    (txRecord.certificateDeliveryStatus === 'SUCCEEDED' ||
      txRecord.certificateDeliveryStatus === 'SETTLED') &&
    Boolean(txRecord.certificateTxHash)

  if (alreadySettled) {
    throw new AppError(
      `Order ${txRecord.orderId} is already settled and the SEP-41 certificate has been issued.`,
      409,
      'ALREADY_SETTLED'
    )
  }

  if (
    txRecord.blockchainErrorLog?.startsWith(ARCHIVED_ORDER_LOG_PREFIX) ||
    txRecord.orderStatus === 'FAILED'
  ) {
    throw new AppError(
      `Order ${txRecord.orderId} has already been cancelled / archived.`,
      409,
      'ORDER_ARCHIVED'
    )
  }

  if (txRecord.thEscrowWallet && txRecord.thEscrowWallet !== thWallet) {
    throw new AppError(
      `Legacy test order ${txRecord.orderId} was paid to an older Escrow address (${txRecord.thEscrowWallet.slice(0, 6)}...${txRecord.thEscrowWallet.slice(-4)}), not the active Escrow (${thWallet.slice(0, 6)}...${thWallet.slice(-4)}). Archive this order in Backoffice.`,
      409,
      'LEGACY_ESCROW_MISMATCH'
    )
  }

  const fundsAlreadySettled =
    (txRecord.settlementStatus === 'SETTLED' || txRecord.settlementStatus === 'SUCCEEDED') &&
    Boolean(txRecord.settlementTxHash)

  const payoutPlan = await resolveValidatedPayoutPlan({
    breakdown: royaltyBreakdown,
    settlementMode: 'IMMEDIATE',
    sellerWallet: resolvedSellerWallet,
    galleryWallet: quotation.galleryWalletAddress,
    galleryName: quotation.galleryName,
    artistWallet: quotation.artwork.artist.stellarPublicKey,
    artistName: quotation.artwork.artist.name,
    sellerName:
      quotation.seller?.fullName ||
      quotation.sellerArtist?.name ||
      quotation.artwork.artist.name,
    verifyDestinationsOnHorizon: true,
  })

  const certId =
    quotation.artwork.certificate?.certificateId ||
    `#COA-TH-${quotation.artworkId.slice(-6).toUpperCase()}`

  const payoutTargets = fundsAlreadySettled
    ? []
    : payoutPlan.operations.map((op) => ({
        destination: op.destination,
        amount: op.amount,
        roleLabel: op.roleLabel,
      }))

  const built = await buildUnsignedEscrowSettlementXdr({
    signerPublicKey: cleanSigner,
    shortCode: quotation.quotationCode,
    orderId: txRecord.orderId,
    artworkId: quotation.artworkId,
    certificateId: certId,
    buyerPublicKey: buyerWallet,
    payoutTargets,
    escrowRetainedNotes: payoutPlan.escrowFallbackRecipients,
  })

  return {
    orderId: txRecord.orderId,
    transactionId: txRecord.id,
    signerPublicKey: cleanSigner,
    unsignedXdr: built.unsignedXdr,
    networkPassphrase: built.networkPassphrase || getStellarNetworkPassphrase(),
    priorityFeeStroops: built.priorityFeeStroops,
    certificateMode: built.certificateMode,
    certificateAssetCode: built.certificateAssetCode,
    operationsCount: built.operationsCount,
    escrowFallbackRecipients: payoutPlan.escrowFallbackRecipients,
    payoutOperations: payoutPlan.operations,
    breakdown: royaltyBreakdown,
  }
}

export async function confirmBackofficeSettlement(
  orderIdOrTxId: string,
  actorId: string,
  input: { txHash: string; signerPublicKey?: string },
  options?: { horizonClient?: HorizonVerifyClient }
) {
  const normalizedTxHash = input.txHash.trim().toLowerCase()
  const thWallet = getPublicThWalletKey().trim()
  const expectedSigner = input.signerPublicKey?.trim() || thWallet

  if (expectedSigner !== thWallet) {
    throw new AppError(
      `Wallet Mismatch — Transaction must originate from Escrow account ${thWallet}.`,
      403,
      'SIGNER_WALLET_MISMATCH'
    )
  }

  const [existingClaimedSettlement, existingClaimedMint, txRecord] = await Promise.all([
    prisma.transaction.findUnique({
      where: { settlementTxHash: normalizedTxHash },
      select: { id: true, orderId: true },
    }),
    prisma.digitalCertificate.findUnique({
      where: { mintTxHash: normalizedTxHash },
      select: { artworkId: true },
    }),
    fetchTransactionForSettlement(orderIdOrTxId),
  ])

  if (existingClaimedSettlement && existingClaimedSettlement.id !== txRecord.id) {
    throw new AppError(
      `This transaction hash is already used by order ${existingClaimedSettlement.orderId}.`,
      409,
      'TX_HASH_ALREADY_USED'
    )
  }

  if (
    existingClaimedMint &&
    existingClaimedMint.artworkId !== txRecord.quotation.artworkId
  ) {
    throw new AppError(
      'This transaction hash is already linked to another artwork certificate.',
      409,
      'TX_HASH_ALREADY_USED'
    )
  }

  const { quotation, resolvedSellerWallet, royaltyBreakdown } =
    resolveWalletsAndRoyaltyForSettlement(txRecord)

  const shortCode = formatQuotationShortCode(quotation.id, quotation.quotationCode)
  const legacyShortId = quotation.id.slice(0, 28)

  await verifyBackofficeSettlementTxOnHorizon({
    txHash: normalizedTxHash,
    expectedSignerPublicKey: thWallet,
    expectedMemoOptions: Array.from(
      new Set([quotation.quotationCode, txRecord.orderId, shortCode, legacyShortId])
    ),
    horizonClient: options?.horizonClient,
  })

  const mintResult: CertificateMintResult = {
    tokenStandard: 'SEP-41',
    network: env.STELLAR_NETWORK === 'PUBLIC' ? 'Stellar Public' : 'Stellar Testnet',
    contractAddress: thWallet,
    tokenId: deriveCertificateAssetCode(quotation.artworkId),
    issuer: 'Tove Heritage',
    mintTxHash: normalizedTxHash,
  }

  const { certId, ops } = buildSettlementDbCommitOperations({
    txRecord,
    quotation,
    settlementTxHash: normalizedTxHash,
    resolvedSellerWallet,
    royaltyBreakdown,
    mintResult,
  })

  const results = await prisma.$transaction(ops)
  const updatedTx = results[results.length - 1] as Prisma.TransactionGetPayload<{
    include: typeof TRANSACTION_DETAIL_INCLUDE
  }>

  logActivityAsync({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'ESCROW_FREIGHTER_SETTLEMENT_CONFIRMED',
    entityType: 'TRANSACTION',
    entityId: updatedTx.id,
    summary: `Backoffice confirmed Freighter Escrow settlement ${normalizedTxHash.slice(0, 12)}... & Certificate ${certId} (VERIFIED) for ${txRecord.orderId}`,
    metadata: {
      txHash: normalizedTxHash,
      signerPublicKey: expectedSigner,
      orderId: txRecord.orderId,
      certificateId: certId,
    },
  })

  return reconcileOrderFinancials(updatedTx)
}

export async function archiveLegacyOrder(
  orderIdOrTxId: string,
  actorId: string,
  reason?: string
) {
  const existing = await prisma.transaction.findFirst({
    where: {
      OR: [{ id: orderIdOrTxId }, { orderId: orderIdOrTxId }],
    },
    include: {
      quotation: {
        select: {
          id: true,
          quotationCode: true,
          artworkId: true,
        },
      },
    },
  })

  if (!existing) {
    throw new AppError('Order transaction not found', 404, 'TRANSACTION_NOT_FOUND')
  }

  const alreadySettled =
    existing.paymentStatus === 'PAYMENT_VERIFIED' &&
    (existing.settlementStatus === 'SETTLED' || existing.settlementStatus === 'SUCCEEDED') &&
    (existing.certificateDeliveryStatus === 'SUCCEEDED' ||
      existing.certificateDeliveryStatus === 'SETTLED')

  if (alreadySettled) {
    throw new AppError(
      `Order ${existing.orderId} is already settled and cannot be archived as a test order.`,
      409,
      'ALREADY_SETTLED'
    )
  }

  const note = `${ARCHIVED_ORDER_LOG_PREFIX} Cancelled / archived legacy test order (Escrow: ${existing.thEscrowWallet}).${reason ? ` Note: ${reason}` : ''}`

  const results = await prisma.$transaction([
    prisma.artwork.update({
      where: { id: existing.quotation.artworkId },
      data: { isLockedForTransaction: false },
    }),
    prisma.quotation.update({
      where: { id: existing.quotation.id },
      data: { status: 'CANCELLED' },
    }),
    prisma.transaction.update({
      where: { id: existing.id },
      data: {
        orderStatus: 'FAILED',
        settlementStatus: 'FAILED_RETRYABLE',
        certificateDeliveryStatus: 'FAILED_RETRYABLE',
        blockchainErrorLog: note,
      },
      include: TRANSACTION_DETAIL_INCLUDE,
    }),
  ])

  const updated = results[results.length - 1] as Prisma.TransactionGetPayload<{
    include: typeof TRANSACTION_DETAIL_INCLUDE
  }>

  logActivityAsync({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'LEGACY_ORDER_ARCHIVED',
    entityType: 'TRANSACTION',
    entityId: updated.id,
    summary: `Backoffice archived / cancelled test order ${updated.orderId} (Escrow: ${existing.thEscrowWallet})`,
    metadata: {
      orderId: updated.orderId,
      escrowWallet: existing.thEscrowWallet,
      reason: reason || null,
    },
  })

  return reconcileOrderFinancials(updated)
}

export type TreasuryLedgerCategory =
  | 'INCOMING_ESCROW'
  | 'ARTIST_PAYOUT_ALLOCATION'
  | 'ARTIST_ROYALTY_ALLOCATION'
  | 'SELLER_GALLERY_PAYOUT'
  | 'ROYALTY_PAYOUT'
  | 'PLATFORM_FEE'
  | 'SHIPPING_FEE'
  | 'CERTIFICATE_ISSUED'

export interface TreasuryLedgerRow {
  id: string
  date: string
  orderId: string
  artworkTitle: string
  category: TreasuryLedgerCategory
  typeLabel: string
  counterpartyName: string
  counterpartyAddress: string | null
  amountXlm: number
  currency: string
  status: string
  txHash: string | null
}

export async function getBackofficeWalletOverview() {
  const [stellarHealth, rawOrders] = await Promise.all([
    getBackofficeStellarHealth(),
    prisma.transaction.findMany({
      orderBy: { createdAt: 'desc' },
      include: TRANSACTION_DETAIL_INCLUDE,
    }),
  ])

  const orders = rawOrders.map((o) => reconcileOrderFinancials(o))

  const isArchivedOrder = (o: (typeof orders)[number]) =>
    Boolean(o.blockchainErrorLog?.startsWith(ARCHIVED_ORDER_LOG_PREFIX)) ||
    o.orderStatus === 'FAILED' ||
    o.quotation?.status === 'CANCELLED'

  const isSettledOrder = (o: (typeof orders)[number]) =>
    o.paymentStatus === 'PAYMENT_VERIFIED' &&
    (o.settlementStatus === 'SETTLED' || o.settlementStatus === 'SUCCEEDED')

  const isPendingDistributionOrder = (o: (typeof orders)[number]) =>
    o.paymentStatus === 'PAYMENT_VERIFIED' && !isSettledOrder(o) && !isArchivedOrder(o)

  let platformFeeRevenue = 0
  let totalDistributed = 0
  let pendingDistribution = 0
  const ledger: TreasuryLedgerRow[] = []

  for (const order of orders) {
    const q = order.quotation
    const artworkTitle = q?.artwork?.title || 'Artwork Order'
    const sellerName =
      q?.seller?.fullName || q?.sellerArtist?.name || q?.artwork?.artist?.name || 'Artist / Seller'
    const buyerName = q?.buyer?.fullName || 'Collector Buyer'
    const isoDate = (order.completedAt || order.createdAt).toISOString()

    const agreedPrice = Number(order.agreedPrice ?? 0)
    const shipFeeAmt = Number(order.shippingFee ?? 0)
    const shipRecipient = order.shippingFeeRecipient === 'PLATFORM' ? 'PLATFORM' : 'SELLER'
    const sellerShippingAmt = shipRecipient === 'SELLER' ? shipFeeAmt : 0
    const platformShippingAmt = shipRecipient === 'PLATFORM' ? shipFeeAmt : 0
    const artistRoyaltyAmt = Number(order.artistRoyaltyAmount ?? 0)
    const collectorRoyaltyAmt = Number(order.collectorRoyaltyAmount ?? 0)
    const platformFeeAmt = Number(order.applicableFees ?? 0)
    const totalAmt = Number(order.totalAmount ?? 0)
    const sellerNetAmt = Number(order.sellerNetAmount ?? agreedPrice)
    const totalSellerPayoutAmt = Number((sellerNetAmt + sellerShippingAmt).toFixed(2))
    const galleryNetAmt = Number(order.galleryNetAmount ?? 0)
    const settled = isSettledOrder(order)
    const archived = isArchivedOrder(order)
    const pendingDist = isPendingDistributionOrder(order)

    if (settled) {
      platformFeeRevenue += platformFeeAmt
      totalDistributed += agreedPrice + artistRoyaltyAmt + collectorRoyaltyAmt + sellerShippingAmt
    } else if (pendingDist) {
      pendingDistribution += totalAmt
    }

    // 1. Incoming Escrow Payment
    if (order.paymentStatus === 'PAYMENT_VERIFIED' || order.stellarTxHash) {
      ledger.push({
        id: `${order.id}-in`,
        date: order.createdAt.toISOString(),
        orderId: order.orderId,
        artworkTitle,
        category: 'INCOMING_ESCROW',
        typeLabel: 'Incoming Escrow Payment',
        counterpartyName: buyerName,
        counterpartyAddress: order.buyerWallet || null,
        amountXlm: totalAmt,
        currency: order.currency,
        status: archived
          ? 'ARCHIVED'
          : order.paymentStatus === 'PAYMENT_VERIFIED'
            ? 'VERIFIED'
            : order.paymentStatus,
        txHash: order.stellarTxHash,
      })
    }

    // 2. Seller Payout / Artist Payout Allocation
    const payoutStatusLabel = archived
      ? 'ARCHIVED'
      : settled
        ? 'SETTLED'
        : order.settlementStatus === 'FAILED_RETRYABLE'
          ? 'FAILED_RETRYABLE'
          : 'PENDING'

    const artistWalletRaw = q?.artwork?.artist?.stellarPublicKey?.trim() || null
    const hasArtistExternalWallet = Boolean(
      artistWalletRaw && artistWalletRaw !== stellarHealth.escrowPublicKey
    )
    const isArtistTreasuryPayout = q?.sellerId === null && !hasArtistExternalWallet

    ledger.push({
      id: `${order.id}-seller`,
      date: isoDate,
      orderId: order.orderId,
      artworkTitle,
      category: isArtistTreasuryPayout
        ? 'ARTIST_PAYOUT_ALLOCATION'
        : 'SELLER_GALLERY_PAYOUT',
      typeLabel: isArtistTreasuryPayout
        ? sellerShippingAmt > 0
          ? 'Artist Payout Allocation + Shipping'
          : 'Artist Payout Allocation'
        : q?.isGalleryCollab
          ? sellerShippingAmt > 0
            ? `Seller Proceeds (${Number(order.sellerSplitPct ?? 100).toFixed(0)}%) + Shipping`
            : `Seller Proceeds (${Number(order.sellerSplitPct ?? 100).toFixed(0)}%)`
          : sellerShippingAmt > 0
            ? 'Seller Proceeds + Shipping'
            : 'Seller Proceeds',
      counterpartyName: isArtistTreasuryPayout
        ? `${sellerName} (Treasury Custody)`
        : sellerName,
      counterpartyAddress: isArtistTreasuryPayout
        ? stellarHealth.escrowPublicKey
        : order.sellerWallet || null,
      amountXlm: totalSellerPayoutAmt,
      currency: order.currency,
      status: isArtistTreasuryPayout
        ? archived
          ? 'ARCHIVED'
          : order.paymentStatus === 'PAYMENT_VERIFIED'
            ? settled
              ? 'ALLOCATED'
              : 'ESCROWED'
            : 'PENDING'
        : payoutStatusLabel,
      txHash: order.settlementTxHash || (settled ? order.stellarTxHash : null),
    })

    if (q?.isGalleryCollab && galleryNetAmt > 0) {
      ledger.push({
        id: `${order.id}-gallery`,
        date: isoDate,
        orderId: order.orderId,
        artworkTitle,
        category: 'SELLER_GALLERY_PAYOUT',
        typeLabel: `Gallery Collab (${Number(order.gallerySplitPct ?? 0).toFixed(0)}%)`,
        counterpartyName: order.galleryName || q.galleryName || 'Partner Gallery',
        counterpartyAddress: order.galleryWallet || null,
        amountXlm: galleryNetAmt,
        currency: order.currency,
        status: payoutStatusLabel,
        txHash: order.settlementTxHash || (settled ? order.stellarTxHash : null),
      })
    }

    // 3. Royalty Payout (Artist Treasury Allocation + Direct Collector Royalties)
    if (artistRoyaltyAmt > 0) {
      const artistName = q?.artwork?.artist?.name || 'Original Artist'
      ledger.push({
        id: `${order.id}-artist-roy`,
        date: isoDate,
        orderId: order.orderId,
        artworkTitle,
        category: hasArtistExternalWallet
          ? 'ROYALTY_PAYOUT'
          : 'ARTIST_ROYALTY_ALLOCATION',
        typeLabel: hasArtistExternalWallet
          ? `Artist Royalty (${Number(order.artistRoyaltyPercent).toFixed(2)}%)`
          : `Artist Royalty Allocation (${Number(order.artistRoyaltyPercent).toFixed(2)}%)`,
        counterpartyName: hasArtistExternalWallet
          ? artistName
          : `${artistName} (Treasury Custody)`,
        counterpartyAddress: hasArtistExternalWallet
          ? artistWalletRaw
          : stellarHealth.escrowPublicKey,
        amountXlm: artistRoyaltyAmt,
        currency: order.currency,
        status: hasArtistExternalWallet
          ? payoutStatusLabel
          : archived
            ? 'ARCHIVED'
            : order.paymentStatus === 'PAYMENT_VERIFIED'
              ? settled
                ? 'ALLOCATED'
                : 'ESCROWED'
              : 'PENDING',
        txHash: order.settlementTxHash || (settled ? order.stellarTxHash : null),
      })
    }

    const bd = order.royaltyBreakdown as unknown as RoyaltyDistributionResult | null
    if (bd?.collectorRoyalties && bd.collectorRoyalties.length > 0) {
      for (const share of bd.collectorRoyalties) {
        if (share.amount <= 0) continue
        ledger.push({
          id: `${order.id}-col-roy-${share.collectorPosition}`,
          date: isoDate,
          orderId: order.orderId,
          artworkTitle,
          category: 'ROYALTY_PAYOUT',
          typeLabel: `Collector #${share.collectorPosition} Royalty (${Number(share.royaltyPercent).toFixed(2)}%)`,
          counterpartyName: share.ownerName || `Collector #${share.collectorPosition}`,
          counterpartyAddress: share.stellarPublicKey,
          amountXlm: Number(share.amount),
          currency: order.currency,
          status: payoutStatusLabel,
          txHash: order.settlementTxHash || (settled ? order.stellarTxHash : null),
        })
      }
    }

    // 4. Platform Fee
    if (platformFeeAmt > 0) {
      ledger.push({
        id: `${order.id}-platform`,
        date: isoDate,
        orderId: order.orderId,
        artworkTitle,
        category: 'PLATFORM_FEE',
        typeLabel: `Platform Fee (${Number(order.platformFeePercent).toFixed(2)}%)`,
        counterpartyName: 'Tove Heritage Treasury',
        counterpartyAddress: stellarHealth.escrowPublicKey,
        amountXlm: platformFeeAmt,
        currency: order.currency,
        status: order.paymentStatus === 'PAYMENT_VERIFIED' ? (settled ? 'SETTLED' : 'ESCROWED') : 'PENDING',
        txHash: order.settlementTxHash || order.stellarTxHash,
      })
    }

    // 4b. Treasury-Allocated Shipment Fee
    if (platformShippingAmt > 0) {
      ledger.push({
        id: `${order.id}-shipping`,
        date: isoDate,
        orderId: order.orderId,
        artworkTitle,
        category: 'SHIPPING_FEE',
        typeLabel: 'Shipment Fee (Tove Heritage)',
        counterpartyName: 'Tove Heritage Treasury',
        counterpartyAddress: stellarHealth.escrowPublicKey,
        amountXlm: platformShippingAmt,
        currency: order.currency,
        status: archived
          ? 'ARCHIVED'
          : order.paymentStatus === 'PAYMENT_VERIFIED'
            ? settled
              ? 'SETTLED'
              : 'ESCROWED'
            : 'PENDING',
        txHash: order.settlementTxHash || order.stellarTxHash,
      })
    }

    // 5. SEP-41 Certificate Issued
    if (
      order.certificateDeliveryStatus === 'SUCCEEDED' ||
      order.certificateDeliveryStatus === 'SETTLED' ||
      q?.artwork?.certificate?.status === 'VERIFIED'
    ) {
      ledger.push({
        id: `${order.id}-cert`,
        date: isoDate,
        orderId: order.orderId,
        artworkTitle,
        category: 'CERTIFICATE_ISSUED',
        typeLabel: `SEP-41 Certificate (${q?.artwork?.certificate?.certificateId || 'COA'})`,
        counterpartyName: buyerName,
        counterpartyAddress: order.buyerWallet || null,
        amountXlm: 1,
        currency: 'SEP-41',
        status: 'VERIFIED',
        txHash: order.certificateTxHash || order.stellarTxHash,
      })
    }
  }

  ledger.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  return {
    stellarHealth,
    summary: {
      escrowBalanceXlm: stellarHealth.escrowBalanceXlm,
      platformFeeRevenue: Number(platformFeeRevenue.toFixed(2)),
      pendingDistribution: Number(pendingDistribution.toFixed(2)),
      totalDistributed: Number(totalDistributed.toFixed(2)),
      settledOrdersCount: orders.filter(isSettledOrder).length,
      pendingOrdersCount: orders.filter(isPendingDistributionOrder).length,
    },
    ledger,
  }
}
