import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import {
  Award,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  Copy,
  ExternalLink,
  Handshake,
  KeyRound,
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
  Upload,
  UserCog,
  Wallet,
  X,
} from 'lucide-react'
import avatarLorenzo from '../assets/avatar-lorenzo.jpg'
import { useAuth } from '../context/useAuth'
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
  collectorApi,
  portfolioApi,
  quotationsApi,
  usersApi,
} from '../services/heritageApi'
import type {
  ApiArtwork,
  ApiPortfolioResponse,
  ApiQuotation,
  ApiTransaction,
  ApiUser,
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
import { extractBreakdownFromQuotation } from '../utils/quotationBreakdown'

export type DashboardTab = 'galleries' | 'wallet' | 'entitlement' | 'quotation' | 'profile'

interface DashboardPageProps {
  defaultTab?: DashboardTab
}

const SIDEBAR_ITEMS: {
  id: DashboardTab
  label: string
  icon: typeof LayoutGrid
}[] = [
  { id: 'galleries', label: 'Galleries', icon: LayoutGrid },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
  { id: 'entitlement', label: 'Entitlement', icon: ShieldCheck },
  { id: 'quotation', label: 'Quotation', icon: Handshake },
]

function createProfileFormState(u: ApiUser | null) {
  return {
    profilePhoto: u?.profilePhoto || '',
    fullName: u?.fullName || '',
    country: u?.country || '',
    phoneNumber: u?.phoneNumber || '',
    whatsappLink: u?.whatsappLink || u?.contactLink || '',
    kycDocumentUrl: u?.kycDocumentUrl || '',
    kycSelfieUrl: u?.kycSelfieUrl || '',
  }
}

async function readUploadAsDataUrl(file: File, maxDimension = 720): Promise<string> {
  if (file.size > 1_400_000 && !file.type.startsWith('image/')) {
    throw new Error('File must be smaller than 1.4 MB.')
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Failed to read selected file'))
      }
    }
    reader.onerror = () => reject(new Error('Failed to read selected file'))
    reader.readAsDataURL(file)
  })

  if (!file.type.startsWith('image/')) {
    return rawDataUrl
  }

  return await new Promise<string>((resolve) => {
    const img = new Image()
    img.onload = () => {
      const largestSide = Math.max(img.width, img.height)
      if (largestSide <= maxDimension && rawDataUrl.length <= 450_000) {
        resolve(rawDataUrl)
        return
      }
      const scale = largestSide > maxDimension ? maxDimension / largestSide : 1
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.width * scale))
      canvas.height = Math.max(1, Math.round(img.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(rawDataUrl)
        return
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/jpeg', 0.82))
    }
    img.onerror = () => resolve(rawDataUrl)
    img.src = rawDataUrl
  })
}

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

  const [activeTab, setActiveTab] = useState<DashboardTab>(defaultTab)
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
          currency: 'XLM',
        },
        royaltyRecords: [],
        royaltyReceipts: [],
        walletSummary: {
          connectedAddress: null,
          currency: 'XLM',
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
  >('ALL')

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

  // Collector Self-Service Profile & Security settings state
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const kycDocInputRef = useRef<HTMLInputElement | null>(null)
  const kycSelfieInputRef = useRef<HTMLInputElement | null>(null)
  const walletKeyRef = useRef<string | null>(user?.stellarPublicKey ?? null)

  const [profileForm, setProfileForm] = useState(() => createProfileFormState(user))
  const [savingProfile, setSavingProfile] = useState(false)
  const [updatingWalletBinding, setUpdatingWalletBinding] = useState(false)
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [changingPassword, setChangingPassword] = useState(false)

  useEffect(() => {
    walletKeyRef.current = user?.stellarPublicKey ?? null
  }, [user?.stellarPublicKey])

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
    if (activeTab !== 'profile' || !userId) return
    let active = true
    void collectorApi
      .getProfile()
      .then((fresh) => {
        if (!active) return
        setProfileForm(createProfileFormState(fresh))
        setUser({
          ...fresh,
          stellarPublicKey: walletKeyRef.current,
        })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [activeTab, userId, setUser])

  const handleProfilePhotoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setApiError('Please select a PNG, JPG, or WebP image for your avatar.')
      return
    }
    try {
      const encoded = await readUploadAsDataUrl(file, 480)
      setProfileForm((f) => ({ ...f, profilePhoto: encoded }))
      setActionNotice('Avatar preview ready. Click Save Profile Changes to apply.')
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to load image file')
    }
  }

  const handleKycFileUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    field: 'kycDocumentUrl' | 'kycSelfieUrl'
  ) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const encoded = await readUploadAsDataUrl(file, 1080)
      setProfileForm((f) => ({ ...f, [field]: encoded }))
      setActionNotice(
        field === 'kycDocumentUrl'
          ? 'KYC identity document attached. Click Save Profile Changes to submit.'
          : 'KYC selfie image attached. Click Save Profile Changes to submit.'
      )
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to read KYC file')
    }
  }

  const handleSaveCollectorProfile = async (e: FormEvent) => {
    e.preventDefault()
    setSavingProfile(true)
    setApiError(null)
    setActionNotice(null)
    try {
      const canUploadKyc =
        user?.kycStatus === 'NOT_SUBMITTED' ||
        user?.kycStatus === 'REJECTED' ||
        user?.kycStatus === 'REQUIRES_REVISION'

      const payload: Parameters<typeof collectorApi.updateProfile>[0] = {
        ...(profileForm.profilePhoto.trim() &&
        profileForm.profilePhoto.trim() !== (user?.profilePhoto || '')
          ? { profilePhoto: profileForm.profilePhoto.trim() }
          : {}),
        ...(user?.kycStatus !== 'VERIFIED' && profileForm.fullName.trim()
          ? { fullName: profileForm.fullName.trim() }
          : {}),
        ...(profileForm.country.trim() ? { country: profileForm.country.trim() } : {}),
        ...(profileForm.phoneNumber.trim()
          ? { phoneNumber: profileForm.phoneNumber.trim() }
          : {}),
        ...(profileForm.whatsappLink.trim()
          ? { whatsappLink: profileForm.whatsappLink.trim() }
          : {}),
        ...(canUploadKyc &&
        profileForm.kycDocumentUrl.trim() &&
        profileForm.kycDocumentUrl.trim() !== (user?.kycDocumentUrl || '')
          ? { kycDocumentUrl: profileForm.kycDocumentUrl.trim() }
          : {}),
        ...(canUploadKyc &&
        profileForm.kycSelfieUrl.trim() &&
        profileForm.kycSelfieUrl.trim() !== (user?.kycSelfieUrl || '')
          ? { kycSelfieUrl: profileForm.kycSelfieUrl.trim() }
          : {}),
      }

      const updated = await collectorApi.updateProfile(payload)
      setUser({
        ...updated,
        stellarPublicKey: user?.stellarPublicKey ?? null,
      })
      setProfileForm(createProfileFormState(updated))
      setActionNotice(
        'Collector profile updated. Sidebar identity and private channels synced immediately.'
      )
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to save Collector profile')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleChangeOwnPassword = async (e: FormEvent) => {
    e.preventDefault()
    setApiError(null)
    setActionNotice(null)

    if (!passwordForm.currentPassword) {
      setApiError('Please enter your current password.')
      return
    }
    if (passwordForm.newPassword.length < 8) {
      setApiError('New password must be at least 8 characters long.')
      return
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setApiError('New password and confirmation do not match.')
      return
    }

    setChangingPassword(true)
    try {
      await collectorApi.changePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
        confirmPassword: passwordForm.confirmPassword,
      })
      setPasswordForm({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      })
      setActionNotice('Account password updated securely.')
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to change password')
    } finally {
      setChangingPassword(false)
    }
  }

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

  const memberTag = user?.memberCode || (user?.id || 'TH0001').slice(0, 6).toUpperCase()
  const activeTabLabel =
    activeTab === 'profile'
      ? 'Profile & Security'
      : SIDEBAR_ITEMS.find((i) => i.id === activeTab)?.label || 'Galleries'

  return (
    <div className="min-h-screen bg-black text-white flex flex-col lg:flex-row">
      {/* Left Sidebar (Desktop lg+) */}
      <aside className="hidden lg:flex lg:w-72 border-r border-[#1F1F1F] bg-[#040404] px-6 py-8 flex-col justify-between shrink-0 sticky top-0 h-screen overflow-y-auto app-scroll-container">
        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs tracking-[0.14em] uppercase text-[#CCCCCC] hover:text-white transition-colors"
          >
            <ChevronLeft className="w-4 h-4 stroke-[1.5]" />
            <span>HOME</span>
          </Link>

          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`mt-8 w-full rounded-xl border p-4 flex flex-col items-center text-center transition-colors cursor-pointer ${
              activeTab === 'profile'
                ? 'border-white/40 bg-[#111111]'
                : 'border-[#222222] bg-[#0A0A0A] hover:border-white/25'
            }`}
          >
            <img
              src={resolveMediaUrl(user?.profilePhoto || avatarLorenzo)}
              alt={user?.fullName || 'Collector'}
              loading="eager"
              decoding="async"
              className="w-20 h-20 rounded-full object-cover border border-[#222222]"
            />
            <h2 className="text-sm font-medium text-white mt-3.5">
              {user?.fullName || 'Collector'}
            </h2>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
              <span className="text-[9px] px-2 py-0.5 rounded bg-[#181818] border border-[#2A2A2A] text-[#CCCCCC] font-mono tracking-wider">
                {memberTag}
              </span>
              <span className="text-[9px] px-2.5 py-0.5 rounded bg-[#7C4015]/80 text-[#F3B079] tracking-wider font-medium uppercase">
                {user?.tierBadge || 'PATRON'}
              </span>
            </div>
            <span className="mt-3 text-[10px] uppercase tracking-[0.16em] text-[#888888]">
              Edit Profile →
            </span>
          </button>

          <nav className="mt-8 space-y-2" aria-label="My Vault Navigation">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon
              const isActive = activeTab === item.id
              const showBadge = item.id === 'quotation' && pendingActionCount > 0
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-xs rounded-xl transition-all cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-[#2E2E2E]/90 via-[#151515]/85 to-transparent border border-white/25 text-white font-medium'
                      : 'text-[#8C8C8C] hover:text-white border border-transparent font-light'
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

        <div className="pt-8 border-t border-[#181818] space-y-2 text-[11px] text-[#737373]">
          <Link to="/artists" className="block hover:text-white transition-colors">
            Public Gallery →
          </Link>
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
        <header className="border-b border-[#1F1F1F] bg-black px-4 sm:px-8 lg:px-12 h-16 sm:h-20 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open My Vault navigation drawer"
              aria-expanded={mobileDrawerOpen}
              className="hidden md:flex lg:hidden w-9 h-9 rounded-lg border border-[#222222] bg-[#0A0A0A] items-center justify-center text-[#CCCCCC] hover:text-white hover:border-white cursor-pointer shrink-0"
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
            <button
              type="button"
              onClick={() => void loadDashboardData(true)}
              className="p-2 border border-[#222222] text-[#A3A3A3] hover:text-white hover:border-white transition-colors cursor-pointer"
              aria-label="Refresh My Vault data"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingData ? 'animate-spin' : ''}`} />
            </button>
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
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 lg:px-12 py-6 sm:py-8 pb-28 md:pb-16 space-y-6">
          <StellarNetworkAlert />

          {apiError && (
            <div className="border border-red-800/70 bg-red-950/40 px-4 py-3 text-xs text-red-300">
              {apiError}
            </div>
          )}

          {actionNotice && (
            <div className="border border-emerald-800/60 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>{actionNotice}</span>
            </div>
          )}

          {/* TAB 1: GALLERIES (Owned Artworks + ASK Toggle + Digital Certificate) */}
          {activeTab === 'galleries' && (
            <div className="space-y-8">
              {/* Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 border border-[#222222] bg-[#060606] p-4 rounded-xl">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <select
                    value={artistFilter}
                    onChange={(e) => setArtistFilter(e.target.value)}
                    className="bg-black border border-[#222222] px-3 py-2 text-white focus:outline-none focus:border-white"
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
                    className="bg-black border border-[#222222] px-3 py-2 text-white focus:outline-none focus:border-white"
                  >
                    <option value="All Status">All ASK Status</option>
                    <option value="ACTIVE">ASK Active</option>
                    <option value="INACTIVE">ASK Inactive</option>
                  </select>

                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    className="bg-black border border-[#222222] px-3 py-2 text-white focus:outline-none focus:border-white"
                  >
                    <option>Sort: Newest</option>
                    <option>Sort: Title A-Z</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`p-2 border cursor-pointer ${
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
                    className={`p-2 border cursor-pointer ${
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
                <div className="border border-[#222222] bg-[#060606] rounded-xl p-12 text-center space-y-3">
                  <p className="text-sm font-light text-[#888888]">
                    No artworks currently held in your My Vault collection.
                  </p>
                  <Link
                    to="/artists"
                    className="inline-block border border-white px-5 py-2 text-xs uppercase tracking-wider text-white hover:bg-white hover:text-black transition-colors"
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
                    const certStatus =
                      work.certificateStatus || work.certificate?.status || 'VERIFIED'
                    const ownershipBadgeText =
                      work.ownershipBadge ||
                      (work.isLockedForTransaction
                        ? 'OWNED · IN SETTLEMENT'
                        : 'OWNED · CERTIFICATE VERIFIED')
                    const isCertPending =
                      certStatus === 'PENDING_ISSUANCE' || certStatus === 'PROCESSING'
                    return (
                      <div
                        key={work.id}
                        className="border border-[#222222] bg-[#070707] rounded-xl overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          <Link
                            to={`/artworks/${work.id}`}
                            onMouseEnter={() => prefetchArtwork(work.id)}
                            className="block bg-white p-4 sm:p-5 group"
                          >
                            <div className="overflow-hidden bg-[#111111]">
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
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="text-sm font-medium text-white">
                                  {work.title}
                                </h3>
                                <p className="text-xs text-[#888888]">
                                  {work.artist?.name} · {work.year}
                                </p>
                              </div>
                              <div className="flex flex-col items-start sm:items-end gap-1 shrink-0 max-w-full">
                                <span
                                  className={`px-2 py-0.5 border text-[9px] uppercase tracking-[0.12em] whitespace-nowrap ${
                                    work.isLockedForTransaction
                                      ? 'border-amber-700/70 bg-amber-950/50 text-amber-300'
                                      : 'border-emerald-800/70 bg-emerald-950/40 text-emerald-300'
                                  }`}
                                >
                                  {ownershipBadgeText}
                                </span>
                                {isCertPending && (
                                  <span className="px-2 py-0.5 border border-[#444444] bg-[#141414] text-[#CCCCCC] text-[9px] uppercase tracking-[0.12em]">
                                    CERTIFICATE PENDING
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-[11px] border-t border-[#181818] pt-3">
                              <div>
                                <span className="text-[#666666] block">Certificate (SEP-41)</span>
                                <span className="font-mono text-[#CCCCCC]">
                                  {work.certificate?.certificateId || 'Pending'} · {certStatus}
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
                            <div className="flex items-center justify-between border border-[#1E1E1E] bg-black px-3.5 py-2.5 rounded-lg">
                              <div>
                                <span className="text-[10px] uppercase tracking-[0.14em] text-[#888888] block">
                                  SECONDARY ASK INQUIRY
                                </span>
                                <span className="text-xs text-white">
                                  {work.askStatus}
                                </span>
                              </div>
                              <button
                                type="button"
                                disabled={work.isLockedForTransaction || askBusyId === work.id}
                                onClick={() => void handleToggleAsk(work)}
                                className={`px-3 py-1.5 text-[10px] uppercase tracking-[0.12em] border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                  work.askStatus === 'ACTIVE'
                                    ? 'bg-white text-black border-white font-medium'
                                    : 'bg-black text-[#A3A3A3] border-[#333333] hover:text-white'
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
                              <div className="border border-[#1E1E1E] bg-black p-3.5 space-y-2 text-[11px]">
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
                              className="flex-1 inline-flex items-center justify-center gap-1.5 bg-white text-black py-2 px-3 text-[11px] font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer"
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
                              className="border border-white/40 py-2 px-3 text-[11px] text-white hover:bg-white hover:text-black transition-colors cursor-pointer"
                            >
                              Create Quotation
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedProvenanceId(isProvenanceExpanded ? null : work.id)
                            }
                            className="border border-[#333333] py-2 px-3 text-[11px] text-[#CCCCCC] hover:text-white hover:border-white transition-colors cursor-pointer"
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
                <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-5 sm:p-6">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    TOTAL LEDGER BALANCE
                  </p>
                  <p className="text-2xl sm:text-3xl font-light text-white font-mono tabular-nums mt-2">
                    {formatUsdc(portfolioData.walletSummary.totalBalance)}{' '}
                    <span className="text-sm text-[#888888]">
                      {portfolioData.walletSummary.currency}
                    </span>
                  </p>
                </div>

                <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-5 sm:p-6">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    AVAILABLE BALANCE (SETTLED)
                  </p>
                  <p className="text-2xl sm:text-3xl font-light text-emerald-300 font-mono tabular-nums mt-2">
                    {formatUsdc(portfolioData.walletSummary.availableBalance)}{' '}
                    <span className="text-sm text-[#888888]">
                      {portfolioData.walletSummary.currency}
                    </span>
                  </p>
                </div>

                <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-5 sm:p-6">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    PENDING ESCROW / RETRYABLE
                  </p>
                  <p className="text-2xl sm:text-3xl font-light text-amber-300 font-mono tabular-nums mt-2">
                    {formatUsdc(portfolioData.walletSummary.pendingBalance)}{' '}
                    <span className="text-sm text-[#888888]">
                      {portfolioData.walletSummary.currency}
                    </span>
                  </p>
                </div>
              </div>

              <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                      CONNECTED FREIGHTER TESTNET WALLET
                    </p>
                    <span
                      className={`text-[9px] font-mono uppercase px-2 py-0.5 border ${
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

              <div className="border border-[#222222] bg-[#070707] rounded-xl p-6 space-y-5">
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
                        className={`px-3 py-1.5 text-[11px] border transition-colors cursor-pointer ${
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

          {/* TAB 3: ENTITLEMENT (PRD §6 Eligibility + Weight + Accumulated + Compliance Notice) */}
          {activeTab === 'entitlement' && (
            <div className="space-y-8">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-5 sm:p-6">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    ROYALTY ELIGIBILITY
                  </p>
                  <p className="text-xl sm:text-2xl font-light text-white mt-2">
                    {portfolioData.entitlementSummary.royaltyEligibility
                      ? 'Enrolled — Active Collector'
                      : 'Not Yet Enrolled'}
                  </p>
                  <p className="text-xs text-[#888888] font-mono tabular-nums mt-1">
                    {portfolioData.entitlementSummary.royaltyWeight}
                  </p>
                </div>

                <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-5 sm:p-6">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    ACCUMULATED ROYALTY (SETTLED)
                  </p>
                  <p className="text-2xl sm:text-3xl font-light text-emerald-300 font-mono tabular-nums mt-2">
                    {formatUsdc(portfolioData.entitlementSummary.accumulatedRoyalty)}{' '}
                    <span className="text-sm text-[#888888]">
                      {portfolioData.entitlementSummary.currency}
                    </span>
                  </p>
                  <p className="text-xs text-[#888888] font-mono tabular-nums mt-1">
                    Available Balance:{' '}
                    {formatUsdc(portfolioData.entitlementSummary.availableBalance)}{' '}
                    {portfolioData.entitlementSummary.currency}
                  </p>
                </div>

                <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-5 sm:p-6">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    PENDING DISTRIBUTION
                  </p>
                  <p className="text-2xl sm:text-3xl font-light text-amber-300 font-mono tabular-nums mt-2">
                    {formatUsdc(portfolioData.entitlementSummary.pendingDistribution)}{' '}
                    <span className="text-sm text-[#888888]">
                      {portfolioData.entitlementSummary.currency}
                    </span>
                  </p>
                  <p className="text-xs text-[#888888] mt-1">
                    Awaiting Horizon distribution completion
                  </p>
                </div>
              </div>

              <div className="border border-[#222222] bg-[#070707] rounded-xl p-5 sm:p-6 space-y-5">
                <h2 className="text-xs uppercase tracking-[0.18em] text-white">
                  ENROLLED COLLECTOR POSITIONS
                </h2>
                {(() => {
                  const positions =
                    portfolioData.entitlementSummary.entitledPositions &&
                    portfolioData.entitlementSummary.entitledPositions.length > 0
                      ? portfolioData.entitlementSummary.entitledPositions
                      : portfolioData.royaltyRecords.map((r) => ({
                          id: r.id,
                          artworkId: r.artworkId,
                          artworkTitle: r.artwork.title,
                          collectorPosition: r.collectorPosition,
                          collectorPositionLabel:
                            r.collectorPosition === 1
                              ? 'First Collector'
                              : `Collector #${r.collectorPosition}`,
                          rateMechanism:
                            r.collectorPosition === 1 ? 'FIXED_RATE' : 'PROGRESSIVE_REDUCTION',
                          royaltyPercent: Number(r.currentRoyaltyPercent),
                          reductionPercent: Number(r.reductionPercent),
                          acquiredAt: r.acquiredAt,
                          enrollmentStatus: 'Enrolled' as const,
                        }))
                  return positions.length === 0 ? (
                    <p className="text-xs text-[#737373] py-4 text-center">
                      No Collector royalty positions enrolled yet. Complete your first artwork
                      acquisition to enroll automatically.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {positions.map((pos) => {
                        const matchedArtwork = portfolioData.ownedArtworks.find(
                          (art) => art.id === pos.artworkId
                        )
                        return (
                          <div
                            key={pos.id}
                            className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center"
                          >
                            {/* Left: White Gallery Matting Painting Card */}
                            <div className="md:col-span-4">
                              {matchedArtwork ? (
                                <Link
                                  to={`/artworks/${matchedArtwork.id}`}
                                  onMouseEnter={() => prefetchArtwork(matchedArtwork.id)}
                                  className="block bg-white p-3.5 sm:p-4 shadow-lg group"
                                >
                                  <div className="aspect-[4/3] overflow-hidden bg-[#111111]">
                                    <img
                                      src={resolveMediaUrl(matchedArtwork.imageUrl)}
                                      alt={pos.artworkTitle}
                                      loading="eager"
                                      decoding="async"
                                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                                    />
                                  </div>
                                </Link>
                              ) : (
                                <div className="border border-[#222222] bg-black aspect-[4/3] flex items-center justify-center text-[11px] uppercase tracking-widest text-[#737373]">
                                  {pos.artworkTitle}
                                </div>
                              )}
                            </div>

                            {/* Right: Your Entitlement Box */}
                            <div className="md:col-span-8 space-y-4">
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                                    YOUR ENTITLEMENT
                                  </p>
                                  <h3 className="text-base sm:text-lg font-light text-white mt-0.5 truncate">
                                    {pos.artworkTitle}
                                  </h3>
                                  {matchedArtwork?.artist?.name && (
                                    <p className="text-xs text-[#888888]">
                                      {matchedArtwork.artist.name}
                                    </p>
                                  )}
                                </div>
                                <span className="px-3 py-1 rounded-full border border-emerald-800/70 bg-emerald-950/40 text-emerald-300 text-[10px] uppercase tracking-[0.12em] shrink-0">
                                  {pos.enrollmentStatus}
                                </span>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-black border border-[#1E1E1E] rounded-lg p-3.5 text-xs">
                                <div>
                                  <span className="text-[9px] uppercase tracking-[0.14em] text-[#737373] block">
                                    Collector Tier
                                  </span>
                                  <span className="text-white font-mono mt-0.5 block">
                                    {pos.collectorPositionLabel} · {pos.royaltyPercent.toFixed(2)}%
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[9px] uppercase tracking-[0.14em] text-[#737373] block">
                                    Royalty Model
                                  </span>
                                  <span className="text-[#CCCCCC] font-mono mt-0.5 block">
                                    {pos.rateMechanism}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[9px] uppercase tracking-[0.14em] text-[#737373] block">
                                    Acquired Date
                                  </span>
                                  <span className="text-[#CCCCCC] font-mono tabular-nums mt-0.5 block">
                                    {formatShortDate(pos.acquiredAt)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )
                })()}
              </div>

              <div className="border border-[#222222] bg-[#070707] rounded-xl p-6 space-y-4">
                <h2 className="text-xs uppercase tracking-[0.18em] text-white">
                  SECONDARY ROYALTY DISTRIBUTION LEDGER
                </h2>
                {portfolioData.royaltyReceipts.length === 0 ? (
                  <p className="text-xs text-[#737373] py-6 text-center">
                    No secondary resale royalty payouts recorded for your collector positions yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[#1A1A1A]">
                    {portfolioData.royaltyReceipts.map((r) => {
                      const explorer = buildStellarExpertTxUrl(
                        r.settlementTxHash,
                        stellarConfig.explorerTxBaseUrl
                      )
                      return (
                        <div
                          key={`${r.transactionId}-${r.orderId}`}
                          className="py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs"
                        >
                          <div>
                            <p className="text-white">{r.artworkTitle}</p>
                            <p className="text-[11px] text-[#737373] font-mono mt-0.5">
                              {r.orderId} · {r.rateMechanism} ({r.royaltyPercent.toFixed(2)}%) ·{' '}
                              {formatShortDate(r.date)}
                            </p>
                          </div>
                          <div className="flex items-center gap-4">
                            <span className="text-[10px] px-2 py-0.5 border border-[#2A2A2A] font-mono">
                              {r.status}
                            </span>
                            <span className="font-mono text-emerald-300 font-medium">
                              +{formatUsdc(r.amount)} {r.currency}
                            </span>
                            {explorer && (
                              <a
                                href={explorer}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] underline text-[#A3A3A3] hover:text-white"
                              >
                                <span>Verify</span>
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

              {/* PRD §6 Compliance Disclaimer */}
              <div className="border border-[#222222] bg-[#060606] p-6 text-xs leading-[1.8] text-[#888888]">
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#CCCCCC] mb-1.5">
                  COMPLIANCE &amp; ENTITLEMENT DISCLOSURE
                </p>
                Tove Heritage royalty allocations apply exclusively to qualifying secondary transfers
                completed through the platform’s Stellar settlement flow. Collector ownership carries
                no guarantee of financial appreciation, passive yield, or resale liquidity.
              </div>
            </div>
          )}

          {/* TAB 4: QUOTATION (Split: Incoming Quotations vs Collector Create/Share) */}
          {activeTab === 'quotation' && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222222] pb-4">
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setQuoteSubTab('incoming')}
                    className={`px-5 py-2.5 text-xs border transition-colors cursor-pointer ${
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
                      className={`px-5 py-2.5 text-xs border transition-colors cursor-pointer inline-flex items-center ${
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
                <div className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl px-5 py-4 text-xs text-[#A3A3A3] leading-relaxed">
                  Only artwork owners (Collectors) and Tove Heritage Backoffice can issue quotations. Incoming offers addressed to you will appear here.
                </div>
              )}

              {effectiveQuoteSubTab === 'incoming' ? (
                <div className="space-y-5">
                  {incomingQuotations.length === 0 ? (
                    <div className="border border-[#222222] bg-[#060606] rounded-xl p-10 text-center text-xs text-[#737373]">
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
                          className="border border-[#222222] bg-[#080808] rounded-xl p-5 sm:p-6 space-y-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="flex items-center gap-4">
                              <div className="bg-white p-1.5 w-16 h-14 shrink-0 flex items-center justify-center">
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
                                    className={`px-2 py-0.5 border text-[10px] uppercase ${getQuotationBadgeClass(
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
                                className="bg-white text-black px-5 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
                              >
                                Accept &amp; Proceed to Checkout
                              </button>
                              <button
                                type="button"
                                disabled={busyQuotation}
                                onClick={() => void handleBuyerRespond(q, 'REJECTED')}
                                className="border border-red-800/70 px-5 py-2.5 text-xs text-red-300 hover:border-red-500 transition-colors cursor-pointer disabled:opacity-50"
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
                                className="bg-white text-black px-6 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer"
                              >
                                Open Checkout &amp; Pay with Freighter
                              </button>
                              <button
                                type="button"
                                disabled={trustlineBusyId === q.id}
                                onClick={() => void handleAuthorizeTrustlineDirect(q)}
                                className="border border-[#333333] px-4 py-2.5 text-xs text-[#CCCCCC] hover:text-white hover:border-white transition-colors cursor-pointer"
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
                                    className="inline-flex items-center gap-1 border border-emerald-700/70 px-3 py-1.5 text-[11px] text-emerald-200 hover:text-white"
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
                                  className="rounded-full border border-[#333333] px-4 py-1.5 text-[11px] text-white hover:border-white transition-colors cursor-pointer"
                                >
                                  Open Split Modal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setActiveTab('galleries')}
                                  className="bg-white text-black px-3 py-1.5 text-[11px] font-medium hover:bg-[#E2E2E2] cursor-pointer"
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
                  <div className="flex flex-wrap items-center justify-between gap-4 border border-[#1E1E1E] bg-[#060606] rounded-xl px-5 py-4">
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
                          className={`px-3.5 py-1.5 rounded-full text-[11px] border transition-colors cursor-pointer ${
                            outgoingFilter === tab.key
                              ? 'bg-white text-black border-white font-medium'
                              : 'bg-black border-[#262626] text-[#888888] hover:text-white hover:border-[#444444]'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Clean Empty State vs Full-Width Quotation List */}
                  {visibleOutgoingQuotations.length === 0 ? (
                    <div className="border border-[#222222] bg-[#060606] rounded-xl p-10 sm:p-12 text-center space-y-4">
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
                            className="border border-[#222222] bg-[#080808] rounded-xl p-5 sm:p-6 space-y-5"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-4">
                              <div className="flex items-start gap-4 min-w-0">
                                <div className="bg-white p-1.5 w-16 h-14 shrink-0 flex items-center justify-center">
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
                                      className={`px-2.5 py-0.5 border text-[10px] font-mono uppercase tracking-wider ${getQuotationBadgeClass(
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
                                  <span className="px-2 py-0.5 border border-emerald-700/60 bg-emerald-950/50 text-emerald-300 text-[10px] uppercase font-mono">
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
                                    className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-2 text-[11px] font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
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
                                    className="inline-flex items-center gap-1.5 rounded-full border border-[#383838] px-4 py-2 text-[11px] text-white hover:border-white transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>Edit Draft</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={busyQuotation}
                                    onClick={() => void handleDeleteDraftQuotation(q)}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-red-900/70 px-4 py-2 text-[11px] text-red-300 hover:border-red-500 transition-colors cursor-pointer disabled:opacity-50"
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
                                    className="inline-flex items-center gap-1 rounded-full border border-white/50 px-4 py-1.5 text-[11px] text-white hover:bg-white hover:text-black transition-colors cursor-pointer"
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
                                    className="inline-flex items-center gap-1 border border-[#333333] px-3.5 py-1.5 text-[11px] text-[#CCCCCC] hover:text-white cursor-pointer"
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
                                      className="border border-red-800/70 px-3.5 py-1.5 text-[11px] text-red-300 hover:border-red-500 cursor-pointer disabled:opacity-50"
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

          {/* PROFILE & SELF-SERVICE ACCOUNT SECURITY (NO WALLET DATA EXPOSED) */}
          {activeTab === 'profile' && (
            <div className="space-y-8 max-w-4xl">
              <form
                onSubmit={handleSaveCollectorProfile}
                className="space-y-6"
              >
                {/* Avatar Upload & Locked Identity Badges */}
                <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-6 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1A1A1A] pb-6">
                    <div className="flex items-center gap-4">
                      <img
                        src={resolveMediaUrl(
                          profileForm.profilePhoto || user?.profilePhoto || avatarLorenzo
                        )}
                        alt={profileForm.fullName || user?.fullName || 'Collector'}
                        loading="eager"
                        decoding="async"
                        className="w-20 h-20 rounded-full object-cover border border-[#333333] bg-black"
                      />
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
                          PROFILE PHOTO &amp; IDENTITY
                        </p>
                        <h2 className="text-lg font-light text-white mt-1">
                          {user?.fullName || 'Collector'}
                        </h2>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <input
                            ref={photoInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => void handleProfilePhotoFileChange(e)}
                          />
                          <button
                            type="button"
                            onClick={() => photoInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 border border-[#333333] bg-black px-3 py-1.5 text-[11px] text-white hover:border-white transition-colors cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>Upload Photo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveTab('galleries')}
                            className="text-[11px] text-[#737373] hover:text-white cursor-pointer"
                          >
                            ← Back to Galleries
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="text-right space-y-1">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#2A2A2A] bg-black text-[10px] font-mono uppercase text-[#CCCCCC]">
                        <Lock className="w-3 h-3 text-[#737373]" />
                        KYC: {user?.kycStatus || 'NOT_SUBMITTED'}
                      </span>
                      <p className="text-[10px] text-[#666666]">
                        Freighter payout settings stay private in My Vault / Wallet.
                      </p>
                    </div>
                  </div>

                  {/* Read-Only Locked System Fields */}
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373] mb-3">
                      LOCKED ACCOUNT CREDENTIALS (READ-ONLY)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                      <div className="border border-[#1E1E1E] bg-[#0C0C0C] px-3.5 py-2.5 rounded-lg">
                        <span className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#666666]">
                          <span>Email</span>
                          <Lock className="w-3 h-3" />
                        </span>
                        <p className="mt-1 font-mono text-[#737373] truncate">
                          {user?.email || '—'}
                        </p>
                      </div>

                      <div className="border border-[#1E1E1E] bg-[#0C0C0C] px-3.5 py-2.5 rounded-lg">
                        <span className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#666666]">
                          <span>Collector Code</span>
                          <Lock className="w-3 h-3" />
                        </span>
                        <p className="mt-1 font-mono text-[#737373]">{memberTag}</p>
                      </div>

                      <div className="border border-[#1E1E1E] bg-[#0C0C0C] px-3.5 py-2.5 rounded-lg">
                        <span className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#666666]">
                          <span>Role / Tier</span>
                          <Lock className="w-3 h-3" />
                        </span>
                        <p className="mt-1 font-mono text-[#737373]">
                          {user?.role || 'COLLECTOR'} · {user?.tierBadge || 'PATRON'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Editable Collector Details & Inquiry Channels */}
                <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-6 space-y-5">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
                      EDITABLE COLLECTOR DETAILS
                    </p>
                    <h3 className="text-base font-light text-white mt-1">
                      Identity &amp; Private Acquisition Inquiry Channels
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div className="space-y-1.5">
                      <label className="flex items-center justify-between text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                        <span>FULL NAME</span>
                        {user?.kycStatus === 'VERIFIED' && (
                          <span className="inline-flex items-center gap-1 text-amber-300">
                            <Lock className="w-3 h-3" /> KYC Verified
                          </span>
                        )}
                      </label>
                      <input
                        type="text"
                        readOnly={user?.kycStatus === 'VERIFIED'}
                        value={profileForm.fullName}
                        onChange={(e) =>
                          setProfileForm((f) => ({ ...f, fullName: e.target.value }))
                        }
                        className={`w-full border px-3 py-2.5 focus:outline-none ${
                          user?.kycStatus === 'VERIFIED'
                            ? 'bg-[#0C0C0C] border-[#1E1E1E] text-[#737373] cursor-not-allowed'
                            : 'bg-black border-[#262626] text-white focus:border-white'
                        }`}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                        COUNTRY
                      </label>
                      <input
                        type="text"
                        value={profileForm.country}
                        onChange={(e) =>
                          setProfileForm((f) => ({ ...f, country: e.target.value }))
                        }
                        className="w-full bg-black border border-[#262626] px-3 py-2.5 text-white focus:outline-none focus:border-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                        PHONE NUMBER
                      </label>
                      <input
                        type="text"
                        value={profileForm.phoneNumber}
                        onChange={(e) =>
                          setProfileForm((f) => ({ ...f, phoneNumber: e.target.value }))
                        }
                        className="w-full bg-black border border-[#262626] px-3 py-2.5 text-white focus:outline-none focus:border-white"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                        WHATSAPP / TELEGRAM INQUIRY LINK
                      </label>
                      <input
                        type="text"
                        placeholder="https://wa.me/... or https://t.me/..."
                        value={profileForm.whatsappLink}
                        onChange={(e) =>
                          setProfileForm((f) => ({ ...f, whatsappLink: e.target.value }))
                        }
                        className="w-full bg-black border border-[#262626] px-3 py-2.5 text-white focus:outline-none focus:border-white"
                      />
                    </div>
                  </div>
                </div>

                {/* Conditional KYC Verification / Revision Submission */}
                <div className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
                        KYC COMPLIANCE DOCUMENTS
                      </p>
                      <h3 className="text-base font-light text-white mt-1">
                        Collector Identity Verification
                      </h3>
                    </div>
                    <span className="px-2.5 py-1 border border-[#2A2A2A] bg-black text-[10px] font-mono uppercase text-[#CCCCCC]">
                      {user?.kycStatus || 'NOT_SUBMITTED'}
                    </span>
                  </div>

                  {user?.kycRevisionNote &&
                    (user.kycStatus === 'REQUIRES_REVISION' ||
                      user.kycStatus === 'REJECTED') && (
                      <div className="border border-amber-700/60 bg-amber-950/30 p-3.5 text-xs text-amber-200">
                        <p className="font-medium uppercase tracking-wider text-[10px] mb-1">
                          Backoffice Revision Note
                        </p>
                        <p>{user.kycRevisionNote}</p>
                      </div>
                    )}

                  {user?.kycStatus === 'NOT_SUBMITTED' ||
                  user?.kycStatus === 'REJECTED' ||
                  user?.kycStatus === 'REQUIRES_REVISION' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div className="border border-[#222222] bg-black p-4 rounded-lg space-y-2.5">
                        <p className="text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                          GOVERNMENT ID / PASSPORT
                        </p>
                        <input
                          ref={kycDocInputRef}
                          type="file"
                          accept="image/*,.pdf"
                          className="hidden"
                          onChange={(e) => void handleKycFileUpload(e, 'kycDocumentUrl')}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => kycDocInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 border border-[#333333] px-3 py-1.5 text-[11px] text-white hover:border-white cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>
                              {profileForm.kycDocumentUrl ? 'Replace Document' : 'Upload Document'}
                            </span>
                          </button>
                          <span className="text-[10px] font-mono text-[#737373]">
                            {profileForm.kycDocumentUrl ? 'Attached' : 'Required'}
                          </span>
                        </div>
                      </div>

                      <div className="border border-[#222222] bg-black p-4 rounded-lg space-y-2.5">
                        <p className="text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                          SELFIE WITH ID (OPTIONAL)
                        </p>
                        <input
                          ref={kycSelfieInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => void handleKycFileUpload(e, 'kycSelfieUrl')}
                        />
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => kycSelfieInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 border border-[#333333] px-3 py-1.5 text-[11px] text-white hover:border-white cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>
                              {profileForm.kycSelfieUrl ? 'Replace Selfie' : 'Upload Selfie'}
                            </span>
                          </button>
                          <span className="text-[10px] font-mono text-[#737373]">
                            {profileForm.kycSelfieUrl ? 'Attached' : 'Optional'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="border border-[#1E1E1E] bg-[#0C0C0C] p-4 rounded-lg flex items-center gap-3 text-xs text-[#737373]">
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>
                        {user?.kycStatus === 'VERIFIED'
                          ? 'Your Collector KYC identity is verified and locked for provenance compliance.'
                          : 'Your KYC submission is currently under Backoffice compliance review.'}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="bg-white text-black px-6 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {savingProfile ? 'Saving Profile...' : 'Save Profile Changes'}
                  </button>
                </div>
              </form>

              {/* Self-Service Reset / Change Password Card */}
              <form
                onSubmit={handleChangeOwnPassword}
                className="border border-[#222222] bg-[#0A0A0A] rounded-xl p-6 space-y-5"
              >
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
                    ACCOUNT SECURITY
                  </p>
                  <h3 className="text-base font-light text-white mt-1">
                    Reset / Change Password
                  </h3>
                  <p className="text-[11px] text-[#737373] mt-1">
                    Passwords are verified and hashed directly on the server. Minimum 8 characters.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                      CURRENT PASSWORD
                    </label>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={passwordForm.currentPassword}
                      onChange={(e) =>
                        setPasswordForm((p) => ({
                          ...p,
                          currentPassword: e.target.value,
                        }))
                      }
                      className="w-full bg-black border border-[#262626] px-3 py-2.5 text-white focus:outline-none focus:border-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                      NEW PASSWORD
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={passwordForm.newPassword}
                      onChange={(e) =>
                        setPasswordForm((p) => ({ ...p, newPassword: e.target.value }))
                      }
                      className="w-full bg-black border border-[#262626] px-3 py-2.5 text-white focus:outline-none focus:border-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                      CONFIRM NEW PASSWORD
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={passwordForm.confirmPassword}
                      onChange={(e) =>
                        setPasswordForm((p) => ({
                          ...p,
                          confirmPassword: e.target.value,
                        }))
                      }
                      className="w-full bg-black border border-[#262626] px-3 py-2.5 text-white focus:outline-none focus:border-white"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={changingPassword}
                  className="inline-flex items-center gap-2 bg-white text-black px-5 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{changingPassword ? 'Updating Password...' : 'Update Password'}</span>
                </button>
              </form>
            </div>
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
            className="hidden md:flex lg:hidden fixed inset-0 z-50 overflow-hidden overscroll-none bg-black/80 backdrop-blur-sm"
            onClick={() => setMobileDrawerOpen(false)}
          >
            <aside
              onClick={(e) => e.stopPropagation()}
              className="w-[300px] max-w-[85vw] h-[100dvh] bg-[#040404] border-r border-[#1F1F1F] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="shrink-0 flex items-center justify-between px-6 py-5 border-b border-[#181818]">
                <Link
                  to="/"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="inline-flex items-center gap-2 text-xs tracking-[0.14em] uppercase text-[#CCCCCC] hover:text-white transition-colors"
                >
                  <ChevronLeft className="w-4 h-4 stroke-[1.5]" />
                  <span>HOME</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close My Vault navigation drawer"
                  className="w-8 h-8 rounded-full border border-[#222222] flex items-center justify-center text-[#A3A3A3] hover:text-white hover:border-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('profile')
                    setMobileDrawerOpen(false)
                  }}
                  className={`w-full rounded-xl border p-4 flex flex-col items-center text-center transition-colors cursor-pointer ${
                    activeTab === 'profile'
                      ? 'border-white/40 bg-[#111111]'
                      : 'border-[#222222] bg-[#0A0A0A] hover:border-white/25'
                  }`}
                >
                  <img
                    src={resolveMediaUrl(user?.profilePhoto || avatarLorenzo)}
                    alt={user?.fullName || 'Collector'}
                    loading="eager"
                    decoding="async"
                    className="w-16 h-16 rounded-full object-cover border border-[#222222]"
                  />
                  <h2 className="text-sm font-medium text-white mt-3">
                    {user?.fullName || 'Collector'}
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                    <span className="text-[9px] px-2 py-0.5 rounded bg-[#181818] border border-[#2A2A2A] text-[#CCCCCC] font-mono tracking-wider">
                      {memberTag}
                    </span>
                    <span className="text-[9px] px-2.5 py-0.5 rounded bg-[#7C4015]/80 text-[#F3B079] tracking-wider font-medium uppercase">
                      {user?.tierBadge || 'PATRON'}
                    </span>
                  </div>
                  <span className="mt-2.5 text-[10px] uppercase tracking-[0.16em] text-[#888888]">
                    Edit Profile →
                  </span>
                </button>

                <nav className="mt-6 space-y-2" aria-label="Mobile My Vault Navigation">
                  {SIDEBAR_ITEMS.map((item) => {
                    const Icon = item.icon
                    const isActive = activeTab === item.id
                    const showBadge = item.id === 'quotation' && pendingActionCount > 0
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id)
                          setMobileDrawerOpen(false)
                        }}
                        className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-xs rounded-xl transition-all cursor-pointer ${
                          isActive
                            ? 'bg-gradient-to-r from-[#2E2E2E]/90 via-[#151515]/85 to-transparent border border-white/25 text-white font-medium'
                            : 'text-[#8C8C8C] hover:text-white border border-transparent font-light'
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

              <div className="shrink-0 px-6 py-5 border-t border-[#181818] space-y-4 text-[11px]">
                <WalletConnectButton
                  compact
                  connected={walletConnected}
                  address={activeWalletKey}
                  balanceXlm={xlmBalance}
                  isWrongNetwork={isWrongNetwork}
                  connecting={walletConnecting}
                  onConnect={() => void connectWallet().catch(() => {})}
                  onDisconnect={disconnectWallet}
                />
                <div className="flex items-center justify-between text-[#737373]">
                  <Link
                    to="/artists"
                    onClick={() => setMobileDrawerOpen(false)}
                    className="hover:text-white transition-colors"
                  >
                    Public Gallery →
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false)
                      logout()
                    }}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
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
            active: activeTab === item.id,
            badge:
              item.id === 'quotation' && pendingActionCount > 0
                ? pendingActionCount
                : undefined,
            onClick: () => setActiveTab(item.id),
          }))
        }
        renderExpanded={(close) => (
          <div className="space-y-2.5 text-xs">
            <div className="flex items-center gap-3 px-2 py-2 rounded-2xl bg-black/60 border border-white/10">
              <img
                src={resolveMediaUrl(user?.profilePhoto || avatarLorenzo)}
                alt={user?.fullName || 'Collector'}
                loading="eager"
                decoding="async"
                className="w-10 h-10 rounded-full object-cover border border-white/15 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-white truncate">
                  {user?.fullName || 'Collector'}
                </p>
                <p className="text-[10px] font-mono text-[#888888] truncate">
                  {memberTag} · {user?.tierBadge || 'PATRON'}
                </p>
              </div>
            </div>

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('profile')
                  close()
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl transition-colors cursor-pointer ${
                  activeTab === 'profile'
                    ? 'bg-white text-black font-medium'
                    : 'text-[#D4D4D4] hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <UserCog className="w-4 h-4 stroke-[1.75]" />
                  <span>Edit Profile</span>
                </span>
                <span className="text-[10px] font-mono opacity-70">KYC</span>
              </button>

              <Link
                to="/artists"
                onClick={close}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[#D4D4D4] hover:bg-white/10 hover:text-white transition-colors"
              >
                <span className="inline-flex items-center gap-2.5">
                  <ExternalLink className="w-4 h-4 stroke-[1.75]" />
                  <span>Public Gallery</span>
                </span>
                <span className="text-[10px] opacity-60">→</span>
              </Link>

              {walletConnected && activeWalletKey ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-white/10 bg-black/50">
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
                    className="px-2.5 py-1 rounded-full border border-white/20 text-[10px] text-[#CCCCCC] hover:text-white hover:border-white cursor-pointer shrink-0"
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
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-[#D4D4D4] hover:bg-white/10 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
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
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-red-300 hover:bg-red-950/40 hover:text-red-200 transition-colors cursor-pointer"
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
