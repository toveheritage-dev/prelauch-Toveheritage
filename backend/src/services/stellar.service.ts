import { randomBytes } from 'node:crypto'
import {
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Memo,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
} from '@stellar/stellar-sdk'
import { env } from '../config/env'
import { AppError } from '../utils/AppError'
import type { CollectorRoyaltyShare } from './royalty.service'

export interface PublicStellarConfig {
  network: 'TESTNET' | 'PUBLIC'
  networkPassphrase: string
  horizonUrl: string
  sorobanRpcUrl: string
  thWalletPublicKey: string
  explorerTxBaseUrl: string
  explorerAssetBaseUrl: string
}

export interface HorizonTxSummary {
  successful: boolean
  memo_type: string
  memo?: string
  source_account: string
  ledger_attr?: number
  ledger?: unknown
}

export interface HorizonVerifyClient {
  transactions: () => {
    transaction: (hash: string) => {
      call: () => Promise<HorizonTxSummary>
    }
  }
  operations: () => {
    forTransaction: (hash: string) => {
      call: () => Promise<{
        records: Array<object>
      }>
    }
  }
}

export interface ExpectedPaymentSplit {
  destination: string
  amount: number
}

export interface VerifyIncomingPaymentParams {
  txHash: string
  expectedDestination: string
  expectedAmount: number
  expectedOperations?: ExpectedPaymentSplit[]
  expectedMemoOptions: string[]
  horizonClient?: HorizonVerifyClient
}

export interface VerifiedIncomingPaymentResult {
  txHash: string
  buyerWallet: string
  paidAmount: number
  ledger: number
  memo: string
}

export interface AtomicDistributionParams {
  shortCode: string
  sellerPublicKey: string | null | undefined
  sellerAmount: number
  galleryPublicKey?: string | null | undefined
  galleryAmount?: number
  artistPublicKey?: string | null | undefined
  artistAmount?: number
  collectorRoyalties: CollectorRoyaltyShare[]
}

export interface AtomicDistributionResult {
  distributionTxHash: string
  ledger: number
  operationsCount: number
}

export interface CombinedSettlementAndCertificateParams extends AtomicDistributionParams {
  artworkId: string
  certificateId: string
  buyerPublicKey: string
}

export interface CombinedSettlementAndCertificateResult {
  distributionTxHash: string
  ledger: number
  operationsCount: number
  certificateIncluded: boolean
  certificateMintResult?: CertificateMintResult
  missingTrustlineWarning?: string
}

export interface CertificateMintRequest {
  artworkId: string
  certificateId: string
  buyerPublicKey: string
}

export interface CertificateMintResult {
  tokenStandard: string
  network: string
  contractAddress: string
  tokenId: string
  issuer: string
  mintTxHash: string
}

export interface ICertificateAdapter {
  readonly standard: string
  mintAndTransfer(input: CertificateMintRequest): Promise<CertificateMintResult>
}

const FEE_CACHE_TTL_MS = 15_000
const MIN_PRIORITY_STROOPS = 2000
const MAX_PRIORITY_STROOPS = 100_000

let singletonHorizonServer: Horizon.Server | null = null
let singletonHorizonUrl = ''
let cachedFeeStroops: number | null = null
let cachedFeeAt = 0

export function getStellarNetworkPassphrase(): string {
  return (
    process.env.STELLAR_NETWORK_PASSPHRASE ||
    env.STELLAR_NETWORK_PASSPHRASE ||
    (env.STELLAR_NETWORK === 'PUBLIC' ? Networks.PUBLIC : Networks.TESTNET)
  )
}

export function getHorizonUrl(): string {
  return (
    process.env.STELLAR_HORIZON_URL ||
    env.STELLAR_HORIZON_URL ||
    'https://horizon-testnet.stellar.org'
  )
}

export function getSorobanRpcUrl(): string {
  return (
    process.env.STELLAR_SOROBAN_RPC_URL ||
    env.STELLAR_SOROBAN_RPC_URL ||
    'https://soroban-testnet.stellar.org'
  )
}

/**
 * Returns a persistent singleton Horizon.Server instance to keep HTTP/TLS sessions warm across requests.
 */
export function createHorizonServer(): Horizon.Server {
  const url = getHorizonUrl()
  if (!singletonHorizonServer || singletonHorizonUrl !== url) {
    singletonHorizonServer = new Horizon.Server(url)
    singletonHorizonUrl = url
  }
  return singletonHorizonServer
}

export async function resolvePriorityFeeStroops(server: Horizon.Server): Promise<number> {
  if (cachedFeeStroops !== null && Date.now() - cachedFeeAt < FEE_CACHE_TTL_MS) {
    return cachedFeeStroops
  }

  try {
    const stats = await server.feeStats()
    const rawP90 = Number(stats?.fee_charged?.p90 ?? MIN_PRIORITY_STROOPS)
    const clamped = Math.max(
      MIN_PRIORITY_STROOPS,
      Math.min(Number.isFinite(rawP90) ? Math.ceil(rawP90) : MIN_PRIORITY_STROOPS, MAX_PRIORITY_STROOPS)
    )
    cachedFeeStroops = clamped
    cachedFeeAt = Date.now()
    return clamped
  } catch {
    return Math.max(MIN_PRIORITY_STROOPS, Number(BASE_FEE))
  }
}

export interface EscrowKeyValidationResult {
  escrowConfigured: boolean
  escrowPublicKey: string
  keypair: Keypair | null
  issue?: string
}

export interface BackofficeStellarHealthResponse {
  escrowConfigured: boolean
  escrowPublicKey: string
  escrowBalanceXlm: string
  network: 'TESTNET' | 'PUBLIC'
  issue?: string
}

const PLACEHOLDER_STELLAR_PUBLIC_KEY =
  'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'

export function validateEscrowKeyConfiguration(overrides?: {
  publicKey?: string
  secretKey?: string
}): EscrowKeyValidationResult {
  const configuredPublic = (
    overrides?.publicKey ??
    process.env.TH_WALLET_PUBLIC_KEY ??
    env.TH_WALLET_PUBLIC_KEY ??
    ''
  ).trim()
  const rawSecret = (
    overrides?.secretKey ??
    process.env.TH_WALLET_SECRET_KEY ??
    env.TH_WALLET_SECRET_KEY ??
    ''
  ).trim()

  if (!rawSecret) {
    return {
      escrowConfigured: false,
      escrowPublicKey: configuredPublic,
      keypair: null,
      issue: 'TH_WALLET_SECRET_KEY is not configured',
    }
  }

  if (!rawSecret.startsWith('S') || !StrKey.isValidEd25519SecretSeed(rawSecret)) {
    return {
      escrowConfigured: false,
      escrowPublicKey: configuredPublic,
      keypair: null,
      issue: 'Secret key format must start with Stellar S...',
    }
  }

  let keypair: Keypair
  try {
    keypair = Keypair.fromSecret(rawSecret)
  } catch {
    return {
      escrowConfigured: false,
      escrowPublicKey: configuredPublic,
      keypair: null,
      issue: 'Secret key format must start with Stellar S...',
    }
  }

  const derivedPublic = keypair.publicKey()
  if (
    configuredPublic &&
    configuredPublic !== PLACEHOLDER_STELLAR_PUBLIC_KEY &&
    configuredPublic !== derivedPublic
  ) {
    return {
      escrowConfigured: false,
      escrowPublicKey: configuredPublic,
      keypair: null,
      issue: 'Secret key does not match TH_WALLET_PUBLIC_KEY',
    }
  }

  return {
    escrowConfigured: true,
    escrowPublicKey: derivedPublic,
    keypair,
  }
}

export function getPublicThWalletKey(): string {
  const validation = validateEscrowKeyConfiguration()
  if (validation.keypair) {
    return validation.keypair.publicKey()
  }
  if (validation.issue === 'Secret key does not match TH_WALLET_PUBLIC_KEY') {
    throw new AppError(validation.issue, 500, 'STELLAR_CONFIG_MISMATCH')
  }
  return (process.env.TH_WALLET_PUBLIC_KEY ?? env.TH_WALLET_PUBLIC_KEY ?? '').trim()
}

export function getPublicStellarConfig(): PublicStellarConfig {
  const networkSuffix = env.STELLAR_NETWORK === 'PUBLIC' ? 'public' : 'testnet'
  return {
    network: env.STELLAR_NETWORK,
    networkPassphrase: getStellarNetworkPassphrase(),
    horizonUrl: getHorizonUrl(),
    sorobanRpcUrl: getSorobanRpcUrl(),
    thWalletPublicKey: getPublicThWalletKey(),
    explorerTxBaseUrl: `https://stellar.expert/explorer/${networkSuffix}/tx`,
    explorerAssetBaseUrl: `https://stellar.expert/explorer/${networkSuffix}/asset`,
  }
}

export function resolveThEscrowKeypair(): Keypair {
  const validation = validateEscrowKeyConfiguration()
  if (!validation.escrowConfigured || !validation.keypair) {
    const isMismatch =
      validation.issue === 'Secret key does not match TH_WALLET_PUBLIC_KEY'
    throw new AppError(
      validation.issue || 'TH_WALLET_SECRET_KEY is not configured',
      isMismatch ? 500 : 503,
      isMismatch ? 'STELLAR_CONFIG_MISMATCH' : 'STELLAR_ESCROW_UNCONFIGURED'
    )
  }

  return validation.keypair
}

export async function getBackofficeStellarHealth(): Promise<BackofficeStellarHealthResponse> {
  const validation = validateEscrowKeyConfiguration()
  const escrowPublicKey =
    validation.escrowPublicKey ||
    (process.env.TH_WALLET_PUBLIC_KEY ?? env.TH_WALLET_PUBLIC_KEY ?? '').trim()

  let escrowBalanceXlm = '0.00'
  let horizonIssue: string | undefined

  const isTestEnv = process.env.NODE_ENV === 'test' || env.NODE_ENV === 'test'
  if (!isTestEnv && StrKey.isValidEd25519PublicKey(escrowPublicKey)) {
    try {
      const account = await createHorizonServer().loadAccount(escrowPublicKey)
      const nativeLine = account.balances.find((b) => b.asset_type === 'native')
      if (nativeLine && 'balance' in nativeLine) {
        const parsed = Number(nativeLine.balance)
        escrowBalanceXlm = Number.isFinite(parsed) ? parsed.toFixed(2) : '0.00'
      }
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status
      horizonIssue =
        status === 404
          ? `Escrow account ${escrowPublicKey.slice(0, 6)}... is not active yet on Horizon ${env.STELLAR_NETWORK}`
          : `Failed to read Escrow balance from Horizon ${env.STELLAR_NETWORK}`
    }
  } else if (!StrKey.isValidEd25519PublicKey(escrowPublicKey)) {
    horizonIssue = 'TH_WALLET_PUBLIC_KEY is not properly configured'
  }

  const combinedIssue = [validation.issue, horizonIssue].filter(Boolean).join(' · ')

  return {
    escrowConfigured: validation.escrowConfigured && !horizonIssue,
    escrowPublicKey,
    escrowBalanceXlm,
    network: env.STELLAR_NETWORK,
    ...(combinedIssue ? { issue: combinedIssue } : {}),
  }
}

export function deriveCertificateAssetCode(artworkId: string): string {
  let h1 = 2166136261
  let h2 = 374761393

  for (let i = 0; i < artworkId.length; i += 1) {
    const code = artworkId.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 16777619)
    h2 ^= code + i * 31
    h2 = Math.imul(h2, 2246822519)
  }

  const part1 = (h1 >>> 0).toString(36).toUpperCase()
  const part2 = (h2 >>> 0).toString(36).toUpperCase()
  return `THC${part1}${part2}`.replace(/[^A-Z0-9]/g, '').slice(0, 12)
}

export function generateQuotationShortCode(): string {
  return `TH-Q-${randomBytes(3).toString('hex').toUpperCase()}`
}

export function truncateMemoBytes(rawText: string, maxBytes = 28): string {
  const cleaned = rawText.trim()
  if (!cleaned) return 'TH-ESCROW'
  if (Buffer.byteLength(cleaned, 'utf8') <= maxBytes) {
    return cleaned
  }
  let out = ''
  let used = 0
  for (const ch of cleaned) {
    const chBytes = Buffer.byteLength(ch, 'utf8')
    if (used + chBytes > maxBytes) break
    out += ch
    used += chBytes
  }
  return out || 'TH-ESCROW'
}

export function formatQuotationShortCode(
  quotationId: string,
  existingShortCode?: string | null
): string {
  const candidate =
    existingShortCode?.trim() ||
    `TH-${quotationId.replace(/[^A-Za-z0-9]/g, '').slice(-10).toUpperCase()}`
  return truncateMemoBytes(candidate, 28)
}

export function extractSafeHorizonError(err: unknown, fallbackMessage: string): AppError {
  if (err instanceof AppError) {
    return err
  }

  const response = (err as {
    response?: {
      status?: number
      data?: {
        title?: string
        detail?: string
        extras?: {
          result_codes?: {
            transaction?: string
            operations?: string[]
          }
        }
      }
    }
  })?.response

  const status = response?.status
  const resultCodes = response?.data?.extras?.result_codes
  const txCode = resultCodes?.transaction
  const opCodes = Array.isArray(resultCodes?.operations) ? resultCodes.operations : []
  const codeSummary = [
    txCode ? `tx: ${txCode}` : null,
    opCodes.length > 0 ? `ops: ${opCodes.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join(' | ')
  const codeTag = codeSummary ? ` [${codeSummary}]` : ''

  if (status === 404 && !codeTag) {
    return new AppError(
      'Requested account or transaction was not found on Stellar Horizon Testnet',
      404,
      'HORIZON_NOT_FOUND'
    )
  }

  if (opCodes.includes('op_no_trust')) {
    return new AppError(
      `Buyer wallet has not established a Stellar trustline for this certificate asset${codeTag}`,
      400,
      'TRUSTLINE_REQUIRED',
      { resultCodes }
    )
  }

  if (opCodes.includes('op_no_destination') || opCodes.includes('op_no_issuer')) {
    return new AppError(
      `Destination or Issuer Stellar Testnet account is not funded or initialized yet${codeTag}`,
      400,
      'DESTINATION_NOT_FUNDED',
      { resultCodes }
    )
  }

  if (opCodes.includes('op_underfunded') || txCode === 'tx_insufficient_balance') {
    return new AppError(
      `Tove Heritage escrow wallet has insufficient XLM Testnet balance for settlement${codeTag}`,
      400,
      'ESCROW_INSUFFICIENT_BALANCE',
      { resultCodes }
    )
  }

  if (txCode === 'tx_bad_seq') {
    return new AppError(
      `Stellar transaction sequence mismatch (tx_bad_seq)${codeTag}`,
      400,
      'STELLAR_BAD_SEQ',
      { resultCodes }
    )
  }

  if (txCode === 'tx_too_late') {
    return new AppError(
      `Stellar transaction submission window expired (tx_too_late)${codeTag}`,
      400,
      'STELLAR_TX_TOO_LATE',
      { resultCodes }
    )
  }

  if (txCode === 'tx_bad_auth') {
    return new AppError(
      `Stellar transaction authorization failed (tx_bad_auth)${codeTag}`,
      400,
      'STELLAR_BAD_AUTH',
      { resultCodes }
    )
  }

  return new AppError(`${fallbackMessage}${codeTag}`, 502, 'STELLAR_HORIZON_ERROR', {
    horizonTitle: response?.data?.title,
    resultCodes,
  })
}

/**
 * Retries transient Horizon 404 node replication delays cleanly (max 3 retries, 400ms backoff).
 * Immediately propagates all non-404 errors without delay.
 */
export async function withFast404Retry<T>(operation: () => Promise<T>): Promise<T> {
  const maxRetries = 3
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await operation()
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status
      if (status === 404 && attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 400))
        continue
      }
      throw err
    }
  }
  throw new Error('Exhausted Horizon 404 retries')
}

export async function verifyIncomingPaymentOnHorizon(
  params: VerifyIncomingPaymentParams
): Promise<VerifiedIncomingPaymentResult> {
  const client: HorizonVerifyClient = params.horizonClient ?? createHorizonServer()

  if (!StrKey.isValidEd25519PublicKey(params.expectedDestination)) {
    throw new AppError(
      'Configured TH_WALLET_PUBLIC_KEY is not a valid Stellar public key',
      503,
      'STELLAR_ESCROW_UNCONFIGURED'
    )
  }

  let txRecord: HorizonTxSummary
  let opsRecords: Array<Record<string, unknown>>

  try {
    const [txRes, opsRes] = await withFast404Retry(() =>
      Promise.all([
        client.transactions().transaction(params.txHash).call(),
        client.operations().forTransaction(params.txHash).call(),
      ])
    )
    txRecord = txRes
    opsRecords = (opsRes.records || []) as Array<Record<string, unknown>>
  } catch (err) {
    throw extractSafeHorizonError(
      err,
      'Unable to fetch transaction details from Stellar Horizon Testnet'
    )
  }

  if (!txRecord.successful) {
    throw new AppError(
      'Stellar transaction failed on-chain and cannot be accepted for escrow',
      400,
      'STELLAR_TX_FAILED'
    )
  }

  const normalizedMemo = (txRecord.memo ?? '').trim()
  const allowedMemos = params.expectedMemoOptions.map((m) => m.trim()).filter(Boolean)
  if (txRecord.memo_type !== 'text' || !allowedMemos.includes(normalizedMemo)) {
    throw new AppError(
      `Stellar transaction memo mismatch (expected one of [${allowedMemos.join(', ')}], got "${normalizedMemo || txRecord.memo_type}")`,
      400,
      'MEMO_MISMATCH'
    )
  }

  const paymentOps = opsRecords.filter((op) => {
    const opType = String(op.type || '')
    const isPaymentOp =
      opType === 'payment' ||
      opType === 'path_payment_strict_receive' ||
      opType === 'path_payment_strict_send'
    return isPaymentOp && op.asset_type === 'native'
  })

  let verifiedPaidTotal = 0
  let firstPayerWallet: string | null = null

  if (params.expectedOperations && params.expectedOperations.length > 0) {
    const paidByDestination = new Map<string, number>()
    for (const op of paymentOps) {
      const dest = String(op.to || '')
      const amt = Number(op.amount)
      if (!dest || !Number.isFinite(amt) || amt <= 0) continue
      paidByDestination.set(dest, (paidByDestination.get(dest) ?? 0) + amt)
      if (!firstPayerWallet && op.from) {
        firstPayerWallet = String(op.from)
      }
      verifiedPaidTotal += amt
    }

    const expectedByDestination = new Map<string, number>()
    for (const exp of params.expectedOperations) {
      if (exp.amount <= 0) continue
      expectedByDestination.set(
        exp.destination,
        (expectedByDestination.get(exp.destination) ?? 0) + exp.amount
      )
    }

    for (const [dest, requiredAmt] of expectedByDestination.entries()) {
      const actualPaid = paidByDestination.get(dest) ?? 0
      if (actualPaid + 0.0001 < requiredAmt) {
        throw new AppError(
          `On-chain payment split underpaid destination ${dest} (expected >= ${requiredAmt.toFixed(2)}, received ${actualPaid.toFixed(7)}) in tx ${params.txHash}`,
          400,
          'INVALID_PAYMENT_DETAILS'
        )
      }
    }

    if (verifiedPaidTotal + 0.0001 < params.expectedAmount) {
      throw new AppError(
        `Total payment across Stellar split operations (${verifiedPaidTotal.toFixed(7)}) is below required ${params.expectedAmount.toFixed(2)}`,
        400,
        'INVALID_PAYMENT_DETAILS'
      )
    }
  } else {
    const matchingPayment = paymentOps.find((op) => {
      if (op.to !== params.expectedDestination) return false
      const paidAmount = Number(op.amount)
      return Number.isFinite(paidAmount) && paidAmount + 0.00001 >= params.expectedAmount
    })

    if (!matchingPayment) {
      throw new AppError(
        `No matching native XLM payment to TH Escrow Wallet (${params.expectedDestination}) for >= ${params.expectedAmount} was found in tx ${params.txHash}`,
        400,
        'INVALID_PAYMENT_DETAILS'
      )
    }

    verifiedPaidTotal = Number(matchingPayment.amount)
    firstPayerWallet = matchingPayment.from ? String(matchingPayment.from) : null
  }

  const resolvedLedger =
    typeof txRecord.ledger_attr === 'number'
      ? txRecord.ledger_attr
      : typeof txRecord.ledger === 'number'
        ? txRecord.ledger
        : 0

  return {
    txHash: params.txHash,
    buyerWallet: firstPayerWallet || txRecord.source_account,
    paidAmount: verifiedPaidTotal,
    ledger: resolvedLedger,
    memo: normalizedMemo,
  }
}

function buildValidatedPayoutOperations(
  params: AtomicDistributionParams,
  thPublicKey: string
) {
  const payouts: Array<{ destination: string; amount: number; roleLabel: string }> = []
  let hasSelfTreasurySettlement = false

  if (params.sellerAmount >= 0.0000001) {
    if (!params.sellerPublicKey || !StrKey.isValidEd25519PublicKey(params.sellerPublicKey)) {
      throw new AppError(
        'Seller does not have a valid Stellar Testnet wallet bound (stellarPublicKey required for payout)',
        400,
        'INVALID_SELLER_WALLET'
      )
    }
    if (params.sellerPublicKey === thPublicKey) {
      hasSelfTreasurySettlement = true
    } else {
      payouts.push({
        destination: params.sellerPublicKey,
        amount: params.sellerAmount,
        roleLabel: 'Seller',
      })
    }
  }

  if (params.galleryAmount && params.galleryAmount >= 0.0000001) {
    if (
      params.galleryPublicKey &&
      StrKey.isValidEd25519PublicKey(params.galleryPublicKey) &&
      params.galleryPublicKey !== thPublicKey
    ) {
      payouts.push({
        destination: params.galleryPublicKey,
        amount: params.galleryAmount,
        roleLabel: 'Gallery Split',
      })
    } else {
      hasSelfTreasurySettlement = true
    }
  }

  if (params.artistAmount && params.artistAmount >= 0.0000001) {
    if (
      params.artistPublicKey &&
      StrKey.isValidEd25519PublicKey(params.artistPublicKey) &&
      params.artistPublicKey !== thPublicKey
    ) {
      payouts.push({
        destination: params.artistPublicKey,
        amount: params.artistAmount,
        roleLabel: 'Artist Royalty',
      })
    } else {
      hasSelfTreasurySettlement = true
    }
  }

  for (const royalty of params.collectorRoyalties) {
    if (royalty.amount < 0.0000001) continue
    if (!royalty.stellarPublicKey || !StrKey.isValidEd25519PublicKey(royalty.stellarPublicKey)) {
      throw new AppError(
        `Royalty recipient Collector #${royalty.collectorPosition} (${royalty.ownerName || royalty.ownerId}) lacks a valid Stellar Testnet wallet`,
        400,
        'INVALID_ROYALTY_WALLET'
      )
    }
    if (royalty.stellarPublicKey === thPublicKey) {
      hasSelfTreasurySettlement = true
      continue
    }
    payouts.push({
      destination: royalty.stellarPublicKey,
      amount: royalty.amount,
      roleLabel: `Collector #${royalty.collectorPosition}`,
    })
  }

  if (payouts.length === 0 && !hasSelfTreasurySettlement) {
    throw new AppError(
      'No positive payout operations were produced for atomic settlement',
      400,
      'EMPTY_SETTLEMENT_PAYOUTS'
    )
  }

  return { payouts, hasSelfTreasurySettlement }
}

export async function executeAtomicDistributionOnHorizon(
  params: AtomicDistributionParams
): Promise<AtomicDistributionResult> {
  const thKeypair = resolveThEscrowKeypair()
  const server = createHorizonServer()
  const networkPassphrase = getStellarNetworkPassphrase()
  const { payouts, hasSelfTreasurySettlement } = buildValidatedPayoutOperations(
    params,
    thKeypair.publicKey()
  )

  try {
    const [thAccount, priorityFee] = await Promise.all([
      server.loadAccount(thKeypair.publicKey()),
      resolvePriorityFeeStroops(server),
    ])

    const txBuilder = new TransactionBuilder(thAccount, {
      fee: String(priorityFee),
      networkPassphrase,
    })

    for (const payout of payouts) {
      txBuilder.addOperation(
        Operation.payment({
          destination: payout.destination,
          asset: Asset.native(),
          amount: payout.amount.toFixed(7),
        })
      )
    }

    if (payouts.length === 0 && hasSelfTreasurySettlement) {
      txBuilder.addOperation(
        Operation.manageData({
          name: 'TH_SETTLEMENT_PROOF',
          value: params.shortCode.slice(0, 64),
        })
      )
    }

    const tx = txBuilder
      .addMemo(Memo.text(truncateMemoBytes(params.shortCode, 28)))
      .setTimeout(180)
      .build()

    tx.sign(thKeypair)
    const result = await server.submitTransaction(tx)

    return {
      distributionTxHash: result.hash,
      ledger: result.ledger,
      operationsCount: payouts.length,
    }
  } catch (err) {
    throw extractSafeHorizonError(
      err,
      'Failed to execute atomic payout settlement on Stellar Testnet'
    )
  }
}

/**
 * Bundles seller payout, all prior collector royalty splits, AND the SEP-41 Digital Certificate asset delivery
 * into ONE atomic Stellar Testnet transaction (with p90 priority fee) whenever Buyer already holds the trustline.
 */
export async function executeCombinedSettlementAndCertificateOnHorizon(
  params: CombinedSettlementAndCertificateParams
): Promise<CombinedSettlementAndCertificateResult> {
  if (!StrKey.isValidEd25519PublicKey(params.buyerPublicKey)) {
    throw new AppError(
      'Buyer does not have a valid Stellar Testnet wallet bound (stellarPublicKey required)',
      400,
      'BUYER_WALLET_REQUIRED'
    )
  }

  const thKeypair = resolveThEscrowKeypair()
  const issuerPublicKey = thKeypair.publicKey()
  const assetCode = deriveCertificateAssetCode(params.artworkId)
  const server = createHorizonServer()
  const networkPassphrase = getStellarNetworkPassphrase()
  const { payouts, hasSelfTreasurySettlement } = buildValidatedPayoutOperations(
    params,
    issuerPublicKey
  )

  try {
    const [thAccount, buyerAccount, priorityFee] = await Promise.all([
      server.loadAccount(issuerPublicKey),
      server.loadAccount(params.buyerPublicKey),
      resolvePriorityFeeStroops(server),
    ])

    const buyerHasTrustline = buyerAccount.balances.some((line) => {
      if (line.asset_type !== 'credit_alphanum4' && line.asset_type !== 'credit_alphanum12') {
        return false
      }
      return line.asset_code === assetCode && line.asset_issuer === issuerPublicKey
    })

    const txBuilder = new TransactionBuilder(thAccount, {
      fee: String(priorityFee),
      networkPassphrase,
    })

    for (const payout of payouts) {
      txBuilder.addOperation(
        Operation.payment({
          destination: payout.destination,
          asset: Asset.native(),
          amount: payout.amount.toFixed(7),
        })
      )
    }

    if (payouts.length === 0 && hasSelfTreasurySettlement) {
      txBuilder.addOperation(
        Operation.manageData({
          name: 'TH_SETTLEMENT_PROOF',
          value: params.shortCode.slice(0, 64),
        })
      )
    }

    const useBridgeTransferInSameTx =
      buyerHasTrustline && !(env.STELLAR_NETWORK === 'PUBLIC' && env.SOROBAN_CERT_CONTRACT_ID)

    if (useBridgeTransferInSameTx) {
      const certAsset = new Asset(assetCode, issuerPublicKey)
      txBuilder.addOperation(
        Operation.payment({
          destination: params.buyerPublicKey,
          asset: certAsset,
          amount: '1',
        })
      )
    }

    const tx = txBuilder
      .addMemo(Memo.text(truncateMemoBytes(params.shortCode, 28)))
      .setTimeout(180)
      .build()

    tx.sign(thKeypair)
    const result = await server.submitTransaction(tx)

    if (useBridgeTransferInSameTx) {
      return {
        distributionTxHash: result.hash,
        ledger: result.ledger,
        operationsCount: payouts.length + 1,
        certificateIncluded: true,
        certificateMintResult: {
          tokenStandard: 'SEP-41',
          network: env.STELLAR_NETWORK === 'PUBLIC' ? 'Stellar Public' : 'Stellar Testnet',
          contractAddress: issuerPublicKey,
          tokenId: assetCode,
          issuer: 'Tove Heritage',
          mintTxHash: result.hash,
        },
      }
    }

    return {
      distributionTxHash: result.hash,
      ledger: result.ledger,
      operationsCount: payouts.length,
      certificateIncluded: false,
      missingTrustlineWarning: `Buyer wallet (${params.buyerPublicKey}) has not added Stellar trustline for Digital Certificate asset ${assetCode}. Buyer must authorize Trustline before Backoffice retries Certificate issuance.`,
    }
  } catch (err) {
    throw extractSafeHorizonError(
      err,
      'Failed to execute combined atomic Stellar settlement and certificate issuance'
    )
  }
}

export class StellarClassicSep41BridgeAdapter implements ICertificateAdapter {
  public readonly standard = 'SEP-41'

  async mintAndTransfer(input: CertificateMintRequest): Promise<CertificateMintResult> {
    if (!StrKey.isValidEd25519PublicKey(input.buyerPublicKey)) {
      throw new AppError(
        'Buyer does not have a valid Stellar Testnet wallet bound (stellarPublicKey required for certificate issuance)',
        400,
        'BUYER_WALLET_REQUIRED'
      )
    }

    const issuerKeypair = resolveThEscrowKeypair()
    const issuerPublicKey = issuerKeypair.publicKey()
    const assetCode = deriveCertificateAssetCode(input.artworkId)
    const server = createHorizonServer()

    let buyerAccount: Horizon.AccountResponse
    let issuerAccount: Horizon.AccountResponse
    let priorityFee: number
    try {
      const [bAcc, iAcc, fee] = await Promise.all([
        server.loadAccount(input.buyerPublicKey),
        server.loadAccount(issuerPublicKey),
        resolvePriorityFeeStroops(server),
      ])
      buyerAccount = bAcc
      issuerAccount = iAcc
      priorityFee = fee
    } catch (err) {
      throw extractSafeHorizonError(
        err,
        'Unable to load Stellar Horizon Testnet accounts for certificate transfer'
      )
    }

    const hasTrustline = buyerAccount.balances.some((line) => {
      if (line.asset_type !== 'credit_alphanum4' && line.asset_type !== 'credit_alphanum12') {
        return false
      }
      return line.asset_code === assetCode && line.asset_issuer === issuerPublicKey
    })

    if (!hasTrustline) {
      throw new AppError(
        `Buyer wallet (${input.buyerPublicKey}) has not added a Stellar trustline for Digital Certificate asset ${assetCode} (issuer ${issuerPublicKey}). Buyer must click "Authorize Digital Certificate (Trustline)" first.`,
        400,
        'TRUSTLINE_REQUIRED',
        { assetCode, issuerPublicKey }
      )
    }

    try {
      const asset = new Asset(assetCode, issuerPublicKey)
      const tx = new TransactionBuilder(issuerAccount, {
        fee: String(priorityFee),
        networkPassphrase: getStellarNetworkPassphrase(),
      })
        .addOperation(
          Operation.payment({
            destination: input.buyerPublicKey,
            asset,
            amount: '1',
          })
        )
        .addMemo(Memo.text(truncateMemoBytes(assetCode, 28)))
        .setTimeout(180)
        .build()

      tx.sign(issuerKeypair)
      const submitted = await server.submitTransaction(tx)

      return {
        tokenStandard: this.standard,
        network: env.STELLAR_NETWORK === 'PUBLIC' ? 'Stellar Public' : 'Stellar Testnet',
        contractAddress: issuerPublicKey,
        tokenId: assetCode,
        issuer: 'Tove Heritage',
        mintTxHash: submitted.hash,
      }
    } catch (err) {
      throw extractSafeHorizonError(
        err,
        'Failed to mint and transfer SEP-41 Digital Certificate asset on Stellar Testnet'
      )
    }
  }
}

export class SorobanSep41ContractAdapter implements ICertificateAdapter {
  public readonly standard = 'SEP-41'

  constructor(private readonly contractId: string) {}

  async mintAndTransfer(input: CertificateMintRequest): Promise<CertificateMintResult> {
    if (!this.contractId) {
      throw new AppError(
        'SOROBAN_CERT_CONTRACT_ID is required for Soroban SEP-41 contract minting',
        503,
        'SOROBAN_CONTRACT_UNCONFIGURED'
      )
    }
    throw new AppError(
      `Soroban SEP-41 invocation for ${input.certificateId} is reserved for Mainnet deployment`,
      501,
      'SOROBAN_NOT_ENABLED_ON_TESTNET'
    )
  }
}

export function getCertificateAdapter(): ICertificateAdapter {
  if (env.STELLAR_NETWORK === 'PUBLIC' && env.SOROBAN_CERT_CONTRACT_ID) {
    return new SorobanSep41ContractAdapter(env.SOROBAN_CERT_CONTRACT_ID)
  }
  return new StellarClassicSep41BridgeAdapter()
}

export interface UnsignedSettlementBuildParams {
  signerPublicKey: string
  shortCode: string
  orderId: string
  artworkId: string
  certificateId: string
  buyerPublicKey: string | null
  payoutTargets: Array<{
    destination: string
    amount: number
    roleLabel: string
  }>
  escrowRetainedNotes?: string[]
}

export interface UnsignedSettlementBuildResult {
  unsignedXdr: string
  networkPassphrase: string
  priorityFeeStroops: number
  certificateMode: 'SEP41_ASSET_TRANSFER' | 'COA_MANAGE_DATA_ANCHOR'
  certificateAssetCode: string
  operationsCount: number
}

export async function buildUnsignedEscrowSettlementXdr(
  params: UnsignedSettlementBuildParams
): Promise<UnsignedSettlementBuildResult> {
  const server = createHorizonServer()
  const networkPassphrase = getStellarNetworkPassphrase()
  const assetCode = deriveCertificateAssetCode(params.artworkId)

  let signerAccount: Horizon.AccountResponse
  let buyerAccount: Horizon.AccountResponse | null = null
  let priorityFee: number

  try {
    const [sAcc, bAcc, fee] = await Promise.all([
      server.loadAccount(params.signerPublicKey),
      params.buyerPublicKey &&
      StrKey.isValidEd25519PublicKey(params.buyerPublicKey) &&
      params.buyerPublicKey !== params.signerPublicKey
        ? server.loadAccount(params.buyerPublicKey).catch(() => null)
        : Promise.resolve(null),
      resolvePriorityFeeStroops(server),
    ])
    signerAccount = sAcc
    buyerAccount = bAcc
    priorityFee = fee
  } catch (err) {
    throw extractSafeHorizonError(
      err,
      'Failed to load Escrow account from Stellar Horizon Testnet while building settlement XDR'
    )
  }

  const buyerHasTrustline = Boolean(
    buyerAccount?.balances.some((line) => {
      if (line.asset_type !== 'credit_alphanum4' && line.asset_type !== 'credit_alphanum12') {
        return false
      }
      return (
        line.asset_code === assetCode &&
        line.asset_issuer === params.signerPublicKey
      )
    })
  )

  const txBuilder = new TransactionBuilder(signerAccount, {
    fee: String(priorityFee),
    networkPassphrase,
  })

  let operationsCount = 0

  for (const op of params.payoutTargets) {
    if (
      op.amount >= 0.0000001 &&
      StrKey.isValidEd25519PublicKey(op.destination) &&
      op.destination !== params.signerPublicKey
    ) {
      txBuilder.addOperation(
        Operation.payment({
          destination: op.destination,
          asset: Asset.native(),
          amount: op.amount.toFixed(7),
        })
      )
      operationsCount += 1
    }
  }

  if (buyerHasTrustline && params.buyerPublicKey) {
    const certAsset = new Asset(assetCode, params.signerPublicKey)
    txBuilder.addOperation(
      Operation.payment({
        destination: params.buyerPublicKey,
        asset: certAsset,
        amount: '1',
      })
    )
    operationsCount += 1
  } else {
    txBuilder.addOperation(
      Operation.manageData({
        name: `TH_COA_${assetCode}`.slice(0, 64),
        value: params.certificateId.slice(0, 64),
      })
    )
    operationsCount += 1
  }

  if (params.escrowRetainedNotes && params.escrowRetainedNotes.length > 0 && operationsCount <= 1) {
    txBuilder.addOperation(
      Operation.manageData({
        name: `TH_SETTLE_${params.orderId.slice(-16)}`.slice(0, 64),
        value: `ESCROW_CUSTODY:${params.escrowRetainedNotes.join(',')}`.slice(0, 64),
      })
    )
    operationsCount += 1
  }

  const tx = txBuilder
    .addMemo(Memo.text(truncateMemoBytes(params.shortCode, 28)))
    .setTimeout(180)
    .build()

  return {
    unsignedXdr: tx.toXDR(),
    networkPassphrase,
    priorityFeeStroops: priorityFee,
    certificateMode: buyerHasTrustline ? 'SEP41_ASSET_TRANSFER' : 'COA_MANAGE_DATA_ANCHOR',
    certificateAssetCode: assetCode,
    operationsCount,
  }
}

export async function verifyBackofficeSettlementTxOnHorizon(params: {
  txHash: string
  expectedSignerPublicKey: string
  expectedMemoOptions: string[]
  horizonClient?: HorizonVerifyClient
}): Promise<{
  txHash: string
  sourceAccount: string
  ledger: number
  operationsCount: number
}> {
  const client: HorizonVerifyClient = params.horizonClient ?? createHorizonServer()

  let txRecord: HorizonTxSummary
  let opsRecords: Array<Record<string, unknown>>

  try {
    const [txRes, opsRes] = await withFast404Retry(() =>
      Promise.all([
        client.transactions().transaction(params.txHash).call(),
        client.operations().forTransaction(params.txHash).call(),
      ])
    )
    txRecord = txRes
    opsRecords = (opsRes.records || []) as Array<Record<string, unknown>>
  } catch (err) {
    throw extractSafeHorizonError(
      err,
      'Unable to verify settlement transaction on Stellar Horizon Testnet'
    )
  }

  if (!txRecord.successful) {
    throw new AppError(
      'Stellar settlement transaction failed on-chain (successful=false)',
      400,
      'STELLAR_TX_FAILED'
    )
  }

  if (txRecord.source_account !== params.expectedSignerPublicKey) {
    throw new AppError(
      `Transaction must be signed by Escrow account (${params.expectedSignerPublicKey}), received ${txRecord.source_account}`,
      400,
      'SIGNER_WALLET_MISMATCH'
    )
  }

  const normalizedMemo = (txRecord.memo ?? '').trim()
  const allowedMemos = params.expectedMemoOptions.map((m) => m.trim()).filter(Boolean)
  if (txRecord.memo_type !== 'text' || !allowedMemos.includes(normalizedMemo)) {
    throw new AppError(
      `Settlement transaction memo mismatch (expected [${allowedMemos.join(', ')}], received "${normalizedMemo || txRecord.memo_type}")`,
      400,
      'MEMO_MISMATCH'
    )
  }

  const resolvedLedger =
    typeof txRecord.ledger_attr === 'number'
      ? txRecord.ledger_attr
      : typeof txRecord.ledger === 'number'
        ? txRecord.ledger
        : 0

  return {
    txHash: params.txHash,
    sourceAccount: txRecord.source_account,
    ledger: resolvedLedger,
    operationsCount: opsRecords.length,
  }
}

export async function issueDigitalCertificate(
  input: CertificateMintRequest
): Promise<CertificateMintResult> {
  const adapter = getCertificateAdapter()
  return adapter.mintAndTransfer(input)
}
