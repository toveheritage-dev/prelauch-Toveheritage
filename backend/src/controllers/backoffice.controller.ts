import type { Request, Response } from 'express'
import type { KycStatus, UserRole } from '@prisma/client'
import { asyncHandler } from '../utils/asyncHandler'
import { prisma } from '../utils/prisma'
import * as artworkService from '../services/artwork.service'
import { getBackofficeStellarHealth } from '../services/stellar.service'
import * as transactionService from '../services/transaction.service'
import * as userService from '../services/user.service'

export const getOverview = asyncHandler(async (_req: Request, res: Response) => {
  const [
    collectorsCount,
    kycPendingCount,
    artistsCount,
    artworksCount,
    collectorOwnedArtworksCount,
    artistHeldArtworksCount,
    activeQuotationsCount,
    verifiedTransactionsCount,
    settledTransactionsCount,
  ] = await Promise.all([
    prisma.user.count({ where: { role: 'COLLECTOR' } }),
    prisma.user.count({
      where: {
        role: 'COLLECTOR',
        kycStatus: { in: ['UNDER_REVIEW', 'REQUIRES_REVISION', 'NOT_SUBMITTED'] },
      },
    }),
    prisma.artistProfile.count(),
    prisma.artwork.count(),
    prisma.artwork.count({ where: { currentOwnerType: 'COLLECTOR' } }),
    prisma.artwork.count({ where: { currentOwnerType: 'ARTIST' } }),
    prisma.quotation.count({ where: { status: { in: ['DRAFT', 'SENT', 'ACCEPTED'] } } }),
    prisma.transaction.count({ where: { paymentStatus: 'PAYMENT_VERIFIED' } }),
    prisma.transaction.count({
      where: { settlementStatus: { in: ['SETTLED', 'SUCCEEDED'] } },
    }),
  ])

  res.status(200).json({
    success: true,
    data: {
      collectorsCount,
      kycPendingCount,
      artistsCount,
      artworksCount,
      collectorOwnedArtworksCount,
      artistHeldArtworksCount,
      activeQuotationsCount,
      verifiedTransactionsCount,
      settledTransactionsCount,
    },
  })
})

export const listUsers = asyncHandler(async (req: Request, res: Response) => {
  const users = await userService.listKycQueue({
    kycStatus: req.query.kycStatus as KycStatus | undefined,
    role: req.query.role as UserRole | undefined,
    search: req.query.search as string | undefined,
  })
  res.status(200).json({ success: true, data: users })
})

export const listCollectors = asyncHandler(async (req: Request, res: Response) => {
  const collectors = await userService.listKycQueue({
    kycStatus: req.query.kycStatus as KycStatus | undefined,
    role: 'COLLECTOR',
    search: req.query.search as string | undefined,
  })
  res.status(200).json({ success: true, data: collectors })
})

export const getStellarHealth = asyncHandler(async (_req: Request, res: Response) => {
  const health = await getBackofficeStellarHealth()
  res.status(200).json({ success: true, data: health })
})

export const getWalletOverview = asyncHandler(async (_req: Request, res: Response) => {
  const overview = await transactionService.getBackofficeWalletOverview()
  res.status(200).json({ success: true, data: overview })
})

export const getArtworksProvenance = asyncHandler(async (req: Request, res: Response) => {
  const result = await artworkService.getBackofficeArtworksProvenance({
    search: req.query.search as string | undefined,
    custodyStatus: (req.query.custodyStatus as
      | 'ALL'
      | 'WITH_ARTIST'
      | 'TOVE_VAULT'
      | 'WITH_COLLECTOR'
      | 'ON_EXHIBITION'
      | undefined) ?? 'ALL',
    ownerType: (req.query.ownerType as 'ALL' | 'ARTIST' | 'COLLECTOR' | undefined) ?? 'ALL',
  })
  res.status(200).json({ success: true, data: result })
})

export const updateArtworkPosition = asyncHandler(async (req: Request, res: Response) => {
  const updated = await artworkService.updateArtworkPosition(
    req.params.artworkId,
    req.user!.sub,
    req.body
  )
  res.status(200).json({ success: true, data: updated })
})

export const buildOrderSettlementXdr = asyncHandler(async (req: Request, res: Response) => {
  const result = await transactionService.buildBackofficeSettlementXdr(
    req.params.orderId,
    req.body.signerPublicKey
  )
  res.status(200).json({ success: true, data: result })
})

export const confirmOrderSettlement = asyncHandler(async (req: Request, res: Response) => {
  const updated = await transactionService.confirmBackofficeSettlement(
    req.params.orderId,
    req.user!.sub,
    req.body
  )
  res.status(200).json({ success: true, data: updated })
})

export const archiveLegacyOrder = asyncHandler(async (req: Request, res: Response) => {
  const updated = await transactionService.archiveLegacyOrder(
    req.params.orderId,
    req.user!.sub,
    req.body?.reason
  )
  res.status(200).json({ success: true, data: updated })
})
