import type {
  ApiQuotation,
  ApiQuotationBreakdown,
  ShippingFeeRecipient,
} from '../types/api'

export interface NormalizedBreakdownDisplay {
  agreedPrice: number
  shippingFee: number
  shippingFeeRecipient: ShippingFeeRecipient
  sellerShippingAmount: number
  platformShippingAmount: number
  totalSellerPayout: number
  currency: string
  isPrimarySale: boolean
  isGalleryCollab: boolean
  sellerSplitPct: number
  gallerySplitPct: number
  netSellerProceeds: number
  netGalleryProceeds: number
  artistRoyaltyPercent: number
  artistRoyaltyAmount: number
  collectorRoyaltyPercent: number
  collectorRoyaltyAmount: number
  platformFeePercent: number
  platformFeeAmount: number
  gasFeeEstimate: number
  totalPayment: number
  estimatedTotalWithGas: number
  contractSource?: string
  priorityFeeStroops?: number
}

export function extractBreakdownFromQuotation(
  q: Pick<
    ApiQuotation,
    | 'agreedPrice'
    | 'shippingFee'
    | 'shippingFeeRecipient'
    | 'currency'
    | 'artistRoyaltyPercent'
    | 'artistRoyaltyAmount'
    | 'collectorRoyaltyPercent'
    | 'collectorRoyaltyAmount'
    | 'platformFeePercent'
    | 'applicableFees'
    | 'estimatedGasFee'
    | 'totalPayment'
    | 'sellerId'
    | 'isGalleryCollab'
    | 'sellerSplitPct'
    | 'gallerySplitPct'
    | 'breakdownSnapshot'
  >
): NormalizedBreakdownDisplay {
  const snap = q.breakdownSnapshot
  const agreedPrice = Number(snap?.artworkPrice ?? q.agreedPrice ?? 0)
  const shippingFee = Number(snap?.shippingFee ?? q.shippingFee ?? 0)
  const shippingFeeRecipient: ShippingFeeRecipient =
    (snap?.shippingFeeRecipient ?? q.shippingFeeRecipient) === 'PLATFORM'
      ? 'PLATFORM'
      : 'SELLER'
  const sellerShippingAmount = Number(
    snap?.sellerShippingAmount ?? (shippingFeeRecipient === 'SELLER' ? shippingFee : 0)
  )
  const platformShippingAmount = Number(
    snap?.platformShippingAmount ?? (shippingFeeRecipient === 'PLATFORM' ? shippingFee : 0)
  )
  const isGalleryCollab = Boolean(snap?.isGalleryCollab ?? q.isGalleryCollab)
  const sellerSplitPct = Number(snap?.sellerSplitPct ?? q.sellerSplitPct ?? 100)
  const gallerySplitPct = Number(snap?.gallerySplitPct ?? q.gallerySplitPct ?? 0)
  const netSellerProceeds = Number(
    snap?.netSellerProceeds ??
      (isGalleryCollab
        ? Number(((agreedPrice * sellerSplitPct) / 100).toFixed(2))
        : agreedPrice)
  )
  const totalSellerPayout = Number(
    snap?.totalSellerPayout ?? (netSellerProceeds + sellerShippingAmount).toFixed(2)
  )
  const netGalleryProceeds = Number(
    snap?.netGalleryProceeds ??
      (isGalleryCollab ? Number((agreedPrice - netSellerProceeds).toFixed(2)) : 0)
  )
  const artistRoyaltyPercent = Number(
    snap?.artistRoyaltyPercent ?? q.artistRoyaltyPercent ?? 0
  )
  const artistRoyaltyAmount = Number(
    snap?.artistRoyaltyAmount ?? q.artistRoyaltyAmount ?? 0
  )
  const collectorRoyaltyPercent = Number(
    snap?.collectorRoyaltyPercent ?? q.collectorRoyaltyPercent ?? 0
  )
  const collectorRoyaltyAmount = Number(
    snap?.totalCollectorRoyalties ?? q.collectorRoyaltyAmount ?? 0
  )
  const platformFeePercent = Number(
    snap?.platformFeePercent ?? q.platformFeePercent ?? 10
  )
  const platformFeeAmount = Number(snap?.platformFee ?? q.applicableFees ?? 0)
  const gasFeeEstimate = Number(snap?.gasFeeEstimate ?? q.estimatedGasFee ?? 0.0008)
  const totalPayment = Number(
    snap?.totalPayment ??
      q.totalPayment ??
      agreedPrice + shippingFee + artistRoyaltyAmount + collectorRoyaltyAmount + platformFeeAmount
  )

  return {
    agreedPrice,
    shippingFee,
    shippingFeeRecipient,
    sellerShippingAmount,
    platformShippingAmount,
    totalSellerPayout,
    currency: q.currency || snap?.currency || 'USDC',
    isPrimarySale: snap?.isPrimarySale ?? q.sellerId === null,
    isGalleryCollab,
    sellerSplitPct,
    gallerySplitPct,
    netSellerProceeds,
    netGalleryProceeds,
    artistRoyaltyPercent,
    artistRoyaltyAmount,
    collectorRoyaltyPercent,
    collectorRoyaltyAmount,
    platformFeePercent,
    platformFeeAmount,
    gasFeeEstimate,
    totalPayment,
    estimatedTotalWithGas: Number(
      (snap?.estimatedTotalWithGas ?? totalPayment + gasFeeEstimate).toFixed(6)
    ),
    contractSource: snap?.contractSource,
    priorityFeeStroops: snap?.priorityFeeStroops,
  }
}

export function fromContractBreakdown(
  b: ApiQuotationBreakdown
): NormalizedBreakdownDisplay {
  const shippingFee = Number(b.shippingFee ?? 0)
  const shippingFeeRecipient: ShippingFeeRecipient =
    b.shippingFeeRecipient === 'PLATFORM' ? 'PLATFORM' : 'SELLER'
  const sellerShippingAmount = Number(
    b.sellerShippingAmount ?? (shippingFeeRecipient === 'SELLER' ? shippingFee : 0)
  )
  const platformShippingAmount = Number(
    b.platformShippingAmount ?? (shippingFeeRecipient === 'PLATFORM' ? shippingFee : 0)
  )
  const netSellerProceeds = b.netSellerProceeds ?? b.sellerAmount
  const totalSellerPayout = Number(
    b.totalSellerPayout ?? (netSellerProceeds + sellerShippingAmount).toFixed(2)
  )

  return {
    agreedPrice: b.artworkPrice,
    shippingFee,
    shippingFeeRecipient,
    sellerShippingAmount,
    platformShippingAmount,
    totalSellerPayout,
    currency: b.currency,
    isPrimarySale: b.isPrimarySale,
    isGalleryCollab: Boolean(b.isGalleryCollab),
    sellerSplitPct: b.sellerSplitPct ?? 100,
    gallerySplitPct: b.gallerySplitPct ?? 0,
    netSellerProceeds,
    netGalleryProceeds: b.netGalleryProceeds ?? 0,
    artistRoyaltyPercent: b.artistRoyaltyPercent,
    artistRoyaltyAmount: b.artistRoyaltyAmount,
    collectorRoyaltyPercent: b.collectorRoyaltyPercent,
    collectorRoyaltyAmount: b.totalCollectorRoyalties,
    platformFeePercent: b.platformFeePercent,
    platformFeeAmount: b.platformFee,
    gasFeeEstimate: b.gasFeeEstimate,
    totalPayment: b.totalPayment,
    estimatedTotalWithGas: b.estimatedTotalWithGas,
    contractSource: b.contractSource,
    priorityFeeStroops: b.priorityFeeStroops,
  }
}
