import {
  Address,
  Contract,
  Keypair,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk'
import { env } from '../config/env'
import {
  calculateRoyaltyDistribution,
  type CollectorRoyaltyShare,
  type OwnershipHistoryInput,
  type RoyaltyDistributionResult,
} from './royalty.service'
import {
  createHorizonServer,
  getPublicThWalletKey,
  getSorobanRpcUrl,
  getStellarNetworkPassphrase,
  resolvePriorityFeeStroops,
} from './stellar.service'

const STROOPS_PER_XLM = 10_000_000
const READONLY_SOURCE_FALLBACK =
  'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'

let singletonSorobanRpc: rpc.Server | null = null
let singletonSorobanUrl = ''

const fundedAccountCache = new Map<string, { funded: boolean; checkedAt: number }>()
const FUNDED_ACCOUNT_TTL_MS = 60_000

export function createSorobanRpcServer(): rpc.Server {
  const url = getSorobanRpcUrl()
  if (!singletonSorobanRpc || singletonSorobanUrl !== url) {
    singletonSorobanRpc = new rpc.Server(url)
    singletonSorobanUrl = url
  }
  return singletonSorobanRpc
}

export interface SorobanGasEstimate {
  priorityFeeStroops: number
  estimatedOperationsCount: number
  gasFeeEstimate: number
  sorobanRpcUrl: string
}

export interface SorobanContractBreakdown extends RoyaltyDistributionResult {
  currency: 'XLM' | 'USDC'
  settlementMode: 'IMMEDIATE' | 'MANAGED'
  artistRoyaltyPct: number
  collectorRoyaltyPct: number
  platformFeePct: number
  platformFeeAmount: number
  gasFeeEstimate: number
  priorityFeeStroops: number
  estimatedOperationsCount: number
  totalPayment: number
  estimatedTotalWithGas: number
  contractSource: 'SOROBAN_RPC_SIMULATION' | 'SOROBAN_SYNCHRONIZED_SPEC'
  sorobanContractId: string | null
  sorobanRpcUrl: string
  networkPassphrase: string
}

export interface PayoutOperationTarget {
  destination: string
  amount: number
  roleLabel: string
  isDirectRecipientWallet: boolean
}

export interface ValidatedPayoutPlan {
  settlementMode: 'IMMEDIATE' | 'MANAGED'
  operations: PayoutOperationTarget[]
  recipients: Array<{
    role:
      | 'SELLER'
      | 'GALLERY_SPLIT'
      | 'ARTIST_ROYALTY'
      | 'COLLECTOR_ROYALTY'
      | 'PLATFORM_FEE'
      | 'PLATFORM_SHIPPING'
    label: string
    intendedWallet: string | null
    routedDestination: string
    amount: number
    percent: number
    routedViaEscrowFallback: boolean
  }>
  escrowFallbackRecipients: string[]
  subtotalAmount: number
  totalOperationCount: number
}

function roundToSixDecimals(val: number): number {
  return Math.round((val + Number.EPSILON) * 1_000_000) / 1_000_000
}

function roundToTwoDecimals(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100
}

export async function getLiveNetworkGasEstimate(
  estimatedOperationsCount = 2
): Promise<SorobanGasEstimate> {
  const opsCount = Math.max(1, Math.min(20, Math.round(estimatedOperationsCount)))
  const sorobanRpcUrl = getSorobanRpcUrl()

  if (process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test') {
    const stroops = 2000
    return {
      priorityFeeStroops: stroops,
      estimatedOperationsCount: opsCount,
      gasFeeEstimate: roundToSixDecimals((stroops * opsCount) / STROOPS_PER_XLM),
      sorobanRpcUrl,
    }
  }

  const horizonServer = createHorizonServer()
  const sorobanServer = createSorobanRpcServer()

  const [horizonFee, sorobanFee] = await Promise.all([
    resolvePriorityFeeStroops(horizonServer).catch(() => 2000),
    sorobanServer
      .getFeeStats()
      .then((res) => {
        const inclusion = Number(res?.sorobanInclusionFee?.p90 ?? 0)
        return Number.isFinite(inclusion) && inclusion > 0 ? Math.ceil(inclusion) : 0
      })
      .catch(() => 0),
  ])

  const effectiveStroopsPerOp = Math.max(2000, horizonFee, sorobanFee)
  const gasFeeEstimate = roundToSixDecimals(
    (effectiveStroopsPerOp * opsCount) / STROOPS_PER_XLM
  )

  return {
    priorityFeeStroops: effectiveStroopsPerOp,
    estimatedOperationsCount: opsCount,
    gasFeeEstimate,
    sorobanRpcUrl,
  }
}

async function trySimulateSorobanCalculateBreakdown(params: {
  contractId: string
  artworkPrice: number
  isPrimarySale: boolean
  sellerPublicKey: string
  ownershipHistory: OwnershipHistoryInput[]
}): Promise<Partial<RoyaltyDistributionResult> | null> {
  if (!StrKey.isValidContract(params.contractId)) {
    return null
  }
  if (process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test') {
    return null
  }

  try {
    const rpcServer = createSorobanRpcServer()
    const networkPassphrase = getStellarNetworkPassphrase()
    const sourcePubKey = StrKey.isValidEd25519PublicKey(getPublicThWalletKey())
      ? getPublicThWalletKey()
      : Keypair.random().publicKey()

    const sourceAccount = await rpcServer.getAccount(sourcePubKey)
    const contract = new Contract(params.contractId)

    const validSeller = StrKey.isValidEd25519PublicKey(params.sellerPublicKey)
      ? params.sellerPublicKey
      : sourcePubKey

    const stroopsPrice = BigInt(Math.round(params.artworkPrice * STROOPS_PER_XLM))
    const priorsScVal = xdr.ScVal.scvVec(
      params.ownershipHistory.map((h) => {
        const holderAddr =
          h.stellarPublicKey && StrKey.isValidEd25519PublicKey(h.stellarPublicKey)
            ? h.stellarPublicKey
            : sourcePubKey
        return xdr.ScVal.scvMap([
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol('base_bps'),
            val: nativeToScVal(Math.round((h.baseRoyaltyPercent || 1) * 100), {
              type: 'u32',
            }),
          }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol('position'),
            val: nativeToScVal(h.collectorPosition, { type: 'u32' }),
          }),
          new xdr.ScMapEntry({
            key: xdr.ScVal.scvSymbol('recipient'),
            val: Address.fromString(holderAddr).toScVal(),
          }),
        ])
      })
    )

    const tx = new TransactionBuilder(sourceAccount, {
      fee: '100',
      networkPassphrase,
    })
      .addOperation(
        contract.call(
          'calculate_breakdown',
          nativeToScVal(stroopsPrice, { type: 'i128' }),
          nativeToScVal(params.isPrimarySale, { type: 'bool' }),
          Address.fromString(validSeller).toScVal(),
          priorsScVal
        )
      )
      .setTimeout(30)
      .build()

    const sim = await rpcServer.simulateTransaction(tx)
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result?.retval) {
      return null
    }

    const decoded = scValToNative(sim.result.retval) as Record<string, unknown> | null
    if (!decoded || typeof decoded !== 'object') {
      return null
    }

    const toNum = (val: unknown, div = 1) => Number(val ?? 0) / div
    const rawSplits = Array.isArray(decoded.collector_splits)
      ? (decoded.collector_splits as Array<Record<string, unknown>>)
      : []

    const matchedSplits: CollectorRoyaltyShare[] = rawSplits.map((sp) => {
      const pos = Number(sp.position ?? 1)
      const existingHolder = params.ownershipHistory.find(
        (h) => h.collectorPosition === pos
      )
      const effPct = roundToTwoDecimals(toNum(sp.effective_bps, 100))
      const basePct = roundToTwoDecimals(existingHolder?.baseRoyaltyPercent ?? 1.0)
      return {
        ownerId: existingHolder?.ownerId ?? `collector-${pos}`,
        ownerName: existingHolder?.ownerName,
        stellarPublicKey:
          existingHolder?.stellarPublicKey ?? (sp.recipient ? String(sp.recipient) : null),
        collectorPosition: pos,
        rateMechanism: pos === 1 ? 'FIXED_RATE' : 'PROGRESSIVE_REDUCTION',
        baseRoyaltyPercent: basePct,
        royaltyPercent: effPct,
        reductionPercent: roundToTwoDecimals(Math.max(0, basePct - effPct)),
        amount: roundToTwoDecimals(toNum(sp.amount, STROOPS_PER_XLM)),
      }
    })

    return {
      artworkPrice: roundToTwoDecimals(toNum(decoded.artwork_price, STROOPS_PER_XLM)),
      isPrimarySale: Boolean(decoded.is_primary_sale),
      artistRoyaltyPercent: roundToTwoDecimals(toNum(decoded.artist_royalty_bps, 100)),
      artistRoyaltyAmount: roundToTwoDecimals(
        toNum(decoded.artist_royalty_amount, STROOPS_PER_XLM)
      ),
      collectorRoyaltyPercent: roundToTwoDecimals(
        toNum(decoded.collector_royalty_bps, 100)
      ),
      totalRoyaltyPercent: roundToTwoDecimals(
        toNum(decoded.collector_royalty_bps, 100)
      ),
      totalCollectorRoyalties: roundToTwoDecimals(
        toNum(decoded.collector_royalty_amount, STROOPS_PER_XLM)
      ),
      platformFeePercent: roundToTwoDecimals(toNum(decoded.platform_fee_bps, 100)),
      platformFee: roundToTwoDecimals(
        toNum(decoded.platform_fee_amount, STROOPS_PER_XLM)
      ),
      subtotalPayment: roundToTwoDecimals(
        toNum(decoded.subtotal_payment, STROOPS_PER_XLM)
      ),
      totalAmount: roundToTwoDecimals(toNum(decoded.subtotal_payment, STROOPS_PER_XLM)),
      sellerAmount: roundToTwoDecimals(toNum(decoded.seller_amount, STROOPS_PER_XLM)),
      nextCollectorPosition: Number(decoded.next_collector_position ?? 1),
      nextCollectorInitialPercent: roundToTwoDecimals(
        toNum(decoded.next_collector_bps, 100)
      ),
      collectorRoyalties: matchedSplits,
    }
  } catch {
    return null
  }
}

export async function calculateContractBreakdown(params: {
  agreedPrice: number
  shippingFee?: number
  shippingFeeRecipient?: 'SELLER' | 'PLATFORM'
  currency?: 'XLM' | 'USDC'
  settlementMode?: 'IMMEDIATE' | 'MANAGED'
  isPrimarySale: boolean
  sellerId: string
  sellerPublicKey?: string | null
  ownershipHistory: OwnershipHistoryInput[]
  isGalleryCollab?: boolean
  sellerSplitPct?: number
  gallerySplitPct?: number
}): Promise<SorobanContractBreakdown> {
  const settlementMode = params.settlementMode ?? 'IMMEDIATE'
  const configuredContractId =
    (env.SOROBAN_SETTLEMENT_CONTRACT_ID || env.SOROBAN_CERT_CONTRACT_ID || '').trim()

  const baseline = calculateRoyaltyDistribution({
    saleAmount: params.agreedPrice,
    shippingFee: params.shippingFee ?? 0,
    shippingFeeRecipient: params.shippingFeeRecipient ?? 'SELLER',
    isPrimarySale: params.isPrimarySale,
    sellerId: params.sellerId,
    ownershipHistory: params.ownershipHistory,
    isGalleryCollab: params.isGalleryCollab,
    sellerSplitPct: params.sellerSplitPct,
    gallerySplitPct: params.gallerySplitPct,
  })

  const simulated = configuredContractId
    ? await trySimulateSorobanCalculateBreakdown({
        contractId: configuredContractId,
        artworkPrice: params.agreedPrice,
        isPrimarySale: params.isPrimarySale,
        sellerPublicKey: params.sellerPublicKey || READONLY_SOURCE_FALLBACK,
        ownershipHistory: params.ownershipHistory,
      })
    : null

  const simulatedSubtotal = simulated
    ? roundToTwoDecimals(
        (simulated.artworkPrice ?? baseline.artworkPrice) +
          baseline.shippingFee +
          (simulated.artistRoyaltyAmount ?? baseline.artistRoyaltyAmount) +
          (simulated.totalCollectorRoyalties ?? baseline.totalCollectorRoyalties) +
          (simulated.platformFee ?? baseline.platformFee)
      )
    : baseline.subtotalPayment

  const merged: RoyaltyDistributionResult = simulated
    ? {
        ...baseline,
        ...simulated,
        shippingFee: baseline.shippingFee,
        shippingFeeRecipient: baseline.shippingFeeRecipient,
        sellerShippingAmount: baseline.sellerShippingAmount,
        platformShippingAmount: baseline.platformShippingAmount,
        totalSellerPayout: baseline.totalSellerPayout,
        subtotalPayment: simulatedSubtotal,
        totalAmount: simulatedSubtotal,
        isGalleryCollab: baseline.isGalleryCollab,
        sellerSplitPct: baseline.sellerSplitPct,
        gallerySplitPct: baseline.gallerySplitPct,
        netSellerProceeds: baseline.netSellerProceeds,
        netGalleryProceeds: baseline.netGalleryProceeds,
        nextCollectorReductionPercent: roundToTwoDecimals(
          Math.max(
            0,
            env.DEFAULT_FIRST_COLLECTOR_ROYALTY_PERCENT -
              (simulated.nextCollectorInitialPercent ?? baseline.nextCollectorInitialPercent)
          )
        ),
      }
    : baseline

  // Distinct horizon operations estimate:
  // - MANAGED: 1 Escrow Transfer + 1 COA Proof op
  // - IMMEDIATE: Seller + Optional Gallery Split + Platform + Artist Royalty (>0) + Prior Collectors + COA Proof
  const estimatedOperationsCount =
    settlementMode === 'MANAGED'
      ? 2
      : 2 +
        (merged.isGalleryCollab && merged.netGalleryProceeds > 0 ? 1 : 0) +
        (merged.artistRoyaltyAmount > 0 ? 1 : 0) +
        merged.collectorRoyalties.length +
        1

  const gas = await getLiveNetworkGasEstimate(estimatedOperationsCount)
  const totalPayment = merged.subtotalPayment
  const estimatedTotalWithGas = roundToSixDecimals(totalPayment + gas.gasFeeEstimate)

  return {
    ...merged,
    currency: params.currency ?? 'XLM',
    settlementMode,
    artistRoyaltyPct: merged.artistRoyaltyPercent,
    collectorRoyaltyPct: merged.collectorRoyaltyPercent,
    platformFeePct: merged.platformFeePercent,
    platformFeeAmount: merged.platformFee,
    gasFeeEstimate: gas.gasFeeEstimate,
    priorityFeeStroops: gas.priorityFeeStroops,
    estimatedOperationsCount: gas.estimatedOperationsCount,
    totalPayment,
    estimatedTotalWithGas,
    contractSource: simulated
      ? 'SOROBAN_RPC_SIMULATION'
      : 'SOROBAN_SYNCHRONIZED_SPEC',
    sorobanContractId: configuredContractId || null,
    sorobanRpcUrl: gas.sorobanRpcUrl,
    networkPassphrase: getStellarNetworkPassphrase(),
  }
}

export async function isHorizonAccountFundedCached(publicKey: string): Promise<boolean> {
  if (!StrKey.isValidEd25519PublicKey(publicKey)) return false
  if (process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test') {
    return true
  }

  const cached = fundedAccountCache.get(publicKey)
  if (cached && Date.now() - cached.checkedAt < FUNDED_ACCOUNT_TTL_MS) {
    return cached.funded
  }

  try {
    await createHorizonServer().loadAccount(publicKey)
    fundedAccountCache.set(publicKey, { funded: true, checkedAt: Date.now() })
    return true
  } catch {
    fundedAccountCache.set(publicKey, { funded: false, checkedAt: Date.now() })
    return false
  }
}

/**
 * Resolves exact multi-op destination payouts for Buyer's single Freighter transaction.
 * Any recipient without an active/funded Stellar Testnet account is safely routed to TH Treasury
 * custody (avoiding `op_no_destination` on unfunded demo accounts) while preserving logical breakdown.
 */
export async function resolveValidatedPayoutPlan(params: {
  breakdown: RoyaltyDistributionResult
  settlementMode?: 'IMMEDIATE' | 'MANAGED'
  sellerWallet: string | null | undefined
  galleryWallet?: string | null | undefined
  galleryName?: string | null | undefined
  artistWallet: string | null | undefined
  artistName?: string
  sellerName?: string
  verifyDestinationsOnHorizon?: boolean
}): Promise<ValidatedPayoutPlan> {
  const settlementMode = params.settlementMode ?? 'IMMEDIATE'
  const thWallet = getPublicThWalletKey()
  const verifyOnChain = params.verifyDestinationsOnHorizon !== false

  const rawCandidates = Array.from(
    new Set(
      [
        params.sellerWallet,
        params.galleryWallet,
        params.artistWallet,
        ...params.breakdown.collectorRoyalties.map((c) => c.stellarPublicKey),
      ].filter((k): k is string => Boolean(k && StrKey.isValidEd25519PublicKey(k)))
    )
  )

  const fundedStatus = new Map<string, boolean>()
  if (verifyOnChain && settlementMode === 'IMMEDIATE' && rawCandidates.length > 0) {
    const checks = await Promise.all(
      rawCandidates.map(async (addr) => [addr, await isHorizonAccountFundedCached(addr)] as const)
    )
    for (const [addr, ok] of checks) {
      fundedStatus.set(addr, ok)
    }
  } else {
    for (const addr of rawCandidates) {
      fundedStatus.set(addr, true)
    }
  }

  const resolveSafeDestination = (
    preferred: string | null | undefined
  ): { destination: string; fallback: boolean } => {
    if (settlementMode === 'MANAGED') {
      return { destination: thWallet, fallback: false }
    }
    if (
      preferred &&
      StrKey.isValidEd25519PublicKey(preferred) &&
      (fundedStatus.get(preferred) ?? false)
    ) {
      return { destination: preferred, fallback: false }
    }
    return { destination: thWallet, fallback: preferred !== thWallet }
  }

  const recipients: ValidatedPayoutPlan['recipients'] = []
  const escrowFallbackRecipients: string[] = []

  const isArtistSeller = params.breakdown.isPrimarySale

  // 1. Seller Share (Artwork proceeds + optional Seller Shipment Allocation)
  const sellerShipping =
    params.breakdown.shippingFeeRecipient === 'SELLER'
      ? roundToTwoDecimals(params.breakdown.shippingFee ?? 0)
      : 0
  const sellerTotalTarget = roundToTwoDecimals(
    params.breakdown.netSellerProceeds + sellerShipping
  )
  if (sellerTotalTarget > 0) {
    const sellerDest = resolveSafeDestination(params.sellerWallet)
    const retainedForArtist =
      isArtistSeller && (!params.sellerWallet || sellerDest.destination === thWallet)
    if (sellerDest.fallback && !retainedForArtist) {
      escrowFallbackRecipients.push(params.sellerName || 'Seller')
    }
    recipients.push({
      role: 'SELLER',
      label: retainedForArtist
        ? sellerShipping > 0
          ? `Artist Payout + Shipment Allocation (${params.sellerName || 'Artist Studio'})`
          : `Artist Payout Allocation (${params.sellerName || 'Artist Studio'})`
        : sellerShipping > 0
          ? `Seller + Shipment (${params.sellerName || 'Current Owner'})`
          : `Seller (${params.sellerName || 'Current Owner'})`,
      intendedWallet: params.sellerWallet || (retainedForArtist ? thWallet : null),
      routedDestination: sellerDest.destination,
      amount: sellerTotalTarget,
      percent: params.breakdown.sellerSplitPct,
      routedViaEscrowFallback: sellerDest.fallback && !retainedForArtist,
    })
  }

  // 1b. Gallery Collaboration Split (when enabled)
  if (params.breakdown.isGalleryCollab && params.breakdown.netGalleryProceeds > 0) {
    const galleryDest = resolveSafeDestination(params.galleryWallet)
    if (galleryDest.fallback) {
      escrowFallbackRecipients.push(`${params.galleryName || 'Partner Gallery'} (Gallery Split)`)
    }
    recipients.push({
      role: 'GALLERY_SPLIT',
      label: `Gallery Share (${params.galleryName || 'Partner Gallery'})`,
      intendedWallet: params.galleryWallet || null,
      routedDestination: galleryDest.destination,
      amount: params.breakdown.netGalleryProceeds,
      percent: params.breakdown.gallerySplitPct,
      routedViaEscrowFallback: galleryDest.fallback,
    })
  }

  // 2. Artist Royalty Share (0% primary, 5% secondary — retained in Treasury Escrow if Non-Platform Artist has no wallet)
  if (params.breakdown.artistRoyaltyAmount > 0) {
    const artistDest = resolveSafeDestination(params.artistWallet)
    const retainedArtistRoyalty = !params.artistWallet || artistDest.destination === thWallet
    if (artistDest.fallback && !retainedArtistRoyalty) {
      escrowFallbackRecipients.push(`${params.artistName || 'Original Artist'} (Artist Royalty)`)
    }
    recipients.push({
      role: 'ARTIST_ROYALTY',
      label: retainedArtistRoyalty
        ? `Artist Royalty Allocation (${params.artistName || 'Original Artist'})`
        : `Artist Royalty (${params.artistName || 'Original Artist'})`,
      intendedWallet: params.artistWallet || (retainedArtistRoyalty ? thWallet : null),
      routedDestination: artistDest.destination,
      amount: params.breakdown.artistRoyaltyAmount,
      percent: params.breakdown.artistRoyaltyPercent,
      routedViaEscrowFallback: artistDest.fallback && !retainedArtistRoyalty,
    })
  }

  // 3. Prior Collector Royalty Shares
  for (const col of params.breakdown.collectorRoyalties) {
    if (col.amount <= 0) continue
    const colDest = resolveSafeDestination(col.stellarPublicKey)
    if (colDest.fallback) {
      escrowFallbackRecipients.push(
        `Collector #${col.collectorPosition} (${col.ownerName || col.ownerId})`
      )
    }
    recipients.push({
      role: 'COLLECTOR_ROYALTY',
      label: `Collector #${col.collectorPosition} Royalty`,
      intendedWallet: col.stellarPublicKey,
      routedDestination: colDest.destination,
      amount: col.amount,
      percent: col.royaltyPercent,
      routedViaEscrowFallback: colDest.fallback,
    })
  }

  // 4. Platform Fee (10% of Artwork Price)
  if (params.breakdown.platformFee > 0) {
    recipients.push({
      role: 'PLATFORM_FEE',
      label: 'Tove Heritage Platform Fee',
      intendedWallet: thWallet,
      routedDestination: thWallet,
      amount: params.breakdown.platformFee,
      percent: params.breakdown.platformFeePercent,
      routedViaEscrowFallback: false,
    })
  }

  // 5. Optional Shipment Allocation handled by Tove Heritage Treasury
  const platformShipping =
    params.breakdown.shippingFeeRecipient === 'PLATFORM'
      ? roundToTwoDecimals(params.breakdown.shippingFee ?? 0)
      : 0
  if (platformShipping > 0) {
    recipients.push({
      role: 'PLATFORM_SHIPPING',
      label: 'Shipment Allocation (Tove Heritage)',
      intendedWallet: thWallet,
      routedDestination: thWallet,
      amount: platformShipping,
      percent: 0,
      routedViaEscrowFallback: false,
    })
  }

  if (settlementMode === 'MANAGED') {
    const operations: PayoutOperationTarget[] = [
      {
        destination: thWallet,
        amount: params.breakdown.subtotalPayment,
        roleLabel: 'Managed Escrow Custody (Held Pending Backoffice Release)',
        isDirectRecipientWallet: true,
      },
    ]
    return {
      settlementMode,
      operations,
      recipients,
      escrowFallbackRecipients: [],
      subtotalAmount: params.breakdown.subtotalPayment,
      totalOperationCount: 1,
    }
  }

  // Group identical routed destinations into single clean Operation.payment transfers
  const grouped = new Map<string, { amount: number; labels: string[]; isDirect: boolean }>()
  for (const item of recipients) {
    const existing = grouped.get(item.routedDestination)
    if (existing) {
      existing.amount = roundToTwoDecimals(existing.amount + item.amount)
      existing.labels.push(item.label)
    } else {
      grouped.set(item.routedDestination, {
        amount: item.amount,
        labels: [item.label],
        isDirect: !item.routedViaEscrowFallback,
      })
    }
  }

  const operations: PayoutOperationTarget[] = Array.from(grouped.entries()).map(
    ([destination, entry]) => ({
      destination,
      amount: entry.amount,
      roleLabel: entry.labels.join(' + '),
      isDirectRecipientWallet: entry.isDirect,
    })
  )

  return {
    settlementMode,
    operations,
    recipients,
    escrowFallbackRecipients,
    subtotalAmount: params.breakdown.subtotalPayment,
    totalOperationCount: operations.length,
  }
}
