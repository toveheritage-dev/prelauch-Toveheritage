import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Handshake,
  LayoutGrid,
  List,
  Lock,
  LogOut,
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
import { useTheme } from '../context/useTheme'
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
import CertificateModal from '../components/CertificateModal'
import StellarPaymentModal from '../components/StellarPaymentModal'
import QuotationFlowModal from '../components/QuotationFlowModal'
import QuotationBreakdownTable from '../components/QuotationBreakdownTable'
import MobileDynamicIsland, {
  type DynamicIslandNavItem,
} from '../components/MobileDynamicIsland'
import ProfileSecurityView from '../components/ProfileSecurityView'
import EntitlementView from '../components/EntitlementView'
import VaultWalletView from '../components/VaultWalletView'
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

function getUsernameInitials(
  username?: string | null,
  email?: string | null
): string {
  const candidate = (username || email?.split('@')[0] || '')
    .trim()
    .replace(/^@+/, '')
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

/** Format average holding period into adaptive singular/plural day, month, or year units. */
function formatHoldingPeriod(avgDays: number | null): string {
  if (avgDays === null || !Number.isFinite(avgDays)) {
    return '—'
  }

  const safeDays = Math.max(0, avgDays)

  // 1 year or more -> "year" / "years"
  if (safeDays >= 365) {
    const years = Number((safeDays / 365).toFixed(1))
    const formattedYears = Number.isInteger(years) ? years.toString() : years.toFixed(1)
    return `${formattedYears} ${years === 1 ? 'year' : 'years'}`
  }

  // Under 1 year, at least 1 month -> "month" / "months"
  if (safeDays >= 30) {
    const months = Math.min(11, Math.floor(safeDays / 30))
    return `${months} ${months === 1 ? 'month' : 'months'}`
  }

  // Under 1 month -> "day" / "days"
  const days = Math.floor(safeDays)
  return `${days} ${days === 1 ? 'day' : 'days'}`
}

export default function DashboardPage({ defaultTab = 'galleries' }: DashboardPageProps) {
  const { user, logout } = useAuth()
  const { theme } = useTheme()
  const {
    connected: walletConnected,
    linkedAddress,
    xlmBalance,
    stellarConfig,
    authorizeCertificateTrustline,
    prefetchCheckoutParams,
  } = useStellarWallet()

  const activeWalletKey = linkedAddress

  const location = useLocation()
  const navigate = useNavigate()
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
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('th_vault_sidebar_collapsed') === 'true'
    } catch {
      return false
    }
  })
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const toggleSidebarCollapse = useCallback(() => {
    setIsCollapsed((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem('th_vault_sidebar_collapsed', String(next))
      } catch {
        // Ignore storage restrictions
      }
      return next
    })
  }, [])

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
  const [openGalleryMenu, setOpenGalleryMenu] = useState<'artist' | 'status' | 'sort' | null>(
    null
  )
  const galleryFilterRowRef = useRef<HTMLDivElement | null>(null)
  const [expandedProvenanceId, setExpandedProvenanceId] = useState<string | null>(null)
  const [expandedListIds, setExpandedListIds] = useState<Set<string>>(() => new Set())

  const toggleListRowExpanded = (workId: string) => {
    setExpandedListIds((prev) => {
      const next = new Set(prev)
      if (next.has(workId)) next.delete(workId)
      else next.add(workId)
      return next
    })
  }

  useEffect(() => {
    if (!openGalleryMenu) return
    const handleOutside = (event: MouseEvent) => {
      if (
        galleryFilterRowRef.current &&
        !galleryFilterRowRef.current.contains(event.target as Node)
      ) {
        setOpenGalleryMenu(null)
      }
    }
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenGalleryMenu(null)
    }
    window.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleEsc)
    return () => {
      window.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleEsc)
    }
  }, [openGalleryMenu])

  // Certificate preview modal
  const [certPreviewWork, setCertPreviewWork] = useState<ApiArtwork | null>(null)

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
        avgHoldingPeriod: formatHoldingPeriod(null),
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
        avgHoldingPeriod: formatHoldingPeriod(null),
        lastAcquisition: '—',
      }
    }

    const totalDays = timestamps.reduce(
      (sum, ms) => sum + Math.max(0, (referenceNowMs - ms) / (1000 * 60 * 60 * 24)),
      0
    )
    const avgDays = totalDays / timestamps.length
    const avgHoldingPeriod = formatHoldingPeriod(avgDays)

    const latestMs = Math.max(...timestamps)
    const lastAcquisition = Number.isFinite(latestMs)
      ? formatShortDate(new Date(latestMs).toISOString())
      : '—'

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

  const collectorUsername =
    user?.username?.trim() || user?.email?.split('@')[0] || 'collector'
  const collectorInitials = getUsernameInitials(user?.username, user?.email)
  const activeTabLabel =
    SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label || 'Galleries'

  return (
    <div
      style={{ backgroundColor: 'var(--mv-bg)', color: 'var(--mv-fg)' }}
      className="th-vault-shell min-h-screen flex flex-col md:flex-row"
    >
      {/* Left Sidebar (Desktop >= md) */}
      <aside
        style={{
          backgroundColor: 'var(--mv-bg)',
          borderRight: '1px solid var(--mv-line)',
        }}
        className={`th-mv-motion hidden md:flex ${
          isCollapsed ? 'w-[72px] px-3' : 'w-[240px] px-5'
        } py-6 flex-col justify-between shrink-0 sticky top-0 h-screen transition-[width,padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] z-40`}
      >
        <button
          type="button"
          onClick={toggleSidebarCollapse}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!isCollapsed}
          className="th-mv-collapse-btn hidden md:flex items-center justify-center absolute -right-3.5 top-7 z-30 w-7 h-7 rounded-full cursor-pointer transition-all duration-200"
        >
          <ChevronRight
            className={`w-3.5 h-3.5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isCollapsed ? 'rotate-0' : 'rotate-180'
            }`}
          />
        </button>

        <div>
          <div
            className={`th-mv-motion flex items-center transition-all duration-300 ${
              isCollapsed ? 'justify-center gap-0' : 'justify-between gap-2'
            }`}
          >
            <h2
              style={{ color: 'var(--mv-fg-title)' }}
              className={`th-mv-motion text-[13px] font-medium tracking-[0.01em] leading-none whitespace-nowrap overflow-hidden transition-all duration-300 ${
                isCollapsed
                  ? 'opacity-0 max-w-0 max-h-0 pointer-events-none'
                  : 'opacity-100 max-w-[140px] max-h-6'
              }`}
            >
              My Vault
            </h2>
            <div className="shrink-0">
              <ThemeToggleSwitch />
            </div>
          </div>

          <div
            style={{ borderBottom: '1px solid var(--mv-line)' }}
            className="mt-5 pb-4 flex flex-col items-center text-center"
          >
            <div
              aria-hidden="true"
              style={{
                background: 'radial-gradient(circle at 30% 25%, #323232 0%, #161616 100%)',
                borderColor: 'var(--mv-line)',
              }}
              className={`th-mv-motion th-photo-scrim th-photo-keep rounded-full mx-auto flex items-center justify-center border font-normal tracking-[0.04em] text-white/90 select-none transition-all duration-300 ${
                isCollapsed ? 'w-10 h-10 text-[13px]' : 'w-14 h-14 text-[18px]'
              }`}
            >
              {collectorInitials}
            </div>

            <div
              className={`th-mv-motion w-full whitespace-nowrap overflow-hidden transition-all duration-200 ${
                isCollapsed
                  ? 'opacity-0 max-h-0 mt-0 pointer-events-none'
                  : 'opacity-100 max-h-28 mt-3'
              }`}
            >
              <p
                style={{ color: 'var(--mv-fg)' }}
                className="text-[13px] font-medium max-w-full truncate"
              >
                {collectorUsername}
              </p>

              <div className="mt-5 w-full text-left">
                <span
                  style={{ color: 'var(--mv-fg-micro)' }}
                  className="block text-[9px] uppercase tracking-[0.12em] font-normal"
                >
                  WALLET ADDRESS
                </span>
                <div className="flex items-center justify-between gap-2 mt-1">
                  <span
                    style={{ color: 'var(--mv-fg-key)' }}
                    className="block font-mono text-[11px] truncate"
                  >
                    {activeWalletKey ? shortenStellarKey(activeWalletKey) : 'Not connected'}
                  </span>
                  <button
                    type="button"
                    tabIndex={isCollapsed ? -1 : 0}
                    disabled={!activeWalletKey}
                    onClick={() =>
                      activeWalletKey && handleCopyText('sidebar-wallet', activeWalletKey)
                    }
                    aria-label="Copy Stellar wallet address"
                    style={{ color: 'var(--mv-fg-muted)' }}
                    className="p-0.5 hover:opacity-100 opacity-90 transition-opacity cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
                  >
                    {copiedKey === 'sidebar-wallet' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <nav className="mt-5 flex flex-col gap-1.5" aria-label="My Vault Navigation">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon
              const isActive = activeTab === item.id
              const showBadge = item.id === 'quotation' && pendingActionCount > 0
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateToTab(item.id)}
                  aria-label={isCollapsed ? item.label : undefined}
                  className={`th-mv-nav-item group relative ${
                    isActive ? 'th-vault-nav-active font-medium' : 'font-normal'
                  } flex items-center transition-all duration-200 ease-out cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/40 ${
                    isCollapsed
                      ? 'w-[38px] h-[38px] mx-auto px-0 py-0 justify-center rounded-[12px]'
                      : 'justify-between w-full px-4 py-[11px] min-h-[42px] rounded-[14px]'
                  }`}
                >
                  <span
                    className={`flex items-center min-w-0 ${
                      isCollapsed ? 'justify-center gap-0' : 'gap-3.5'
                    }`}
                  >
                    <Icon
                      strokeWidth={1.6}
                      className="th-mv-nav-icon w-[17px] h-[17px] shrink-0 transition-all duration-200 ease-out"
                    />
                    <span
                      className={`th-mv-nav-label font-sans text-[13.5px] leading-none tracking-[-0.01em] whitespace-nowrap overflow-hidden transition-all duration-200 ${
                        isCollapsed ? 'w-0 opacity-0' : 'w-auto opacity-100'
                      }`}
                    >
                      {item.label}
                    </span>
                  </span>
                  {showBadge && (
                    <span
                      className={`th-mv-btn-solid rounded-full font-semibold flex items-center justify-center leading-none shrink-0 transition-all duration-200 ${
                        isCollapsed
                          ? 'absolute top-0.5 right-0.5 min-w-[15px] h-[15px] px-0.5 text-[8.5px]'
                          : 'min-w-[18px] h-[18px] px-1 text-[10px]'
                      }`}
                    >
                      {pendingActionCount}
                    </span>
                  )}
                  {isCollapsed && (
                    <span
                      role="tooltip"
                      className="th-mv-tooltip pointer-events-none absolute left-full ml-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-[6px] text-[11px] font-normal whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 z-50"
                    >
                      {item.label}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <div
          style={{
            borderTop: '1px solid var(--mv-line)',
            color: 'var(--mv-fg-sub)',
          }}
          className="pt-4 text-[12px]"
        >
          <button
            type="button"
            onClick={logout}
            aria-label={isCollapsed ? 'Sign Out' : undefined}
            className={`th-mv-nav-item group relative flex items-center transition-all duration-200 ease-out cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/40 ${
              isCollapsed
                ? 'w-[38px] h-[38px] mx-auto px-0 py-0 justify-center rounded-[12px]'
                : 'gap-3.5 w-full px-4 py-[11px] min-h-[42px] rounded-[14px]'
            }`}
          >
            <LogOut
              strokeWidth={1.6}
              className="th-mv-nav-icon w-[17px] h-[17px] shrink-0 transition-all duration-200 ease-out"
            />
            <span
              className={`th-mv-nav-label font-sans text-[13.5px] leading-none tracking-[-0.01em] whitespace-nowrap overflow-hidden transition-all duration-200 ${
                isCollapsed ? 'w-0 opacity-0' : 'w-auto opacity-100'
              }`}
            >
              Sign Out
            </span>
            {isCollapsed && (
              <span
                role="tooltip"
                className="th-mv-tooltip pointer-events-none absolute left-full ml-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-[6px] text-[11px] font-normal whitespace-nowrap opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 z-50"
              >
                Sign Out
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="th-mv-motion flex-1 min-w-0 flex flex-col transition-all duration-300">
        <header
          style={{
            backgroundColor: 'var(--mv-bg)',
            borderBottom: '1px solid var(--mv-line)',
          }}
          className={`px-4 sm:px-8 lg:px-10 h-14 ${
            activeTab === 'galleries' || activeTab === 'wallet'
              ? 'flex md:hidden'
              : 'flex'
          } items-center justify-between gap-3 sticky top-0 z-30`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen((prev) => !prev)}
              aria-label={mobileDrawerOpen ? 'Close navigation sidebar' : 'Open navigation sidebar'}
              aria-expanded={mobileDrawerOpen}
              className="th-mv-collapse-btn flex md:hidden w-7 h-7 rounded-full items-center justify-center cursor-pointer shrink-0 mr-1 transition-all duration-200"
            >
              <ChevronRight
                className={`w-3.5 h-3.5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  mobileDrawerOpen ? 'rotate-180' : 'rotate-0'
                }`}
              />
            </button>
            <span
              style={{ color: 'var(--mv-fg-sub)' }}
              className="text-[12px] font-normal tracking-[0.01em] hidden sm:inline shrink-0"
            >
              My Vault
            </span>
            <span
              style={{ color: 'var(--mv-fg-sub)' }}
              className="text-[12px] hidden sm:inline shrink-0"
            >
              /
            </span>
            <h1
              style={{ color: 'var(--mv-fg)' }}
              className="text-[12px] font-medium tracking-[0.01em] truncate"
            >
              {activeTabLabel}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {activeTab === 'profile' ? (
              <span
                style={{ color: 'var(--mv-fg-micro)' }}
                className="font-mono text-[11px] uppercase tracking-[0.2em]"
              >
                Profile &amp; Security
              </span>
            ) : activeTab === 'wallet' ? (
              <button
                type="button"
                onClick={() => {
                  setEntitlementRefreshNonce((n) => n + 1)
                  void loadDashboardData(true)
                }}
                className="th-mv-btn-outline p-2 rounded-lg cursor-pointer"
                aria-label="Refresh My Vault data"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingData ? 'animate-spin' : ''}`} />
              </button>
            ) : null}
            <div className="md:hidden flex items-center">
              <ThemeToggleSwitch />
            </div>
          </div>
        </header>

        <main
          style={{ backgroundColor: 'var(--mv-bg)' }}
          className={`flex-1 ${
            activeTab === 'profile' || activeTab === 'entitlement'
              ? 'py-4 sm:py-6 pb-20 md:pb-12'
              : activeTab === 'galleries' || activeTab === 'wallet'
                ? 'px-4 sm:px-8 lg:px-10 py-6 md:pt-8 pb-28 md:pb-16 space-y-6'
                : 'px-4 sm:px-8 lg:px-10 py-6 pb-28 md:pb-16 space-y-6'
          }`}
        >
          {activeTab !== 'profile' && activeTab !== 'entitlement' && (
            <StellarNetworkAlert />
          )}

          {activeTab !== 'profile' &&
            activeTab !== 'entitlement' &&
            activeTab !== 'quotation' &&
            apiError && (
              <div className="border border-red-800/70 bg-red-950/40 rounded-xl px-4 py-3 text-xs text-red-300">
                {apiError}
              </div>
            )}

          {activeTab !== 'profile' &&
            activeTab !== 'entitlement' &&
            activeTab !== 'quotation' &&
            actionNotice && (
              <div className="border border-emerald-800/60 bg-emerald-950/30 rounded-xl px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{actionNotice}</span>
              </div>
            )}

          {/* TAB 1: GALLERIES (Open-Canvas 4-Column Editorial Header + Hairline Filter Bar) */}
          {activeTab === 'galleries' && (
            <div>
              {/* Open-Canvas Breadcrumb */}
              <nav
                aria-label="Breadcrumb"
                className="hidden md:flex items-center gap-2 font-sans text-[13px] mb-10"
              >
                <span
                  className={
                    theme === 'light'
                      ? 'text-[#0B0B0B]/45 font-normal'
                      : 'text-[#6E6E73] font-normal'
                  }
                >
                  My Vault
                </span>
                <span
                  className={
                    theme === 'light' ? 'text-[#0B0B0B]/30' : 'text-[#4A4A4E]'
                  }
                >
                  /
                </span>
                <span
                  className={
                    theme === 'light'
                      ? 'text-[#0B0B0B] font-medium'
                      : 'text-white font-medium'
                  }
                >
                  Galleries
                </span>
              </nav>

              {/* Strictly 4-Column Open-Canvas KPI Strip */}
              <div
                className={`bg-transparent grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-6 lg:gap-x-0 lg:divide-x ${
                  theme === 'light'
                    ? 'lg:divide-[#0B0B0B]/12'
                    : 'lg:divide-white/[0.10]'
                }`}
              >
                {[
                  {
                    label: 'TOTAL ARTISTS',
                    value: String(galleriesMetrics.totalArtists),
                    subtext: 'Across your collection',
                  },
                  {
                    label: 'TOTAL ARTWORKS',
                    value: String(galleriesMetrics.totalArtworks),
                    subtext: 'Across your collection',
                  },
                  {
                    label: 'AVG. HOLDING PERIOD',
                    value: galleriesMetrics.avgHoldingPeriod,
                    subtext: 'Weighted Average',
                  },
                  {
                    label: 'LAST ACQUISITION',
                    value: galleriesMetrics.lastAcquisition,
                    subtext: 'Latest acquisition',
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="lg:px-8 lg:first:pl-1 lg:last:pr-1 py-2.5 flex flex-col justify-between min-w-0"
                  >
                    <p
                      className={`font-sans text-[10.5px] font-medium uppercase tracking-[0.09em] ${
                        theme === 'light' ? 'text-[#0B0B0B]/50' : 'text-[#7A7A7E]'
                      }`}
                    >
                      {stat.label}
                    </p>
                    <p
                      className={`font-serif lining-nums tabular-nums text-[24px] sm:text-[28px] xl:text-[32px] font-normal leading-tight tracking-[-0.01em] whitespace-nowrap mt-3.5 ${
                        theme === 'light' ? 'text-[#0B0B0B]' : 'text-white'
                      }`}
                    >
                      {stat.value}
                    </p>
                    <p
                      className={`font-sans text-[11.5px] font-normal mt-3.5 ${
                        theme === 'light' ? 'text-[#0B0B0B]/45' : 'text-[#5A5A5E]'
                      }`}
                    >
                      {stat.subtext}
                    </p>
                  </div>
                ))}
              </div>

              {/* Single Full-Width Horizontal Hairline Divider */}
              <div
                className={`w-full border-b ${
                  theme === 'light' ? 'border-[#0B0B0B]/12' : 'border-white/[0.10]'
                } mt-8 mb-6`}
              />

              {/* Right-Aligned Hairline Pill Filter Bar & View Switcher */}
              <div
                ref={galleryFilterRowRef}
                className="flex flex-wrap items-center justify-end gap-2.5 mb-6"
              >
                {(
                  [
                    {
                      id: 'artist' as const,
                      ariaLabel: 'Filter by artist',
                      value: artistFilter,
                      display: artistFilter,
                      options: artistOptions.map((opt) => ({ value: opt, label: opt })),
                      onSelect: setArtistFilter,
                    },
                    {
                      id: 'status' as const,
                      ariaLabel: 'Filter by ASK status',
                      value: statusFilter,
                      display:
                        statusFilter === 'ACTIVE'
                          ? 'ASK Active'
                          : statusFilter === 'INACTIVE'
                            ? 'ASK Inactive'
                            : 'All Status',
                      options: [
                        { value: 'All Status', label: 'All Status' },
                        { value: 'ACTIVE', label: 'ASK Active' },
                        { value: 'INACTIVE', label: 'ASK Inactive' },
                      ],
                      onSelect: setStatusFilter,
                    },
                    {
                      id: 'sort' as const,
                      ariaLabel: 'Sort artworks',
                      value: sortOrder,
                      display: sortOrder,
                      options: [
                        { value: 'Sort: Newest', label: 'Sort: Newest' },
                        { value: 'Sort: Title A-Z', label: 'Sort: Title A-Z' },
                      ],
                      onSelect: setSortOrder,
                    },
                  ] as const
                ).map((menu) => {
                  const isMenuOpen = openGalleryMenu === menu.id
                  return (
                    <div key={menu.id} className="relative inline-block">
                      <button
                        type="button"
                        aria-label={menu.ariaLabel}
                        aria-haspopup="listbox"
                        aria-expanded={isMenuOpen}
                        onClick={() =>
                          setOpenGalleryMenu((prev) => (prev === menu.id ? null : menu.id))
                        }
                        className={`rounded-full px-4 py-2 text-[12px] font-sans transition-colors cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                          theme === 'light'
                            ? 'th-keep-light bg-white border border-[#0B0B0B]/15 hover:border-[#0B0B0B]/35 text-[#0B0B0B]/75 hover:text-[#0B0B0B]'
                            : 'bg-[#0E0E0E] border border-white/[0.12] hover:border-white/25 text-white/75 hover:text-white'
                        }`}
                      >
                        <span>{menu.display}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-150 ${
                            theme === 'light' ? 'text-[#0B0B0B]/45' : 'text-white/45'
                          } ${isMenuOpen ? 'rotate-180' : ''}`}
                        />
                      </button>

                      {isMenuOpen && (
                        <div
                          role="listbox"
                          aria-label={menu.ariaLabel}
                          className={`absolute right-0 top-[calc(100%+6px)] z-30 min-w-[168px] rounded-xl p-1 border shadow-lg ${
                            theme === 'light'
                              ? 'bg-white border-[#0B0B0B]/15'
                              : 'bg-[#0E0E0E] border-white/[0.12]'
                          }`}
                        >
                          {menu.options.map((opt) => {
                            const selected = menu.value === opt.value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                onClick={() => {
                                  menu.onSelect(opt.value)
                                  setOpenGalleryMenu(null)
                                }}
                                className={`w-full text-left px-3 py-1.5 rounded-lg text-[12px] font-sans cursor-pointer transition-colors ${
                                  selected
                                    ? theme === 'light'
                                      ? 'bg-[#0B0B0B]/10 text-[#0B0B0B] font-medium'
                                      : 'bg-white/[0.12] text-white font-medium'
                                    : theme === 'light'
                                      ? 'text-[#0B0B0B]/65 hover:bg-[#0B0B0B]/[0.04] hover:text-[#0B0B0B]'
                                      : 'text-white/65 hover:bg-white/[0.04] hover:text-white'
                                }`}
                              >
                                {opt.label}
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}

                <div
                  className={`inline-flex items-center gap-1 p-1 rounded-full border ${
                    theme === 'light'
                      ? 'bg-white border-[#0B0B0B]/15'
                      : 'bg-[#0E0E0E] border-white/[0.12]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                      viewMode === 'grid'
                        ? theme === 'light'
                          ? 'bg-[#0B0B0B]/12 text-[#0B0B0B]'
                          : 'bg-white/[0.16] text-white'
                        : theme === 'light'
                          ? 'bg-transparent text-[#0B0B0B]/40 hover:text-[#0B0B0B]/75'
                          : 'bg-transparent text-white/40 hover:text-white/75'
                    }`}
                    aria-label="Grid view"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                      viewMode === 'list'
                        ? theme === 'light'
                          ? 'bg-[#0B0B0B]/12 text-[#0B0B0B]'
                          : 'bg-white/[0.16] text-white'
                        : theme === 'light'
                          ? 'bg-transparent text-[#0B0B0B]/40 hover:text-[#0B0B0B]/75'
                          : 'bg-transparent text-white/40 hover:text-white/75'
                    }`}
                    aria-label="List view"
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Owned Collection Grid / List */}
              {filteredArtworks.length === 0 ? (
                <div className="th-mv-card rounded-none p-12 text-center space-y-3">
                  <p style={{ color: 'var(--mv-fg-muted)' }} className="text-sm font-light">
                    No artworks currently held in your My Vault collection.
                  </p>
                  <Link
                    to="/artists"
                    className="th-mv-btn-outline inline-block rounded-none px-5 py-2 text-xs uppercase tracking-wider"
                  >
                    Browse Public Exhibitions
                  </Link>
                </div>
              ) : viewMode === 'list' ? (
                <div
                  className={`border divide-y rounded-none ${
                    theme === 'light'
                      ? 'border-[#0B0B0B]/10 divide-[#0B0B0B]/10'
                      : 'border-white/[0.08] divide-white/[0.08]'
                  }`}
                >
                  {filteredArtworks.map((work) => {
                    const isListExpanded = expandedListIds.has(work.id)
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
                    const canShowQuotationBtn =
                      canCreateQuotation && !work.isLockedForTransaction
                    const acquiredDateLabel = formatShortDate(
                      work.acquisitionDate ||
                        work.certificate?.ownershipTransferDate ||
                        work.updatedAt
                    )

                    return (
                      <div key={work.id} className="w-full">
                        <button
                          type="button"
                          aria-expanded={isListExpanded}
                          onClick={() => toggleListRowExpanded(work.id)}
                          className={`w-full min-h-[46px] py-1.5 px-3 sm:px-4 flex items-center gap-3 text-left cursor-pointer transition-colors ${
                            theme === 'light'
                              ? 'hover:bg-black/[0.03]'
                              : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <img
                            src={resolveMediaUrl(work.imageUrl)}
                            alt={work.title}
                            loading="eager"
                            decoding="async"
                            className={`w-8 h-8 object-cover rounded-none shrink-0 border ${
                              theme === 'light'
                                ? 'border-[#0B0B0B]/15 bg-[#F0F0EC]'
                                : 'border-white/[0.12] bg-[#141414]'
                            }`}
                          />

                          <div className="flex-1 min-w-0 flex items-center justify-between gap-3 h-4 leading-4">
                            <div className="flex-1 min-w-0 flex items-center gap-1.5 leading-4 overflow-hidden">
                              <span
                                className={`text-[13px] font-medium leading-4 truncate ${
                                  theme === 'light' ? 'text-[#0B0B0B]' : 'text-white'
                                }`}
                              >
                                {work.title}
                              </span>
                              <span
                                className={`text-[12px] leading-4 shrink-0 tabular-nums ${
                                  theme === 'light' ? 'text-[#0B0B0B]/45' : 'text-white/45'
                                }`}
                              >
                                {work.year}
                              </span>
                              {work.artist?.name && (
                                <>
                                  <span
                                    aria-hidden="true"
                                    className={`hidden sm:inline text-[12px] leading-4 shrink-0 ${
                                      theme === 'light' ? 'text-[#0B0B0B]/30' : 'text-white/30'
                                    }`}
                                  >
                                    ·
                                  </span>
                                  <span
                                    className={`hidden sm:inline text-[12px] leading-4 truncate ${
                                      theme === 'light' ? 'text-[#0B0B0B]/55' : 'text-white/55'
                                    }`}
                                  >
                                    {work.artist.name}
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="shrink-0 flex items-center gap-3 leading-4">
                              <span
                                className={`h-4 px-2 inline-flex items-center rounded-none border text-[10px] font-medium leading-none tracking-wider uppercase whitespace-nowrap ${
                                  work.isLockedForTransaction
                                    ? theme === 'light'
                                      ? 'border-amber-600/35 bg-amber-500/10 text-amber-700'
                                      : 'border-amber-500/30 bg-amber-950/40 text-amber-400/90'
                                    : work.askStatus === 'ACTIVE'
                                      ? theme === 'light'
                                        ? 'border-emerald-600/30 bg-emerald-50 text-emerald-700'
                                        : 'border-emerald-500/30 bg-emerald-950/40 text-emerald-400/90'
                                      : theme === 'light'
                                        ? 'border-[#0B0B0B]/15 text-[#0B0B0B]/55'
                                        : 'border-white/[0.14] text-white/55'
                                }`}
                              >
                                {work.isLockedForTransaction ? 'SETTLEMENT' : work.askStatus}
                              </span>

                              <span
                                className={`hidden md:inline font-mono text-[11px] leading-4 whitespace-nowrap ${
                                  theme === 'light' ? 'text-[#0B0B0B]/45' : 'text-white/40'
                                }`}
                              >
                                {work.certificate?.certificateId || acquiredDateLabel}
                              </span>

                              <ChevronDown
                                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                                  theme === 'light' ? 'text-[#0B0B0B]/45' : 'text-white/40'
                                } ${isListExpanded ? 'rotate-180' : ''}`}
                              />
                            </div>
                          </div>
                        </button>

                        {isListExpanded && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className={`px-3 sm:px-4 py-4 border-t space-y-4 ${
                              theme === 'light'
                                ? 'border-[#0B0B0B]/10 bg-[#F4F4F0]/55'
                                : 'border-white/[0.06] bg-white/[0.015]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-none border text-[9px] font-medium tracking-[0.08em] uppercase whitespace-nowrap ${
                                    work.isLockedForTransaction
                                      ? 'border-amber-500/25 bg-amber-950/40 text-amber-400/90'
                                      : 'border-emerald-500/25 bg-emerald-950/40 text-emerald-400/90'
                                  }`}
                                >
                                  {ownershipBadgeText}
                                </span>
                                {isCertPending && (
                                  <span
                                    style={{
                                      border: '1px solid var(--mv-border)',
                                      color: 'var(--mv-fg-muted)',
                                    }}
                                    className="inline-block px-2 py-0.5 rounded-none text-[9px] font-medium tracking-[0.08em] uppercase"
                                  >
                                    CERTIFICATE PENDING
                                  </span>
                                )}
                              </div>

                              <Link
                                to={`/artworks/${work.id}`}
                                onMouseEnter={() => prefetchArtwork(work.id)}
                                onClick={(e) => e.stopPropagation()}
                                style={{ color: 'var(--mv-fg-muted)' }}
                                className="text-[11px] hover:underline underline-offset-4 whitespace-nowrap"
                              >
                                View Artwork Page →
                              </Link>
                            </div>

                            <div
                              className={`grid grid-cols-1 md:grid-cols-3 gap-3 items-stretch pt-3 border-t ${
                                theme === 'light' ? 'border-[#0B0B0B]/10' : 'border-white/[0.06]'
                              }`}
                            >
                              <div className="grid grid-cols-2 gap-3 md:col-span-2">
                                <div>
                                  <span
                                    style={{ color: 'var(--mv-fg-micro)' }}
                                    className="block text-[10px] font-normal"
                                  >
                                    Certificate (SEP-41)
                                  </span>
                                  <span
                                    style={{ color: 'var(--mv-fg-meta)' }}
                                    className="font-mono text-[11px] mt-1 block truncate"
                                  >
                                    {work.certificate?.certificateId || 'Pending'}
                                  </span>
                                </div>
                                <div>
                                  <span
                                    style={{ color: 'var(--mv-fg-micro)' }}
                                    className="block text-[10px] font-normal"
                                  >
                                    Acquired Date
                                  </span>
                                  <span
                                    style={{ color: 'var(--mv-fg-meta)' }}
                                    className="text-[11px] mt-1 block"
                                  >
                                    {acquiredDateLabel}
                                  </span>
                                </div>
                              </div>

                              <div
                                style={{
                                  backgroundColor: 'var(--mv-bg)',
                                  border: '1px solid var(--mv-border-card)',
                                }}
                                className="rounded-none px-3 py-2 flex items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <span
                                    style={{ color: 'var(--mv-fg-muted)' }}
                                    className="text-[8.5px] uppercase tracking-[0.07em] leading-tight block"
                                  >
                                    SECONDARY ASK INQUIRY
                                  </span>
                                  <span
                                    style={{ color: 'var(--mv-fg)' }}
                                    className="text-[11px] font-medium mt-0.5 block"
                                  >
                                    {work.askStatus}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={work.isLockedForTransaction || askBusyId === work.id}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void handleToggleAsk(work)
                                  }}
                                  className={`rounded-none px-3 py-1.5 text-[9.5px] font-semibold tracking-[0.06em] uppercase transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                                    work.askStatus === 'ACTIVE'
                                      ? 'th-mv-btn-solid'
                                      : 'th-mv-btn-outline'
                                  }`}
                                >
                                  {work.isLockedForTransaction ? (
                                    <span className="inline-flex items-center gap-1">
                                      <Lock className="w-3 h-3" />
                                      Locked
                                    </span>
                                  ) : work.askStatus === 'ACTIVE' ? (
                                    'SET INACTIVE'
                                  ) : (
                                    'SET ACTIVE'
                                  )}
                                </button>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {work.certificate && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setCertPreviewWork(work)
                                  }}
                                  className="th-mv-btn-solid rounded-none h-9 px-4 inline-flex items-center justify-center gap-1.5 text-[10.5px] font-medium cursor-pointer whitespace-nowrap"
                                >
                                  <Award className="w-3 h-3 shrink-0" />
                                  <span>Certificate &amp; Download</span>
                                </button>
                              )}
                              {canShowQuotationBtn && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setFlowModalState({
                                      isOpen: true,
                                      initialArtwork: work,
                                      initialQuotation: null,
                                      initialMode: 'create',
                                    })
                                  }}
                                  className="th-mv-btn-outline rounded-none h-9 px-4 text-[10.5px] cursor-pointer whitespace-nowrap"
                                >
                                  Create Quotation
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setExpandedProvenanceId(
                                    isProvenanceExpanded ? null : work.id
                                  )
                                }}
                                className="th-mv-btn-outline rounded-none h-9 px-4 text-[10.5px] cursor-pointer whitespace-nowrap"
                              >
                                {isProvenanceExpanded ? 'Hide Provenance' : 'Provenance'}
                              </button>
                            </div>

                            {isProvenanceExpanded && work.maskedProvenance && (
                              <div
                                style={{
                                  backgroundColor: 'var(--mv-bg)',
                                  border: '1px solid var(--mv-border-card)',
                                }}
                                className="rounded-none p-3.5 space-y-2 text-[11px]"
                              >
                                <p
                                  style={{ color: 'var(--mv-fg-micro)' }}
                                  className="text-[9.5px] uppercase tracking-[0.12em] font-normal"
                                >
                                  OWNERSHIP HISTORY TIMELINE
                                </p>
                                {work.maskedProvenance.map((node, i) => (
                                  <div
                                    key={`${work.id}-list-prov-${i}`}
                                    style={{ borderBottom: '1px solid var(--mv-line)' }}
                                    className="flex justify-between pb-1.5 last:border-b-0"
                                  >
                                    <div>
                                      <span style={{ color: 'var(--mv-fg)' }} className="block">
                                        {node.label}
                                      </span>
                                      <span
                                        style={{ color: 'var(--mv-fg-sub)' }}
                                        className="text-[10px]"
                                      >
                                        {node.sublabel}
                                      </span>
                                    </div>
                                    <span
                                      style={{ color: 'var(--mv-fg-muted)' }}
                                      className="font-mono"
                                    >
                                      {formatShortDate(node.timestamp)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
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
                    const canShowQuotationBtn =
                      canCreateQuotation && !work.isLockedForTransaction
                    return (
                      <div
                        key={work.id}
                        className="th-mv-card rounded-none p-4 flex flex-col justify-between"
                      >
                        <div>
                          <Link
                            to={`/artworks/${work.id}`}
                            onMouseEnter={() => prefetchArtwork(work.id)}
                            className="th-art-mat block bg-white p-3.5 rounded-none group"
                          >
                            <div className="overflow-hidden bg-[#111111] rounded-none">
                              <img
                                src={resolveMediaUrl(work.imageUrl)}
                                alt={work.title}
                                loading="eager"
                                decoding="async"
                                className="w-full aspect-[4/3] object-cover rounded-none transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                              />
                            </div>
                          </Link>
                        </div>

                        <div className="flex-1 flex flex-col justify-between min-w-0">
                          <div>
                            <div className="mt-4">
                              <div className="flex items-baseline gap-2 min-w-0">
                                <h3
                                  style={{ color: 'var(--mv-fg)' }}
                                  className="text-[15px] font-medium truncate"
                                >
                                  {work.title}
                                </h3>
                                <span
                                  style={{ color: 'var(--mv-fg-muted)' }}
                                  className="text-[12px] font-normal shrink-0 tabular-nums"
                                >
                                  {work.year}
                                </span>
                              </div>

                              <p
                                style={{ color: 'var(--mv-fg-artist)' }}
                                className="text-[12px] truncate mt-0.5"
                              >
                                {work.artist?.name}
                              </p>

                              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-none border text-[9px] font-medium tracking-[0.08em] uppercase whitespace-nowrap ${
                                    work.isLockedForTransaction
                                      ? 'border-amber-500/25 bg-amber-950/40 text-amber-400/90'
                                      : 'border-emerald-500/25 bg-emerald-950/40 text-emerald-400/90'
                                  }`}
                                >
                                  {ownershipBadgeText}
                                </span>
                                {isCertPending && (
                                  <span
                                    style={{
                                      border: '1px solid var(--mv-border)',
                                      color: 'var(--mv-fg-muted)',
                                    }}
                                    className="inline-block px-2 py-0.5 rounded-none text-[9px] font-medium tracking-[0.08em] uppercase"
                                  >
                                    CERTIFICATE PENDING
                                  </span>
                                )}
                              </div>
                            </div>

                            <div
                              style={{ borderTop: '1px solid var(--mv-line)' }}
                              className="mt-4 pt-3.5 grid grid-cols-2 gap-3"
                            >
                              <div className="min-w-0">
                                <span
                                  style={{ color: 'var(--mv-fg-micro)' }}
                                  className="block text-[10px] font-normal"
                                >
                                  Certificate (SEP-41)
                                </span>
                                <span
                                  style={{ color: 'var(--mv-fg-meta)' }}
                                  className="font-mono text-[11px] mt-1 block truncate"
                                >
                                  {work.certificate?.certificateId || 'Pending'}
                                </span>
                              </div>
                              <div className="text-right">
                                <span
                                  style={{ color: 'var(--mv-fg-micro)' }}
                                  className="block text-[10px] font-normal"
                                >
                                  Acquired Date
                                </span>
                                <span
                                  style={{ color: 'var(--mv-fg-meta)' }}
                                  className="text-[11px] mt-1 block"
                                >
                                  {formatShortDate(
                                    work.acquisitionDate ||
                                      work.certificate?.ownershipTransferDate ||
                                      work.updatedAt
                                  )}
                                </span>
                              </div>
                            </div>

                            {/* SECONDARY ASK INQUIRY Block */}
                            <div
                              style={{
                                backgroundColor: 'var(--mv-bg)',
                                border: '1px solid var(--mv-border-card)',
                              }}
                              className="mt-3.5 rounded-none px-3 py-2.5 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <span
                                  style={{ color: 'var(--mv-fg-muted)' }}
                                  className="text-[8.5px] uppercase tracking-[0.07em] leading-tight block"
                                >
                                  SECONDARY ASK INQUIRY
                                </span>
                                <span
                                  style={{ color: 'var(--mv-fg)' }}
                                  className="text-[11px] font-medium mt-0.5 block"
                                >
                                  {work.askStatus}
                                </span>
                              </div>
                              <button
                                type="button"
                                disabled={work.isLockedForTransaction || askBusyId === work.id}
                                onClick={() => void handleToggleAsk(work)}
                                className={`rounded-none px-3 py-1.5 text-[9.5px] font-semibold tracking-[0.06em] uppercase transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                                  work.askStatus === 'ACTIVE'
                                    ? 'th-mv-btn-solid'
                                    : 'th-mv-btn-outline'
                                }`}
                              >
                                {work.isLockedForTransaction ? (
                                  <span className="inline-flex items-center gap-1">
                                    <Lock className="w-3 h-3" />
                                    Locked
                                  </span>
                                ) : work.askStatus === 'ACTIVE' ? (
                                  'SET INACTIVE'
                                ) : (
                                  'SET ACTIVE'
                                )}
                              </button>
                            </div>

                            {isProvenanceExpanded && work.maskedProvenance && (
                              <div
                                style={{
                                  backgroundColor: 'var(--mv-bg)',
                                  border: '1px solid var(--mv-border-card)',
                                }}
                                className="mt-3.5 rounded-none p-3.5 space-y-2 text-[11px]"
                              >
                                <p
                                  style={{ color: 'var(--mv-fg-micro)' }}
                                  className="text-[9.5px] uppercase tracking-[0.12em] font-normal"
                                >
                                  OWNERSHIP HISTORY TIMELINE
                                </p>
                                {work.maskedProvenance.map((node, i) => (
                                  <div
                                    key={`${work.id}-prov-${i}`}
                                    style={{ borderBottom: '1px solid var(--mv-line)' }}
                                    className="flex justify-between pb-1.5 last:border-b-0"
                                  >
                                    <div>
                                      <span style={{ color: 'var(--mv-fg)' }} className="block">
                                        {node.label}
                                      </span>
                                      <span
                                        style={{ color: 'var(--mv-fg-sub)' }}
                                        className="text-[10px]"
                                      >
                                        {node.sublabel}
                                      </span>
                                    </div>
                                    <span
                                      style={{ color: 'var(--mv-fg-muted)' }}
                                      className="font-mono"
                                    >
                                      {formatShortDate(node.timestamp)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div>
                            {(work.certificate || canShowQuotationBtn) && (
                              <div className="flex items-stretch gap-2 mt-3.5">
                                {work.certificate && (
                                  <button
                                    type="button"
                                    onClick={() => setCertPreviewWork(work)}
                                    className="th-mv-btn-solid rounded-none flex-[1.45] h-9 px-2.5 min-w-0 inline-flex items-center justify-center gap-1.5 text-[10.5px] font-medium cursor-pointer whitespace-nowrap"
                                  >
                                    <Award className="w-3 h-3 shrink-0" />
                                    <span>Certificate &amp; Download</span>
                                  </button>
                                )}
                                {canShowQuotationBtn && (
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
                                    className="th-mv-btn-outline rounded-none flex-1 h-9 px-2.5 min-w-0 text-[10.5px] cursor-pointer whitespace-nowrap"
                                  >
                                    Create Quotation
                                  </button>
                                )}
                              </div>
                            )}
                            <div className="mt-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedProvenanceId(isProvenanceExpanded ? null : work.id)
                                }
                                className="th-mv-btn-outline rounded-none h-9 px-4 text-[10.5px] cursor-pointer whitespace-nowrap"
                              >
                                {isProvenanceExpanded ? 'Hide Provenance' : 'Provenance'}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {(apiError || actionNotice) && (
                <div>
                  <div
                    role="alert"
                    aria-live="polite"
                    className={`inline-flex w-fit max-w-full items-center gap-2 mt-3 px-3 py-2 rounded-[4px] border transition-opacity duration-200 ${
                      apiError
                        ? theme === 'light'
                          ? 'border-red-500/30 bg-red-50 text-red-700'
                          : 'border-red-500/25 bg-red-500/[0.06] text-red-400/90'
                        : theme === 'light'
                          ? 'border-emerald-500/30 bg-emerald-50 text-emerald-700'
                          : 'border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-400/90'
                    }`}
                  >
                    {apiError ? (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 opacity-85" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 opacity-85" />
                    )}
                    <span className="text-[11.5px] leading-snug font-normal tracking-[0.01em]">
                      {apiError || actionNotice}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (apiError) setApiError(null)
                        else setActionNotice(null)
                      }}
                      aria-label="Dismiss alert"
                      className="ml-1.5 text-current opacity-50 hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: WALLET */}
          {activeTab === 'wallet' && (
            <VaultWalletView
              key={userId || 'anon'}
              portfolioData={portfolioData}
              userId={userId}
              copiedKey={copiedKey}
              onCopyText={handleCopyText}
              onReload={() => loadDashboardData(true)}
            />
          )}

          {/* TAB 3: ENTITLEMENT (collector-dashboard-v3 minimal monochrome) */}
          {activeTab === 'entitlement' && (
            <EntitlementView
              refreshNonce={entitlementRefreshNonce}
              fallbackCurrency="USDC"
              onViewWalletRoyalties={() => navigateToTab('wallet', 'filter=ROYALTIES')}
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

              {(apiError || actionNotice) && (
                <div>
                  <div
                    role="alert"
                    aria-live="polite"
                    className={`inline-flex w-fit max-w-full items-center gap-2 mt-3 px-3 py-2 rounded-[4px] border transition-opacity duration-200 ${
                      apiError
                        ? theme === 'light'
                          ? 'border-red-500/30 bg-red-50 text-red-700'
                          : 'border-red-500/25 bg-red-500/[0.06] text-red-400/90'
                        : theme === 'light'
                          ? 'border-emerald-500/30 bg-emerald-50 text-emerald-700'
                          : 'border-emerald-500/25 bg-emerald-500/[0.06] text-emerald-400/90'
                    }`}
                  >
                    {apiError ? (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 opacity-85" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 opacity-85" />
                    )}
                    <span className="text-[11.5px] leading-snug font-normal tracking-[0.01em]">
                      {apiError || actionNotice}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (apiError) setApiError(null)
                        else setActionNotice(null)
                      }}
                      aria-label="Dismiss alert"
                      className="ml-1.5 text-current opacity-50 hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PROFILE & SELF-SERVICE ACCOUNT SECURITY (profile-v5 design) */}
          {activeTab === 'profile' && (
            <ProfileSecurityView saveBarLeftOffsetClassName="left-0 lg:left-[240px]" />
          )}
        </main>
      </div>

      {/* Mobile (< md) Animated Slide-Over Sidebar Drawer */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal={mobileDrawerOpen}
            aria-hidden={!mobileDrawerOpen}
            aria-label="My Vault Navigation Drawer"
            className={`th-vault-shell th-mv-motion md:hidden fixed inset-0 z-50 overflow-hidden overscroll-none transition-opacity duration-300 ${
              mobileDrawerOpen
                ? 'opacity-100 pointer-events-auto'
                : 'opacity-0 pointer-events-none'
            }`}
          >
            <div
              onClick={() => setMobileDrawerOpen(false)}
              className={`th-mv-motion absolute inset-0 bg-black/60 backdrop-blur-[2px] transition-opacity duration-300 ${
                mobileDrawerOpen ? 'opacity-100' : 'opacity-0'
              }`}
            />

            <aside
              onClick={(e) => e.stopPropagation()}
              style={{
                backgroundColor: 'var(--mv-bg)',
                borderRight: '1px solid var(--mv-line)',
              }}
              className={`th-mv-motion fixed inset-y-0 left-0 z-50 w-[240px] max-w-[85vw] flex flex-col overflow-hidden transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                mobileDrawerOpen ? 'translate-x-0' : '-translate-x-full'
              }`}
            >
              <div
                style={{ borderBottom: '1px solid var(--mv-line)' }}
                className="shrink-0 flex items-center justify-between px-5 py-4"
              >
                <h2
                  style={{ color: 'var(--mv-fg-title)' }}
                  className="text-[13px] font-medium tracking-[0.01em] leading-none"
                >
                  My Vault
                </h2>
                <div className="flex items-center gap-2">
                  <ThemeToggleSwitch />
                  <button
                    type="button"
                    tabIndex={mobileDrawerOpen ? 0 : -1}
                    onClick={() => setMobileDrawerOpen(false)}
                    aria-label="Close My Vault navigation drawer"
                    className="th-mv-collapse-btn w-7 h-7 rounded-full flex items-center justify-center cursor-pointer transition-all duration-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-5"
              >
                <div
                  style={{ borderBottom: '1px solid var(--mv-line)' }}
                  className="pb-4 flex flex-col items-center text-center"
                >
                  <div
                    aria-hidden="true"
                    style={{
                      background: 'radial-gradient(circle at 30% 25%, #323232 0%, #161616 100%)',
                      borderColor: 'var(--mv-line)',
                    }}
                    className="th-photo-scrim th-photo-keep w-14 h-14 rounded-full mx-auto flex items-center justify-center border text-[18px] font-normal tracking-[0.04em] text-white/90 select-none"
                  >
                    {collectorInitials}
                  </div>
                  <p
                    style={{ color: 'var(--mv-fg)' }}
                    className="text-[13px] font-medium mt-3 max-w-full truncate"
                  >
                    {collectorUsername}
                  </p>
                  <div className="mt-5 w-full text-left">
                    <span
                      style={{ color: 'var(--mv-fg-micro)' }}
                      className="block text-[9px] uppercase tracking-[0.12em] font-normal"
                    >
                      WALLET ADDRESS
                    </span>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <span
                        style={{ color: 'var(--mv-fg-key)' }}
                        className="block font-mono text-[11px] truncate"
                      >
                        {activeWalletKey ? shortenStellarKey(activeWalletKey) : 'Not connected'}
                      </span>
                      <button
                        type="button"
                        tabIndex={mobileDrawerOpen ? 0 : -1}
                        disabled={!activeWalletKey}
                        onClick={() =>
                          activeWalletKey && handleCopyText('drawer-wallet', activeWalletKey)
                        }
                        aria-label="Copy Stellar wallet address"
                        style={{ color: 'var(--mv-fg-muted)' }}
                        className="p-0.5 hover:opacity-100 opacity-90 transition-opacity cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0"
                      >
                        {copiedKey === 'drawer-wallet' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <nav className="mt-5 flex flex-col gap-1.5" aria-label="Mobile My Vault Navigation">
                  {SIDEBAR_ITEMS.map((item) => {
                    const Icon = item.icon
                    const isActive = activeTab === item.id
                    const showBadge = item.id === 'quotation' && pendingActionCount > 0
                    return (
                      <button
                        key={item.id}
                        type="button"
                        tabIndex={mobileDrawerOpen ? 0 : -1}
                        onClick={() => {
                          navigateToTab(item.id)
                          setMobileDrawerOpen(false)
                        }}
                        className={`th-mv-nav-item group relative ${
                          isActive ? 'th-vault-nav-active font-medium' : 'font-normal'
                        } flex items-center justify-between w-full px-4 py-[11px] min-h-[42px] rounded-[14px] transition-all duration-200 ease-out cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/40`}
                      >
                        <span className="flex items-center gap-3.5 min-w-0">
                          <Icon
                            strokeWidth={1.6}
                            className="th-mv-nav-icon w-[17px] h-[17px] shrink-0 transition-all duration-200 ease-out"
                          />
                          <span className="th-mv-nav-label font-sans text-[13.5px] leading-none tracking-[-0.01em] whitespace-nowrap truncate">
                            {item.label}
                          </span>
                        </span>
                        {showBadge && (
                          <span className="th-mv-btn-solid min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-semibold flex items-center justify-center leading-none shrink-0">
                            {pendingActionCount}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </nav>
              </div>

              <div
                style={{ borderTop: '1px solid var(--mv-line)' }}
                className="shrink-0 px-5 py-4 text-[12px]"
              >
                <button
                  type="button"
                  tabIndex={mobileDrawerOpen ? 0 : -1}
                  onClick={() => {
                    setMobileDrawerOpen(false)
                    logout()
                  }}
                  className="th-mv-nav-item group relative flex items-center gap-3.5 w-full px-4 py-[11px] min-h-[42px] rounded-[14px] transition-all duration-200 ease-out cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
                >
                  <LogOut
                    strokeWidth={1.6}
                    className="th-mv-nav-icon w-[17px] h-[17px] shrink-0 transition-all duration-200 ease-out"
                  />
                  <span className="th-mv-nav-label font-sans text-[13.5px] leading-none tracking-[-0.01em] truncate">
                    Sign Out
                  </span>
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
                  background: 'radial-gradient(circle at 30% 25%, #323232 0%, #161616 100%)',
                  borderColor: 'rgba(255, 255, 255, 0.08)',
                }}
                className="th-photo-scrim th-photo-keep w-10 h-10 rounded-full border flex items-center justify-center text-[12px] font-normal tracking-[0.04em] text-white/90 shrink-0 select-none"
              >
                {collectorInitials}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-white truncate">
                  {collectorUsername}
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
              {activeWalletKey ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[#242424] bg-[#161616]">
                  <div className="min-w-0">
                    <span className="block text-[9px] uppercase tracking-[0.14em] text-emerald-400">
                      {walletConnected ? 'Stellar Wallet Bound' : 'Permanently Bound Wallet'}
                    </span>
                    <span className="block text-[11px] font-mono text-white truncate">
                      {shortenStellarKey(activeWalletKey)}
                      {xlmBalance ? ` · ${xlmBalance} XLM` : ''}
                    </span>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    close()
                    navigateToTab('wallet')
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-[#D4D4D4] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Wallet className="w-4 h-4 stroke-[1.75]" />
                    <span>Open Wallet</span>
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
          currentOwnerLabel={collectorUsername}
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
