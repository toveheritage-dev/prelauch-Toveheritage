import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Award,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Handshake,
  LayoutGrid,
  List,
  Lock,
  LogOut,
  Menu,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../context/useAuth'
import ThemeToggleSwitch from '../components/ThemeToggleSwitch'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import StellarNetworkAlert from '../features/wallet/StellarNetworkAlert'
import { deriveCertificateAssetCode } from '../features/wallet/stellarAsset'
import { buildStellarExpertTxUrl } from '../features/wallet/stellarConfig'
import {
  applyOptimisticAskToggle,
  applyOptimisticPaymentVerified,
  applyOptimisticQuotation,
  fetchDashboardCached,
  getCachedDashboard,
  invalidateAndRefetchOwnershipCaches,
  prefetchArtwork,
  removeOptimisticQuotation,
} from '../services/galleryCache'
import {
  portfolioApi,
  quotationsApi,
  usersApi,
} from '../services/heritageApi'
import type {
  ApiArtwork,
  ApiPortfolioResponse,
  ApiQuotation,
  ApiTransaction,
  QuotationStatus,
} from '../types/api'
import {
  formatShortDate,
  formatUsdc,
  resolveMediaUrl,
  shortenStellarKey,
} from '../utils/media'
import WalletConnectButton from '../components/WalletConnectButton'
import CertificateModal from '../components/CertificateModal'
import StellarPaymentModal from '../components/StellarPaymentModal'
import QuotationFlowModal from '../components/QuotationFlowModal'
import QuotationBreakdownTable from '../components/QuotationBreakdownTable'
import MobileDynamicIsland, {
  type DynamicIslandNavItem,
} from '../components/MobileDynamicIsland'
import ProfileSecurityView from '../components/ProfileSecurityView'
import EntitlementView from '../components/EntitlementView'
import { extractBreakdownFromQuotation } from '../utils/quotationBreakdown'

export type DashboardTab = 'galleries' | 'wallet' | 'entitlement' | 'quotation' | 'profile'

const TAB_ROUTE_MAP: Record<DashboardTab, string> = {
  profile: '/myvault/account',
  galleries: '/myvault/galleries',
  wallet: '/myvault/wallet',
  entitlement: '/myvault/entitlement',
  quotation: '/myvault/quotation',
}

function resolveTabFromPathname(pathname: string, fallback: DashboardTab): DashboardTab {
  const clean = pathname.toLowerCase()
  if (clean.endsWith('/account') || clean.endsWith('/profile')) return 'profile'
  if (clean.endsWith('/galleries')) return 'galleries'
  if (clean.endsWith('/wallet')) return 'wallet'
  if (clean.endsWith('/entitlement')) return 'entitlement'
  if (clean.endsWith('/quotation')) return 'quotation'
  return fallback
}

function getSidebarInitials(
  username?: string | null,
  email?: string | null,
  fullName?: string | null
): string {
  const candidate = (username || email?.split('@')[0] || fullName || 'TH')
    .trim()
    .replace(/^@+/, '')
  const segments = candidate
    .split(/[._\s-]+/)
    .map((p) => p.replace(/[^a-zA-Z0-9]/g, ''))
    .filter(Boolean)

  if (segments.length >= 2) {
    return `${segments[0][0]}${segments[1][0]}`.toUpperCase()
  }
  const flat = candidate.replace(/[^a-zA-Z0-9]/g, '')
  if (flat.length >= 2) return flat.slice(0, 2).toUpperCase()
  if (flat.length === 1) return `${flat}${flat}`.toUpperCase()
  return 'TH'
}

interface DashboardPageProps {
  defaultTab?: DashboardTab
}

const SIDEBAR_ITEMS: {
  id: DashboardTab
  label: string
  icon: typeof LayoutGrid
}[] = [
  { id: 'profile', label: 'My Account', icon: User },
  { id: 'galleries', label: 'Galleries', icon: LayoutGrid },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
  { id: 'entitlement', label: 'Entitlement', icon: ShieldCheck },
  { id: 'quotation', label: 'Quotation', icon: Handshake },
]

function getQuotationBadgeClass(status: QuotationStatus): string {
  switch (status) {
    case 'COMPLETED':
      return 'border-emerald-600/80 bg-emerald-950/80 text-emerald-200'
    case 'ACCEPTED':
      return 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300'
    case 'SENT':
      return 'border-amber-700/60 bg-amber-950/50 text-amber-300'
    case 'DRAFT':
      return 'border-dashed border-[#555555] bg-[#111111] text-[#E5E5E5]'
    case 'REJECTED':
    case 'CANCELLED':
    case 'EXPIRED':
      return 'border-red-900/70 bg-red-950/40 text-red-300'
    default:
      return 'border-[#333333] bg-[#0E0E0E] text-[#CCCCCC]'
  }
}

function getOutgoingSortRank(q: ApiQuotation): number {
  if (q.status === 'DRAFT') return 0
  if (q.status === 'SENT') return 1
  if (q.status === 'ACCEPTED') return 2
  if (q.status === 'COMPLETED' || q.transaction?.paymentStatus === 'PAYMENT_VERIFIED') {
    return 3
  }
  return 4
}

export default function DashboardPage({ defaultTab = 'galleries' }: DashboardPageProps) {
  const { user, setUser, logout } = useAuth()
  const {
    connected: walletConnected,
    address: freighterAddress,
    xlmBalance,
    isWrongNetwork,
    connecting: walletConnecting,
    stellarConfig,
    connectWallet,
    disconnectWallet,
    authorizeCertificateTrustline,
    prefetchCheckoutParams,
  } = useStellarWallet()

  const activeWalletKey = freighterAddress || user?.stellarPublicKey || null

  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const activeTab = resolveTabFromPathname(location.pathname, defaultTab)

  const navigateToTab = useCallback(
    (tab: DashboardTab, extraQuery?: string) => {
      const targetPath = TAB_ROUTE_MAP[tab]
      navigate(extraQuery ? `${targetPath}?${extraQuery}` : targetPath)
    },
    [navigate]
  )

  const [entitlementRefreshNonce, setEntitlementRefreshNonce] = useState(0)
  const [referenceNowMs] = useState(() => Date.now())
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  useBodyScrollLock(mobileDrawerOpen)

  useEffect(() => {
    if (!mobileDrawerOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileDrawerOpen])

  const cached = getCachedDashboard(user?.id)
  const [syncingData, setSyncingData] = useState(false)
  const [apiError, setApiError] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)

  const [quotations, setQuotations] = useState<ApiQuotation[]>(
    () => cached?.quotations || []
  )
  const [portfolioData, setPortfolioData] = useState<ApiPortfolioResponse>(
    () =>
      cached?.portfolio || {
        ownedArtworks: [],
        entitlementSummary: {
          royaltyEligibility: false,
          royaltyWeight: 'Acquire First Provenance Artwork',
          accumulatedRoyalty: 0,
          pendingDistribution: 0,
          availableBalance: 0,
          currency: 'USDC',
        },
        royaltyRecords: [],
        royaltyReceipts: [],
        walletSummary: {
          connectedAddress: null,
          currency: 'USDC',
          totalBalance: 0,
          availableBalance: 0,
          pendingBalance: 0,
          transactions: [],
        },
        buyerTransactions: [],
      }
  )

  // Galleries view & filters
  const [artistFilter, setArtistFilter] = useState('All Artist')
  const [statusFilter, setStatusFilter] = useState('All Status')
  const [sortOrder, setSortOrder] = useState('Sort: Newest')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [expandedProvenanceId, setExpandedProvenanceId] = useState<string | null>(null)

  // Certificate preview modal
  const [certPreviewWork, setCertPreviewWork] = useState<ApiArtwork | null>(null)

  // Wallet filter state
  const [walletFilter, setWalletFilter] = useState<
    'ALL' | 'INCOMING' | 'OUTGOING' | 'ROYALTY_RECEIPTS'
  >(() => {
    const raw = searchParams.get('filter')?.toUpperCase()
    if (raw === 'ROYALTY' || raw === 'ROYALTY_RECEIPTS') return 'ROYALTY_RECEIPTS'
    if (raw === 'INCOMING' || raw === 'OUTGOING' || raw === 'ALL') return raw
    return 'ALL'
  })

  // Quotation split sub-tabs (PRD §6)
  const [quoteSubTab, setQuoteSubTab] = useState<'incoming' | 'outgoing'>('incoming')
  const [outgoingFilter, setOutgoingFilter] = useState<
    'ALL' | 'DRAFT' | 'ONGOING' | 'CLOSED'
  >('ALL')
  const [busyQuotation, setBusyQuotation] = useState(false)
  const [busyQuotationId, setBusyQuotationId] = useState<string | null>(null)

  // Pay with Stellar modal & Split-Modal Quotation Flow
  const [payModalQuotation, setPayModalQuotation] = useState<ApiQuotation | null>(null)
  const [flowModalState, setFlowModalState] = useState<{
    isOpen: boolean
    initialArtwork?: ApiArtwork | null
    initialQuotation?: ApiQuotation | null
    initialMode?: 'create' | 'edit-draft' | 'view'
  }>({ isOpen: false })
  const [trustlineBusyId, setTrustlineBusyId] = useState<string | null>(null)
  const [askBusyId, setAskBusyId] = useState<string | null>(null)

  const [updatingWalletBinding, setUpdatingWalletBinding] = useState(false)

  const userId = user?.id

  const applyDashboardSnapshot = useCallback(
    (
      qList: ApiQuotation[],
      pData: ApiPortfolioResponse,
      _txList?: ApiTransaction[]
    ) => {
      setQuotations(qList)
      setPortfolioData(pData)
    },
    []
  )

  const loadDashboardData = useCallback(
    async (force = true) => {
      if (!userId) return
      setSyncingData(true)
      setApiError(null)
      try {
        const snapshot = await fetchDashboardCached(userId, force)
        applyDashboardSnapshot(
          snapshot.quotations,
          snapshot.portfolio,
          snapshot.transactions
        )
      } catch (err) {
        setApiError(
          err instanceof Error ? err.message : 'Failed to load My Vault data'
        )
      } finally {
        setSyncingData(false)
      }
    },
    [userId, applyDashboardSnapshot]
  )

  const handleConnectAndSaveFreighterWallet = async () => {
    setUpdatingWalletBinding(true)
    setApiError(null)
    setActionNotice(null)
    try {
      const connectedAddress = await connectWallet()
      if (!connectedAddress) {
        throw new Error('Freighter did not return a public key.')
      }
      const updated = await usersApi.updateProfile({
        stellarPublicKey: connectedAddress,
      })
      setUser(updated)
      setActionNotice(
        `Stellar Testnet wallet bound & saved (${shortenStellarKey(connectedAddress)}).`
      )
      if (userId) {
        await loadDashboardData(true)
      }
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to bind Freighter wallet to Wallet vault'
      )
    } finally {
      setUpdatingWalletBinding(false)
    }
  }

  useEffect(() => {
    if (!userId) return
    let active = true
    const hasInitialSnap = Boolean(getCachedDashboard(userId))

    fetchDashboardCached(userId)
      .then((fresh) => {
        if (!active) return
        applyDashboardSnapshot(
          fresh.quotations,
          fresh.portfolio,
          fresh.transactions
        )
      })
      .catch((err) => {
        if (!active) return
        if (!hasInitialSnap) {
          setApiError(
            err instanceof Error ? err.message : 'Failed to load My Vault data'
          )
        }
      })

    return () => {
      active = false
    }
  }, [userId, applyDashboardSnapshot])

  const incomingQuotations = useMemo(
    () => quotations.filter((q) => q.buyerId === userId && q.status !== 'DRAFT'),
    [quotations, userId]
  )

  const hasReadyCheckout = useMemo(
    () =>
      incomingQuotations.some(
        (q) =>
          q.status === 'ACCEPTED' &&
          q.transaction?.paymentStatus !== 'PAYMENT_VERIFIED'
      ),
    [incomingQuotations]
  )

  // Warm buyer Horizon account sequence + dynamic p90 feeStats before user clicks Pay
  useEffect(() => {
    if (activeTab !== 'quotation' || !hasReadyCheckout) return
    void prefetchCheckoutParams(activeWalletKey)
  }, [activeTab, hasReadyCheckout, activeWalletKey, prefetchCheckoutParams])

  const outgoingQuotations = useMemo(
    () => quotations.filter((q) => q.sellerId === userId),
    [quotations, userId]
  )

  const unlockedOwnedArtworks = useMemo(
    () => portfolioData.ownedArtworks.filter((w) => !w.isLockedForTransaction),
    [portfolioData.ownedArtworks]
  )

  const canCreateQuotation =
    user?.role === 'BACKOFFICE' ||
    (user?.role === 'COLLECTOR' && portfolioData.ownedArtworks.length > 0)
  const effectiveQuoteSubTab = canCreateQuotation ? quoteSubTab : 'incoming'

  const outgoingSummary = useMemo(() => {
    const drafts = outgoingQuotations.filter((q) => q.status === 'DRAFT').length
    const ongoing = outgoingQuotations.filter(
      (q) =>
        (q.status === 'SENT' || q.status === 'ACCEPTED') &&
        q.transaction?.paymentStatus !== 'PAYMENT_VERIFIED'
    ).length
    const closed = outgoingQuotations.length - drafts - ongoing
    return { drafts, ongoing, closed }
  }, [outgoingQuotations])

  const visibleOutgoingQuotations = useMemo(() => {
    const filtered = outgoingQuotations.filter((q) => {
      if (outgoingFilter === 'DRAFT') return q.status === 'DRAFT'
      if (outgoingFilter === 'ONGOING') {
        return (
          (q.status === 'SENT' || q.status === 'ACCEPTED') &&
          q.transaction?.paymentStatus !== 'PAYMENT_VERIFIED'
        )
      }
      if (outgoingFilter === 'CLOSED') {
        return (
          q.status === 'COMPLETED' ||
          q.status === 'CANCELLED' ||
          q.status === 'REJECTED' ||
          q.status === 'EXPIRED' ||
          q.transaction?.paymentStatus === 'PAYMENT_VERIFIED'
        )
      }
      return true
    })
    return [...filtered].sort((a, b) => {
      const rankDiff = getOutgoingSortRank(a) - getOutgoingSortRank(b)
      if (rankDiff !== 0) return rankDiff
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    })
  }, [outgoingQuotations, outgoingFilter])

  const artistOptions = useMemo(() => {
    const names = new Set<string>()
    portfolioData.ownedArtworks.forEach((item) => {
      if (item.artist?.name) names.add(item.artist.name)
    })
    return ['All Artist', ...Array.from(names)]
  }, [portfolioData.ownedArtworks])

  const galleriesMetrics = useMemo(() => {
    const items = portfolioData.ownedArtworks
    const totalArtworks = items.length
    const totalArtists = new Set(
      items.map((w) => w.artist?.id || w.artistId || w.artist?.name).filter(Boolean)
    ).size

    if (totalArtworks === 0) {
      return {
        totalArtists: 0,
        totalArtworks: 0,
        avgHoldingPeriod: '—',
        lastAcquisition: '—',
      }
    }

    const timestamps: number[] = []
    for (const work of items) {
      const rawDate =
        work.acquisitionDate || work.certificate?.ownershipTransferDate || work.createdAt
      const parsed = new Date(rawDate).getTime()
      if (Number.isFinite(parsed)) {
        timestamps.push(parsed)
      }
    }

    if (timestamps.length === 0) {
      return {
        totalArtists,
        totalArtworks,
        avgHoldingPeriod: '—',
        lastAcquisition: '—',
      }
    }

    const totalDays = timestamps.reduce(
      (sum, ms) => sum + Math.max(0, (referenceNowMs - ms) / (1000 * 60 * 60 * 24)),
      0
    )
    const avgDays = totalDays / timestamps.length
    const avgYears = avgDays / 365.25
    const avgHoldingPeriod =
      avgYears >= 0.1
        ? `${avgYears.toFixed(1)} yrs`
        : `${Math.max(1, Math.round(avgDays))} d`

    const latestMs = Math.max(...timestamps)
    const lastAcquisition = formatShortDate(new Date(latestMs).toISOString())

    return {
      totalArtists,
      totalArtworks,
      avgHoldingPeriod,
      lastAcquisition,
    }
  }, [portfolioData.ownedArtworks, referenceNowMs])

  const filteredArtworks = useMemo(() => {
    let items = [...portfolioData.ownedArtworks]
    if (artistFilter !== 'All Artist') {
      items = items.filter((item) => item.artist?.name === artistFilter)
    }
    if (statusFilter !== 'All Status') {
      items = items.filter((item) => item.askStatus === statusFilter)
    }
    if (sortOrder === 'Sort: Title A-Z') {
      items.sort((a, b) => a.title.localeCompare(b.title))
    }
    return items
  }, [portfolioData.ownedArtworks, artistFilter, statusFilter, sortOrder])

  const filteredWalletTxs = useMemo(() => {
    const list = portfolioData.walletSummary?.transactions || []
    if (walletFilter === 'ALL') return list
    return list.filter((tx) => tx.direction === walletFilter)
  }, [portfolioData.walletSummary, walletFilter])

  const walletDisplayCurrency =
    (portfolioData.walletSummary?.transactions?.length ?? 0) > 0
      ? portfolioData.walletSummary.currency || 'USDC'
      : 'USDC'

  const pendingActionCount = useMemo(
    () =>
      quotations.filter(
        (q) =>
          (q.status === 'SENT' || q.status === 'ACCEPTED') &&
          q.transaction?.paymentStatus !== 'PAYMENT_VERIFIED'
      ).length,
    [quotations]
  )

  const handleCopyText = (key: string, value: string) => {
    navigator.clipboard?.writeText(value)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 1600)
  }

  const handleToggleAsk = async (artwork: ApiArtwork) => {
    if (artwork.isLockedForTransaction) {
      setApiError('Cannot change ASK status while artwork is locked in an active order.')
      return
    }
    if (askBusyId === artwork.id) return
    setAskBusyId(artwork.id)
    setApiError(null)
    setActionNotice(null)
    const previousStatus = artwork.askStatus
    const nextStatus = previousStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE'
    const optimisticWork: ApiArtwork = { ...artwork, askStatus: nextStatus }

    if (userId) {
      const snap = applyOptimisticAskToggle(userId, optimisticWork)
      if (snap) {
        applyDashboardSnapshot(snap.quotations, snap.portfolio, snap.transactions)
      } else {
        setPortfolioData((prev) => ({
          ...prev,
          ownedArtworks: prev.ownedArtworks.map((w) =>
            w.id === artwork.id ? { ...w, askStatus: nextStatus } : w
          ),
        }))
      }
    }

    try {
      const updated = await portfolioApi.toggleAsk(artwork.id, nextStatus)
      if (userId) {
        const snap = applyOptimisticAskToggle(userId, updated)
        if (snap) {
          applyDashboardSnapshot(snap.quotations, snap.portfolio, snap.transactions)
        } else {
          setPortfolioData((prev) => ({
            ...prev,
            ownedArtworks: prev.ownedArtworks.map((w) =>
              w.id === updated.id ? { ...w, askStatus: updated.askStatus } : w
            ),
          }))
        }
      }
      setActionNotice(`ASK status for "${artwork.title}" updated to ${updated.askStatus}.`)
    } catch (err) {
      const rollbackWork: ApiArtwork = { ...artwork, askStatus: previousStatus }
      if (userId) {
        const snap = applyOptimisticAskToggle(userId, rollbackWork)
        if (snap) {
          applyDashboardSnapshot(snap.quotations, snap.portfolio, snap.transactions)
        } else {
          setPortfolioData((prev) => ({
            ...prev,
            ownedArtworks: prev.ownedArtworks.map((w) =>
              w.id === artwork.id ? { ...w, askStatus: previousStatus } : w
            ),
          }))
        }
      }
      setApiError(err instanceof Error ? err.message : 'Failed to toggle ASK status')
    } finally {
      setAskBusyId(null)
    }
  }

  const handleManageOutgoingQuotation = async (
    quotationId: string,
    action: 'SEND' | 'CANCEL'
  ) => {
    setBusyQuotation(true)
    setBusyQuotationId(quotationId)
    setApiError(null)
    setActionNotice(null)
    try {
      const updated = await quotationsApi.manage(quotationId, { action })
      setActionNotice(
        action === 'SEND'
          ? `Quotation ${updated.quotationCode} sent to ${updated.buyer.email}.`
          : `Quotation ${updated.quotationCode} updated to ${updated.status}.`
      )
      const snap = userId ? applyOptimisticQuotation(userId, updated) : null
      if (snap) {
        applyDashboardSnapshot(snap.quotations, snap.portfolio, snap.transactions)
      } else {
        setQuotations((prev) => prev.map((q) => (q.id === updated.id ? updated : q)))
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to update quotation')
    } finally {
      setBusyQuotation(false)
      setBusyQuotationId(null)
    }
  }

  const handleDeleteDraftQuotation = async (quotation: ApiQuotation) => {
    setBusyQuotation(true)
    setBusyQuotationId(quotation.id)
    setApiError(null)
    setActionNotice(null)
    try {
      await quotationsApi.deleteDraft(quotation.id)
      const snap = userId ? removeOptimisticQuotation(userId, quotation.id) : null
      if (snap) {
        applyDashboardSnapshot(snap.quotations, snap.portfolio, snap.transactions)
      } else {
        setQuotations((prev) => prev.filter((q) => q.id !== quotation.id))
      }
      setActionNotice(`Draft quotation ${quotation.quotationCode} deleted.`)
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to delete draft quotation')
    } finally {
      setBusyQuotation(false)
      setBusyQuotationId(null)
    }
  }

  const handleBuyerRespond = async (
    quotation: ApiQuotation,
    decision: 'ACCEPTED' | 'REJECTED'
  ) => {
    setBusyQuotation(true)
    setApiError(null)
    setActionNotice(null)
    try {
      const updated = await quotationsApi.respond(quotation.id, { decision })
      const snap = userId ? applyOptimisticQuotation(userId, updated) : null
      if (snap) {
        applyDashboardSnapshot(snap.quotations, snap.portfolio, snap.transactions)
      } else {
        setQuotations((prev) => prev.map((q) => (q.id === updated.id ? updated : q)))
      }
      if (decision === 'ACCEPTED') {
        void prefetchCheckoutParams(activeWalletKey)
        setActionNotice(
          `Quotation ${updated.quotationCode} accepted. Review Soroban breakdown and sign via Freighter to receive instant ownership & Digital Certificate.`
        )
        setPayModalQuotation(updated)
      } else {
        setActionNotice(`Quotation ${updated.quotationCode} declined.`)
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to submit quotation decision')
    } finally {
      setBusyQuotation(false)
    }
  }

  const handleAuthorizeTrustlineDirect = async (quotation: ApiQuotation) => {
    setTrustlineBusyId(quotation.id)
    setApiError(null)
    setActionNotice(null)
    try {
      const assetCode = deriveCertificateAssetCode(quotation.artworkId)
      const res = await authorizeCertificateTrustline({
        assetCode,
        issuerPublicKey: stellarConfig.thWalletPublicKey,
      })
      setActionNotice(
        res.alreadyAuthorized
          ? `Freighter wallet is already authorized for Digital Certificate ${assetCode}.`
          : `Digital Certificate Trustline (${assetCode}) signed on Stellar Testnet.`
      )
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Trustline authorization failed')
    } finally {
      setTrustlineBusyId(null)
    }
  }

  const collectorInitials = getSidebarInitials(user?.username, user?.email, user?.fullName)
  const activeTabLabel =
    SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label || 'Galleries'

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white flex flex-col lg:flex-row">
      {/* Left Sidebar (Desktop lg+) */}
      <aside className="hidden lg:flex lg:w-72 border-r border-[#242424] bg-[#121212] px-6 py-8 flex-col justify-between shrink-0 sticky top-0 h-screen overflow-y-auto app-scroll-container">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-[28px] leading-none font-normal tracking-tight text-white">
              My Vault
            </h2>
            <ThemeToggleSwitch />
          </div>

          <div className="mt-8 flex flex-col items-center text-center">
            <div
              aria-hidden="true"
              style={{
                background: 'radial-gradient(circle at 35% 30%, #3a3a3a, #121212)',
              }}
              className="th-photo-scrim th-photo-keep w-20 h-20 rounded-full border border-[#2C2C2C] flex items-center justify-center font-mono text-lg tracking-[0.06em] text-[#f2f2f2] select-none"
            >
              {collectorInitials}
            </div>

            <p className="text-sm font-medium text-white mt-3.5 max-w-full truncate">
              {user?.fullName || user?.username || 'Collector'}
            </p>

            <div className="mt-4 w-full rounded-xl border border-[#242424] bg-[#0B0B0B] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left">
              <div className="min-w-0">
                <span className="block text-[9px] uppercase tracking-[0.16em] text-[#666666]">
                  WALLET ADDRESS
                </span>
                <span className="block font-mono text-[11px] text-[#CCCCCC] truncate mt-0.5">
                  {activeWalletKey ? shortenStellarKey(activeWalletKey) : 'Not Connected'}
                </span>
              </div>
              <button
                type="button"
                disabled={!activeWalletKey}
                onClick={() =>
                  activeWalletKey && handleCopyText('sidebar-wallet', activeWalletKey)
                }
                aria-label="Copy Stellar wallet address"
                className="p-1.5 rounded-lg text-[#888888] hover:text-white transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
              >
                {copiedKey === 'sidebar-wallet' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <nav className="mt-8 space-y-1.5" aria-label="My Vault Navigation">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon
              const isActive = activeTab === item.id
              const showBadge = item.id === 'quotation' && pendingActionCount > 0
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateToTab(item.id)}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-xs rounded-r-lg transition-all cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-white/15 via-white/5 to-transparent border-l-2 border-white text-white font-medium'
                      : 'border-l-2 border-transparent text-[#8C8C8C] hover:text-white hover:bg-white/[0.03] font-light'
                  }`}
                >
                  <span className="inline-flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0 stroke-[1.5]" />
                    <span>{item.label}</span>
                  </span>
                  {showBadge && (
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-full bg-white text-black font-semibold">
                      {pendingActionCount}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="pt-8 border-t border-[#181818] text-[11px] text-[#737373]">
          <button
            type="button"
            onClick={logout}
            className="block hover:text-white transition-colors cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header
          style={{ backgroundColor: 'var(--bg-glass)' }}
          className="border-b border-[#242424] backdrop-blur-md px-4 sm:px-8 lg:px-12 h-16 sm:h-20 flex items-center justify-between gap-3 sticky top-0 z-30"
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open My Vault navigation drawer"
              aria-expanded={mobileDrawerOpen}
              className="hidden md:flex lg:hidden w-9 h-9 rounded-lg border border-[#242424] bg-[#121212] items-center justify-center text-[#CCCCCC] hover:text-white hover:border-white cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-[11px] uppercase tracking-[0.18em] text-[#737373] hidden sm:inline shrink-0">
              MY VAULT /
            </span>
            <h1 className="text-sm sm:text-base font-light tracking-[0.06em] uppercase text-white truncate">
              {activeTabLabel}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {activeTab === 'profile' ? (
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8a8a8a]">
                Profile &amp; Security
              </span>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEntitlementRefreshNonce((n) => n + 1)
                    void loadDashboardData(true)
                  }}
                  className="p-2 rounded-lg border border-[#242424] text-[#A3A3A3] hover:text-white hover:border-white transition-colors cursor-pointer"
                  aria-label="Refresh My Vault data"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingData ? 'animate-spin' : ''}`} />
                </button>
                {activeTab === 'wallet' && (
                  <div className="hidden sm:block">
                    <WalletConnectButton
                      connected={walletConnected}
                      address={activeWalletKey}
                      balanceXlm={xlmBalance}
                      isWrongNetwork={isWrongNetwork}
                      connecting={walletConnecting}
                      onConnect={() => void connectWallet().catch(() => {})}
                      onDisconnect={disconnectWallet}
                    />
                  </div>
                )}
              </>
            )}
            <div className="lg:hidden flex items-center">
              <ThemeToggleSwitch />
            </div>
          </div>
        </header>

        <main
          className={`flex-1 bg-[#0B0B0B] ${
            activeTab === 'profile' || activeTab === 'entitlement'
              ? 'py-4 sm:py-6 pb-20 md:pb-12'
              : 'px-4 sm:px-8 lg:px-12 py-6 sm:py-8 pb-28 md:pb-16 space-y-6'
          }`}
        >
          {activeTab !== 'profile' && activeTab !== 'entitlement' && (
            <StellarNetworkAlert />
          )}

          {activeTab !== 'profile' && activeTab !== 'entitlement' && apiError && (
            <div className="border border-red-800/70 bg-red-950/40 rounded-xl px-4 py-3 text-xs text-red-300">
              {apiError}
            </div>
          )}

          {activeTab !== 'profile' && activeTab !== 'entitlement' && actionNotice && (
            <div className="border border-emerald-800/60 bg-emerald-950/30 rounded-xl px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>{actionNotice}</span>
            </div>
          )}

          {/* TAB 1: GALLERIES (Owned Artworks + ASK Toggle + Digital Certificate) */}
          {activeTab === 'galleries' && (
            <div className="space-y-6">
              {/* 4-Metric Galleries Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#242424] border border-[#242424] rounded-xl overflow-hidden">
                <div className="bg-[#121212] px-5 py-4 sm:px-6 sm:py-5">
                  <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#737373]">
                    TOTAL ARTISTS
                  </p>
                  <p className="text-2xl font-light text-white font-mono tabular-nums mt-2">
                    {galleriesMetrics.totalArtists}
                  </p>
                  <p className="text-[11px] text-[#666666] mt-1">
                    Artists in collection
                  </p>
                </div>

                <div className="bg-[#121212] px-5 py-4 sm:px-6 sm:py-5">
                  <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#737373]">
                    TOTAL ARTWORKS
                  </p>
                  <p className="text-2xl font-light text-white font-mono tabular-nums mt-2">
                    {galleriesMetrics.totalArtworks}
                  </p>
                  <p className="text-[11px] text-[#666666] mt-1">
                    Works in vault
                  </p>
                </div>

                <div className="bg-[#121212] px-5 py-4 sm:px-6 sm:py-5">
                  <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#737373]">
                    AVG. HOLDING PERIOD
                  </p>
                  <p className="text-2xl font-light text-white font-mono tabular-nums mt-2">
                    {galleriesMetrics.avgHoldingPeriod}
                  </p>
                  <p className="text-[11px] text-[#666666] mt-1">
                    Collection tenure
                  </p>
                </div>

                <div className="bg-[#121212] px-5 py-4 sm:px-6 sm:py-5">
                  <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#737373]">
                    LAST ACQUISITION
                  </p>
                  <p className="text-2xl font-light text-white font-mono tabular-nums mt-2">
                    {galleriesMetrics.lastAcquisition}
                  </p>
                  <p className="text-[11px] text-[#666666] mt-1">
                    Acquisition date
                  </p>
                </div>
              </div>

              {/* Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 border border-[#242424] bg-[#121212] p-4 rounded-xl">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <select
                    value={artistFilter}
                    onChange={(e) => setArtistFilter(e.target.value)}
                    className="bg-[#0B0B0B] border border-[#242424] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-white"
                  >
                    {artistOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="bg-[#0B0B0B] border border-[#242424] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-white"
                  >
                    <option value="All Status">All ASK Status</option>
                    <option value="ACTIVE">ASK Active</option>
                    <option value="INACTIVE">ASK Inactive</option>
                  </select>

                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    className="bg-[#0B0B0B] border border-[#242424] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-white"
                  >
                    <option>Sort: Newest</option>
                    <option>Sort: Title A-Z</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`p-2 rounded-lg border cursor-pointer ${
                      viewMode === 'grid'
                        ? 'border-white bg-white text-black'
                        : 'border-[#222222] text-[#888888]'
                    }`}
                    aria-label="Grid view"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`p-2 rounded-lg border cursor-pointer ${
                      viewMode === 'list'
                        ? 'border-white bg-white text-black'
                        : 'border-[#222222] text-[#888888]'
                    }`}
                    aria-label="List view"
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Owned Collection Grid / List */}
              {filteredArtworks.length === 0 ? (
                <div className="border border-[#1F1F1F] bg-[#080808] rounded-xl p-12 text-center space-y-3">
                  <p className="text-sm font-light text-[#888888]">
                    No artworks currently held in your My Vault collection.
                  </p>
                  <Link
                    to="/artists"
                    className="inline-block rounded-lg border border-white px-5 py-2 text-xs uppercase tracking-wider text-white hover:bg-white hover:text-black transition-colors"
                  >
                    Browse Public Exhibitions
                  </Link>
                </div>
              ) : (
                <div
                  className={
                    viewMode === 'grid'
                      ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6'
                      : 'space-y-4'
                  }
                >
                  {filteredArtworks.map((work) => {
                    const isProvenanceExpanded = expandedProvenanceId === work.id
                    const ownershipBadgeText =
                      work.ownershipBadge ||
                      (work.isLockedForTransaction
                        ? 'OWNED · IN SETTLEMENT'
                        : 'OWNED · CERTIFICATE VERIFIED')
                    const certStatus =
                      work.certificateStatus || work.certificate?.status || 'VERIFIED'
                    const isCertPending =
                      certStatus === 'PENDING_ISSUANCE' || certStatus === 'PROCESSING'
                    return (
                      <div
                        key={work.id}
                        className="border border-[#242424] bg-[#121212] rounded-none overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          <Link
                            to={`/artworks/${work.id}`}
                            onMouseEnter={() => prefetchArtwork(work.id)}
                            className="th-art-mat block bg-white p-4 sm:p-5 rounded-none group"
                          >
                            <div className="overflow-hidden bg-[#121212]">
                              <img
                                src={resolveMediaUrl(work.imageUrl)}
                                alt={work.title}
                                loading="eager"
                                decoding="async"
                                className="w-full aspect-[4/3] object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                              />
                            </div>
                          </Link>

                          <div className="p-5 space-y-4">
                            <div className="space-y-2">
                              <div className="flex items-baseline justify-between gap-3">
                                <h3 className="text-sm font-medium text-white truncate">
                                  {work.title}
                                </h3>
                                <span className="text-xs font-mono text-[#737373] shrink-0 tabular-nums">
                                  {work.year}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-xs text-[#888888] truncate">
                                  {work.artist?.name}
                                </p>
                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                  <span
                                    className={`px-2 py-0.5 rounded-lg border text-[9px] uppercase tracking-[0.12em] whitespace-nowrap ${
                                      work.isLockedForTransaction
                                        ? 'border-amber-700/70 bg-amber-950/50 text-amber-300'
                                        : 'border-emerald-800/70 bg-emerald-950/40 text-emerald-300'
                                    }`}
                                  >
                                    {ownershipBadgeText}
                                  </span>
                                  {isCertPending && (
                                    <span className="px-2 py-0.5 rounded-lg border border-[#444444] bg-[#141414] text-[#CCCCCC] text-[9px] uppercase tracking-[0.12em]">
                                      CERTIFICATE PENDING
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-[11px] border-t border-[#181818] pt-3">
                              <div>
                                <span className="text-[#666666] block">Certificate (SEP-41)</span>
                                <span className="font-mono text-[#CCCCCC]">
                                  {work.certificate?.certificateId || 'Pending'}
                                </span>
                              </div>
                              <div className="text-right">
                                <span className="text-[#666666] block">Acquired Date</span>
                                <span className="text-[#CCCCCC]">
                                  {formatShortDate(
                                    work.acquisitionDate ||
                                      work.certificate?.ownershipTransferDate ||
                                      work.updatedAt
                                  )}
                                </span>
                              </div>
                            </div>

                            {/* ASK Toggle (Protected against Active Transaction Lock) */}
                            <div className="flex items-center justify-between gap-3 border border-[#242424] bg-[#0B0B0B] px-3.5 py-2.5 rounded-lg">
                              <div className="min-w-0">
                                <span className="text-[8.5px] uppercase tracking-[0.11em] text-[#737373] leading-tight block">
                                  SECONDARY ASK INQUIRY
                                </span>
                                <span className="text-xs text-white mt-0.5 block">
                                  {work.askStatus}
                                </span>
                              </div>
                              <button
                                type="button"
                                disabled={work.isLockedForTransaction || askBusyId === work.id}
                                onClick={() => void handleToggleAsk(work)}
                                className={`px-3 py-1.5 rounded-lg text-[10px] uppercase tracking-[0.12em] border transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                                  work.askStatus === 'ACTIVE'
                                    ? 'bg-white text-black border-white font-medium'
                                    : 'bg-[#0B0B0B] text-[#A3A3A3] border-[#323232] hover:text-white'
                                }`}
                              >
                                {work.isLockedForTransaction ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Lock className="w-3 h-3" />
                                    Locked
                                  </span>
                                ) : work.askStatus === 'ACTIVE' ? (
                                  'Set INACTIVE'
                                ) : (
                                  'Set ACTIVE'
                                )}
                              </button>
                            </div>

                            {isProvenanceExpanded && work.maskedProvenance && (
                              <div className="border border-[#242424] bg-[#0B0B0B] rounded-lg p-3.5 space-y-2 text-[11px]">
                                <p className="text-[9px] uppercase tracking-[0.16em] text-[#737373]">
                                  OWNERSHIP HISTORY TIMELINE
                                </p>
                                {work.maskedProvenance.map((node, i) => (
                                  <div
                                    key={`${work.id}-prov-${i}`}
                                    className="flex justify-between border-b border-[#141414] pb-1.5 last:border-0"
                                  >
                                    <div>
                                      <span className="text-white block">{node.label}</span>
                                      <span className="text-[10px] text-[#666666]">
                                        {node.sublabel}
                                      </span>
                                    </div>
                                    <span className="font-mono text-[#A3A3A3]">
                                      {formatShortDate(node.timestamp)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="px-5 pb-5 flex flex-wrap gap-2">
                          {work.certificate && (
                            <button
                              type="button"
                              onClick={() => setCertPreviewWork(work)}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 bg-white text-black py-2 px-3 rounded-lg text-[11px] font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer"
                            >
                              <Award className="w-3.5 h-3.5" />
                              <span>Certificate &amp; Download</span>
                            </button>
                          )}
                          {canCreateQuotation && !work.isLockedForTransaction && (
                            <button
                              type="button"
                              onClick={() =>
                                setFlowModalState({
                                  isOpen: true,
                                  initialArtwork: work,
                                  initialQuotation: null,
                                  initialMode: 'create',
                                })
                              }
                              className="border border-white/40 rounded-lg py-2 px-3 text-[11px] text-white hover:bg-white hover:text-black transition-colors cursor-pointer"
                            >
                              Create Quotation
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedProvenanceId(isProvenanceExpanded ? null : work.id)
                            }
                            className="border border-[#333333] rounded-lg py-2 px-3 text-[11px] text-[#CCCCCC] hover:text-white hover:border-white transition-colors cursor-pointer"
                          >
                            {isProvenanceExpanded ? 'Hide Provenance' : 'Provenance'}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: WALLET (PRD §6 Balances + History Filters) */}
          {activeTab === 'wallet' && (
            <div className="space-y-6 sm:space-y-8">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="border border-[#242424] bg-[#121212] rounded-xl p-5 sm:p-6">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    TOTAL LEDGER BALANCE
                  </p>
                  <p className="text-2xl sm:text-3xl font-light text-white font-mono tabular-nums mt-2">
                    {formatUsdc(portfolioData.walletSummary.totalBalance)}{' '}
                    <span className="text-sm text-[#888888]">
                      {walletDisplayCurrency}
                    </span>
                  </p>
                </div>

                <div className="border border-[#242424] bg-[#121212] rounded-xl p-5 sm:p-6">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    AVAILABLE BALANCE (SETTLED)
                  </p>
                  <p className="text-2xl sm:text-3xl font-light text-emerald-300 font-mono tabular-nums mt-2">
                    {formatUsdc(portfolioData.walletSummary.availableBalance)}{' '}
                    <span className="text-sm text-[#888888]">
                      {walletDisplayCurrency}
                    </span>
                  </p>
                </div>

                <div className="border border-[#242424] bg-[#121212] rounded-xl p-5 sm:p-6">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    PENDING ESCROW / RETRYABLE
                  </p>
                  <p className="text-2xl sm:text-3xl font-light text-amber-300 font-mono tabular-nums mt-2">
                    {formatUsdc(portfolioData.walletSummary.pendingBalance)}{' '}
                    <span className="text-sm text-[#888888]">
                      {walletDisplayCurrency}
                    </span>
                  </p>
                </div>
              </div>

              <div className="border border-[#242424] bg-[#121212] rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                      CONNECTED FREIGHTER TESTNET WALLET
                    </p>
                    <span
                      className={`text-[9px] font-mono uppercase px-2 py-0.5 rounded-lg border ${
                        isWrongNetwork
                          ? 'border-red-700/70 text-red-300'
                          : walletConnected
                            ? 'border-emerald-700/60 text-emerald-300'
                            : 'border-[#2A2A2A] text-[#737373]'
                      }`}
                    >
                      {isWrongNetwork
                        ? 'Wrong Network'
                        : walletConnected
                          ? 'Testnet Connected'
                          : 'Offline'}
                    </span>
                  </div>
                  <p className="text-lg font-mono tabular-nums text-white">
                    {xlmBalance ? `${xlmBalance} XLM` : 'Wallet Offline'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[11px] font-mono text-[#737373] break-all">
                      {activeWalletKey || 'No Stellar public key bound to this Collector account'}
                    </p>
                    {activeWalletKey && (
                      <button
                        type="button"
                        onClick={() => handleCopyText('wallet-card', activeWalletKey)}
                        className="text-[10px] text-[#A3A3A3] hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        {copiedKey === 'wallet-card' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedKey === 'wallet-card' ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={updatingWalletBinding || walletConnecting}
                    onClick={() => void handleConnectAndSaveFreighterWallet()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-2 text-[11px] font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>
                      {updatingWalletBinding || walletConnecting
                        ? 'Syncing...'
                        : activeWalletKey
                          ? 'Update Freighter'
                          : 'Bind Freighter'}
                    </span>
                  </button>
                  {walletConnected && (
                    <button
                      type="button"
                      onClick={disconnectWallet}
                      className="rounded-full border border-[#333333] px-3.5 py-2 text-[11px] text-[#888888] hover:text-white cursor-pointer"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
              </div>

              <div className="border border-[#242424] bg-[#121212] rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <h2 className="text-xs uppercase tracking-[0.18em] text-white">
                    TRANSACTION HISTORY
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ['ALL', 'All'],
                        ['INCOMING', 'Incoming'],
                        ['OUTGOING', 'Outgoing'],
                        ['ROYALTY_RECEIPTS', 'Royalty Receipts'],
                      ] as const
                    ).map(([filterKey, label]) => (
                      <button
                        key={filterKey}
                        type="button"
                        onClick={() => setWalletFilter(filterKey)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                          walletFilter === filterKey
                            ? 'bg-white text-black border-white font-medium'
                            : 'border-[#262626] text-[#888888] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredWalletTxs.length === 0 ? (
                  <p className="text-xs text-[#737373] py-6 text-center">
                    No matching Stellar wallet records for this filter yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[#1A1A1A]">
                    {filteredWalletTxs.map((row) => {
                      const explorer = buildStellarExpertTxUrl(
                        row.txHash,
                        stellarConfig.explorerTxBaseUrl
                      )
                      return (
                        <div
                          key={row.id}
                          className="py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs"
                        >
                          <div>
                            <p className="text-white">{row.label}</p>
                            <p className="text-[11px] text-[#737373] font-mono mt-0.5">
                              {row.orderId} · {formatShortDate(row.date)} · {row.status}
                            </p>
                          </div>
                          <div className="flex items-center gap-4">
                            <span
                              className={`font-mono font-medium ${
                                row.direction === 'OUTGOING'
                                  ? 'text-[#CCCCCC]'
                                  : 'text-emerald-300'
                              }`}
                            >
                              {row.direction === 'OUTGOING' ? '-' : '+'}
                              {formatUsdc(row.amount)} {row.currency}
                            </span>
                            {explorer && (
                              <a
                                href={explorer}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-[#A3A3A3] hover:text-white underline"
                              >
                                <span>Explorer</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: ENTITLEMENT (collector-dashboard-v3 minimal monochrome) */}
          {activeTab === 'entitlement' && (
            <EntitlementView
              refreshNonce={entitlementRefreshNonce}
              fallbackCurrency="USDC"
              onViewWalletRoyalties={() => {
                setWalletFilter('ROYALTY_RECEIPTS')
                navigateToTab('wallet', 'filter=ROYALTY_RECEIPTS')
              }}
            />
          )}

          {/* TAB 4: QUOTATION (Split: Incoming Quotations vs Collector Create/Share) */}
          {activeTab === 'quotation' && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222222] pb-4">
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setQuoteSubTab('incoming')}
                    className={`px-5 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                      effectiveQuoteSubTab === 'incoming'
                        ? 'bg-white text-black border-white font-medium'
                        : 'border-[#262626] text-[#888888] hover:text-white'
                    }`}
                  >
                    Incoming Quotations ({incomingQuotations.length})
                  </button>
                  {canCreateQuotation && (
                    <button
                      type="button"
                      onClick={() => setQuoteSubTab('outgoing')}
                      className={`px-5 py-2.5 rounded-lg text-xs border transition-colors cursor-pointer inline-flex items-center ${
                        effectiveQuoteSubTab === 'outgoing'
                          ? 'bg-white text-black border-white font-medium'
                          : 'border-[#262626] text-[#888888] hover:text-white'
                      }`}
                    >
                      <span>My Artworks — Create &amp; Share ({outgoingQuotations.length})</span>
                    </button>
                  )}
                </div>

                {canCreateQuotation && (
                  <button
                    type="button"
                    disabled={unlockedOwnedArtworks.length === 0}
                    title={
                      unlockedOwnedArtworks.length === 0
                        ? 'No unlocked artworks available to issue a quotation'
                        : 'Create a new Quotation (Save as Draft or Send)'
                    }
                    onClick={() =>
                      setFlowModalState({
                        isOpen: true,
                        initialArtwork: unlockedOwnedArtworks[0] || null,
                        initialQuotation: null,
                        initialMode: 'create',
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-full bg-white text-black px-5 py-2.5 text-xs font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Quotation</span>
                  </button>
                )}
              </div>

              {!canCreateQuotation && (
                <div className="border border-[#242424] bg-[#121212] rounded-xl px-5 py-4 text-xs text-[#A3A3A3] leading-relaxed">
                  Only artwork owners (Collectors) and Tove Heritage Backoffice can issue quotations. Incoming offers addressed to you will appear here.
                </div>
              )}

              {effectiveQuoteSubTab === 'incoming' ? (
                <div className="space-y-5">
                  {incomingQuotations.length === 0 ? (
                    <div className="border border-[#242424] bg-[#121212] rounded-xl p-10 text-center text-xs text-[#737373]">
                      No incoming quotations received yet. Initiate Acquisition Inquiry on an artwork catalog entry
                      to agree terms with the holder.
                    </div>
                  ) : (
                    incomingQuotations.map((q) => {
                      const sellerName =
                        q.seller?.fullName ||
                        q.sellerArtist?.name ||
                        q.artwork.artist?.name ||
                        'Tove Heritage Studio'
                      const txPaid =
                        q.status === 'COMPLETED' ||
                        q.transaction?.paymentStatus === 'PAYMENT_VERIFIED'
                      const certExplorer = buildStellarExpertTxUrl(
                        q.transaction?.certificateTxHash || q.transaction?.stellarTxHash,
                        stellarConfig.explorerTxBaseUrl
                      )

                      return (
                        <div
                          key={q.id}
                          className="border border-[#242424] bg-[#121212] rounded-xl p-5 sm:p-6 space-y-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="flex items-center gap-4">
                              <div className="th-art-mat bg-white p-1.5 w-16 h-14 shrink-0 flex items-center justify-center">
                                <img
                                  src={resolveMediaUrl(q.artwork.imageUrl)}
                                  alt={q.artwork.title}
                                  className="max-h-full max-w-full object-contain"
                                />
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] font-mono text-[#A3A3A3]">
                                    {q.quotationCode}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-lg border text-[10px] uppercase ${getQuotationBadgeClass(
                                      q.status
                                    )}`}
                                  >
                                    {q.status}
                                  </span>
                                </div>
                                <h3 className="text-base font-light text-white mt-1">
                                  {q.artwork.title}
                                </h3>
                                <p className="text-[11px] text-[#737373]">
                                  Seller: {sellerName} · Expires {formatShortDate(q.expirationDate)}
                                </p>
                              </div>
                            </div>
                          </div>

                          <QuotationBreakdownTable
                            breakdown={extractBreakdownFromQuotation(q)}
                            compact
                          />

                          {q.additionalTerms && (
                            <p className="text-xs text-[#A3A3A3] border-t border-[#181818] pt-3">
                              <strong className="text-[#737373] font-normal uppercase text-[10px] mr-2">
                                Terms:
                              </strong>
                              {q.additionalTerms}
                            </p>
                          )}

                          {q.status === 'SENT' && (
                            <div className="flex flex-wrap gap-3 pt-1">
                              <button
                                type="button"
                                disabled={busyQuotation}
                                onClick={() => void handleBuyerRespond(q, 'ACCEPTED')}
                                className="rounded-lg bg-white text-black px-5 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                Accept &amp; Proceed to Checkout
                              </button>
                              <button
                                type="button"
                                disabled={busyQuotation}
                                onClick={() => void handleBuyerRespond(q, 'REJECTED')}
                                className="rounded-lg border border-red-800/70 px-5 py-2.5 text-xs text-red-300 hover:border-red-500 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                Reject Offer
                              </button>
                            </div>
                          )}

                          {q.status === 'ACCEPTED' && !txPaid && (
                            <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-[#181818]">
                              <button
                                type="button"
                                onMouseEnter={() => {
                                  void prefetchCheckoutParams(activeWalletKey)
                                }}
                                onFocus={() => {
                                  void prefetchCheckoutParams(activeWalletKey)
                                }}
                                onClick={() => setPayModalQuotation(q)}
                                className="rounded-lg bg-white text-black px-6 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer"
                              >
                                Open Checkout &amp; Pay with Freighter
                              </button>
                              <button
                                type="button"
                                disabled={trustlineBusyId === q.id}
                                onClick={() => void handleAuthorizeTrustlineDirect(q)}
                                className="rounded-lg border border-[#333333] px-4 py-2.5 text-xs text-[#CCCCCC] hover:text-white hover:border-white transition-colors cursor-pointer"
                              >
                                {trustlineBusyId === q.id
                                  ? 'Authorizing...'
                                  : 'Authorize Digital Certificate (Trustline)'}
                              </button>
                            </div>
                          )}

                          {txPaid && q.transaction && (
                            <div className="border border-emerald-800/60 bg-emerald-950/25 p-4 rounded-lg flex flex-wrap items-center justify-between gap-3 text-xs">
                              <div>
                                <span className="text-emerald-300 font-medium block">
                                  Order {q.transaction.orderId} · COMPLETED &amp; Certificate VERIFIED
                                </span>
                                <span className="text-[11px] text-[#A3A3A3] font-mono">
                                  Settlement: {q.transaction.settlementStatus} · COA:{' '}
                                  {q.artwork.certificate?.status || 'VERIFIED'}
                                </span>
                              </div>
                                <div className="flex flex-wrap items-center gap-2">
                                {certExplorer && (
                                  <a
                                    href={certExplorer}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-700/70 px-3 py-1.5 text-[11px] text-emerald-200 hover:text-white"
                                  >
                                    <span>Stellar Explorer</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFlowModalState({
                                      isOpen: true,
                                      initialQuotation: q,
                                    })
                                  }
                                  className="rounded-lg border border-[#333333] px-4 py-1.5 text-[11px] text-white hover:border-white transition-colors cursor-pointer"
                                >
                                  Open Split Modal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => navigateToTab('galleries')}
                                  className="rounded-lg bg-white text-black px-3 py-1.5 text-[11px] font-medium hover:bg-[#E2E2E2] cursor-pointer"
                                >
                                  View in Galleries →
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })
                  )}
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Full-width Drafts & Ongoing Quotations Header + Filter Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-4 border border-[#242424] bg-[#121212] rounded-xl px-5 py-4">
                    <div>
                      <h3 className="text-xs uppercase tracking-[0.2em] text-white">
                        DRAFTS &amp; ONGOING QUOTATIONS
                      </h3>
                      <p className="text-[11px] text-[#737373] mt-1">
                        {outgoingSummary.drafts} saved as draft · {outgoingSummary.ongoing} active ongoing · {outgoingSummary.closed} closed
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {(
                        [
                          { key: 'ALL' as const, label: `All (${outgoingQuotations.length})` },
                          { key: 'DRAFT' as const, label: `Drafts (${outgoingSummary.drafts})` },
                          {
                            key: 'ONGOING' as const,
                            label: `Ongoing (${outgoingSummary.ongoing})`,
                          },
                          {
                            key: 'CLOSED' as const,
                            label: `Closed (${outgoingSummary.closed})`,
                          },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setOutgoingFilter(tab.key)}
                          className={`px-3.5 py-1.5 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                            outgoingFilter === tab.key
                              ? 'bg-white text-black border-white font-medium'
                              : 'bg-[#0B0B0B] border-[#242424] text-[#888888] hover:text-white hover:border-[#444444]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Clean Empty State vs Full-Width Quotation List */}
                  {visibleOutgoingQuotations.length === 0 ? (
                    <div className="border border-[#242424] bg-[#121212] rounded-xl p-10 sm:p-12 text-center space-y-4">
                      <p className="text-sm font-light text-[#CCCCCC]">
                        {outgoingQuotations.length === 0
                          ? 'No drafts or ongoing quotations yet.'
                          : 'No quotations match the selected filter.'}
                      </p>
                      <p className="text-xs text-[#737373] max-w-md mx-auto leading-relaxed">
                        {outgoingQuotations.length === 0
                          ? 'Use Create Quotation to draft a private secondary market offer or send one directly to a registered Collector.'
                          : 'Switch filter tabs or create a new Collector quotation.'}
                      </p>
                      {outgoingQuotations.length === 0 ? (
                        <button
                          type="button"
                          disabled={unlockedOwnedArtworks.length === 0}
                          onClick={() =>
                            setFlowModalState({
                              isOpen: true,
                              initialArtwork: unlockedOwnedArtworks[0] || null,
                              initialQuotation: null,
                              initialMode: 'create',
                            })
                          }
                          className="inline-flex items-center gap-2 rounded-full bg-white text-black px-5 py-2.5 text-xs font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-40"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Create Quotation</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setOutgoingFilter('ALL')}
                          className="inline-flex items-center rounded-full border border-[#333333] px-4 py-2 text-xs text-white hover:border-white transition-colors cursor-pointer"
                        >
                          View All Quotations
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {visibleOutgoingQuotations.map((q) => {
                        const outExplorer = buildStellarExpertTxUrl(
                          q.transaction?.certificateTxHash || q.transaction?.stellarTxHash,
                          stellarConfig.explorerTxBaseUrl
                        )
                        const isDraft = q.status === 'DRAFT'
                        const isRowBusy = busyQuotation && busyQuotationId === q.id

                        return (
                          <div
                            key={q.id}
                            className="border border-[#242424] bg-[#121212] rounded-xl p-5 sm:p-6 space-y-5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-4">
                              <div className="flex items-start gap-4 min-w-0">
                                <div className="th-art-mat bg-white p-1.5 w-16 h-14 shrink-0 flex items-center justify-center">
                                  <img
                                    src={resolveMediaUrl(q.artwork.imageUrl)}
                                    alt={q.artwork.title}
                                    className="max-h-full max-w-full object-contain"
                                  />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-xs text-white">
                                      {q.quotationCode}
                                    </span>
                                    <span
                                      className={`px-2.5 py-0.5 rounded-lg border text-[10px] font-mono uppercase tracking-wider ${getQuotationBadgeClass(
                                        q.status
                                      )}`}
                                    >
                                      {q.status}
                                    </span>
                                  </div>
                                  <h4 className="text-base font-light text-white mt-1">
                                    {q.artwork.title}
                                  </h4>
                                  <p className="text-xs text-[#888888] mt-0.5">
                                    {q.artwork.artist?.name || 'Tove Heritage Artist'} · Buyer:{' '}
                                    <span className="text-[#CCCCCC]">{q.buyer.fullName}</span> (
                                    {q.buyer.email}) · Expires {formatShortDate(q.expirationDate)}
                                  </p>
                                </div>
                              </div>

                              <div className="text-left sm:text-right shrink-0">
                                <span className="block text-[10px] uppercase tracking-[0.16em] text-[#737373]">
                                  Total Buyer Payment
                                </span>
                                <span className="block text-base font-mono font-medium text-white tabular-nums mt-0.5">
                                  {formatUsdc(Number(q.totalPayment))} {q.currency}
                                </span>
                                <span className="block text-[11px] font-mono text-[#737373]">
                                  Artwork {formatUsdc(Number(q.agreedPrice))} {q.currency}
                                </span>
                              </div>
                            </div>

                            {isDraft && (
                              <div className="border border-[#262626] bg-[#0B0B0B] rounded-lg px-3.5 py-2.5 text-[11px] text-[#A3A3A3]">
                                Saved as Draft — not visible to the buyer yet. Edit details or send to buyer when ready.
                              </div>
                            )}

                            <QuotationBreakdownTable
                              breakdown={extractBreakdownFromQuotation(q)}
                              compact
                            />

                            {q.additionalTerms && (
                              <p className="text-xs text-[#A3A3A3] border-t border-[#181818] pt-3">
                                <strong className="text-[#737373] font-normal uppercase text-[10px] mr-2">
                                  Terms:
                                </strong>
                                {q.additionalTerms}
                              </p>
                            )}

                            {q.transaction?.paymentStatus === 'PAYMENT_VERIFIED' && (
                              <div className="flex flex-wrap items-center justify-between gap-2 p-3 border border-emerald-700/50 bg-emerald-950/25 text-[11px] rounded-lg">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-2 py-0.5 rounded-lg border border-emerald-700/60 bg-emerald-950/50 text-emerald-300 text-[10px] uppercase font-mono">
                                    COMPLETED · CERTIFICATE VERIFIED
                                  </span>
                                  <span className="text-[#CCCCCC] font-mono">
                                    Order {q.transaction.orderId}
                                  </span>
                                </div>
                                {outExplorer && (
                                  <a
                                    href={outExplorer}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-emerald-300 underline hover:text-white"
                                  >
                                    <span>Explorer</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#181818]">
                              {isDraft ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyQuotation}
                                    onClick={() => void handleManageOutgoingQuotation(q.id, 'SEND')}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-white text-black px-4 py-2 text-[11px] font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <Send className="w-3 h-3" />
                                    <span>{isRowBusy ? 'Sending...' : 'Send to Buyer'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={busyQuotation}
                                    onClick={() =>
                                      setFlowModalState({
                                        isOpen: true,
                                        initialArtwork: q.artwork,
                                        initialQuotation: q,
                                        initialMode: 'edit-draft',
                                      })
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#383838] px-4 py-2 text-[11px] text-white hover:border-white transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>Edit Draft</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={busyQuotation}
                                    onClick={() => void handleDeleteDraftQuotation(q)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-900/70 px-4 py-2 text-[11px] text-red-300 hover:border-red-500 transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>{isRowBusy ? 'Deleting...' : 'Delete'}</span>
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFlowModalState({
                                        isOpen: true,
                                        initialQuotation: q,
                                        initialMode: 'view',
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-white/50 px-4 py-1.5 text-[11px] text-white hover:bg-white hover:text-black transition-colors cursor-pointer"
                                  >
                                    <span>Open Flow Modal</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyText(
                                        q.id,
                                        `${window.location.origin}/quotations/${q.quotationCode}`
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#333333] px-3.5 py-1.5 text-[11px] text-[#CCCCCC] hover:text-white cursor-pointer"
                                  >
                                    {copiedKey === q.id ? (
                                      <Check className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>{copiedKey === q.id ? 'Copied Link' : 'Copy Link'}</span>
                                  </button>

                                  {q.status === 'SENT' && (
                                    <button
                                      type="button"
                                      disabled={busyQuotation}
                                      onClick={() =>
                                        void handleManageOutgoingQuotation(q.id, 'CANCEL')
                                      }
                                      className="rounded-lg border border-red-800/70 px-3.5 py-1.5 text-[11px] text-red-300 hover:border-red-500 cursor-pointer disabled:opacity-50"
                                    >
                                      Cancel Quotation
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* PROFILE & SELF-SERVICE ACCOUNT SECURITY (profile-v5 design) */}
          {activeTab === 'profile' && (
            <ProfileSecurityView saveBarLeftOffsetClassName="left-0 lg:left-72" />
          )}
        </main>
      </div>

      {/* Tablet (md to lg) My Vault Slide-Over Drawer (desktop uses sidebar; mobile uses Dynamic Island) */}
      {mobileDrawerOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="My Vault Navigation Drawer"
            className="th-modal-backdrop hidden md:flex lg:hidden fixed inset-0 z-50 overflow-hidden overscroll-none bg-black/80 backdrop-blur-sm"
            onClick={() => setMobileDrawerOpen(false)}
          >
            <aside
              onClick={(e) => e.stopPropagation()}
              className="w-[300px] max-w-[85vw] h-[100dvh] bg-[#121212] border-r border-[#242424] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="shrink-0 flex items-center justify-between px-6 py-5 border-b border-[#242424]">
                <h2 className="font-serif text-[24px] leading-none font-normal tracking-tight text-white">
                  My Vault
                </h2>
                <div className="flex items-center gap-2">
                  <ThemeToggleSwitch />
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(false)}
                    aria-label="Close My Vault navigation drawer"
                    className="w-8 h-8 rounded-lg border border-[#242424] flex items-center justify-center text-[#A3A3A3] hover:text-white hover:border-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5"
              >
                <div className="flex flex-col items-center text-center">
                  <div
                    aria-hidden="true"
                    style={{
                      background: 'radial-gradient(circle at 35% 30%, #3a3a3a, #121212)',
                    }}
                    className="th-photo-scrim th-photo-keep w-16 h-16 rounded-full border border-[#2C2C2C] flex items-center justify-center font-mono text-base tracking-[0.06em] text-[#f2f2f2] select-none"
                  >
                    {collectorInitials}
                  </div>
                  <p className="text-sm font-medium text-white mt-3 max-w-full truncate">
                    {user?.fullName || user?.username || 'Collector'}
                  </p>
                  <div className="mt-3 w-full rounded-xl border border-[#242424] bg-[#0B0B0B] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left">
                    <div className="min-w-0">
                      <span className="block text-[9px] uppercase tracking-[0.16em] text-[#666666]">
                        WALLET ADDRESS
                      </span>
                      <span className="block font-mono text-[11px] text-[#CCCCCC] truncate mt-0.5">
                        {activeWalletKey ? shortenStellarKey(activeWalletKey) : 'Not Connected'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={!activeWalletKey}
                      onClick={() =>
                        activeWalletKey && handleCopyText('drawer-wallet', activeWalletKey)
                      }
                      aria-label="Copy Stellar wallet address"
                      className="p-1.5 rounded-lg text-[#888888] hover:text-white transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
                    >
                      {copiedKey === 'drawer-wallet' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <nav className="mt-6 space-y-1.5" aria-label="Mobile My Vault Navigation">
                  {SIDEBAR_ITEMS.map((item) => {
                    const Icon = item.icon
                    const isActive = activeTab === item.id
                    const showBadge = item.id === 'quotation' && pendingActionCount > 0
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          navigateToTab(item.id)
                          setMobileDrawerOpen(false)
                        }}
                        className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-xs rounded-r-lg transition-all cursor-pointer ${
                          isActive
                            ? 'bg-gradient-to-r from-white/15 via-white/5 to-transparent border-l-2 border-white text-white font-medium'
                            : 'border-l-2 border-transparent text-[#8C8C8C] hover:text-white hover:bg-white/[0.03] font-light'
                        }`}
                      >
                        <span className="inline-flex items-center gap-3">
                          <Icon className="w-4 h-4 shrink-0 stroke-[1.5]" />
                          <span>{item.label}</span>
                        </span>
                        {showBadge && (
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded-full bg-white text-black font-semibold">
                            {pendingActionCount}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </nav>
              </div>

              <div className="shrink-0 px-6 py-5 border-t border-[#181818] text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false)
                    logout()
                  }}
                  className="text-[#737373] hover:text-white transition-colors cursor-pointer"
                >
                  Sign Out
                </button>
              </div>
            </aside>
          </div>,
          document.body
        )}

      {/* Mobile Dynamic Island Bottom Menu (< md) */}
      <MobileDynamicIsland
        layoutId="vault-island-active-pill"
        ariaLabel="My Vault mobile navigation"
        expandButtonLabel="Open My Vault secondary options"
        hidden={
          flowModalState.isOpen ||
          Boolean(payModalQuotation) ||
          Boolean(certPreviewWork)
        }
        items={
          SIDEBAR_ITEMS.map((item): DynamicIslandNavItem => ({
            id: item.id,
            label: item.label,
            icon: item.icon,
            to: TAB_ROUTE_MAP[item.id],
            active: activeTab === item.id,
            badge:
              item.id === 'quotation' && pendingActionCount > 0
                ? pendingActionCount
                : undefined,
          }))
        }
        renderExpanded={(close) => (
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center gap-3 px-2 py-2 rounded-xl bg-[#161616] border border-[#242424]">
              <div
                aria-hidden="true"
                style={{
                  background: 'radial-gradient(circle at 35% 30%, #3a3a3a, #121212)',
                }}
                className="th-photo-scrim th-photo-keep w-10 h-10 rounded-full border border-[#2C2C2C] flex items-center justify-center font-mono text-xs text-[#f2f2f2] shrink-0 select-none"
              >
                {collectorInitials}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-white truncate">
                  {user?.fullName || user?.username || 'Collector'}
                </p>
                <p className="text-[10px] font-mono text-[#888888] truncate">
                  {activeWalletKey ? shortenStellarKey(activeWalletKey) : 'Not Connected'}
                </p>
              </div>
              {activeWalletKey && (
                <button
                  type="button"
                  onClick={() => handleCopyText('island-wallet', activeWalletKey)}
                  aria-label="Copy Stellar wallet address"
                  className="p-1.5 rounded-lg text-[#888888] hover:text-white cursor-pointer shrink-0"
                >
                  {copiedKey === 'island-wallet' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>

            <div className="space-y-1">
              {walletConnected && activeWalletKey ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[#242424] bg-[#161616]">
                  <div className="min-w-0">
                    <span className="block text-[9px] uppercase tracking-[0.14em] text-emerald-400">
                      Stellar Wallet Connected
                    </span>
                    <span className="block text-[11px] font-mono text-white truncate">
                      {shortenStellarKey(activeWalletKey)}
                      {xlmBalance ? ` · ${xlmBalance} XLM` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      disconnectWallet()
                      close()
                    }}
                    className="px-2.5 py-1 rounded-lg border border-white/20 text-[10px] text-[#CCCCCC] hover:text-white hover:border-white cursor-pointer shrink-0"
                  >
                    Disconnect
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={walletConnecting}
                  onClick={() => {
                    void connectWallet()
                      .then(() => close())
                      .catch(() => {})
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[#D4D4D4] hover:bg-white/10 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Wallet className="w-4 h-4 stroke-[1.75]" />
                    <span>
                      {walletConnecting ? 'Connecting Freighter...' : 'Connect Stellar Wallet'}
                    </span>
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  close()
                  logout()
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-red-300 hover:bg-red-950/40 hover:text-red-200 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 stroke-[1.75]" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        )}
      />

      {certPreviewWork && (
        <CertificateModal
          isOpen={Boolean(certPreviewWork)}
          onClose={() => setCertPreviewWork(null)}
          artworkTitle={certPreviewWork.title}
          artworkId={certPreviewWork.id}
          artistName={certPreviewWork.artist?.name || 'Tove Artist'}
          currentOwnerLabel={user?.fullName}
          imageUrl={certPreviewWork.imageUrl}
          certificate={certPreviewWork.certificate}
        />
      )}

      <StellarPaymentModal
        isOpen={Boolean(payModalQuotation)}
        onClose={() => setPayModalQuotation(null)}
        quotation={payModalQuotation}
        onPaymentVerified={(verifiedTx) => {
          const quotationRef =
            payModalQuotation ||
            quotations.find((q) => q.id === verifiedTx.quotationId) ||
            null
          if (userId && quotationRef) {
            const snap = applyOptimisticPaymentVerified(
              userId,
              quotationRef,
              verifiedTx
            )
            if (snap) {
              applyDashboardSnapshot(
                snap.quotations,
                snap.portfolio,
                snap.transactions
              )
            } else {
              setQuotations((prev) =>
                prev.map((q) =>
                  q.id === quotationRef.id
                    ? { ...q, status: 'COMPLETED', transaction: verifiedTx }
                    : q
                )
              )
            }
            // Immediately invalidate gallery/entitlement/wallet/quotations/artwork caches and force fresh authoritative sync
            void invalidateAndRefetchOwnershipCaches({
              userId,
              artworkId: quotationRef.artworkId,
              artistSlug: quotationRef.artwork.artist?.slug,
            })
              .then((fresh) => {
                if (fresh) {
                  applyDashboardSnapshot(
                    fresh.quotations,
                    fresh.portfolio,
                    fresh.transactions
                  )
                }
              })
              .catch(() => {})
          }
          setActionNotice(
            `Order ${verifiedTx.orderId} COMPLETED on Stellar Testnet. Ownership & VERIFIED Digital Certificate added to My Vault.`
          )
        }}
      />

      {(canCreateQuotation || Boolean(flowModalState.initialQuotation)) && (
        <QuotationFlowModal
          isOpen={flowModalState.isOpen}
          onClose={() => setFlowModalState({ isOpen: false })}
          availableArtworks={unlockedOwnedArtworks}
          initialArtwork={flowModalState.initialArtwork}
          initialQuotation={flowModalState.initialQuotation}
          initialMode={flowModalState.initialMode}
          onQuotationCreated={(created) => {
            if (canCreateQuotation) {
              setQuoteSubTab('outgoing')
            }
            setActionNotice(
              created.status === 'DRAFT'
                ? `Draft ${created.quotationCode} saved (not sent to buyer).`
                : `Quotation ${created.quotationCode} sent to ${created.buyer.email}.`
            )
            if (userId) {
              const snap = applyOptimisticQuotation(userId, created)
              if (snap) {
                applyDashboardSnapshot(snap.quotations, snap.portfolio, snap.transactions)
                return
              }
            }
            setQuotations((prev) => [created, ...prev.filter((q) => q.id !== created.id)])
          }}
          onQuotationUpdated={(updated) => {
            setActionNotice(
              updated.status === 'SENT'
                ? `Quotation ${updated.quotationCode} sent to ${updated.buyer.email}.`
                : `Draft ${updated.quotationCode} updated.`
            )
            if (userId) {
              const snap = applyOptimisticQuotation(userId, updated)
              if (snap) {
                applyDashboardSnapshot(snap.quotations, snap.portfolio, snap.transactions)
                return
              }
            }
            setQuotations((prev) => prev.map((q) => (q.id === updated.id ? updated : q)))
          }}
        onPaymentVerified={async (verifiedTx, updatedQuotation) => {
          if (userId) {
            const snap = applyOptimisticPaymentVerified(
              userId,
              updatedQuotation,
              verifiedTx
            )
            if (snap) {
              applyDashboardSnapshot(snap.quotations, snap.portfolio, snap.transactions)
            }
            const fresh = await invalidateAndRefetchOwnershipCaches({
              userId,
              artworkId: updatedQuotation.artworkId,
              artistSlug: updatedQuotation.artwork.artist?.slug,
            }).catch(() => null)
            if (fresh) {
              applyDashboardSnapshot(fresh.quotations, fresh.portfolio, fresh.transactions)
            }
          }
          setActionNotice(
            `Order ${verifiedTx.orderId} COMPLETED on Stellar Testnet. Ownership & VERIFIED Digital Certificate added to My Vault.`
          )
        }}
        />
      )}
    </div>
  )
}
