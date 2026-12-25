import { env } from '../config/env'

export interface OwnershipHistoryInput {
  ownerId: string
  ownerName?: string
  stellarPublicKey: string | null
  collectorPosition: number
  baseRoyaltyPercent: number
}

export interface CollectorRoyaltyShare {
  ownerId: string
  ownerName?: string
  stellarPublicKey: string | null
  collectorPosition: number
  rateMechanism: 'FIXED_RATE' | 'PROGRESSIVE_REDUCTION'
  baseRoyaltyPercent: number
  royaltyPercent: number
  reductionPercent: number
  amount: number
}

export type ShippingFeeAllocation = 'SELLER' | 'PLATFORM'

export interface RoyaltyDistributionResult {
  artworkPrice: number
  shippingFee: number
  shippingFeeRecipient: ShippingFeeAllocation
  sellerShippingAmount: number
  platformShippingAmount: number
  totalSellerPayout: number
  isPrimarySale: boolean
  totalAmount: number
  subtotalPayment: number
  artistRoyaltyPercent: number
  artistRoyaltyAmount: number
  collectorRoyaltyPercent: number
  totalRoyaltyPercent: number
  totalCollectorRoyalties: number
  platformFeePercent: number
  platformFee: number
  sellerAmount: number
  isGalleryCollab: boolean
  sellerSplitPct: number
  gallerySplitPct: number
  netSellerProceeds: number
  netGalleryProceeds: number
  nextCollectorPosition: number
  nextCollectorInitialPercent: number
  nextCollectorReductionPercent: number
  collectorRoyalties: CollectorRoyaltyShare[]
}

export interface RoyaltyCalculationOptions {
  saleAmount: number
  shippingFee?: number
  shippingFeeRecipient?: ShippingFeeAllocation
  sellerId: string
  isPrimarySale?: boolean
  ownershipHistory: OwnershipHistoryInput[]
  isGalleryCollab?: boolean
  sellerSplitPct?: number
  gallerySplitPct?: number
  platformFeePercent?: number
  artistRoyaltyPercent?: number
  firstCollectorBasePercent?: number
  tierStepDownPercent?: number
  subsequentTransferDecayPercent?: number
  minimumRoyaltyPercent?: number
}

export interface NextBuyerEntitlementPreview {
  nextCollectorPosition: number
  collectorPositionLabel: string
  rateMechanism: 'FIXED_RATE' | 'PROGRESSIVE_REDUCTION'
  baseRoyaltyPercent: number
  royaltyEntitlementPercent: number
  royaltyReductionPercent: number
}

function roundToTwoDecimals(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/**
 * Computes the starting royalty rate when a collector enters at position `position`.
 * - Position 1 (First Collector): stays fixed at basePercent (default 1.00%, 0% reduction).
 * - Position >= 2: starts at a progressively stepped-down percentage based on position.
 */
export function computeCollectorStartingPercent(
  position: number,
  basePercent = env.DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT,
  tierStepDownPercent = 0.25,
  minimumRoyaltyPercent = 0.1
): number {
  if (position <= 1) {
    return roundToTwoDecimals(basePercent)
  }
  const stepped = basePercent - (position - 1) * tierStepDownPercent
  return roundToTwoDecimals(Math.max(minimumRoyaltyPercent, stepped))
}

/**
 * Computes the effective royalty rate for an existing prior collector during a new transfer
 * to `nextBuyerPosition`. Matches `contracts/tove-settlement/src/lib.rs` BPS rules identically.
 */
export function computeEffectiveRoyaltyForHolder(
  holder: OwnershipHistoryInput,
  nextBuyerPosition: number,
  options: {
    firstCollectorBasePercent?: number
    tierStepDownPercent?: number
    subsequentTransferDecayPercent?: number
    minimumRoyaltyPercent?: number
  } = {}
): {
  rateMechanism: 'FIXED_RATE' | 'PROGRESSIVE_REDUCTION'
  baseRoyaltyPercent: number
  royaltyPercent: number
  reductionPercent: number
} {
  const basePercent = roundToTwoDecimals(
    holder.baseRoyaltyPercent ||
      options.firstCollectorBasePercent ||
      env.DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT
  )

  // First Collector (Position 1) always receives a fixed perpetual royalty rate with 0% reduction
  if (holder.collectorPosition === 1) {
    return {
      rateMechanism: 'FIXED_RATE',
      baseRoyaltyPercent: basePercent,
      royaltyPercent: basePercent,
      reductionPercent: 0,
    }
  }

  const tierStepDown = options.tierStepDownPercent ?? 0.25
  const decayPerTransfer = options.subsequentTransferDecayPercent ?? 0.15
  const minimumRate = options.minimumRoyaltyPercent ?? 0.1

  const startingRate = computeCollectorStartingPercent(
    holder.collectorPosition,
    basePercent,
    tierStepDown,
    minimumRate
  )

  // Count how many ownership transfers have occurred after this collector sold the piece
  const transfersAfterHolderSale = Math.max(
    0,
    nextBuyerPosition - holder.collectorPosition - 2
  )

  const effectiveRate = roundToTwoDecimals(
    Math.max(minimumRate, startingRate - transfersAfterHolderSale * decayPerTransfer)
  )
  const reductionPercent = roundToTwoDecimals(Math.max(0, basePercent - effectiveRate))

  return {
    rateMechanism: 'PROGRESSIVE_REDUCTION',
    baseRoyaltyPercent: basePercent,
    royaltyPercent: effectiveRate,
    reductionPercent,
  }
}

/**
 * Pure, deterministic Smart-Contract-aligned Additive Breakdown Engine.
 * Buyer pays: Artwork Price + Artist Royalty + Collector Royalty + Platform Fee (+ live Stellar Gas Fee).
 * Seller receives 100% of `artworkPrice`.
 */
export function calculateRoyaltyDistribution(
  input: RoyaltyCalculationOptions
): RoyaltyDistributionResult {
  if (input.saleAmount <= 0 || !Number.isFinite(input.saleAmount)) {
    throw new Error('saleAmount must be a positive finite number')
  }

  const artworkPrice = roundToTwoDecimals(input.saleAmount)
  const rawShipping = Number(input.shippingFee ?? 0)
  const shippingFee =
    Number.isFinite(rawShipping) && rawShipping > 0 ? roundToTwoDecimals(rawShipping) : 0
  const shippingFeeRecipient: ShippingFeeAllocation =
    input.shippingFeeRecipient === 'PLATFORM' ? 'PLATFORM' : 'SELLER'
  const sellerShippingAmount = shippingFeeRecipient === 'SELLER' ? shippingFee : 0
  const platformShippingAmount = shippingFeeRecipient === 'PLATFORM' ? shippingFee : 0
  const sortedHistory = [...input.ownershipHistory].sort(
    (a, b) => a.collectorPosition - b.collectorPosition
  )

  const inferredPrimary =
    input.isPrimarySale ??
    (sortedHistory.length === 0 || input.sellerId.startsWith('ARTIST:'))

  const platformFeePercent = roundToTwoDecimals(
    input.platformFeePercent ?? env.PLATFORM_FEE_PERCENT
  )
  const artistRoyaltyPercent = inferredPrimary
    ? 0
    : roundToTwoDecimals(
        input.artistRoyaltyPercent ?? env.DEFAULT_ARTIST_ROYALTY_PERCENT
      )
  const firstCollectorBasePercent =
    input.firstCollectorBasePercent ?? env.DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT

  const highestPosition =
    sortedHistory.length > 0
      ? sortedHistory[sortedHistory.length - 1].collectorPosition
      : 0
  const nextCollectorPosition = inferredPrimary ? 1 : Math.max(2, highestPosition + 1)

  const artistRoyaltyAmount = roundToTwoDecimals(
    (artworkPrice * artistRoyaltyPercent) / 100
  )
  const platformFee = roundToTwoDecimals((artworkPrice * platformFeePercent) / 100)

  const eligiblePastCollectors = inferredPrimary
    ? []
    : sortedHistory.filter(
        (holder) => holder.ownerId !== input.sellerId && holder.collectorPosition >= 1
      )

  const collectorRoyalties: CollectorRoyaltyShare[] = eligiblePastCollectors.map(
    (holder) => {
      const calc = computeEffectiveRoyaltyForHolder(holder, nextCollectorPosition, {
        firstCollectorBasePercent,
        tierStepDownPercent: input.tierStepDownPercent,
        subsequentTransferDecayPercent: input.subsequentTransferDecayPercent,
        minimumRoyaltyPercent: input.minimumRoyaltyPercent,
      })
      const shareAmount = roundToTwoDecimals(
        (artworkPrice * calc.royaltyPercent) / 100
      )

      return {
        ownerId: holder.ownerId,
        ownerName: holder.ownerName,
        stellarPublicKey: holder.stellarPublicKey,
        collectorPosition: holder.collectorPosition,
        rateMechanism: calc.rateMechanism,
        baseRoyaltyPercent: calc.baseRoyaltyPercent,
        royaltyPercent: calc.royaltyPercent,
        reductionPercent: calc.reductionPercent,
        amount: shareAmount,
      }
    }
  )

  const collectorRoyaltyPercent = roundToTwoDecimals(
    collectorRoyalties.reduce((sum, item) => sum + item.royaltyPercent, 0)
  )
  const totalCollectorRoyalties = roundToTwoDecimals(
    collectorRoyalties.reduce((sum, item) => sum + item.amount, 0)
  )

  const sellerAmount = artworkPrice
  const isGalleryCollab = Boolean(input.isGalleryCollab)
  let sellerSplitPct = 100
  let gallerySplitPct = 0
  let netSellerProceeds = sellerAmount
  let netGalleryProceeds = 0

  if (isGalleryCollab) {
    sellerSplitPct = roundToTwoDecimals(input.sellerSplitPct ?? 100)
    gallerySplitPct = roundToTwoDecimals(
      input.gallerySplitPct ?? roundToTwoDecimals(100 - sellerSplitPct)
    )
    if (
      !Number.isFinite(sellerSplitPct) ||
      !Number.isFinite(gallerySplitPct) ||
      sellerSplitPct < 0 ||
      gallerySplitPct < 0 ||
      Math.abs(sellerSplitPct + gallerySplitPct - 100) > 0.01
    ) {
      throw new Error('Gallery collaboration revenue split percentages must total exactly 100%')
    }
    netSellerProceeds = roundToTwoDecimals((sellerAmount * sellerSplitPct) / 100)
    netGalleryProceeds = roundToTwoDecimals(sellerAmount - netSellerProceeds)
  }

  const totalSellerPayout = roundToTwoDecimals(netSellerProceeds + sellerShippingAmount)

  // Shipping fee is strictly excluded from Artist Royalty, Collector Royalty, and Platform Fee bases
  const subtotalPayment = roundToTwoDecimals(
    artworkPrice + shippingFee + artistRoyaltyAmount + totalCollectorRoyalties + platformFee
  )

  const nextCollectorInitialPercent = computeCollectorStartingPercent(
    nextCollectorPosition,
    firstCollectorBasePercent,
    input.tierStepDownPercent ?? 0.25,
    input.minimumRoyaltyPercent ?? 0.1
  )
  const nextCollectorReductionPercent = roundToTwoDecimals(
    Math.max(0, firstCollectorBasePercent - nextCollectorInitialPercent)
  )

  return {
    artworkPrice,
    shippingFee,
    shippingFeeRecipient,
    sellerShippingAmount,
    platformShippingAmount,
    totalSellerPayout,
    isPrimarySale: inferredPrimary,
    totalAmount: subtotalPayment,
    subtotalPayment,
    artistRoyaltyPercent,
    artistRoyaltyAmount,
    collectorRoyaltyPercent,
    totalRoyaltyPercent: collectorRoyaltyPercent,
    totalCollectorRoyalties,
    platformFeePercent,
    platformFee,
    sellerAmount,
    isGalleryCollab,
    sellerSplitPct,
    gallerySplitPct,
    netSellerProceeds,
    netGalleryProceeds,
    nextCollectorPosition,
    nextCollectorInitialPercent,
    nextCollectorReductionPercent,
    collectorRoyalties,
  }
}

export function formatOrdinalCollectorSequence(position: number): string {
  const mod100 = position % 100
  if (mod100 >= 11 && mod100 <= 13) return `${position}th Collector`
  switch (position % 10) {
    case 1:
      return `${position}st Collector`
    case 2:
      return `${position}nd Collector`
    case 3:
      return `${position}rd Collector`
    default:
      return `${position}th Collector`
  }
}

export function formatCollectorPositionLabel(position: number): string {
  const positionLabels: Record<number, string> = {
    1: 'First Collector',
    2: 'Second Collector',
    3: 'Third Collector',
    4: 'Fourth Collector',
    5: 'Fifth Collector',
  }
  return positionLabels[position] ?? `Collector #${position}`
}

export function previewNextBuyerEntitlement(
  existingCollectorCount: number,
  options: {
    firstCollectorBasePercent?: number
    tierStepDownPercent?: number
    minimumRoyaltyPercent?: number
  } = {}
): NextBuyerEntitlementPreview {
  const basePercent =
    options.firstCollectorBasePercent ?? env.DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT
  const nextPosition = existingCollectorCount + 1
  const entitlement = computeCollectorStartingPercent(
    nextPosition,
    basePercent,
    options.tierStepDownPercent ?? 0.25,
    options.minimumRoyaltyPercent ?? 0.1
  )
  const reduction = roundToTwoDecimals(Math.max(0, basePercent - entitlement))

  return {
    nextCollectorPosition: nextPosition,
    collectorPositionLabel: formatCollectorPositionLabel(nextPosition),
    rateMechanism: nextPosition === 1 ? 'FIXED_RATE' : 'PROGRESSIVE_REDUCTION',
    baseRoyaltyPercent: roundToTwoDecimals(basePercent),
    royaltyEntitlementPercent: entitlement,
    royaltyReductionPercent: reduction,
  }
}
