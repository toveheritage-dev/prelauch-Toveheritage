import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Wallet,
  X,
  Zap,
} from 'lucide-react'
import type { ApiQuotation, ApiTransaction } from '../types/api'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { transactionsApi } from '../services/heritageApi'
import { formatUsdc, resolveMediaUrl, shortenStellarKey } from '../utils/media'
import { FAST_MUSEUM_TRANSITION, MUSEUM_EASE } from '../utils/motion'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import type { EscrowAccountCheckResult } from '../features/wallet/StellarWalletContextObject'
import {
  deriveCertificateAssetCode,
  resolveQuotationMemoText,
} from '../features/wallet/stellarAsset'
import { buildStellarExpertTxUrl } from '../features/wallet/stellarConfig'
import StellarNetworkAlert from '../features/wallet/StellarNetworkAlert'
import QuotationBreakdownTable from './QuotationBreakdownTable'
import { extractBreakdownFromQuotation } from '../utils/quotationBreakdown'

type CheckoutProgressStep =
  | 'IDLE'
  | 'VALIDATING_ORDER'
  | 'SIGNING_FREIGHTER'
  | 'SUBMITTING_STELLAR'
  | 'VERIFYING_BACKEND'
  | 'CONFIRMED'

interface StellarPaymentModalProps {
  isOpen: boolean
  onClose: () => void
  quotation: ApiQuotation | null
  onPaymentVerified: (verifiedTx: ApiTransaction) => Promise<void> | void
}

function getInlineStageCopy(step: CheckoutProgressStep): string {
  switch (step) {
    case 'VALIDATING_ORDER':
      return 'Preparing Soroban Split & Settlement...'
    case 'SIGNING_FREIGHTER':
      return 'Waiting for Freighter Signature...'
    case 'SUBMITTING_STELLAR':
      return 'Submitting Split & Certificate to Stellar (~5s)...'
    case 'VERIFYING_BACKEND':
      return 'Verifying Ledger & Transferring Ownership...'
    case 'CONFIRMED':
      return 'Confirmed · COMPLETED'
    default:
      return ''
  }
}

export default function StellarPaymentModal({
  isOpen,
  onClose,
  quotation,
  onPaymentVerified,
}: StellarPaymentModalProps) {
  const {
    connected,
    address,
    isWrongNetwork,
    xlmBalance,
    accountNeedsFunding,
    connecting,
    stellarConfig,
    prefetchedFeeStroops,
    connectWallet,
    prefetchCheckoutParams,
    checkAccountActiveOnHorizon,
    fundAccountWithFriendbot,
    hasCertificateTrustline,
    authorizeCertificateTrustline,
    sendEscrowPayment,
  } = useStellarWallet()

  const [trustlineReady, setTrustlineReady] = useState(false)
  const [checkedKey, setCheckedKey] = useState<string>('')
  const [trustlineStage, setTrustlineStage] = useState<
    'IDLE' | 'SIGNING_FREIGHTER' | 'SUBMITTING_STELLAR'
  >('IDLE')
  const [trustlineTxHash, setTrustlineTxHash] = useState<string | null>(null)

  const [escrowCheck, setEscrowCheck] = useState<EscrowAccountCheckResult | null>(null)
  const [fundingEscrow, setFundingEscrow] = useState(false)

  const [checkoutStep, setCheckoutStep] = useState<CheckoutProgressStep>('IDLE')
  const [confirmedTx, setConfirmedTx] = useState<ApiTransaction | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const assetCode = quotation ? deriveCertificateAssetCode(quotation.artworkId) : ''
  const issuerPublicKey = stellarConfig.thWalletPublicKey
  const memoText = quotation
    ? resolveQuotationMemoText(quotation.id, quotation.quotationCode)
    : ''
  const validIssuerKey = /^G[A-Z2-7]{55}$/.test(issuerPublicKey || '')
  const checkingEscrow = Boolean(
    isOpen && validIssuerKey && escrowCheck?.checkedAddress !== issuerPublicKey
  )
  const escrowNeedsFunding = Boolean(
    validIssuerKey &&
      escrowCheck?.checkedAddress === issuerPublicKey &&
      !escrowCheck.active &&
      escrowCheck.status === 404
  )

  const trustlineCheckKey =
    isOpen && quotation && connected && address && !isWrongNetwork && issuerPublicKey
      ? `${address}:${assetCode}:${issuerPublicKey}`
      : ''
  const checkingTrustline = Boolean(trustlineCheckKey && checkedKey !== trustlineCheckKey)

  useEffect(() => {
    if (!isOpen || !validIssuerKey) return
    let active = true

    checkAccountActiveOnHorizon(issuerPublicKey)
      .then((res) => {
        if (active) setEscrowCheck(res)
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [isOpen, validIssuerKey, issuerPublicKey, checkAccountActiveOnHorizon])

  useEffect(() => {
    if (!isOpen || !connected || !address || isWrongNetwork) return
    let active = true

    prefetchCheckoutParams(address)
      .then(() => {
        if (!trustlineCheckKey || !active) return
        return hasCertificateTrustline({ assetCode, issuerPublicKey }).then((ok) => {
          if (active) {
            setTrustlineReady(ok)
            setCheckedKey(trustlineCheckKey)
          }
        })
      })
      .catch(() => {
        if (active && trustlineCheckKey) setCheckedKey(trustlineCheckKey)
      })

    return () => {
      active = false
    }
  }, [
    isOpen,
    connected,
    address,
    isWrongNetwork,
    trustlineCheckKey,
    assetCode,
    issuerPublicKey,
    prefetchCheckoutParams,
    hasCertificateTrustline,
  ])

  const isBusy =
    (checkoutStep !== 'IDLE' && checkoutStep !== 'CONFIRMED') ||
    trustlineStage !== 'IDLE' ||
    fundingEscrow

  const handleClose = () => {
    if (isBusy) return
    setErrorMsg(null)
    setConfirmedTx(null)
    setTrustlineTxHash(null)
    setCheckoutStep('IDLE')
    onClose()
  }

  const handleFundEscrowAccount = async () => {
    if (!validIssuerKey || fundingEscrow) return
    setFundingEscrow(true)
    setErrorMsg(null)
    try {
      await fundAccountWithFriendbot(issuerPublicKey)
      const refreshed = await checkAccountActiveOnHorizon(issuerPublicKey)
      setEscrowCheck(refreshed)
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to activate Platform Wallet via Testnet Friendbot.'
      )
    } finally {
      setFundingEscrow(false)
    }
  }

  const handleAuthorizeTrustline = async () => {
    if (!quotation || isBusy) return
    if (escrowNeedsFunding) {
      setErrorMsg(
        'Platform Wallet (TH_WALLET_PUBLIC_KEY) is not active on Stellar Testnet yet (404). Activate it via Friendbot first.'
      )
      return
    }
    setTrustlineStage('SIGNING_FREIGHTER')
    setErrorMsg(null)
    try {
      const res = await authorizeCertificateTrustline({
        assetCode,
        issuerPublicKey,
        onStageChange: (stage) => setTrustlineStage(stage),
      })
      setTrustlineReady(true)
      if (res.txHash) {
        setTrustlineTxHash(res.txHash)
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to authorize Digital Certificate trustline'
      )
    } finally {
      setTrustlineStage('IDLE')
    }
  }

  const handlePayWithStellar = async () => {
    if (!quotation || isBusy) return
    if (escrowNeedsFunding) {
      setErrorMsg(
        'Platform Wallet (TH_WALLET_PUBLIC_KEY) is not active on Stellar Testnet yet (404). Activate it via Friendbot first.'
      )
      return
    }

    setErrorMsg(null)
    setCheckoutStep('VALIDATING_ORDER')

    try {
      if (!issuerPublicKey) {
        throw new Error(
          'Backend TH_WALLET_PUBLIC_KEY is not available. Ensure backend is running.'
        )
      }

      // 1. Server recomputes Soroban contract breakdown & validates recipient wallets
      const initializedTx = await transactionsApi.initiate({
        quotationId: quotation.id,
        buyerWallet: address || undefined,
      })

      const payoutOps = initializedTx.royaltyBreakdown?.payoutPlan?.operations
      const certId =
        quotation.artwork.certificate?.certificateId ||
        `#COA-TH-${quotation.artworkId.slice(-6).toUpperCase()}`

      // 2. Build 1 atomic multi-op Freighter TX (Seller + Artist Royalty + Collector Royalties + Platform Fee + COA Proof)
      const txHash = await sendEscrowPayment({
        destination: issuerPublicKey,
        amount: initializedTx.totalAmount || quotation.totalPayment,
        memoText,
        payoutOperations: payoutOps?.map((op) => ({
          destination: op.destination,
          amount: op.amount,
          roleLabel: op.roleLabel,
        })),
        coaProof: {
          assetCode,
          certificateId: certId,
        },
        onStageChange: (stage) => setCheckoutStep(stage),
      })

      // 3. Verify txHash -> auto-mint SEP-41 if escrow secret exists -> instant VERIFIED COA & COMPLETED transfer
      setCheckoutStep('VERIFYING_BACKEND')
      const verifiedTx = await transactionsApi.verifyPayment({
        quotationId: quotation.id,
        txHash,
      })

      setConfirmedTx(verifiedTx)
      setCheckoutStep('CONFIRMED')
      await onPaymentVerified(verifiedTx)
    } catch (err) {
      setCheckoutStep('IDLE')
      setErrorMsg(
        err instanceof Error ? err.message : 'Stellar Testnet checkout failed'
      )
    }
  }

  const breakdown = quotation ? extractBreakdownFromQuotation(quotation) : null
  const opsEstimateCount = breakdown
    ? (breakdown.isPrimarySale ? 2 : 3) + (breakdown.collectorRoyaltyAmount > 0 ? 1 : 0) + 1
    : 3
  const liveGasEstimateXlm = Number(
    ((Math.max(prefetchedFeeStroops, 2000) * opsEstimateCount) / 10_000_000).toFixed(5)
  )

  const totalRequired = breakdown ? breakdown.totalPayment : 0
  const numericBalance = xlmBalance !== null ? Number(xlmBalance) : null
  const insufficientBalance =
    numericBalance !== null && numericBalance < totalRequired + 1

  const verifiedPayHash = confirmedTx?.stellarTxHash ?? null
  const verifiedCertHash =
    confirmedTx?.certificateTxHash ?? confirmedTx?.stellarTxHash ?? null

  const explorerPayUrl = buildStellarExpertTxUrl(
    verifiedPayHash,
    stellarConfig.explorerTxBaseUrl
  )
  const explorerCertUrl = buildStellarExpertTxUrl(
    verifiedCertHash,
    stellarConfig.explorerTxBaseUrl
  )
  const explorerTrustUrl = buildStellarExpertTxUrl(
    trustlineTxHash,
    stellarConfig.explorerTxBaseUrl
  )

  const sellerDisplay =
    quotation?.seller?.fullName ||
    quotation?.sellerArtist?.name ||
    quotation?.artwork.artist?.name ||
    'Tove Heritage Studio'

  const stageLabel = getInlineStageCopy(checkoutStep)

  const stellarModalOpen = Boolean(isOpen && quotation && breakdown)
  useBodyScrollLock(stellarModalOpen)

  useEffect(() => {
    if (!stellarModalOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stellarModalOpen, isBusy, onClose])

  const modalTree = (
    <AnimatePresence>
      {isOpen && quotation && breakdown && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28, ease: MUSEUM_EASE }}
          className="th-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6 overflow-hidden overscroll-none"
          onClick={handleClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.99 }}
            transition={FAST_MUSEUM_TRANSITION}
            className="relative flex flex-col w-full max-w-2xl max-h-[90dvh] bg-[#121212] border border-[#242424] rounded-2xl overflow-hidden text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 px-6 sm:px-8 pt-6 pb-4 border-b border-[#242424]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[10px] uppercase tracking-[0.22em] text-[#737373]">
                  STELLAR TESTNET CHECKOUT · {quotation.quotationCode}
                </p>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#242424] bg-[#0B0B0B] text-[10px] font-mono text-emerald-300">
                    <Zap className="w-3 h-3" />
                    <span>Priority Fee p90: {prefetchedFeeStroops} stroops</span>
                  </span>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleClose}
                    className="text-[#737373] hover:text-white transition-colors cursor-pointer disabled:opacity-30 p-1"
                    aria-label="Close payment modal"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <h3 className="text-xl font-light text-white mt-2">
                {checkoutStep === 'CONFIRMED' && confirmedTx
                  ? 'Settlement Complete · Certificate VERIFIED'
                  : 'Pre-Payment Breakdown & Instant Stellar Transfer'}
              </h3>
            </div>

            <div
              data-lenis-prevent
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 sm:px-8 py-5"
            >

            {/* Artwork Header */}
            <div className="mt-5 border border-[#242424] bg-[#0B0B0B] p-4 flex items-center gap-4">
              <div className="th-art-mat bg-white p-1.5 w-20 h-16 shrink-0 flex items-center justify-center">
                <img
                  src={resolveMediaUrl(quotation.artwork.imageUrl)}
                  alt={quotation.artwork.title}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-serif text-base text-white truncate">
                  {quotation.artwork.title}
                </p>
                <p className="text-[11px] text-[#888888]">
                  Seller: <span className="text-[#CCCCCC]">{sellerDisplay}</span> · Buyer:{' '}
                  <span className="text-[#CCCCCC]">{quotation.buyer.fullName}</span>
                </p>
                <p className="text-[11px] text-[#737373]">
                  Memo Code: <span className="font-mono text-white">{memoText}</span>
                </p>
              </div>
            </div>

            {/* 5-Component Soroban Smart Contract Breakdown */}
            <div className="mt-4">
              <QuotationBreakdownTable
                breakdown={breakdown}
                liveGasOverrideXlm={liveGasEstimateXlm}
              />
              {quotation.additionalTerms && (
                <p className="mt-2.5 text-[11px] text-[#888888] border border-[#242424] bg-[#0B0B0B] px-3.5 py-2.5">
                  <span className="text-[#666666] uppercase tracking-wider text-[9px] mr-2">
                    TERMS:
                  </span>
                  {quotation.additionalTerms}
                </p>
              )}
            </div>

            {checkoutStep === 'CONFIRMED' && confirmedTx ? (
              <div className="mt-6 border border-emerald-700/60 bg-emerald-950/30 p-5 space-y-4 text-xs">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium text-white">
                      Order {confirmedTx.orderId} · COMPLETED &amp; Ownership Transferred
                    </p>
                    <p className="text-[#CCCCCC] mt-1 leading-relaxed">
                      Split payment (Seller, Artist Royalty, Collector Royalty, Platform Fee)
                      and SEP-41 Digital Certificate (<span className="text-emerald-300 font-mono">VERIFIED</span>)
                      are now immediately active in <strong>My Vault / Galleries</strong> and{' '}
                      <strong>Entitlement</strong>.
                    </p>
                  </div>
                </div>

                <div className="border-t border-emerald-900/60 pt-3 space-y-2">
                  {verifiedPayHash && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-emerald-300">
                        Settlement TX: {verifiedPayHash.slice(0, 14)}...{verifiedPayHash.slice(-8)}
                      </span>
                      {explorerPayUrl && (
                        <a
                          href={explorerPayUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-white underline underline-offset-4 hover:text-emerald-200"
                        >
                          <span>Verify Settlement on Stellar Explorer</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  )}

                  {explorerCertUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-white">
                        <Award className="w-3.5 h-3.5 text-emerald-400" />
                        <span>COA Certificate VERIFIED</span>
                      </span>
                      <a
                        href={explorerCertUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-emerald-300 underline underline-offset-4 hover:text-white"
                      >
                        <span>View Certificate Tx</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleClose}
                  className="w-full bg-white text-black py-3 text-xs font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer"
                >
                  View Artwork &amp; Certificate in My Vault
                </button>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <StellarNetworkAlert />

                {errorMsg && (
                  <div className="border border-red-800/70 bg-red-950/40 p-3.5 text-xs text-red-200 leading-relaxed flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span className="whitespace-pre-line break-words">{errorMsg}</span>
                  </div>
                )}

                {escrowNeedsFunding && (
                  <div className="border border-red-700/70 bg-red-950/35 p-4 text-xs text-red-200 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-medium text-white">
                          Platform Wallet (TH_WALLET_PUBLIC_KEY) Not Active on Horizon Testnet (404)
                        </p>
                        <p className="text-[11px] text-red-200/90 mt-1 leading-relaxed">
                          Platform account{' '}
                          <span className="font-mono text-white">
                            {shortenStellarKey(issuerPublicKey)}
                          </span>{' '}
                          has not been funded on Stellar Testnet yet. Activate via Testnet Friendbot
                          first.
                        </p>
                      </div>
                    </div>
                    {stellarConfig.network === 'TESTNET' && (
                      <button
                        type="button"
                        disabled={fundingEscrow}
                        onClick={() => void handleFundEscrowAccount()}
                        className="bg-white text-black px-3.5 py-1.5 text-[11px] font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {fundingEscrow
                          ? 'Activating Platform Wallet...'
                          : 'Activate Platform Wallet via Friendbot'}
                      </button>
                    )}
                  </div>
                )}

                {!connected ? (
                  <div className="border border-[#242424] bg-[#0B0B0B] p-5 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-white">Freighter Wallet Required</p>
                      <p className="text-[11px] text-[#737373] mt-0.5">
                        Connect Freighter on Stellar Testnet to execute instant settlement &amp; COA transfer.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={connecting}
                      onClick={() => void connectWallet().catch(() => {})}
                      className="inline-flex items-center gap-2 bg-white text-black px-4 py-2 text-xs font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer shrink-0"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>{connecting ? 'Connecting...' : 'Connect Freighter'}</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="border border-[#242424] bg-[#0B0B0B] p-4 space-y-2 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="text-[#737373]">Connected Buyer Wallet</span>
                        <span className="font-mono text-white">
                          {shortenStellarKey(address)}
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-[#737373]">Available Balance</span>
                        <span
                          className={`font-mono ${
                            accountNeedsFunding || insufficientBalance
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                          }`}
                        >
                          {accountNeedsFunding
                            ? '0.00 XLM (Unfunded on Testnet)'
                            : xlmBalance
                              ? `${xlmBalance} XLM`
                              : 'Syncing...'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center gap-2">
                        <span className="text-[#737373]">COA Issuer / Treasury</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[#CCCCCC]">
                            {shortenStellarKey(issuerPublicKey)}
                          </span>
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.5 border ${
                              checkingEscrow
                                ? 'border-[#333333] text-[#888888]'
                                : escrowNeedsFunding
                                  ? 'border-red-700/70 bg-red-950/40 text-red-300'
                                  : escrowCheck?.active
                                    ? 'border-emerald-700/60 bg-emerald-950/50 text-emerald-300'
                                    : 'border-[#333333] text-[#888888]'
                            }`}
                          >
                            {checkingEscrow
                              ? 'Checking...'
                              : escrowNeedsFunding
                                ? 'Unfunded (404)'
                                : escrowCheck?.active
                                  ? 'Active'
                                  : 'Unknown'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {insufficientBalance && (
                      <div className="border border-amber-700/60 bg-amber-950/30 p-3 text-[11px] text-amber-200 flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                        <span>
                          Testnet balance ({xlmBalance ?? '0'} XLM) is below Total Payment {formatUsdc(totalRequired)} XLM + reserve. Fund via{' '}
                          <a
                            href={`https://laboratory.stellar.org/#account-creator?network=test`}
                            target="_blank"
                            rel="noreferrer"
                            className="underline text-white"
                          >
                            Stellar Testnet Friendbot
                          </a>.
                        </span>
                      </div>
                    )}

                    {/* Optional Trustline Step for SEP-41 Asset */}
                    <div className="border border-[#222222] bg-[#0B0B0B] p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-[10px] uppercase tracking-[0.16em] text-[#737373]">
                            STEP 01 · SEP-41 CERTIFICATE TRUSTLINE
                          </p>
                          <p className="text-xs font-medium text-white mt-0.5">
                            Authorize Digital Certificate Trustline ({assetCode})
                          </p>
                        </div>
                        {trustlineReady ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 border border-emerald-700/60 bg-emerald-950/60 text-emerald-300 text-[10px] uppercase">
                            <ShieldCheck className="w-3 h-3" />
                            Ready
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              isBusy ||
                              isWrongNetwork ||
                              checkingTrustline ||
                              checkingEscrow ||
                              escrowNeedsFunding ||
                              accountNeedsFunding
                            }
                            onClick={() => void handleAuthorizeTrustline()}
                            className="border border-white px-3.5 py-1.5 text-[11px] uppercase tracking-[0.1em] text-white hover:bg-white hover:text-black transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            {trustlineStage === 'SIGNING_FREIGHTER'
                              ? 'Waiting for Freighter...'
                              : trustlineStage === 'SUBMITTING_STELLAR'
                                ? 'Submitting to Stellar (~5s)...'
                                : checkingTrustline
                                  ? 'Checking...'
                                  : 'Authorize Trustline'}
                          </button>
                        )}
                      </div>
                      {explorerTrustUrl && (
                        <a
                          href={explorerTrustUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[10px] font-mono text-[#A3A3A3] hover:text-white underline"
                        >
                          <span>Trustline Tx on Stellar Explorer</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {checkoutStep !== 'IDLE' && (
                      <div className="border border-[#2E2E2E] bg-[#0B0B0B] px-4 py-3 flex items-center justify-between text-[11px] font-mono">
                        <div className="flex items-center gap-2 text-white">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                          <span>{stageLabel}</span>
                        </div>
                        <span className="text-[#737373]">
                          {checkoutStep === 'VALIDATING_ORDER' && '1 / 4'}
                          {checkoutStep === 'SIGNING_FREIGHTER' && '2 / 4'}
                          {checkoutStep === 'SUBMITTING_STELLAR' && '3 / 4'}
                          {checkoutStep === 'VERIFYING_BACKEND' && '4 / 4'}
                        </span>
                      </div>
                    )}

                    {/* Direct Payment + Instant Ownership & Certificate Issuance */}
                    <button
                      type="button"
                      disabled={
                        isBusy ||
                        isWrongNetwork ||
                        insufficientBalance ||
                        accountNeedsFunding ||
                        checkingEscrow ||
                        escrowNeedsFunding
                      }
                      onClick={() => void handlePayWithStellar()}
                      className="w-full bg-white text-black py-3.5 text-xs sm:text-sm font-medium tracking-wide hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {checkoutStep !== 'IDLE'
                        ? stageLabel
                        : `Pay Total ${formatUsdc(breakdown.totalPayment)} ${breakdown.currency} with Freighter`}
                    </button>
                  </>
                )}
              </div>
            )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  return typeof document !== 'undefined' ? createPortal(modalTree, document.body) : modalTree
}
