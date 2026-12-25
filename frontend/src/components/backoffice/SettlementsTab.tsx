import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Archive, Check, Copy, ExternalLink, Plus, RotateCcw, Wallet } from 'lucide-react'
import { quotationsApi } from '../../services/heritageApi'
import type {
  ApiArtwork,
  ApiQuotation,
  ApiQuotationBreakdown,
  ApiTransaction,
  ShippingFeeRecipient,
} from '../../types/api'
import { formatShortDate, formatUsdc, shortenStellarKey } from '../../utils/media'
import { buildStellarExpertTxUrl } from '../../features/wallet/stellarConfig'
import QuotationBreakdownTable from '../QuotationBreakdownTable'
import {
  extractBreakdownFromQuotation,
  fromContractBreakdown,
} from '../../utils/quotationBreakdown'

const ARCHIVED_ORDER_PREFIX = '[ARCHIVED_LEGACY_ESCROW]'

type OrderFilter = 'ALL' | 'ACTION_REQUIRED' | 'SETTLED' | 'FAILED' | 'ARCHIVED'

interface SettlementsTabProps {
  artworks: ApiArtwork[]
  quotations: ApiQuotation[]
  transactions: ApiTransaction[]
  explorerTxBaseUrl: string
  settlingTxId: string | null
  settlingStageLabel: string | null
  hybridSignerReady: boolean
  signingModeLabel: 'FREIGHTER_ESCROW' | 'SERVER_ESCROW' | 'NONE'
  escrowPublicKey: string
  onGoToWalletTab: () => void
  onOpenSplitModal: (quotation?: ApiQuotation | null) => void
  onCreateQuotation: (payload: {
    artworkId: string
    buyerEmail: string
    sellerWalletAddress?: string
    agreedPrice: number
    shippingFee?: number
    shippingFeeRecipient?: ShippingFeeRecipient
    currency: 'XLM' | 'USDC'
    expirationDate: string
    additionalTerms?: string
  }) => Promise<void>
  onConfirmEscrow: (txId: string, stellarTxHash: string) => Promise<void>
  onSyncOwnership: (txId: string) => Promise<void>
  onDistribute: (tx: ApiTransaction) => Promise<void>
  onRetryBlockchain: (tx: ApiTransaction) => Promise<void>
  onArchiveLegacyOrder: (tx: ApiTransaction) => Promise<void>
}

function defaultFutureDate(days = 14): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function isOrderArchived(tx: ApiTransaction): boolean {
  return (
    Boolean(tx.blockchainErrorLog?.startsWith(ARCHIVED_ORDER_PREFIX)) ||
    tx.orderStatus === 'FAILED' ||
    tx.quotation?.status === 'CANCELLED'
  )
}

function isOrderSettled(tx: ApiTransaction): boolean {
  const paid = tx.paymentStatus === 'PAYMENT_VERIFIED'
  const settled =
    tx.settlementStatus === 'SETTLED' || tx.settlementStatus === 'SUCCEEDED'
  const certOk =
    tx.certificateDeliveryStatus === 'SUCCEEDED' ||
    tx.certificateDeliveryStatus === 'SETTLED'
  const ownerSynced =
    tx.quotation?.artwork.currentOwnerId === tx.quotation?.buyer.id
  return paid && settled && certOk && ownerSynced
}

function isOrderFailed(tx: ApiTransaction): boolean {
  return (
    !isOrderArchived(tx) &&
    (tx.paymentStatus === 'PAYMENT_FAILED' ||
      tx.settlementStatus === 'FAILED_RETRYABLE' ||
      tx.certificateDeliveryStatus === 'FAILED_RETRYABLE')
  )
}

function resolvePrimaryStatusBadge(tx: ApiTransaction): {
  label: string
  pillClass: string
} {
  if (isOrderArchived(tx)) {
    return {
      label: 'Cancelled / Archived',
      pillClass: 'border-[#2A2A2A] bg-[#121212] text-[#737373]',
    }
  }
  if (isOrderSettled(tx)) {
    return {
      label: 'Settled',
      pillClass: 'border-[#10B981]/50 bg-[#10B981]/10 text-[#10B981]',
    }
  }
  if (isOrderFailed(tx)) {
    return {
      label: 'Failed Retryable',
      pillClass: 'border-[#F59E0B]/60 bg-[#1A1005] text-[#F59E0B]',
    }
  }
  if (tx.paymentStatus !== 'PAYMENT_VERIFIED') {
    return {
      label: 'Awaiting Payment',
      pillClass: 'border-[#F59E0B]/50 bg-[#1A1005] text-[#F59E0B]',
    }
  }
  if (tx.quotation?.artwork.currentOwnerId !== tx.quotation?.buyer.id) {
    return {
      label: 'Sync Ownership',
      pillClass: 'border-[#F59E0B]/60 bg-[#1A1005] text-[#F59E0B]',
    }
  }
  return {
    label: 'Pending Settlement',
    pillClass: 'border-[#F59E0B]/50 bg-[#1A1005] text-[#F59E0B]',
  }
}

export default function SettlementsTab({
  artworks,
  quotations,
  transactions,
  explorerTxBaseUrl,
  settlingTxId,
  settlingStageLabel,
  hybridSignerReady,
  signingModeLabel,
  escrowPublicKey,
  onGoToWalletTab,
  onOpenSplitModal,
  onCreateQuotation,
  onConfirmEscrow,
  onSyncOwnership,
  onDistribute,
  onRetryBlockchain,
  onArchiveLegacyOrder,
}: SettlementsTabProps) {
  const [quoteCreateForm, setQuoteCreateForm] = useState({
    artworkId: '',
    buyerEmail: '',
    sellerWalletAddress: '',
    agreedPrice: '',
    shippingFee: '',
    shippingFeeRecipient: 'SELLER' as ShippingFeeRecipient,
    currency: 'XLM' as 'XLM' | 'USDC',
    expirationDate: defaultFutureDate(14),
    additionalTerms:
      'Curated gallery settlement with SEP-41 Stellar Testnet Digital Certificate.',
  })
  const [busyQuote, setBusyQuote] = useState(false)
  const [breakdownState, setBreakdownState] = useState<{
    key: string
    data: ApiQuotationBreakdown
  } | null>(null)
  const [loadingBreakdown, setLoadingBreakdown] = useState(false)

  const [orderFilter, setOrderFilter] = useState<OrderFilter>('ALL')
  const [manualTxHashes, setManualTxHashes] = useState<Record<string, string>>({})
  const [copiedLogTxId, setCopiedLogTxId] = useState<string | null>(null)

  const numericShippingFee =
    quoteCreateForm.shippingFee.trim() === '' ||
    !Number.isFinite(Number(quoteCreateForm.shippingFee)) ||
    Number(quoteCreateForm.shippingFee) < 0
      ? 0
      : Number(quoteCreateForm.shippingFee)

  const breakdownRequestKey = `${quoteCreateForm.artworkId}:${quoteCreateForm.agreedPrice}:${numericShippingFee}:${quoteCreateForm.shippingFeeRecipient}:${quoteCreateForm.currency}`

  useEffect(() => {
    const price = Number(quoteCreateForm.agreedPrice)
    if (!quoteCreateForm.artworkId || !Number.isFinite(price) || price <= 0) {
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      setLoadingBreakdown(true)
      void quotationsApi
        .previewBreakdown({
          artworkId: quoteCreateForm.artworkId,
          agreedPrice: price,
          shippingFee: numericShippingFee,
          shippingFeeRecipient: quoteCreateForm.shippingFeeRecipient,
          currency: quoteCreateForm.currency,
        })
        .then((res) => {
          if (active) setBreakdownState({ key: breakdownRequestKey, data: res })
        })
        .catch(() => {
          if (active) setBreakdownState(null)
        })
        .finally(() => {
          if (active) setLoadingBreakdown(false)
        })
    }, 220)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [
    quoteCreateForm.artworkId,
    quoteCreateForm.agreedPrice,
    numericShippingFee,
    quoteCreateForm.shippingFeeRecipient,
    quoteCreateForm.currency,
    breakdownRequestKey,
  ])

  const activePreviewBreakdown =
    breakdownState && breakdownState.key === breakdownRequestKey
      ? breakdownState.data
      : null

  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (orderFilter === 'ALL') return true
      if (orderFilter === 'SETTLED') return isOrderSettled(tx)
      if (orderFilter === 'FAILED') return isOrderFailed(tx)
      if (orderFilter === 'ARCHIVED') return isOrderArchived(tx)
      return !isOrderSettled(tx) && !isOrderArchived(tx)
    })
  }, [transactions, orderFilter])

  const handleSubmitQuote = async (e: FormEvent) => {
    e.preventDefault()
    if (!quoteCreateForm.artworkId || !quoteCreateForm.buyerEmail.trim()) return
    setBusyQuote(true)
    try {
      await onCreateQuotation({
        artworkId: quoteCreateForm.artworkId,
        buyerEmail: quoteCreateForm.buyerEmail.trim(),
        sellerWalletAddress: quoteCreateForm.sellerWalletAddress.trim() || undefined,
        agreedPrice: Number(quoteCreateForm.agreedPrice),
        shippingFee: numericShippingFee,
        shippingFeeRecipient: quoteCreateForm.shippingFeeRecipient,
        currency: quoteCreateForm.currency,
        expirationDate: new Date(`${quoteCreateForm.expirationDate}T23:59:59Z`).toISOString(),
        additionalTerms: quoteCreateForm.additionalTerms.trim() || undefined,
      })
      setQuoteCreateForm((f) => ({
        ...f,
        buyerEmail: '',
        agreedPrice: '',
        shippingFee: '',
        shippingFeeRecipient: 'SELLER',
      }))
      setBreakdownState(null)
    } finally {
      setBusyQuote(false)
    }
  }

  const handleCopyErrorLog = (txId: string, logText: string) => {
    navigator.clipboard?.writeText(logText)
    setCopiedLogTxId(txId)
    window.setTimeout(() => setCopiedLogTxId(null), 1600)
  }

  return (
    <div className="space-y-8">
      {/* Create Backoffice Quotation */}
      <form
        onSubmit={(e) => void handleSubmitQuote(e)}
        className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xs uppercase tracking-[0.2em] text-white">
              CREATE OFFICIAL QUOTATION
            </h2>
            <p className="text-[11px] text-[#737373] mt-0.5">
              Artist Royalty, Collector Royalty &amp; Platform Fee are auto-computed by Soroban Smart Contract.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenSplitModal(null)}
            className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-2 text-xs font-medium hover:bg-[#E5E5E5] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Request Quotation (Split Modal)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <select
            required
            value={quoteCreateForm.artworkId}
            onChange={(e) => {
              const art = artworks.find((a) => a.id === e.target.value)
              setQuoteCreateForm((f) => ({
                ...f,
                artworkId: e.target.value,
                agreedPrice:
                  art?.priceUsdc !== undefined ? String(art.priceUsdc) : f.agreedPrice,
              }))
            }}
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white"
          >
            <option value="">-- Select Unlocked Artwork --</option>
            {artworks
              .filter((w) => !w.isLockedForTransaction)
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title} · {w.currentOwnerType} ({w.artist?.name})
                </option>
              ))}
          </select>
          <input
            type="email"
            required
            placeholder="Buyer Collector Email *"
            value={quoteCreateForm.buyerEmail}
            onChange={(e) =>
              setQuoteCreateForm((f) => ({ ...f, buyerEmail: e.target.value }))
            }
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white"
          />
          <input
            type="number"
            step="0.01"
            required
            placeholder="Agreed Price *"
            value={quoteCreateForm.agreedPrice}
            onChange={(e) =>
              setQuoteCreateForm((f) => ({ ...f, agreedPrice: e.target.value }))
            }
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 font-mono tabular-nums text-white"
          />
          <input
            type="date"
            required
            value={quoteCreateForm.expirationDate}
            onChange={(e) =>
              setQuoteCreateForm((f) => ({ ...f, expirationDate: e.target.value }))
            }
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <select
            value={quoteCreateForm.currency}
            onChange={(e) =>
              setQuoteCreateForm((f) => ({
                ...f,
                currency: e.target.value as 'XLM' | 'USDC',
              }))
            }
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2 text-white font-mono"
          >
            <option value="XLM">Currency: XLM (Stellar Testnet)</option>
            <option value="USDC">Currency: USDC (Stellar Asset)</option>
          </select>
          <input
            type="number"
            step="0.01"
            min="0"
            placeholder="Shipment Price (optional, 0.00)"
            value={quoteCreateForm.shippingFee}
            onChange={(e) =>
              setQuoteCreateForm((f) => ({ ...f, shippingFee: e.target.value }))
            }
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2 font-mono tabular-nums text-white"
          />
          <select
            value={quoteCreateForm.shippingFeeRecipient}
            onChange={(e) =>
              setQuoteCreateForm((f) => ({
                ...f,
                shippingFeeRecipient: e.target.value as ShippingFeeRecipient,
              }))
            }
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2 text-white"
          >
            <option value="SELLER">Shipping: Allocated to Seller</option>
            <option value="PLATFORM">Shipping: Handled by Tove Heritage</option>
          </select>
          <input
            type="text"
            placeholder="Override Seller Stellar Public Key (optional)"
            value={quoteCreateForm.sellerWalletAddress}
            onChange={(e) =>
              setQuoteCreateForm((f) => ({
                ...f,
                sellerWalletAddress: e.target.value,
              }))
            }
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2 font-mono text-white"
          />
          <input
            type="text"
            placeholder="Additional Terms (optional)"
            value={quoteCreateForm.additionalTerms}
            onChange={(e) =>
              setQuoteCreateForm((f) => ({
                ...f,
                additionalTerms: e.target.value,
              }))
            }
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2 text-white"
          />
        </div>

        {loadingBreakdown && (
          <p className="text-[11px] font-mono text-[#737373]">
            Simulating Soroban breakdown &amp; live Stellar gas estimate...
          </p>
        )}
        {activePreviewBreakdown && (
          <QuotationBreakdownTable
            breakdown={fromContractBreakdown(activePreviewBreakdown)}
            compact
          />
        )}

        <button
          type="submit"
          disabled={busyQuote}
          className="rounded-full bg-white text-black px-6 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer disabled:opacity-50"
        >
          {busyQuote ? 'Creating...' : 'Create & Dispatch Quotation'}
        </button>
      </form>

      {/* Issued & Active Quotations */}
      {quotations.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-xs uppercase tracking-[0.2em] text-[#737373]">
            ISSUED &amp; ACTIVE QUOTATIONS ({quotations.length})
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {quotations.slice(0, 12).map((q) => (
              <div
                key={q.id}
                className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs text-white">{q.quotationCode}</span>
                    <span className="mx-2 text-[#333333]">·</span>
                    <span className="text-xs text-[#CCCCCC]">{q.artwork.title}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full border text-[10px] font-mono uppercase ${
                        q.status === 'COMPLETED'
                          ? 'border-[#10B981]/50 bg-[#10B981]/10 text-[#10B981]'
                          : q.status === 'SENT' || q.status === 'ACCEPTED'
                            ? 'border-[#F59E0B]/50 bg-[#1A1005] text-[#F59E0B]'
                            : 'border-[#262626] text-[#888888]'
                      }`}
                    >
                      {q.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenSplitModal(q)}
                      className="rounded-full border border-[#2A2A2A] px-3 py-0.5 text-[10px] text-[#CCCCCC] hover:text-white hover:border-white cursor-pointer"
                    >
                      Split Modal
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-[#888888]">
                  Seller: {q.seller?.fullName || q.sellerArtist?.name || 'Studio Vault'} →
                  Buyer: {q.buyer.fullName} · {q.settlementMode} · Exp{' '}
                  {formatShortDate(q.expirationDate)}
                </p>
                <QuotationBreakdownTable breakdown={extractBreakdownFromQuotation(q)} compact />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Settlement Queue + Quick Filter Bar */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-xs uppercase tracking-[0.2em] text-[#737373]">
            QUOTATION &amp; SETTLEMENT ORDERS ({filteredTransactions.length})
          </h2>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ['ALL', 'All'],
                ['ACTION_REQUIRED', 'Action Required'],
                ['SETTLED', 'Settled'],
                ['FAILED', 'Failed'],
                ['ARCHIVED', 'Archived'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setOrderFilter(val)}
                className={`px-3.5 py-1.5 rounded-full text-[11px] border transition-colors cursor-pointer ${
                  orderFilter === val
                    ? 'bg-white text-black border-white font-medium'
                    : 'border-[#1F1F1F] bg-[#0A0A0A] text-[#888888] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-10 text-center text-xs text-[#737373]">
            No settlement orders match the selected filter.
          </div>
        ) : (
          filteredTransactions.map((tx) => {
            const isSettling = settlingTxId === tx.id
            const paymentVerified = tx.paymentStatus === 'PAYMENT_VERIFIED'
            const ownershipSynced =
              tx.quotation?.artwork.currentOwnerId === tx.quotation?.buyer.id
            const settlementComplete =
              tx.settlementStatus === 'SETTLED' || tx.settlementStatus === 'SUCCEEDED'
            const certComplete =
              tx.certificateDeliveryStatus === 'SUCCEEDED' ||
              tx.certificateDeliveryStatus === 'SETTLED'
            const settledAll =
              paymentVerified && ownershipSynced && settlementComplete && certComplete
            const archived = isOrderArchived(tx)
            const failed = isOrderFailed(tx)
            const legacyEscrowMismatch = Boolean(
              !settledAll &&
                !archived &&
                escrowPublicKey &&
                tx.thEscrowWallet &&
                tx.thEscrowWallet !== escrowPublicKey
            )

            const primaryPill = resolvePrimaryStatusBadge(tx)
            const payExplorer = buildStellarExpertTxUrl(tx.stellarTxHash, explorerTxBaseUrl)
            const settleExplorer = buildStellarExpertTxUrl(
              tx.settlementTxHash,
              explorerTxBaseUrl
            )
            const certExplorer = buildStellarExpertTxUrl(
              tx.certificateTxHash || tx.settlementTxHash || tx.stellarTxHash,
              explorerTxBaseUrl
            )

            const sellerLabel =
              tx.quotation?.seller?.fullName ||
              tx.quotation?.sellerArtist?.name ||
              'Studio Vault'
            const buyerLabel = tx.quotation?.buyer.fullName || 'Collector'

            return (
              <div
                key={tx.id}
                className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 space-y-5"
              >
                {/* Card Header */}
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="text-base sm:text-lg font-light text-white tabular-nums">
                      {tx.quotation?.artwork.title || 'Artwork Order'} ·{' '}
                      <span className="font-mono">
                        {formatUsdc(tx.totalAmount)} {tx.currency}
                      </span>
                    </h3>
                    <p className="text-xs text-[#888888]">
                      <span className="font-mono text-[#CCCCCC]">{tx.orderId}</span> ·{' '}
                      {sellerLabel} → {buyerLabel}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {payExplorer && (
                      <a
                        href={payExplorer}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-mono text-[#888888] hover:text-white"
                      >
                        <span>Pay Tx</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {settleExplorer && (
                      <a
                        href={settleExplorer}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-mono text-[#10B981] hover:text-white"
                      >
                        <span>Settle Tx</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <span
                      className={`px-3 py-1 rounded-full border text-[10px] font-mono uppercase ${primaryPill.pillClass}`}
                    >
                      {primaryPill.label}
                    </span>
                  </div>
                </div>

                {/* Mini 3-Step Horizontal Progress */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 text-[11px]">
                  {[
                    { num: '1', label: 'Payment Verified', done: paymentVerified },
                    { num: '2', label: 'Ownership Synced', done: ownershipSynced },
                    {
                      num: '3',
                      label: 'Settlement & Certificate',
                      done: settlementComplete && certComplete,
                    },
                  ].map((st, idx) => (
                    <div
                      key={st.num}
                      className="flex items-center gap-2 flex-1 min-w-[140px]"
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-mono border shrink-0 ${
                          st.done
                            ? 'bg-[#10B981]/15 border-[#10B981] text-[#10B981]'
                            : 'bg-black border-[#262626] text-[#737373]'
                        }`}
                      >
                        {st.done ? <Check className="w-3 h-3" /> : st.num}
                      </span>
                      <span
                        className={st.done ? 'text-[#E5E5E5]' : 'text-[#737373]'}
                      >
                        {st.label}
                      </span>
                      {idx < 2 && (
                        <div
                          className={`hidden sm:block flex-1 h-px ${
                            st.done ? 'bg-[#10B981]/40' : 'bg-[#1F1F1F]'
                          }`}
                        />
                      )}
                    </div>
                  ))}
                </div>

                {/* 6-Column Cost Breakdown Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 bg-black border border-[#1F1F1F] rounded-lg p-4">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.14em] text-[#737373]">
                      Artwork
                    </p>
                    <p className="text-xs font-mono tabular-nums text-white mt-1">
                      {formatUsdc(tx.agreedPrice)} {tx.currency}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.14em] text-[#737373]">
                      Shipment Fee (
                      {(tx.shippingFeeRecipient ?? 'SELLER') === 'PLATFORM'
                        ? 'Treasury'
                        : 'Seller'}
                      )
                    </p>
                    <p className="text-xs font-mono tabular-nums text-[#E5E5E5] mt-1">
                      {formatUsdc(Number(tx.shippingFee ?? 0))} {tx.currency}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.14em] text-[#737373]">
                      Artist Royalty ({Number(tx.artistRoyaltyPercent).toFixed(2)}%)
                    </p>
                    <p className="text-xs font-mono tabular-nums text-[#E5E5E5] mt-1">
                      {formatUsdc(tx.artistRoyaltyAmount)} {tx.currency}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.1em] text-[#737373] whitespace-nowrap">
                      Collector Roy. ({Number(tx.collectorRoyaltyPercent).toFixed(2)}%)
                    </p>
                    <p className="text-xs font-mono tabular-nums text-[#E5E5E5] mt-1">
                      {formatUsdc(tx.collectorRoyaltyAmount)} {tx.currency}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.14em] text-[#737373]">
                      Platform Fee ({Number(tx.platformFeePercent).toFixed(2)}%)
                    </p>
                    <p className="text-xs font-mono tabular-nums text-[#E5E5E5] mt-1">
                      {formatUsdc(tx.applicableFees)} {tx.currency}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.14em] text-[#737373]">
                      Est. Gas
                    </p>
                    <p className="text-xs font-mono tabular-nums text-[#A3A3A3] mt-1">
                      {Number(tx.estimatedGasFee).toFixed(5)} XLM
                    </p>
                  </div>
                </div>

                {/* Tidy Diagnostic Log Box (Only on active FAILED_RETRYABLE) */}
                {!archived &&
                  (tx.settlementStatus === 'FAILED_RETRYABLE' ||
                    tx.certificateDeliveryStatus === 'FAILED_RETRYABLE') &&
                  tx.blockchainErrorLog && (
                    <div className="border border-[#78350F] bg-[#1A1005] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="font-mono text-[#F59E0B] break-words flex-1">
                        {tx.blockchainErrorLog}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyErrorLog(tx.id, tx.blockchainErrorLog || '')
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-[#78350F] px-3 py-1 text-[10px] font-mono text-[#F59E0B] hover:border-[#F59E0B] cursor-pointer shrink-0"
                      >
                        {copiedLogTxId === tx.id ? (
                          <Check className="w-3 h-3 text-[#10B981]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedLogTxId === tx.id ? 'Copied' : 'Copy Log'}</span>
                      </button>
                    </div>
                  )}

                {/* Legacy Escrow Notice Box */}
                {legacyEscrowMismatch && (
                  <div className="border border-[#78350F] bg-[#1A1005] rounded-lg px-4 py-3 text-xs text-[#F59E0B] leading-relaxed">
                    <strong className="font-mono font-medium">Legacy Test Order</strong> — Payment for this order was previously sent to the legacy Escrow address (
                    <span className="font-mono">{shortenStellarKey(tx.thEscrowWallet)}</span>
                    ), instead of the active Escrow (
                    <span className="font-mono">{shortenStellarKey(escrowPublicKey)}</span>
                    ). You can mark this legacy test order as{' '}
                    <span className="font-mono">Cancelled / Archived</span> so it does not interfere with new transaction tests.
                  </div>
                )}

                {/* Single Clear Footer CTA / Settled Badge */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#181818]">
                  {archived ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#2A2A2A] bg-[#121212] text-[11px] font-mono text-[#737373]">
                      <Archive className="w-3.5 h-3.5" />
                      <span>Cancelled / Archived Test Order</span>
                    </span>
                  ) : settledAll ? (
                    <>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#10B981]/50 bg-[#10B981]/10 text-[11px] font-mono text-[#10B981]">
                        <Check className="w-3.5 h-3.5" />
                        <span>Settled &amp; Certificate Issued</span>
                      </span>
                      {certExplorer && (
                        <a
                          href={certExplorer}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-[#10B981] hover:text-white underline underline-offset-4"
                        >
                          <span>Verify on Stellar Explorer</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </>
                  ) : legacyEscrowMismatch ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 w-full">
                      <span className="text-[11px] font-mono text-[#737373]">
                        Escrow Order: {shortenStellarKey(tx.thEscrowWallet)} · Active:{' '}
                        {shortenStellarKey(escrowPublicKey)}
                      </span>
                      <button
                        type="button"
                        disabled={isSettling}
                        onClick={() => void onArchiveLegacyOrder(tx)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#333333] bg-[#111111] px-4 py-2 text-xs text-[#E5E5E5] hover:border-white hover:text-white cursor-pointer disabled:opacity-50"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>
                          {isSettling ? 'Archiving...' : 'Mark Cancelled / Archive Test Order'}
                        </span>
                      </button>
                    </div>
                  ) : tx.paymentStatus === 'PENDING_PAYMENT' ? (
                    <div className="flex flex-wrap items-center gap-2.5 w-full">
                      <input
                        type="text"
                        placeholder="Paste 64-char Horizon Payment TxHash..."
                        value={manualTxHashes[tx.id] || ''}
                        onChange={(e) =>
                          setManualTxHashes((m) => ({ ...m, [tx.id]: e.target.value }))
                        }
                        className="flex-1 min-w-[220px] bg-black border border-[#1F1F1F] rounded-lg px-3 py-2 text-xs font-mono text-white"
                      />
                      <button
                        type="button"
                        disabled={isSettling}
                        onClick={() =>
                          void onConfirmEscrow(tx.id, manualTxHashes[tx.id] || '')
                        }
                        className="rounded-full bg-white text-black px-5 py-2 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer disabled:opacity-50"
                      >
                        Verify Escrow Payment
                      </button>
                    </div>
                  ) : !ownershipSynced ? (
                    <button
                      type="button"
                      disabled={isSettling}
                      onClick={() => void onSyncOwnership(tx.id)}
                      className="rounded-full bg-white text-black px-5 py-2 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer disabled:opacity-50"
                    >
                      {isSettling ? 'Syncing Custody...' : 'Sync Ownership to Buyer Vault'}
                    </button>
                  ) : !hybridSignerReady ? (
                    <div className="w-full border border-[#78350F] bg-[#1A1005] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <span className="text-[#F59E0B] leading-relaxed flex-1">
                        Connect Escrow Wallet (
                        <span className="font-mono">
                          {escrowPublicKey ? shortenStellarKey(escrowPublicKey) : 'Configured Escrow Wallet'}
                        </span>
                        ) via Freighter in the Wallet tab to sign distribution, or configure{' '}
                        <span className="font-mono">TH_WALLET_SECRET_KEY</span> on the server.
                      </span>
                      <button
                        type="button"
                        onClick={onGoToWalletTab}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-1.5 text-[11px] font-medium hover:bg-[#E2E2E2] cursor-pointer shrink-0"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        <span>Open Wallet Tab</span>
                      </button>
                    </div>
                  ) : failed ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 w-full">
                      <span className="text-[11px] font-mono text-[#737373]">
                        {signingModeLabel === 'FREIGHTER_ESCROW'
                          ? `Signer: Freighter Escrow (${shortenStellarKey(escrowPublicKey)})`
                          : 'Signer: Server Escrow Keypair'}
                      </span>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={isSettling}
                          onClick={() => void onArchiveLegacyOrder(tx)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#2A2A2A] px-3.5 py-2 text-[11px] text-[#888888] hover:text-white hover:border-[#444444] cursor-pointer disabled:opacity-50"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>Archive Test Order</span>
                        </button>
                        <button
                          type="button"
                          disabled={isSettling}
                          onClick={() => void onRetryBlockchain(tx)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-5 py-2 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>
                            {isSettling
                              ? settlingStageLabel || 'Retrying on Horizon...'
                              : 'Retry Blockchain Settlement'}
                          </span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 w-full">
                      <span className="text-[11px] font-mono text-[#737373]">
                        {signingModeLabel === 'FREIGHTER_ESCROW'
                          ? `Signer: Freighter Escrow (${shortenStellarKey(escrowPublicKey)})`
                          : 'Signer: Server Escrow Keypair'}
                      </span>
                      <button
                        type="button"
                        disabled={isSettling}
                        onClick={() => void onDistribute(tx)}
                        className="rounded-full bg-white text-black px-5 py-2 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer disabled:opacity-50"
                      >
                        {isSettling
                          ? settlingStageLabel || 'Submitting to Horizon...'
                          : 'Distribute Funds & Issue SEP-41 Certificate'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
