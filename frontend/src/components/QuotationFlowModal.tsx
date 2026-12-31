import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  ChevronLeft,
  Copy,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useTheme } from '../context/useTheme'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import type { EscrowAccountCheckResult } from '../features/wallet/StellarWalletContextObject'
import {
  deriveCertificateAssetCode,
  resolveQuotationMemoText,
} from '../features/wallet/stellarAsset'
import { buildStellarExpertTxUrl } from '../features/wallet/stellarConfig'
import StellarNetworkAlert from '../features/wallet/StellarNetworkAlert'
import { quotationsApi, transactionsApi, usersApi } from '../services/heritageApi'
import type {
  ApiArtwork,
  ApiBuyerSearchResult,
  ApiQuotation,
  ApiTransaction,
  ShippingFeeRecipient,
} from '../types/api'
import { formatShortDate, formatUsdc, resolveMediaUrl, shortenStellarKey } from '../utils/media'
import { FAST_MUSEUM_TRANSITION, MUSEUM_EASE } from '../utils/motion'
import QuotationBreakdownTable from './QuotationBreakdownTable'
import {
  extractBreakdownFromQuotation,
} from '../utils/quotationBreakdown'

export type QuotationFlowStep = 1 | 2 | 3 | 4

interface QuotationFlowModalProps {
  isOpen: boolean
  onClose: () => void
  availableArtworks?: ApiArtwork[]
  initialArtwork?: ApiArtwork | null
  initialQuotation?: ApiQuotation | null
  initialMode?: 'create' | 'edit-draft' | 'view'
  onQuotationCreated?: (created: ApiQuotation) => Promise<void> | void
  onQuotationUpdated?: (updated: ApiQuotation) => Promise<void> | void
  onPaymentVerified?: (
    verifiedTx: ApiTransaction,
    updatedQuotation: ApiQuotation
  ) => Promise<void> | void
}

const DEFAULT_ADDITIONAL_TERMS =
  'Soroban smart-contract atomic settlement with instant SEP-41 Digital Certificate transfer.'

function defaultFutureDateInput(days = 14): string {
  const dt = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
  return dt.toISOString().slice(0, 10)
}

function toDateInputValue(iso?: string | null): string {
  if (!iso) return defaultFutureDateInput(14)
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return defaultFutureDateInput(14)
  return parsed.toISOString().slice(0, 10)
}

function toBuyerSearchResult(buyer: ApiQuotation['buyer']): ApiBuyerSearchResult {
  return {
    id: buyer.id,
    fullName: buyer.fullName,
    username: buyer.username || buyer.email.split('@')[0],
    email: buyer.email,
    memberCode: buyer.memberCode || 'COLLECTOR',
    country: null,
    kycStatus: 'VERIFIED',
  }
}

type CheckoutProgressStep =
  | 'IDLE'
  | 'VALIDATING_ORDER'
  | 'SIGNING_FREIGHTER'
  | 'SUBMITTING_STELLAR'
  | 'VERIFYING_BACKEND'
  | 'CONFIRMED'

const STEP_LABELS: { step: QuotationFlowStep; label: string }[] = [
  { step: 1, label: 'Agreement' },
  { step: 2, label: 'Quotation' },
  { step: 3, label: 'Payment' },
  { step: 4, label: 'Settlement' },
]

function resolveInitialStepForQuotation(q?: ApiQuotation | null): QuotationFlowStep {
  if (!q) return 1
  if (q.status === 'COMPLETED' || q.transaction?.paymentStatus === 'PAYMENT_VERIFIED') {
    return 4
  }
  if (q.status === 'ACCEPTED') {
    return 3
  }
  return 2
}

function getInlinePaymentCopy(step: CheckoutProgressStep): string {
  switch (step) {
    case 'VALIDATING_ORDER':
      return 'Preparing Soroban Split & Checkout...'
    case 'SIGNING_FREIGHTER':
      return 'Waiting for Freighter Signature...'
    case 'SUBMITTING_STELLAR':
      return 'Submitting to Stellar (~5s)...'
    case 'VERIFYING_BACKEND':
      return 'Verifying & Minting COA...'
    case 'CONFIRMED':
      return 'Payment Verified'
    default:
      return ''
  }
}

export default function QuotationFlowModal({
  isOpen,
  onClose,
  availableArtworks = [],
  initialArtwork = null,
  initialQuotation = null,
  initialMode,
  onQuotationCreated,
  onQuotationUpdated,
  onPaymentVerified,
}: QuotationFlowModalProps) {
  const { user } = useAuth()
  const { theme } = useTheme()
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

  const canCreateQuotation =
    user?.role === 'BACKOFFICE' ||
    (user?.role === 'COLLECTOR' && availableArtworks.length > 0)

  const unlockedArtworks = useMemo(
    () =>
      availableArtworks.filter(
        (w) =>
          !w.isLockedForTransaction &&
          (user?.role === 'BACKOFFICE' ||
            !w.currentOwnerId ||
            w.currentOwnerId === user?.id)
      ),
    [availableArtworks, user?.id, user?.role]
  )

  const startInEditDraft = Boolean(
    initialQuotation &&
      initialQuotation.status === 'DRAFT' &&
      initialMode === 'edit-draft'
  )

  const [step, setStep] = useState<QuotationFlowStep>(() =>
    startInEditDraft ? 1 : resolveInitialStepForQuotation(initialQuotation)
  )
  const [activeQuotation, setActiveQuotation] = useState<ApiQuotation | null>(() =>
    startInEditDraft ? null : initialQuotation
  )
  const [editingDraft, setEditingDraft] = useState<ApiQuotation | null>(() =>
    startInEditDraft ? initialQuotation : null
  )

  // Step 1 form state
  const [selectedArtworkId, setSelectedArtworkId] = useState<string>(
    () =>
      initialQuotation?.artworkId ||
      initialArtwork?.id ||
      unlockedArtworks[0]?.id ||
      availableArtworks[0]?.id ||
      ''
  )
  const [buyerSearchQuery, setBuyerSearchQuery] = useState('')
  const [buyerState, setBuyerState] = useState<{
    key: string
    rows: ApiBuyerSearchResult[]
  }>({ key: '', rows: [] })
  const [buyerDropdownOpen, setBuyerDropdownOpen] = useState(false)
  const [loadingBuyers, setLoadingBuyers] = useState(false)
  const [selectedBuyer, setSelectedBuyer] = useState<ApiBuyerSearchResult | null>(null)

  const [agreedPrice, setAgreedPrice] = useState('')
  const [shippingFee, setShippingFee] = useState('')
  const [shippingFeeRecipient, setShippingFeeRecipient] =
    useState<ShippingFeeRecipient>('SELLER')
  const [currency, setCurrency] = useState<'XLM' | 'USDC'>('USDC')
  const [expirationDate, setExpirationDate] = useState(() => defaultFutureDateInput(14))
  const [additionalTerms, setAdditionalTerms] = useState(
    DEFAULT_ADDITIONAL_TERMS
  )

  // Step 2 & 3 interactive states
  const [submitIntent, setSubmitIntent] = useState<'DRAFT' | 'SEND' | 'ACCEPT' | null>(null)
  const submitting = submitIntent !== null
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)
  const [copiedParty, setCopiedParty] = useState<'seller' | 'buyer' | null>(null)

  // Stellar wallet / checkout states for Step 3
  const [trustlineReady, setTrustlineReady] = useState(false)
  const [checkedTrustKey, setCheckedTrustKey] = useState('')
  const [trustlineStage, setTrustlineStage] = useState<
    'IDLE' | 'SIGNING_FREIGHTER' | 'SUBMITTING_STELLAR'
  >('IDLE')
  const [escrowCheck, setEscrowCheck] = useState<EscrowAccountCheckResult | null>(null)
  const [fundingEscrow, setFundingEscrow] = useState(false)
  const [checkoutStep, setCheckoutStep] = useState<CheckoutProgressStep>('IDLE')
  const [refreshingStatus, setRefreshingStatus] = useState(false)
  const [releasingSettlement, setReleasingSettlement] = useState(false)

  const buyerBoxRef = useRef<HTMLDivElement | null>(null)

  const displayedArtwork: Partial<ApiArtwork> | null =
    activeQuotation?.artwork ||
    availableArtworks.find((w) => w.id === selectedArtworkId) ||
    editingDraft?.artwork ||
    initialArtwork ||
    unlockedArtworks[0] ||
    null

  const selectableArtworks = useMemo(() => {
    if (
      editingDraft?.artwork &&
      !unlockedArtworks.some((w) => w.id === editingDraft.artworkId)
    ) {
      return [editingDraft.artwork, ...unlockedArtworks]
    }
    return unlockedArtworks
  }, [unlockedArtworks, editingDraft])

  const resolvedArtworkId =
    activeQuotation?.artworkId || selectedArtworkId || displayedArtwork?.id || ''

  const normalizedShippingNum = Number(shippingFee)
  const effectiveShippingFee =
    shippingFee.trim() === '' ||
    !Number.isFinite(normalizedShippingNum) ||
    normalizedShippingNum < 0
      ? 0
      : normalizedShippingNum

  const populateFormFromDraft = (draft: ApiQuotation) => {
    setEditingDraft(draft)
    setActiveQuotation(null)
    setSelectedArtworkId(draft.artworkId)
    setSelectedBuyer(toBuyerSearchResult(draft.buyer))
    setBuyerSearchQuery(`${draft.buyer.fullName} (${draft.buyer.email})`)
    setAgreedPrice(String(Number(draft.agreedPrice)))
    const shipVal = Number(draft.shippingFee ?? 0)
    setShippingFee(shipVal > 0 ? String(shipVal) : '')
    setShippingFeeRecipient(draft.shippingFeeRecipient ?? 'SELLER')
    setCurrency(draft.currency === 'XLM' ? 'XLM' : 'USDC')
    setExpirationDate(toDateInputValue(draft.expirationDate))
    setAdditionalTerms(draft.additionalTerms ?? DEFAULT_ADDITIONAL_TERMS)
    setStep(1)
  }

  // Sync external initialQuotation changes when opening modal cleanly
  const syncMarker = `${isOpen}:${initialQuotation?.id || ''}:${initialArtwork?.id || ''}:${initialMode || ''}`
  const lastSyncRef = useRef<string>('')
  useEffect(() => {
    if (lastSyncRef.current === syncMarker) return
    lastSyncRef.current = syncMarker
    if (!isOpen) return

    const timer = window.setTimeout(() => {
      setErrorMsg(null)
      setCheckoutStep('IDLE')
      setSubmitIntent(null)
      if (initialQuotation) {
        const shouldEditDraft =
          initialQuotation.status === 'DRAFT' && initialMode === 'edit-draft'
        if (shouldEditDraft) {
          populateFormFromDraft(initialQuotation)
        } else {
          setEditingDraft(null)
          setActiveQuotation(initialQuotation)
          setSelectedArtworkId(initialQuotation.artworkId)
          setStep(resolveInitialStepForQuotation(initialQuotation))
        }
      } else {
        setEditingDraft(null)
        setActiveQuotation(null)
        setSelectedArtworkId(
          initialArtwork?.id || unlockedArtworks[0]?.id || availableArtworks[0]?.id || ''
        )
        setBuyerSearchQuery('')
        setSelectedBuyer(null)
        setAgreedPrice('')
        setShippingFee('')
        setShippingFeeRecipient('SELLER')
        setCurrency('USDC')
        setExpirationDate(defaultFutureDateInput(14))
        setAdditionalTerms(DEFAULT_ADDITIONAL_TERMS)
        setStep(1)
      }
    }, 0)

    return () => window.clearTimeout(timer)
  }, [
    isOpen,
    syncMarker,
    initialQuotation,
    initialArtwork,
    initialMode,
    unlockedArtworks,
    availableArtworks,
  ])

  // Close buyer dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (buyerBoxRef.current && !buyerBoxRef.current.contains(e.target as Node)) {
        setBuyerDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  const buyerRequestKey = `${resolvedArtworkId}:${buyerSearchQuery.trim()}`
  const buyerResults = buyerState.key === buyerRequestKey ? buyerState.rows : []

  // Step 1 Buyer Search API (instant on artwork change/empty query, 180ms debounce when typing)
  useEffect(() => {
    if (!isOpen || step !== 1 || activeQuotation || !canCreateQuotation) return
    let active = true
    const trimmed = buyerSearchQuery.trim()
    const delayMs = trimmed.length === 0 ? 0 : 180
    const timer = window.setTimeout(() => {
      setLoadingBuyers(true)
      void usersApi
        .searchBuyers({
          q: trimmed || undefined,
          artworkId: resolvedArtworkId || undefined,
          limit: 12,
        })
        .then((rows) => {
          if (active) setBuyerState({ key: buyerRequestKey, rows })
        })
        .catch(() => {
          if (active) setBuyerState({ key: buyerRequestKey, rows: [] })
        })
        .finally(() => {
          if (active) setLoadingBuyers(false)
        })
    }, delayMs)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [isOpen, step, activeQuotation, buyerSearchQuery, resolvedArtworkId, canCreateQuotation, buyerRequestKey])

  // Stellar pre-checks on Step 3
  const issuerPublicKey = stellarConfig.thWalletPublicKey
  const validIssuerKey = /^G[A-Z2-7]{55}$/.test(issuerPublicKey || '')
  const assetCode = activeQuotation ? deriveCertificateAssetCode(activeQuotation.artworkId) : ''
  const trustlineCheckKey =
    isOpen &&
    step === 3 &&
    activeQuotation &&
    connected &&
    address &&
    !isWrongNetwork &&
    issuerPublicKey
      ? `${address}:${assetCode}:${issuerPublicKey}`
      : ''

  useEffect(() => {
    if (!isOpen || step !== 3 || !validIssuerKey) return
    let active = true
    checkAccountActiveOnHorizon(issuerPublicKey)
      .then((res) => {
        if (active) setEscrowCheck(res)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [isOpen, step, validIssuerKey, issuerPublicKey, checkAccountActiveOnHorizon])

  useEffect(() => {
    if (!isOpen || step !== 3 || !connected || !address || isWrongNetwork) return
    let active = true
    prefetchCheckoutParams(address)
      .then(() => {
        if (!trustlineCheckKey || !active) return
        return hasCertificateTrustline({ assetCode, issuerPublicKey }).then((ok) => {
          if (active) {
            setTrustlineReady(ok)
            setCheckedTrustKey(trustlineCheckKey)
          }
        })
      })
      .catch(() => {
        if (active && trustlineCheckKey) setCheckedTrustKey(trustlineCheckKey)
      })
    return () => {
      active = false
    }
  }, [
    isOpen,
    step,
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
    submitting ||
    releasingSettlement ||
    fundingEscrow ||
    trustlineStage !== 'IDLE' ||
    (checkoutStep !== 'IDLE' && checkoutStep !== 'CONFIRMED')

  const handleSafeClose = () => {
    if (isBusy) return
    onClose()
  }

  useBodyScrollLock(isOpen)

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, isBusy, onClose])

  const handleBackStep = () => {
    if (isBusy) return
    if (step === 3 && activeQuotation) {
      setStep(2)
      return
    }
    if (step === 2 && activeQuotation?.status === 'DRAFT' && !isBuyerViewer) {
      handleSwitchDraftToEditMode()
      return
    }
    onClose()
  }

  const handleSubmitQuotation = async (targetStatus: 'DRAFT' | 'SENT') => {
    if (!resolvedArtworkId) {
      setErrorMsg('Please select an artwork for the Quotation first.')
      return
    }
    const targetEmail =
      selectedBuyer?.email || (buyerSearchQuery.includes('@') ? buyerSearchQuery.trim() : '')
    if (!selectedBuyer && !targetEmail) {
      setErrorMsg('Please select a Collector Buyer from the search field first.')
      return
    }
    const numPrice = Number(agreedPrice)
    if (!Number.isFinite(numPrice) || numPrice <= 0) {
      setErrorMsg('Please enter a valid Agreed Price.')
      return
    }
    if (
      shippingFee.trim() !== '' &&
      (!Number.isFinite(Number(shippingFee)) || Number(shippingFee) < 0)
    ) {
      setErrorMsg('Shipping Costs must be a valid number >= 0.')
      return
    }
    if (!expirationDate) {
      setErrorMsg('Please choose a quotation expiration date.')
      return
    }
    const expirationIso = new Date(`${expirationDate}T23:59:59Z`).toISOString()
    if (new Date(expirationIso) <= new Date()) {
      setErrorMsg('Expiration date must be in the future.')
      return
    }

    setSubmitIntent(targetStatus === 'DRAFT' ? 'DRAFT' : 'SEND')
    setErrorMsg(null)
    try {
      if (editingDraft) {
        const updated = await quotationsApi.manage(editingDraft.id, {
          action: targetStatus === 'DRAFT' ? 'UPDATE_DRAFT' : 'SEND',
          artworkId: resolvedArtworkId,
          buyerId: selectedBuyer?.id,
          buyerEmail: selectedBuyer ? undefined : targetEmail,
          agreedPrice: numPrice,
          shippingFee: effectiveShippingFee,
          shippingFeeRecipient,
          currency,
          expirationDate: expirationIso,
          additionalTerms: additionalTerms.trim() || undefined,
        })
        await onQuotationUpdated?.(updated)
        if (targetStatus === 'DRAFT') {
          setEditingDraft(null)
          onClose()
        } else {
          setEditingDraft(null)
          setActiveQuotation(updated)
          setStep(2)
        }
        return
      }

      const created = await quotationsApi.create({
        artworkId: resolvedArtworkId,
        buyerId: selectedBuyer?.id,
        buyerEmail: selectedBuyer ? undefined : targetEmail,
        agreedPrice: numPrice,
        shippingFee: effectiveShippingFee,
        shippingFeeRecipient,
        currency,
        isGalleryCollab: false,
        sellerSplitPct: 100,
        gallerySplitPct: 0,
        settlementMode: 'IMMEDIATE',
        expirationDate: expirationIso,
        additionalTerms: additionalTerms.trim() || undefined,
        status: targetStatus,
        sendImmediately: targetStatus === 'SENT',
      })

      await onQuotationCreated?.(created)
      if (targetStatus === 'DRAFT') {
        onClose()
      } else {
        setActiveQuotation(created)
        setStep(2)
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : targetStatus === 'DRAFT'
            ? 'Failed to save Quotation Draft'
            : 'Failed to send Quotation'
      )
    } finally {
      setSubmitIntent(null)
    }
  }

  const handleSendDraftFromStep2 = async () => {
    if (!activeQuotation || activeQuotation.status !== 'DRAFT' || submitting) return
    setSubmitIntent('SEND')
    setErrorMsg(null)
    try {
      const updated = await quotationsApi.manage(activeQuotation.id, { action: 'SEND' })
      setActiveQuotation(updated)
      await onQuotationUpdated?.(updated)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to send Quotation')
    } finally {
      setSubmitIntent(null)
    }
  }

  const handleSwitchDraftToEditMode = () => {
    if (!activeQuotation || activeQuotation.status !== 'DRAFT' || submitting) return
    setErrorMsg(null)
    populateFormFromDraft(activeQuotation)
  }

  const handleCopyQuotationLink = () => {
    if (!activeQuotation) return
    const shareUrl = `${window.location.origin}/quotations/${activeQuotation.quotationCode}`
    navigator.clipboard?.writeText(shareUrl)
    setCopiedLink(true)
    window.setTimeout(() => setCopiedLink(false), 1800)
  }

  const handleCopyQuotationCode = () => {
    if (!activeQuotation) return
    navigator.clipboard?.writeText(activeQuotation.quotationCode)
    setCopiedCode(true)
    window.setTimeout(() => setCopiedCode(false), 1800)
  }

  const handleCopyPartyAddress = (party: 'seller' | 'buyer', walletAddress: string) => {
    navigator.clipboard?.writeText(walletAddress)
    setCopiedParty(party)
    window.setTimeout(() => setCopiedParty(null), 1800)
  }

  const handleBuyerAcceptOffer = async () => {
    if (!activeQuotation || submitting) return
    setSubmitIntent('ACCEPT')
    setErrorMsg(null)
    try {
      const updated = await quotationsApi.respond(activeQuotation.id, {
        decision: 'ACCEPTED',
      })
      setActiveQuotation(updated)
      setStep(3)
      if (connected && address) {
        void prefetchCheckoutParams(address)
      }
      await onQuotationUpdated?.(updated)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to accept Quotation')
    } finally {
      setSubmitIntent(null)
    }
  }

  const handleRefreshPaymentStatus = async () => {
    if (!activeQuotation || refreshingStatus) return
    setRefreshingStatus(true)
    setErrorMsg(null)
    try {
      const latest = await quotationsApi.getByCode(activeQuotation.quotationCode)
      setActiveQuotation(latest)
      await onQuotationUpdated?.(latest)
      if (
        latest.status === 'COMPLETED' ||
        latest.transaction?.paymentStatus === 'PAYMENT_VERIFIED'
      ) {
        setStep(4)
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to check Quotation status')
    } finally {
      setRefreshingStatus(false)
    }
  }

  const handleFundEscrow = async () => {
    if (!validIssuerKey || fundingEscrow) return
    setFundingEscrow(true)
    setErrorMsg(null)
    try {
      await fundAccountWithFriendbot(issuerPublicKey)
      const res = await checkAccountActiveOnHorizon(issuerPublicKey)
      setEscrowCheck(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Friendbot activation failed')
    } finally {
      setFundingEscrow(false)
    }
  }

  const handleAuthorizeTrustline = async () => {
    if (!activeQuotation || isBusy) return
    setTrustlineStage('SIGNING_FREIGHTER')
    setErrorMsg(null)
    try {
      await authorizeCertificateTrustline({
        assetCode,
        issuerPublicKey,
        onStageChange: (st) => setTrustlineStage(st),
      })
      setTrustlineReady(true)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to authorize Trustline')
    } finally {
      setTrustlineStage('IDLE')
    }
  }

  const handlePayWithFreighter = async () => {
    if (!activeQuotation || isBusy) return
    if (!issuerPublicKey) {
      setErrorMsg('Platform Stellar wallet configuration is not available.')
      return
    }
    setErrorMsg(null)
    setCheckoutStep('VALIDATING_ORDER')
    try {
      const initializedTx = await transactionsApi.initiate({
        quotationId: activeQuotation.id,
        buyerWallet: address || undefined,
      })

      const payoutOps = initializedTx.royaltyBreakdown?.payoutPlan?.operations
      const certId =
        activeQuotation.artwork.certificate?.certificateId ||
        `#COA-TH-${activeQuotation.artworkId.slice(-6).toUpperCase()}`
      const memoText = resolveQuotationMemoText(
        activeQuotation.id,
        activeQuotation.quotationCode
      )

      const txHash = await sendEscrowPayment({
        destination: issuerPublicKey,
        amount: initializedTx.totalAmount || activeQuotation.totalPayment,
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

      setCheckoutStep('VERIFYING_BACKEND')
      const verifiedTx = await transactionsApi.verifyPayment({
        quotationId: activeQuotation.id,
        txHash,
      })

      const refreshedQuotation = await quotationsApi
        .getByCode(activeQuotation.quotationCode)
        .catch(() => ({
          ...activeQuotation,
          status: 'COMPLETED' as const,
          transaction: verifiedTx,
        }))

      setActiveQuotation(refreshedQuotation)
      setCheckoutStep('CONFIRMED')
      setStep(4)
      await onPaymentVerified?.(verifiedTx, refreshedQuotation)
    } catch (err) {
      setCheckoutStep('IDLE')
      setErrorMsg(err instanceof Error ? err.message : 'Stellar Testnet payment failed')
    }
  }

  const handleReleaseManagedSettlement = async () => {
    if (!activeQuotation?.transaction?.id || releasingSettlement) return
    setReleasingSettlement(true)
    setErrorMsg(null)
    try {
      const updatedTx = await transactionsApi.releaseSettlement(
        activeQuotation.transaction.id
      )
      const latestQuote = await quotationsApi
        .getByCode(activeQuotation.quotationCode)
        .catch(() => ({ ...activeQuotation, transaction: updatedTx }))
      setActiveQuotation(latestQuote)
      if (updatedTx.recoveryWarning) {
        setErrorMsg(updatedTx.recoveryWarning)
      }
      await onQuotationUpdated?.(latestQuote)
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to release settlement on Horizon'
      )
    } finally {
      setReleasingSettlement(false)
    }
  }

  const isBuyerViewer = Boolean(
    user && activeQuotation && activeQuotation.buyerId === user.id
  )
  const isBackofficeViewer = Boolean(user && user.role === 'BACKOFFICE')

  const quotationBreakdown = activeQuotation
    ? extractBreakdownFromQuotation(activeQuotation)
    : null
  const activeTx = activeQuotation?.transaction || null
  const isPaymentVerified = Boolean(
    activeQuotation?.status === 'COMPLETED' ||
      activeTx?.paymentStatus === 'PAYMENT_VERIFIED'
  )

  const escrowNeedsFunding = Boolean(
    validIssuerKey &&
      escrowCheck?.checkedAddress === issuerPublicKey &&
      !escrowCheck.active &&
      escrowCheck.status === 404
  )
  const checkingTrustline = Boolean(
    trustlineCheckKey && checkedTrustKey !== trustlineCheckKey
  )
  const escrowCheckPending = Boolean(
    validIssuerKey && step === 3 && escrowCheck?.checkedAddress !== issuerPublicKey
  )
  const numericBalance = xlmBalance !== null ? Number(xlmBalance) : null
  const requiredTotal = quotationBreakdown?.totalPayment ?? 0
  const insufficientBalance =
    numericBalance !== null && numericBalance < requiredTotal + 1

  const certTxExplorer = buildStellarExpertTxUrl(
    activeTx?.certificateTxHash || activeTx?.stellarTxHash,
    stellarConfig.explorerTxBaseUrl
  )
  const settlementTxExplorer = buildStellarExpertTxUrl(
    activeTx?.settlementTxHash,
    stellarConfig.explorerTxBaseUrl
  )

  const shareLink = activeQuotation
    ? `${window.location.origin}/quotations/${activeQuotation.quotationCode}`
    : ''

  const modalTree = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: MUSEUM_EASE }}
          className="th-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-6 overflow-hidden overscroll-none"
          onClick={handleSafeClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.99 }}
            transition={FAST_MUSEUM_TRANSITION}
            onClick={(e) => e.stopPropagation()}
            className={`relative flex flex-col lg:flex-row ${
              step === 3 ? 'w-[96vw] max-w-[1200px]' : 'w-[95vw] max-w-5xl'
            } lg:w-full max-h-[92dvh] lg:max-h-[90dvh] lg:h-[min(860px,90dvh)] bg-[#0B0B0B] border border-[#242424] rounded-2xl overflow-hidden shadow-2xl my-auto`}
          >
            <div
              data-lenis-prevent
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col lg:contents"
            >
              {/* LEFT COLUMN (~35%): FIXED ARTWORK PANEL */}
              <aside
                data-lenis-prevent
                className="lg:w-[35%] lg:shrink-0 bg-[#0B0B0B] border-b lg:border-b-0 lg:border-r border-[#242424] p-5 sm:p-7 flex flex-col justify-between gap-4 sm:gap-6 lg:overflow-y-auto lg:overscroll-contain"
              >
              <div className="space-y-4 sm:space-y-6">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleBackStep}
                    aria-label="Back or close Quotation Flow"
                    className="inline-flex items-center gap-1.5 text-xs text-[#A3A3A3] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>
                      {(step === 3 && activeQuotation) ||
                      (step === 2 && activeQuotation?.status === 'DRAFT' && !isBuyerViewer)
                        ? 'Back'
                        : 'Close'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleSafeClose}
                    className="lg:hidden text-[#737373] hover:text-white cursor-pointer"
                    aria-label="Close modal"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* White Gallery Matting Frame */}
                <div className="th-art-mat bg-white p-4 sm:p-5 flex items-center justify-center aspect-[4/3] shadow-inner">
                  {displayedArtwork?.imageUrl ? (
                    <img
                      src={resolveMediaUrl(displayedArtwork.imageUrl)}
                      alt={displayedArtwork.title || 'Artwork'}
                      loading="eager"
                      decoding="async"
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <span className="text-[11px] uppercase tracking-widest text-neutral-400">
                      Select Artwork
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-xl sm:text-2xl font-light tracking-tight text-white leading-snug">
                    {displayedArtwork?.title || 'Select Artwork'}
                  </h2>
                  <p className="text-xs text-[#9E9E9E]">
                    {displayedArtwork?.artist?.name || 'Tove Heritage Artist'}
                  </p>
                </div>

                <dl className="grid grid-cols-2 gap-4 pt-4 border-t border-[#1C1C1C] text-xs">
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.16em] text-[#666666]">
                      Medium
                    </dt>
                    <dd className="text-[#E5E5E5] mt-1 leading-relaxed">
                      {displayedArtwork?.medium || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.16em] text-[#666666]">
                      Dimension
                    </dt>
                    <dd className="text-[#E5E5E5] mt-1 leading-relaxed">
                      {displayedArtwork?.dimension || '—'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="hidden lg:flex items-center justify-between gap-2 pt-4 border-t border-[#181818] text-[10px] uppercase tracking-[0.12em] text-[#666666]">
                <span className="whitespace-nowrap">Stellar Testnet · SEP-41</span>
                <span className="whitespace-nowrap font-mono">
                  {activeQuotation?.quotationCode || editingDraft?.quotationCode || 'NEW QUOTATION'}
                </span>
              </div>
            </aside>

            {/* RIGHT COLUMN (~65%): INTERACTIVE 4-STEP PANEL */}
            <section className="lg:flex-1 lg:min-h-0 bg-[#121212] flex flex-col lg:overflow-hidden">
              {/* Top Horizontal Progress Stepper + Close Button */}
              <div className="shrink-0 flex items-start justify-between gap-2 sm:gap-4 px-5 sm:px-8 pt-5 sm:pt-7 pb-5 border-b border-[#242424]">
                <nav aria-label="Quotation flow steps" className="flex-1 flex items-center min-w-0">
                  {STEP_LABELS.map((item, idx) => {
                    const isCompleted = step > item.step || (item.step === 4 && step === 4)
                    const isCurrent = step === item.step
                    const canJump =
                      activeQuotation !== null &&
                      item.step >= 2 &&
                      (item.step < 4 || isPaymentVerified)

                    return (
                      <div key={item.step} className="flex-1 flex items-center last:flex-none">
                        <button
                          type="button"
                          disabled={!canJump}
                          onClick={() => {
                            if (canJump) setStep(item.step)
                          }}
                          className={`flex flex-col items-center gap-1.5 group ${
                            canJump ? 'cursor-pointer' : 'cursor-default'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono border transition-colors ${
                              isCurrent
                                ? 'bg-white text-black border-white font-semibold'
                                : isCompleted
                                  ? 'bg-[#10B981]/20 text-[#10B981] border-[#10B981]'
                                  : 'bg-[#0B0B0B] text-[#666666] border-[#323232]'
                            }`}
                          >
                            {isCompleted && !isCurrent ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              item.step
                            )}
                          </span>
                          <span
                            className={`text-[9px] sm:text-[10px] uppercase tracking-[0.06em] sm:tracking-[0.14em] whitespace-nowrap ${
                              isCurrent
                                ? 'text-white font-medium'
                                : isCompleted
                                  ? 'text-[#A3A3A3]'
                                  : 'text-[#555555]'
                            }`}
                          >
                            {item.label}
                          </span>
                        </button>
                        {idx < STEP_LABELS.length - 1 && (
                          <div
                            className={`flex-1 h-px mx-1.5 sm:mx-3 -mt-4 sm:-mt-5 transition-colors ${
                              step > item.step ? 'bg-[#10B981]/70' : 'bg-[#222222]'
                            }`}
                          />
                        )}
                      </div>
                    )
                  })}
                </nav>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleSafeClose}
                  className="hidden lg:inline-flex text-[#737373] hover:text-white transition-colors p-1 cursor-pointer disabled:opacity-40"
                  aria-label="Close Quotation Flow"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div
                data-lenis-prevent
                className={`lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain ${
                  step === 3 ? 'px-5 sm:px-6' : 'px-5 sm:px-8'
                } pb-6 sm:pb-8`}
              >
                {errorMsg && step !== 1 && (
                <div className="mt-5 border border-red-800/70 bg-red-950/35 px-4 py-3 rounded-lg text-xs text-red-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span className="whitespace-pre-line">{errorMsg}</span>
                </div>
              )}

              {/* ==================== STEP 1: PURCHASE AGREEMENT ==================== */}
              {step === 1 && !activeQuotation && !canCreateQuotation && (
                <div className="mt-6 border border-[#78350F] bg-[#1A1005] rounded-xl p-6 text-xs text-[#F59E0B] leading-relaxed">
                  Only verified Collectors who own the artwork or Backoffice admins can create quotations.
                </div>
              )}

              {step === 1 && (activeQuotation || canCreateQuotation || editingDraft) && (
                <div className="mt-6 space-y-6">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                      {editingDraft
                        ? `EDIT DRAFT · ${editingDraft.quotationCode}`
                        : 'CREATE COLLECTOR QUOTATION'}
                    </p>
                    <h3 className="text-lg font-light text-white tracking-wide mt-1">
                      Purchase Agreement
                    </h3>
                    <p className="text-xs text-[#737373] mt-1">
                      Artist Royalty, Collector Royalty, and Platform Fee are calculated automatically by the Soroban Smart Contract.
                    </p>
                  </div>

                  {/* Artwork Selector (if multiple owned works available and not locked to initial) */}
                  {selectableArtworks.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="block text-[10px] uppercase tracking-[0.16em] text-[#888888]">
                        Artwork Listing
                      </label>
                      <select
                        value={selectedArtworkId}
                        onChange={(e) => {
                          setSelectedArtworkId(e.target.value)
                          setSelectedBuyer(null)
                          setBuyerSearchQuery('')
                          if (errorMsg) setErrorMsg(null)
                        }}
                        className="w-full bg-[#0B0B0B] border border-[#242424] rounded-lg px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-white"
                      >
                        {selectableArtworks.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.title} · {w.artist?.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Select Buyer Searchable Combobox */}
                  <div className="space-y-1.5" ref={buyerBoxRef}>
                    <label className="block text-[10px] uppercase tracking-[0.16em] text-[#888888]">
                      Select Buyer
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#666666] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={buyerSearchQuery}
                        onFocus={() => setBuyerDropdownOpen(true)}
                        onChange={(e) => {
                          setBuyerSearchQuery(e.target.value)
                          setSelectedBuyer(null)
                          setBuyerDropdownOpen(true)
                          if (errorMsg) setErrorMsg(null)
                        }}
                        placeholder="Search Buyer by name, username, or email"
                        className="w-full bg-[#0B0B0B] border border-[#242424] rounded-lg pl-10 pr-28 py-3 text-xs text-white focus:outline-none focus:border-white"
                      />
                      {selectedBuyer && (
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-700/60 text-[10px] text-[#10B981]">
                          <UserCheck className="w-3 h-3" />
                          <span>{selectedBuyer.memberCode}</span>
                        </span>
                      )}

                      {buyerDropdownOpen && (
                        <div className="absolute left-0 right-0 mt-1.5 bg-[#0E0E0E] border border-[#262626] rounded-xl shadow-2xl z-30 max-h-56 overflow-y-auto divide-y divide-[#1A1A1A]">
                          {(loadingBuyers || buyerState.key !== buyerRequestKey) &&
                          buyerResults.length === 0 ? (
                            <p className="px-4 py-3 text-[11px] text-[#737373]">
                              Searching registered Collectors...
                            </p>
                          ) : buyerResults.length === 0 ? (
                            <p className="px-4 py-3 text-[11px] text-[#737373]">
                              No matching Collector found (excluding current owner).
                            </p>
                          ) : (
                            buyerResults.map((b) => (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => {
                                  setSelectedBuyer(b)
                                  setBuyerSearchQuery(`${b.fullName} (${b.email})`)
                                  setBuyerDropdownOpen(false)
                                  if (errorMsg) setErrorMsg(null)
                                }}
                                className="w-full text-left px-4 py-2.5 hover:bg-[#171717] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs text-white truncate">
                                    {b.fullName}{' '}
                                    <span className="text-[#737373] font-mono text-[10px]">
                                      @{b.username}
                                    </span>
                                  </p>
                                  <p className="text-[11px] text-[#888888] truncate">{b.email}</p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="text-[10px] font-mono text-[#737373]">
                                    {b.memberCode}
                                  </span>
                                  {b.kycStatus === 'VERIFIED' && (
                                    <span className="px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-800/50 text-[9px] font-mono text-[#10B981]">
                                      KYC
                                    </span>
                                  )}
                                </div>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Agreed Price + Expiry Date */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="block text-[10px] uppercase tracking-[0.16em] text-[#888888]">
                        Agreed Price
                      </label>
                      <div className="flex items-stretch bg-[#0B0B0B] border border-[#242424] rounded-lg overflow-hidden focus-within:border-white">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={agreedPrice}
                          onChange={(e) => {
                            setAgreedPrice(e.target.value)
                            if (errorMsg) setErrorMsg(null)
                          }}
                          placeholder="0.00"
                          className="flex-1 min-w-0 bg-transparent px-4 py-3 text-sm font-mono text-white focus:outline-none"
                        />
                        <div className="flex items-center border-l border-[#242424] bg-[#161616] shrink-0">
                          {(['USDC', 'XLM'] as const).map((unit) => (
                            <button
                              key={unit}
                              type="button"
                              onClick={() => {
                                setCurrency(unit)
                                if (errorMsg) setErrorMsg(null)
                              }}
                              className={`px-3.5 py-3 text-[11px] font-mono transition-colors cursor-pointer ${
                                currency === unit
                                  ? 'bg-white text-black font-semibold'
                                  : 'text-[#737373] hover:text-white'
                              }`}
                            >
                              {unit}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] uppercase tracking-[0.16em] text-[#888888]">
                        Expires On
                      </label>
                      <input
                        type="date"
                        required
                        value={expirationDate}
                        onChange={(e) => {
                          setExpirationDate(e.target.value)
                          if (errorMsg) setErrorMsg(null)
                        }}
                        className="w-full bg-[#0B0B0B] border border-[#242424] rounded-lg px-3 py-3 text-xs font-mono text-white focus:outline-none focus:border-white"
                      />
                    </div>
                  </div>

                  {/* Shipping Costs + XLM / USDC Option */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-[10px] uppercase tracking-[0.16em] text-[#888888]">
                        Shipping Costs
                      </label>
                      <span className="text-[10px] text-[#666666]">
                        Excluded from Royalty &amp; Platform Fee %
                      </span>
                    </div>
                    <div className="flex items-stretch bg-[#0B0B0B] border border-[#242424] rounded-lg overflow-hidden focus-within:border-white">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={shippingFee}
                        onChange={(e) => {
                          setShippingFee(e.target.value)
                          if (errorMsg) setErrorMsg(null)
                        }}
                        placeholder="0.00"
                        className="flex-1 bg-transparent px-4 py-3 text-sm font-mono text-white focus:outline-none"
                      />
                      <div className="flex items-center border-l border-[#242424] bg-[#161616]">
                        {(['USDC', 'XLM'] as const).map((unit) => (
                          <button
                            key={unit}
                            type="button"
                            onClick={() => {
                              setCurrency(unit)
                              if (errorMsg) setErrorMsg(null)
                            }}
                            className={`px-3.5 py-3 text-[11px] font-mono transition-colors cursor-pointer ${
                              currency === unit
                                ? 'bg-white text-black font-semibold'
                                : 'text-[#737373] hover:text-white'
                            }`}
                          >
                            {unit}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Explicit Action Choice: Save as Draft vs Send Quotation */}
                  <div className="pt-4 space-y-3 border-t border-[#1A1A1A]">
                    <p className="text-[11px] text-[#737373] leading-relaxed">
                      Save as a private draft to edit before sending, or send immediately to notify the designated Collector.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={submitting || !resolvedArtworkId}
                        onClick={() => void handleSubmitQuotation('DRAFT')}
                        className="w-full rounded-full border border-[#383838] bg-[#0B0B0B] text-white py-3.5 px-5 text-xs sm:text-sm font-medium tracking-wide hover:border-white hover:bg-[#141414] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {submitIntent === 'DRAFT' ? 'Saving Draft...' : 'Save as Draft'}
                      </button>
                      <button
                        type="button"
                        disabled={submitting || !resolvedArtworkId}
                        onClick={() => void handleSubmitQuotation('SENT')}
                        className="w-full rounded-full bg-white text-black py-3.5 px-5 text-xs sm:text-sm font-medium tracking-wide hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {submitIntent === 'SEND' ? 'Sending Quotation...' : 'Send Quotation'}
                      </button>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleSafeClose}
                        className="text-[11px] text-[#737373] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                      >
                        Cancel
                      </button>
                    </div>

                    {errorMsg && (
                      <div>
                        <div
                          role="alert"
                          aria-live="polite"
                          className={`inline-flex w-fit max-w-full items-center gap-2 mt-3 px-3 py-2 rounded-[4px] border transition-opacity duration-200 ${
                            theme === 'light'
                              ? 'border-red-500/30 bg-red-50 text-red-700'
                              : 'border-red-500/25 bg-red-500/[0.06] text-red-400/90'
                          }`}
                        >
                          <AlertCircle className="w-3.5 h-3.5 shrink-0 opacity-85" />
                          <span className="text-[11.5px] leading-snug font-normal tracking-[0.01em] whitespace-pre-line">
                            {errorMsg}
                          </span>
                          <button
                            type="button"
                            onClick={() => setErrorMsg(null)}
                            aria-label="Dismiss alert"
                            className="ml-1.5 text-current opacity-50 hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== STEP 2: QUOTATION SUMMARY & SHARE ==================== */}
              {step === 2 && activeQuotation && quotationBreakdown && (
                <div className="mt-6 space-y-6">
                  <div>
                    <h3 className="text-lg font-light text-white tracking-wide">
                      Quotation Summary &amp; Share
                    </h3>
                    <p className="text-xs text-[#737373] mt-1">
                      Private Smart Contract quotation ready to share with the designated Collector.
                    </p>
                  </div>

                  <div className="bg-[#0D0D0D] border border-[#262626] rounded-2xl p-5 sm:p-6 space-y-5">
                    {/* Quotation Card Header */}
                    <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1E1E1E]">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="bg-white p-1 w-14 h-12 shrink-0 flex items-center justify-center rounded">
                          <img
                            src={resolveMediaUrl(activeQuotation.artwork.imageUrl)}
                            alt={activeQuotation.artwork.title}
                            loading="eager"
                            decoding="async"
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs text-white">
                              {activeQuotation.quotationCode}
                            </span>
                            <button
                              type="button"
                              onClick={handleCopyQuotationCode}
                              className="text-[10px] font-mono text-[#737373] hover:text-white cursor-pointer"
                            >
                              {copiedCode ? '(Copied)' : '(Copy)'}
                            </button>
                          </div>
                          <h4 className="text-sm font-medium text-white truncate mt-0.5">
                            {activeQuotation.artwork.title}
                          </h4>
                          <p className="text-[11px] text-[#888888] truncate">
                            {activeQuotation.artwork.artist?.name || 'Original Artist'}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`px-3 py-1 rounded-full text-[10px] font-mono uppercase border ${
                          activeQuotation.status === 'COMPLETED'
                            ? 'border-[#10B981]/60 bg-[#10B981]/15 text-[#10B981]'
                            : activeQuotation.status === 'SENT' || activeQuotation.status === 'ACCEPTED'
                              ? 'border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#F59E0B]'
                              : 'border-[#333333] text-[#CCCCCC]'
                        }`}
                      >
                        {activeQuotation.status}
                      </span>
                    </div>

                    {/* Key Participants & Split Info */}
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <dt className="text-[10px] uppercase tracking-[0.14em] text-[#666666]">
                          Designated Buyer
                        </dt>
                        <dd className="text-white mt-0.5">
                          {activeQuotation.buyer.fullName}{' '}
                          <span className="text-[#737373]">({activeQuotation.buyer.email})</span>
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] uppercase tracking-[0.14em] text-[#666666]">
                          Quotation Expiry &amp; Currency
                        </dt>
                        <dd className="text-white mt-0.5 font-mono text-[11px]">
                          {quotationBreakdown.currency} · Exp {formatShortDate(activeQuotation.expirationDate)}
                        </dd>
                      </div>
                    </dl>

                    {/* Mandatory 6-Component Breakdown Table */}
                    <QuotationBreakdownTable breakdown={quotationBreakdown} />
                  </div>

                  {/* Primary & Secondary Actions */}
                  <div className="space-y-3">
                    {activeQuotation.status === 'DRAFT' ? (
                      <>
                        <div className="border border-[#2A2A2A] bg-[#0B0B0B] rounded-xl px-4 py-3 text-xs text-[#A3A3A3]">
                          This quotation is currently saved as a <strong className="text-white font-medium">DRAFT</strong> and has not been sent to the buyer yet.
                        </div>
                        {!isBuyerViewer && (
                          <div className="flex flex-col sm:flex-row gap-3">
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={handleSwitchDraftToEditMode}
                              className="flex-1 rounded-full border border-[#383838] bg-[#0B0B0B] text-white py-3 px-5 text-xs font-medium hover:border-white hover:bg-[#141414] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              Edit Draft
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void handleSendDraftFromStep2()}
                              className="flex-1 rounded-full bg-white text-black py-3 px-5 text-xs font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {submitIntent === 'SEND' ? 'Sending to Buyer...' : 'Send Quotation'}
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        {isBuyerViewer && activeQuotation.status === 'SENT' && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleBuyerAcceptOffer()}
                            className="w-full rounded-full bg-white text-black py-3.5 px-6 text-xs sm:text-sm font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            {submitting
                              ? 'Accepting Quotation...'
                              : 'Accept Quotation & Proceed to Payment'}
                          </button>
                        )}

                        <div className="flex flex-col sm:flex-row gap-3">
                          <button
                            type="button"
                            onClick={handleCopyQuotationLink}
                            className="flex-1 rounded-full bg-white text-black py-3 px-5 text-xs font-medium hover:bg-[#E5E5E5] transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {copiedLink ? (
                              <>
                                <Check className="w-4 h-4 text-[#10B981]" />
                                <span>Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-4 h-4" />
                                <span>Copy Quotation Link</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setStep(3)}
                            className="flex-1 rounded-full border border-[#323232] bg-[#0B0B0B] text-white py-3 px-5 text-xs hover:border-white transition-colors cursor-pointer"
                          >
                            Proceed to Payment Status →
                          </button>
                        </div>
                        <p className="text-[10px] font-mono text-[#666666] text-center break-all">
                          {shareLink}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== STEP 3: PAYMENT STATUS ==================== */}
              {step === 3 && activeQuotation && quotationBreakdown && (() => {
                const sellerName =
                  activeQuotation.seller?.fullName ||
                  activeQuotation.sellerArtist?.name ||
                  activeQuotation.artwork.artist?.name ||
                  'Tove Heritage Seller'
                const sellerAddress =
                  activeQuotation.seller?.stellarPublicKey ||
                  (activeQuotation.sellerId &&
                  user?.id === activeQuotation.sellerId &&
                  connected &&
                  address
                    ? address
                    : null) ||
                  activeQuotation.sellerArtist?.stellarPublicKey ||
                  activeQuotation.sellerWalletAddress ||
                  activeTx?.sellerWallet ||
                  null

                const buyerName =
                  activeQuotation.buyer.fullName ||
                  activeQuotation.buyer.email ||
                  'Collector Buyer'
                const buyerAddress =
                  activeQuotation.buyer.stellarPublicKey ||
                  activeTx?.buyerWallet ||
                  (isBuyerViewer && connected && address ? address : null) ||
                  null

                const shipmentNote =
                  quotationBreakdown.shippingFee > 0
                    ? quotationBreakdown.shippingFeeRecipient === 'PLATFORM'
                      ? 'Handled by Tove Heritage'
                      : 'Allocated to Seller'
                    : 'No Shipment Fee'

                const step3Rows: Array<{
                  label: string
                  note?: string
                  amount: string
                  ticker: string
                  primary?: boolean
                  mutedValue?: boolean
                }> = [
                  {
                    label: '1. Artwork Price',
                    amount: formatUsdc(quotationBreakdown.agreedPrice),
                    ticker: quotationBreakdown.currency,
                    primary: true,
                  },
                  {
                    label: '2. Shipment Fee',
                    note: `(${shipmentNote})`,
                    amount: formatUsdc(quotationBreakdown.shippingFee),
                    ticker: quotationBreakdown.currency,
                  },
                  {
                    label: '3. Artist Royalty',
                    note: `(Auto · ${quotationBreakdown.artistRoyaltyPercent.toFixed(2)}%)`,
                    amount: formatUsdc(quotationBreakdown.artistRoyaltyAmount),
                    ticker: quotationBreakdown.currency,
                  },
                  {
                    label: '4. Collector Royalty',
                    note: `(Auto · ${quotationBreakdown.collectorRoyaltyPercent.toFixed(2)}%${
                      quotationBreakdown.isPrimarySale ? ' · Primary' : ''
                    })`,
                    amount: formatUsdc(quotationBreakdown.collectorRoyaltyAmount),
                    ticker: quotationBreakdown.currency,
                  },
                  {
                    label: '5. Platform Fee',
                    note: `(Auto · ${quotationBreakdown.platformFeePercent.toFixed(2)}%)`,
                    amount: formatUsdc(quotationBreakdown.platformFeeAmount),
                    ticker: quotationBreakdown.currency,
                  },
                  {
                    label: '6. Gas Fee',
                    note: '(Live Stellar Network)',
                    amount: `~${quotationBreakdown.gasFeeEstimate.toFixed(5)}`,
                    ticker: 'XLM',
                    mutedValue: true,
                  },
                ]

                return (
                <div className="mt-6 space-y-5">
                  <div>
                    <h3 className="text-lg font-light text-white tracking-wide">
                      Payment Status
                    </h3>
                    <p className="text-xs text-[#737373] mt-1">
                      Review Smart Contract total breakdown alongside live Stellar Testnet checkout.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-4 lg:gap-3 xl:gap-4 items-start">
                    {/* Left Card: Quotation Meta + Parties + Soroban Breakdown */}
                    <div className="bg-[#0B0B0B] border border-[#242424] rounded-2xl p-4 lg:p-3.5 xl:p-4 space-y-3.5 min-w-0">
                      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#242424]">
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] text-[#A3A3A3]">
                            {activeQuotation.quotationCode}
                          </span>
                          <p className="text-sm font-medium text-white truncate">
                            {activeQuotation.artwork.title}
                          </p>
                        </div>
                        <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full border border-[#242424] text-[#CCCCCC] whitespace-nowrap shrink-0">
                          {activeQuotation.settlementMode}
                        </span>
                      </div>

                      {/* Parties (Seller & Buyer) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-[6px] bg-[#111111] border border-[#242424]">
                        <div className="min-w-0">
                          <span className="block text-[9px] uppercase tracking-[0.12em] text-[#737373]">
                            SELLER
                          </span>
                          <p className="text-[12px] font-medium text-white truncate mt-1">
                            {sellerName}
                          </p>
                          <div className="flex items-center justify-between gap-1.5 mt-0.5">
                            <span
                              title={sellerAddress || 'Not connected'}
                              className="font-mono text-[10.5px] text-[#A3A3A3] truncate"
                            >
                              {sellerAddress ? shortenStellarKey(sellerAddress) : 'Not connected'}
                            </span>
                            {sellerAddress && (
                              <button
                                type="button"
                                title="Copy full address"
                                aria-label="Copy seller Stellar address"
                                onClick={() => handleCopyPartyAddress('seller', sellerAddress)}
                                className="text-[#737373] hover:text-white transition-colors shrink-0 cursor-pointer"
                              >
                                {copiedParty === 'seller' ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <span className="block text-[9px] uppercase tracking-[0.12em] text-[#737373]">
                            BUYER
                          </span>
                          <p className="text-[12px] font-medium text-white truncate mt-1">
                            {buyerName}
                          </p>
                          <div className="flex items-center justify-between gap-1.5 mt-0.5">
                            <span
                              title={buyerAddress || 'Not connected'}
                              className="font-mono text-[10.5px] text-[#A3A3A3] truncate"
                            >
                              {buyerAddress ? shortenStellarKey(buyerAddress) : 'Not connected'}
                            </span>
                            {buyerAddress && (
                              <button
                                type="button"
                                title="Copy full address"
                                aria-label="Copy buyer Stellar address"
                                onClick={() => handleCopyPartyAddress('buyer', buyerAddress)}
                                className="text-[#737373] hover:text-white transition-colors shrink-0 cursor-pointer"
                              >
                                {copiedParty === 'buyer' ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Soroban Smart Contract Breakdown */}
                      <div className="border border-[#242424] bg-[#111111] rounded-[6px] p-3.5 sm:p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#242424]">
                          <span className="inline-flex items-center gap-1.5 text-[9.5px] uppercase tracking-[0.14em] text-[#A3A3A3]">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                            <span>Soroban Smart Contract Breakdown</span>
                          </span>
                          <span className="text-[9.5px] font-mono text-[#737373] uppercase whitespace-nowrap">
                            {quotationBreakdown.isPrimarySale
                              ? 'Primary Sale'
                              : 'Secondary Resale'}
                          </span>
                        </div>

                        <dl className="mt-2">
                          {step3Rows.map((row) => (
                            <div
                              key={row.label}
                              className="flex items-baseline justify-between gap-4 py-1.5"
                            >
                              <dt
                                className={`min-w-0 flex-1 text-left text-[11.5px] leading-snug ${
                                  row.primary ? 'text-[#E5E5E5]' : 'text-[#A3A3A3]'
                                }`}
                              >
                                <span>{row.label}</span>
                                {row.note && (
                                  <span className="text-[10.5px] font-mono text-[#737373] ml-1.5">
                                    {row.note}
                                  </span>
                                )}
                              </dt>
                              <dd
                                className={`shrink-0 text-right font-mono text-[12px] font-medium tabular-nums whitespace-nowrap ${
                                  row.mutedValue ? 'text-[#CCCCCC]' : 'text-white'
                                }`}
                              >
                                {row.amount}
                                <span className="text-[10.5px] text-[#888888] ml-1 font-normal">
                                  {row.ticker}
                                </span>
                              </dd>
                            </div>
                          ))}
                        </dl>

                        <div className="border-t border-[#242424] mt-3 pt-3.5">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#E5E5E5] whitespace-nowrap">
                              TOTAL PAYMENT
                            </span>
                            <span className="text-right font-mono text-[18px] font-semibold text-emerald-400 tabular-nums whitespace-nowrap leading-none">
                              {formatUsdc(quotationBreakdown.totalPayment)}
                              <span className="text-[12px] font-medium ml-1">
                                {quotationBreakdown.currency}
                              </span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-1.5">
                            <span className="text-[10.5px] text-[#737373]">
                              On-chain atomic split
                            </span>
                            <span className="text-right font-mono text-[10.5px] text-[#888888] tabular-nums whitespace-nowrap">
                              + ~{quotationBreakdown.gasFeeEstimate.toFixed(5)} XLM Gas Fee
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Right Card: Current Payment Panel */}
                    <div className="bg-[#0B0B0B] border border-[#242424] rounded-2xl p-4 lg:p-3.5 xl:p-4 space-y-3 min-w-0">
                      <div className="flex items-center justify-between gap-1.5 xl:gap-2 mb-0.5">
                        <span className="text-[9px] sm:text-[9.5px] lg:text-[8.5px] xl:text-[10px] font-medium uppercase tracking-[0.04em] sm:tracking-[0.08em] lg:tracking-[0.02em] xl:tracking-[0.09em] text-[#888888] whitespace-nowrap shrink-0">
                          CURRENT PAYMENT
                        </span>
                        {isPaymentVerified ? (
                          <span className="inline-flex items-center gap-1 sm:gap-1.5 lg:gap-1 xl:gap-1.5 px-2 sm:px-2.5 lg:px-1.5 xl:px-2.5 py-0.5 xl:py-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 text-emerald-400 text-[8.5px] sm:text-[9px] lg:text-[7.5px] xl:text-[9px] font-semibold uppercase tracking-[0.03em] sm:tracking-[0.06em] lg:tracking-[0.01em] xl:tracking-[0.06em] whitespace-nowrap shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>PAYMENT VERIFIED</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 sm:gap-1.5 lg:gap-1 xl:gap-1.5 px-2 sm:px-2.5 lg:px-1.5 xl:px-2.5 py-0.5 xl:py-1 rounded-full border border-amber-500/35 bg-amber-500/10 text-amber-400 text-[8.5px] sm:text-[9px] lg:text-[7.5px] xl:text-[9px] font-semibold uppercase tracking-[0.03em] sm:tracking-[0.06em] lg:tracking-[0.01em] xl:tracking-[0.06em] whitespace-nowrap shrink-0">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
                            <span>WAITING FOR PAYMENT</span>
                          </span>
                        )}
                      </div>

                      {isPaymentVerified ? (
                        <div className="space-y-4 text-xs">
                          <div className="border border-[#10B981]/50 bg-[#10B981]/10 rounded-xl p-4 space-y-1.5">
                            <p className="text-[#10B981] font-medium">
                              Stellar Transaction Confirmed On-Chain
                            </p>
                            <p className="text-[#CCCCCC] leading-relaxed">
                              Ownership &amp; SEP-41 Digital Certificate are verified. Proceed to Settlement view.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setStep(4)}
                            className="w-full rounded-full bg-white text-black py-3 text-xs font-medium hover:bg-[#E5E5E5] cursor-pointer"
                          >
                            View Settlement &amp; Digital Certificate →
                          </button>
                        </div>
                      ) : isBuyerViewer ? (
                        <div className="space-y-3.5 text-xs">
                          <StellarNetworkAlert />

                          {activeQuotation.status === 'SENT' && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void handleBuyerAcceptOffer()}
                              className="w-full rounded-full bg-white text-black py-3 px-4 text-xs font-medium hover:bg-[#E5E5E5] cursor-pointer disabled:opacity-50"
                            >
                              {submitting
                                ? 'Accepting...'
                                : 'Accept Quotation to Enable Payment'}
                            </button>
                          )}

                          {activeQuotation.status === 'ACCEPTED' && (
                            <>
                              {!connected ? (
                                <div className="border border-[#242424] bg-[#0B0B0B] rounded-xl p-4 space-y-3">
                                  <p className="text-[#CCCCCC] leading-relaxed">
                                    Connect Freighter on Stellar Testnet to authorize Digital Certificate &amp; pay{' '}
                                    <span className="text-white font-mono">
                                      {formatUsdc(quotationBreakdown.totalPayment)}{' '}
                                      {quotationBreakdown.currency}
                                    </span>
                                    .
                                  </p>
                                  <button
                                    type="button"
                                    disabled={connecting}
                                    onClick={() => void connectWallet().catch(() => {})}
                                    className="w-full rounded-full bg-white text-black py-2.5 text-xs font-medium inline-flex items-center justify-center gap-2 hover:bg-[#E5E5E5] cursor-pointer"
                                  >
                                    <Wallet className="w-3.5 h-3.5" />
                                    <span>{connecting ? 'Connecting...' : 'Connect Freighter'}</span>
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <div className="border border-[#242424] bg-[#0B0B0B] rounded-xl p-3.5 space-y-2 text-[11px]">
                                    <div className="flex justify-between">
                                      <span className="text-[#737373]">Buyer Wallet</span>
                                      <span className="font-mono text-white">
                                        {shortenStellarKey(address)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-[#737373]">Balance</span>
                                      <span
                                        className={`font-mono ${
                                          insufficientBalance || accountNeedsFunding
                                            ? 'text-[#F59E0B]'
                                            : 'text-[#10B981]'
                                        }`}
                                      >
                                        {accountNeedsFunding
                                          ? 'Unfunded (Testnet)'
                                          : xlmBalance
                                            ? `${xlmBalance} XLM`
                                            : 'Syncing...'}
                                      </span>
                                    </div>
                                    <div className="flex justify-between">
                                      <span className="text-[#737373]">Priority Fee p90</span>
                                      <span className="font-mono text-[#CCCCCC]">
                                        {prefetchedFeeStroops} stroops
                                      </span>
                                    </div>
                                  </div>

                                  {escrowNeedsFunding && (
                                    <div className="border border-red-800/70 bg-red-950/35 rounded-xl p-3 space-y-2 text-[11px] text-red-200">
                                      <p>
                                        Platform escrow wallet needs Testnet Friendbot funding.
                                      </p>
                                      <button
                                        type="button"
                                        disabled={fundingEscrow}
                                        onClick={() => void handleFundEscrow()}
                                        className="rounded-full bg-white text-black px-3.5 py-1.5 text-[11px] font-medium cursor-pointer"
                                      >
                                        {fundingEscrow ? 'Funding...' : 'Activate via Friendbot'}
                                      </button>
                                    </div>
                                  )}

                                  {/* Authorize Trustline */}
                                  <div className="border border-[#242424] bg-[#0B0B0B] rounded-xl p-3.5 flex items-center justify-between gap-2">
                                    <div>
                                      <p className="text-[10px] uppercase tracking-wider text-[#737373]">
                                        SEP-41 Certificate Asset
                                      </p>
                                      <p className="text-xs font-mono text-white">{assetCode}</p>
                                    </div>
                                    {trustlineReady ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#10B981]/15 border border-[#10B981]/60 text-[10px] font-mono text-[#10B981]">
                                        <ShieldCheck className="w-3 h-3" />
                                        <span>Ready</span>
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={
                                          isBusy ||
                                          isWrongNetwork ||
                                          checkingTrustline ||
                                          escrowCheckPending ||
                                          escrowNeedsFunding ||
                                          accountNeedsFunding
                                        }
                                        onClick={() => void handleAuthorizeTrustline()}
                                        className="rounded-full border border-white px-3.5 py-1.5 text-[11px] text-white hover:bg-white hover:text-black transition-colors cursor-pointer disabled:opacity-40"
                                      >
                                        {trustlineStage !== 'IDLE'
                                          ? 'Authorizing...'
                                          : checkingTrustline
                                            ? 'Checking...'
                                            : 'Authorize Trustline'}
                                      </button>
                                    )}
                                  </div>

                                  {checkoutStep !== 'IDLE' && (
                                    <p className="text-[11px] font-mono text-[#10B981] text-center">
                                      {getInlinePaymentCopy(checkoutStep)}
                                    </p>
                                  )}

                                  <button
                                    type="button"
                                    disabled={
                                      isBusy ||
                                      isWrongNetwork ||
                                      insufficientBalance ||
                                      accountNeedsFunding ||
                                      escrowCheckPending ||
                                      escrowNeedsFunding
                                    }
                                    onClick={() => void handlePayWithFreighter()}
                                    className="w-full rounded-full bg-white text-black py-3.5 px-5 text-xs sm:text-sm font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-40"
                                  >
                                    {checkoutStep !== 'IDLE'
                                      ? getInlinePaymentCopy(checkoutStep)
                                      : `Pay Total ${formatUsdc(quotationBreakdown.totalPayment)} ${quotationBreakdown.currency} with Freighter`}
                                  </button>
                                </>
                              )}
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-3 text-xs">
                          <div className="border border-[#242424] bg-[#111111] rounded-xl p-4 space-y-2">
                            <p className="text-[#CCCCCC] leading-relaxed">
                              Awaiting Stellar Testnet payment from{' '}
                              <span className="text-white font-medium">
                                {buyerName}
                              </span>{' '}
                              ({activeQuotation.buyer.email}).
                            </p>
                            <p className="text-[11px] text-[#737373]">
                              Once confirmed (~5s), ownership &amp; Digital Certificate transfer automatically.
                            </p>
                          </div>

                          <div className="flex flex-col gap-2.5">
                            <button
                              type="button"
                              onClick={handleCopyQuotationLink}
                              className="w-full rounded-full bg-white text-black py-3 px-4 text-xs font-medium inline-flex items-center justify-center gap-2 hover:bg-[#E5E5E5] cursor-pointer"
                            >
                              {copiedLink ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-[#10B981]" />
                                  <span>Copied Link</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy Quotation Link</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={refreshingStatus}
                              onClick={() => void handleRefreshPaymentStatus()}
                              className="w-full rounded-full border border-[#333333] py-2.5 px-4 text-xs text-[#CCCCCC] hover:text-white hover:border-white inline-flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${refreshingStatus ? 'animate-spin' : ''}`}
                              />
                              <span>
                                {refreshingStatus ? 'Checking Horizon...' : 'Refresh Payment Status'}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                )
              })()}

              {/* ==================== STEP 4: SETTLEMENT & DIGITAL CERTIFICATE ==================== */}
              {step === 4 && activeQuotation && quotationBreakdown && (
                <div className="mt-6 space-y-6">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.22em] text-[#737373]">
                      SETTLEMENT
                    </p>
                    <h3 className="text-xl font-light text-white mt-1">
                      {activeQuotation.settlementMode === 'MANAGED'
                        ? 'Managed Settlement'
                        : 'Immediate Settlement'}
                    </h3>
                    <p className="text-xs text-[#888888] mt-1">
                      {activeQuotation.settlementMode === 'MANAGED'
                        ? 'Digital Certificate transferred instantaneously; escrow proceeds follow Managed Settlement distribution.'
                        : 'Atomic Soroban split payout and SEP-41 Digital Certificate committed on Stellar Testnet.'}
                    </p>
                  </div>

                  {/* Payout Breakdown Box */}
                  <div className="bg-[#0D0D0D] border border-[#262626] rounded-2xl p-5 space-y-3 text-xs">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#888888] pb-2 border-b border-[#1E1E1E]">
                      Contract Payout Distribution Breakdown
                    </p>

                    <dl className="space-y-2.5 font-mono">
                      <div className="flex items-center justify-between">
                        <dt className="font-sans text-[#CCCCCC]">
                          Seller / Artist Share ({quotationBreakdown.sellerSplitPct.toFixed(0)}%)
                        </dt>
                        <dd className="text-white">
                          {formatUsdc(quotationBreakdown.netSellerProceeds)}{' '}
                          {quotationBreakdown.currency}
                        </dd>
                      </div>

                      {quotationBreakdown.shippingFee > 0 && (
                        <div className="flex items-center justify-between">
                          <dt className="font-sans text-[#CCCCCC]">
                            Shipment Fee (
                            {quotationBreakdown.shippingFeeRecipient === 'PLATFORM'
                              ? 'Handled by Tove Heritage'
                              : 'Allocated to Seller'}
                            )
                          </dt>
                          <dd className="text-[#E5E5E5]">
                            {formatUsdc(quotationBreakdown.shippingFee)}{' '}
                            {quotationBreakdown.currency}
                          </dd>
                        </div>
                      )}

                      {quotationBreakdown.isGalleryCollab && (
                        <div className="flex items-center justify-between">
                          <dt className="font-sans text-[#CCCCCC]">
                            Gallery Share · {activeQuotation.galleryName || 'Partner'} (
                            {quotationBreakdown.gallerySplitPct.toFixed(0)}%)
                          </dt>
                          <dd className="text-[#10B981]">
                            {formatUsdc(quotationBreakdown.netGalleryProceeds)}{' '}
                            {quotationBreakdown.currency}
                          </dd>
                        </div>
                      )}

                      <div className="flex items-center justify-between">
                        <dt className="font-sans text-[#A3A3A3]">
                          Artist Royalty ({quotationBreakdown.artistRoyaltyPercent.toFixed(2)}%)
                        </dt>
                        <dd className="text-[#E5E5E5]">
                          {formatUsdc(quotationBreakdown.artistRoyaltyAmount)}{' '}
                          {quotationBreakdown.currency}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between">
                        <dt className="font-sans text-[#A3A3A3]">
                          Collector Royalty ({quotationBreakdown.collectorRoyaltyPercent.toFixed(2)}%)
                        </dt>
                        <dd className="text-[#E5E5E5]">
                          {formatUsdc(quotationBreakdown.collectorRoyaltyAmount)}{' '}
                          {quotationBreakdown.currency}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between">
                        <dt className="font-sans text-[#A3A3A3]">
                          Platform Fee ({quotationBreakdown.platformFeePercent.toFixed(2)}%)
                        </dt>
                        <dd className="text-[#E5E5E5]">
                          {formatUsdc(quotationBreakdown.platformFeeAmount)}{' '}
                          {quotationBreakdown.currency}
                        </dd>
                      </div>

                      <div className="pt-2.5 border-t border-[#1E1E1E] flex items-center justify-between text-sm">
                        <dt className="font-sans font-medium text-white uppercase tracking-wider text-[11px]">
                          Total Buyer Payment
                        </dt>
                        <dd className="text-white font-medium">
                          {formatUsdc(quotationBreakdown.totalPayment)}{' '}
                          {quotationBreakdown.currency}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Two Bottom Status Blocks */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* DIGITAL CERTIFICATE STATUS */}
                    <div className="bg-[#0D0D0D] border border-[#262626] rounded-2xl p-4 space-y-3">
                      <p className="text-[10px] uppercase tracking-[0.16em] text-[#737373]">
                        DIGITAL CERTIFICATE STATUS
                      </p>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#10B981]/15 border border-[#10B981]/60 text-[10px] font-mono text-[#10B981] uppercase">
                        <Award className="w-3.5 h-3.5" />
                        <span>TRANSFERRED &amp; VERIFIED</span>
                      </span>
                      <p className="text-[11px] font-mono text-[#A3A3A3]">
                        {activeQuotation.artwork.certificate?.certificateId || 'SEP-41 COA'} ·{' '}
                        {activeQuotation.artwork.certificate?.tokenStandard || 'SEP-41'}
                      </p>
                      {certTxExplorer && (
                        <a
                          href={certTxExplorer}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-[11px] text-[#10B981] underline underline-offset-4 hover:text-white"
                        >
                          <span>Verify on Stellar Explorer</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {/* CURRENT DISTRIBUTION STATUS */}
                    <div className="bg-[#0D0D0D] border border-[#262626] rounded-2xl p-4 space-y-3">
                      <p className="text-[10px] uppercase tracking-[0.16em] text-[#737373]">
                        CURRENT DISTRIBUTION STATUS
                      </p>
                      {activeTx?.settlementStatus === 'SETTLED' ||
                      activeTx?.settlementStatus === 'SUCCEEDED' ? (
                        <>
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#10B981]/15 border border-[#10B981]/60 text-[10px] font-mono text-[#10B981] uppercase">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Settled On-Chain</span>
                          </span>
                          <p className="text-[11px] text-[#A3A3A3]">
                            Proceeds &amp; royalties distributed across all Stellar destinations.
                          </p>
                          {settlementTxExplorer && (
                            <a
                              href={settlementTxExplorer}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 text-[11px] text-[#10B981] underline underline-offset-4 hover:text-white"
                            >
                              <span>View Settlement Tx</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </>
                      ) : activeTx?.settlementStatus === 'FAILED_RETRYABLE' ? (
                        <>
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/60 text-[10px] font-mono text-[#F59E0B] uppercase">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Retryable Recovery</span>
                          </span>
                          <p className="text-[11px] font-mono text-amber-200/90">
                            {activeTx.blockchainErrorLog || 'Queued for Backoffice retry.'}
                          </p>
                        </>
                      ) : (
                        <>
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/60 text-[10px] font-mono text-[#F59E0B] uppercase">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] animate-pulse" />
                            <span>Pending</span>
                          </span>
                          <p className="text-[11px] text-[#A3A3A3]">
                            Held safely in Tove Heritage Escrow for Backoffice managed release.
                          </p>
                        </>
                      )}

                      {isBackofficeViewer &&
                        activeTx &&
                        activeTx.settlementStatus !== 'SETTLED' &&
                        activeTx.settlementStatus !== 'SUCCEEDED' && (
                          <button
                            type="button"
                            disabled={releasingSettlement}
                            onClick={() => void handleReleaseManagedSettlement()}
                            className="w-full rounded-full bg-white text-black py-2 px-4 text-[11px] font-medium hover:bg-[#E5E5E5] cursor-pointer disabled:opacity-50"
                          >
                            {releasingSettlement
                              ? 'Releasing Settlement...'
                              : 'Release Managed Settlement'}
                          </button>
                        )}
                    </div>
                  </div>
                </div>
              )}
              </div>
            </section>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  return typeof document !== 'undefined' ? createPortal(modalTree, document.body) : modalTree
}
