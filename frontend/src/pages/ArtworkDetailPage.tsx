import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Award,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ExternalLink,
  Lock,
  MessageCircle,
  X,
} from 'lucide-react'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { artworksApi } from '../services/heritageApi'
import {
  fetchArtworkCached,
  getCachedArtwork,
} from '../services/galleryCache'
import { useAuth } from '../context/useAuth'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import { deriveCertificateAssetCode } from '../features/wallet/stellarAsset'
import {
  buildStellarExpertAssetUrl,
  buildStellarExpertTxUrl,
} from '../features/wallet/stellarConfig'
import type { ApiArtwork, ApiAskResolveResponse } from '../types/api'
import {
  formatShortDate,
  resolveMediaUrl,
  shortenStellarKey,
} from '../utils/media'
import { FAST_MUSEUM_TRANSITION, MUSEUM_EASE } from '../utils/motion'
import BentoCard from '../components/BentoCard'
import ArtworkProvenanceModal from '../components/ArtworkProvenanceModal'
import StoryCarousel from '../components/StoryCarousel'

type DetailTabId = 'profile' | 'story' | 'certificate' | 'entitlement'

const TABS: { id: DetailTabId; label: string }[] = [
  { id: 'profile', label: 'Artwork Identity' },
  { id: 'story', label: 'Story' },
  { id: 'certificate', label: 'Certificate' },
  { id: 'entitlement', label: 'Entitlement' },
]

function formatPublicOwnerIdentity(params: {
  summary?: ApiArtwork['ownerSummary'] | null
  fallbackName: string
  fallbackSlug?: string
  fallbackWallet?: string | null
  shortenFn: (key?: string | null) => string
}): string {
  const { summary, fallbackName, fallbackSlug, fallbackWallet, shortenFn } = params
  const username =
    summary?.username ||
    (summary?.ownerType === 'ARTIST' ? fallbackSlug : undefined) ||
    fallbackSlug
  const handle = username ? `@${username}` : summary?.displayName || fallbackName
  const resolvedWallet = summary?.walletAddress || fallbackWallet || null
  const shortWallet =
    summary?.maskedWallet || (resolvedWallet ? shortenFn(resolvedWallet) : null)

  return shortWallet ? `${handle} · ${shortWallet}` : `${handle} · Wallet unlinked`
}

export default function ArtworkDetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { user, isAuthenticated } = useAuth()
  const { stellarConfig } = useStellarWallet()

  const [fetchedArtwork, setFetchedArtwork] = useState<ApiArtwork | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<DetailTabId>('profile')

  // Acquisition Inquiry Contact Modal State
  const [askModalOpen, setAskModalOpen] = useState(false)

  useBodyScrollLock(askModalOpen)

  useEffect(() => {
    if (!askModalOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAskModalOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [askModalOpen])
  const [askChannel, setAskChannel] = useState<'WHATSAPP' | 'TELEGRAM'>('WHATSAPP')
  const [askMessage, setAskMessage] = useState('')
  const [askSubmitting, setAskSubmitting] = useState(false)
  const [askError, setAskError] = useState<string | null>(null)
  const [askResult, setAskResult] = useState<ApiAskResolveResponse | null>(null)

  // Public Provenance Modal & Collapsible Provenance State
  const [provenanceModalOpen, setProvenanceModalOpen] = useState(false)
  const [provenanceOpen, setProvenanceOpen] = useState(false)

  const artwork =
    fetchedArtwork?.id === id ? fetchedArtwork : getCachedArtwork(id)

  useEffect(() => {
    if (!id) return
    let active = true

    fetchArtworkCached(id)
      .then((data) => {
        if (!active) return
        setFetchedArtwork(data)
        setErrorMsg(null)
      })
      .catch((err) => {
        if (!active) return
        if (!getCachedArtwork(id)) {
          setErrorMsg(err instanceof Error ? err.message : 'Artwork not found')
        }
      })

    return () => {
      active = false
    }
  }, [id])

  if (errorMsg && !artwork) {
    return (
      <div className="bg-[#0B0B0B] text-white min-h-screen pt-32 px-6 text-center">
        <p className="text-sm text-red-300">{errorMsg}</p>
        <button
          type="button"
          onClick={() => navigate('/artists')}
          className="mt-6 border border-[#333333] px-6 py-2 text-xs uppercase tracking-widest text-white hover:border-white cursor-pointer"
        >
          Back to Artists
        </button>
      </div>
    )
  }

  if (!artwork) {
    return (
      <div className="bg-[#0B0B0B] text-white min-h-screen pt-16 md:pt-28 pb-28 md:pb-24">
        <div className="max-w-[1280px] mx-auto px-6 md:px-12">
          <button
            type="button"
            onClick={() => navigate('/artists')}
            className="inline-flex items-center justify-center w-8 h-8 -ml-2 text-[#A3A3A3] hover:text-white transition-colors cursor-pointer"
            aria-label="Back to Artist Catalog"
          >
            <ChevronLeft className="w-5 h-5 stroke-[1.5]" />
          </button>
        </div>
      </div>
    )
  }

  const artistSlug = artwork.artist?.slug || ''
  const artistName = artwork.artist?.name || 'Tove Artist'
  const detailImages =
    Array.isArray(artwork.storyImages) && artwork.storyImages.length > 0
      ? artwork.storyImages
      : Array.isArray(artwork.detailImages) && artwork.detailImages.length > 0
        ? artwork.detailImages
        : [artwork.imageUrl]
  const storyParagraphs = artwork.storyText
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean)

  const isCurrentOwner = Boolean(
    user && artwork.currentOwnerType === 'COLLECTOR' && user.id === artwork.currentOwnerId
  )
  const askEnabled =
    artwork.askStatus === 'ACTIVE' && !artwork.isLockedForTransaction && !isCurrentOwner

  const handleOpenAskModal = () => {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: location } })
      return
    }
    setAskResult(null)
    setAskError(null)
    setAskMessage(
      `Hello, I am interested in "${artwork.title}" by ${artistName} curated on Tove Heritage.`
    )
    setAskModalOpen(true)
  }

  const handleSubmitAsk = async (e: FormEvent) => {
    e.preventDefault()
    setAskSubmitting(true)
    setAskError(null)
    try {
      const res = await artworksApi.recordAsk(artwork.id, {
        message: askMessage.trim() || undefined,
        preferredChannel: askChannel,
      })
      setAskResult(res)
      window.open(res.redirectUrl, '_blank', 'noopener,noreferrer')
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Unable to initiate owner contact inquiry')
    } finally {
      setAskSubmitting(false)
    }
  }

  const studioWalletFallback =
    artwork.ownerSummary?.walletAddress ||
    artwork.certificate?.contractAddress ||
    stellarConfig.thWalletPublicKey

  const currentOwnerDisplay = formatPublicOwnerIdentity({
    summary: artwork.ownerSummary,
    fallbackName: artistName,
    fallbackSlug: artistSlug || undefined,
    fallbackWallet:
      artwork.currentOwnerType === 'ARTIST' ? studioWalletFallback : null,
    shortenFn: shortenStellarKey,
  })

  const previousOwnerDisplay = formatPublicOwnerIdentity({
    summary: artwork.previousOwnerSummary,
    fallbackName: artistName,
    fallbackSlug: artistSlug || undefined,
    fallbackWallet: studioWalletFallback,
    shortenFn: shortenStellarKey,
  })

  return (
    <div className="bg-[#0B0B0B] text-white min-h-screen lg:h-[100dvh] lg:overflow-hidden pt-16 md:pt-24 pb-28 lg:pb-8 flex flex-col">
      <div className="max-w-[1280px] w-full mx-auto px-6 md:px-12 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col">
        <button
          type="button"
          onClick={() =>
            navigate(artistSlug ? `/artists/${artistSlug}` : '/artists')
          }
          className="shrink-0 self-start inline-flex items-center justify-center w-8 h-8 -ml-2 text-[#A3A3A3] hover:text-white transition-colors cursor-pointer"
          aria-label="Back to Artist Catalog"
        >
          <ChevronLeft className="w-5 h-5 stroke-[1.5]" />
        </button>

        <div className="mt-5 lg:mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-start lg:items-stretch lg:flex-1 lg:min-h-0">
          {/* Left: Fixed Framed Artwork Panel on Desktop */}
          <div className="lg:col-span-6 lg:h-full lg:flex lg:items-center lg:justify-center lg:min-h-0">
            <div className="th-art-mat w-full max-w-[540px] bg-white p-5 sm:p-7 md:p-8 shadow-2xl group">
              <div className="overflow-hidden bg-[#121212]">
                <img
                  src={resolveMediaUrl(artwork.imageUrl)}
                  alt={artwork.title}
                  loading="eager"
                  decoding="async"
                  fetchPriority="high"
                  className="w-full aspect-[4/3] lg:max-h-[58dvh] object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                />
              </div>
            </div>
          </div>

          {/* Right: Fixed Header + Tabs, Internally Scrollable Tab Body, Fixed Bottom Action Area */}
          <div className="lg:col-span-6 lg:h-full lg:min-h-0 flex flex-col">
            <div className="shrink-0">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="text-xl sm:text-2xl md:text-[26px] font-light tracking-[0.05em] uppercase text-white break-words">
                    {artwork.title}
                  </h1>
                  <p className="text-sm md:text-[15px] font-light text-[#9A9A9A] mt-1">
                    {artistName}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 border text-[10px] uppercase tracking-[0.14em] shrink-0 whitespace-nowrap ${
                    artwork.isLockedForTransaction
                      ? 'border-amber-700/70 bg-amber-950/50 text-amber-300'
                      : artwork.askStatus === 'ACTIVE'
                        ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                        : 'border-[#333333] text-[#737373]'
                  }`}
                >
                  {artwork.isLockedForTransaction
                    ? 'In Settlement'
                    : `Acquisition Inquiry · ${artwork.askStatus}`}
                </span>
              </div>

              {/* Tab Bar with layoutId active underline */}
              <div className="mt-6 lg:mt-7 border-b border-[#222222] flex items-center gap-6 sm:gap-9 overflow-x-auto no-scrollbar">
                {TABS.map((tab) => {
                  const isActive = activeTab === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative pb-3 text-xs sm:text-[13px] whitespace-nowrap transition-colors duration-300 cursor-pointer ${
                        isActive
                          ? 'text-white font-normal'
                          : 'text-[#737373] hover:text-[#CCCCCC] font-light'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {isActive && (
                        <motion.span
                          layoutId="artwork-detail-tab-indicator"
                          transition={{ duration: 0.45, ease: MUSEUM_EASE }}
                          className="absolute inset-x-0 bottom-0 h-[2px] bg-white"
                        />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Middle Internal Vertically Scrollable Area on Desktop */}
            <div
              data-lenis-prevent
              className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-2 th-subtle-scrollbar py-6"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.22, ease: MUSEUM_EASE }}
                >
                  {activeTab === 'profile' && (
                    <dl className="space-y-3.5 text-xs sm:text-[13px]">
                      {[
                        ['Title', artwork.title],
                        ['Artist', artistName],
                        ['Medium', artwork.medium],
                        ['Year', String(artwork.year)],
                        ['Dimension', artwork.dimension],
                        ['Current Owner', currentOwnerDisplay],
                      ].map(([label, val]) => (
                        <div
                          key={label}
                          className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 sm:gap-4 border-b border-[#141414] pb-3 last:border-0"
                        >
                          <dt className="text-[#737373] font-light shrink-0">{label}</dt>
                          <dd
                            className={`text-[#E5E5E5] font-light sm:text-right break-words ${
                              label === 'Current Owner' ? 'font-mono text-xs' : ''
                            }`}
                          >
                            {val}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {activeTab === 'story' && (
                    <div className="space-y-7">
                      <div className="space-y-5 text-xs sm:text-[13px] leading-[1.8] font-light text-[#CCCCCC]">
                        {storyParagraphs.map((para, index) => (
                          <p key={index}>{para}</p>
                        ))}
                      </div>

                      <StoryCarousel images={detailImages} title={artwork.title} />
                    </div>
                  )}

                  {activeTab === 'certificate' && (
                    <div>
                      {artwork.certificate ? (
                        <>
                          <BentoCard className="p-5 flex items-center gap-5">
                            <div className="bg-white p-1.5 w-20 h-16 shrink-0">
                              <img
                                src={resolveMediaUrl(artwork.imageUrl)}
                                alt={artwork.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <p className="text-[9px] uppercase tracking-[0.14em] text-[#888888]">
                                DIGITAL CERTIFICATE OF AUTHENTICITY (
                                {artwork.certificate.status})
                              </p>
                              <p className="text-xs sm:text-sm font-semibold text-white mt-1 truncate">
                                {artwork.title}
                              </p>
                              <p className="text-[11px] text-[#A3A3A3] mt-0.5">
                                {artistName}
                              </p>
                              <p className="text-[10px] text-[#666666] mt-1">
                                Issued by {artwork.certificate.issuer}
                              </p>
                            </div>
                          </BentoCard>

                          <dl className="mt-6 space-y-3 text-xs sm:text-[13px]">
                            {[
                              ['Certificate ID', artwork.certificate.certificateId],
                              ['Artwork ID', artwork.id],
                              ['Current Owner', currentOwnerDisplay],
                              ['Previous Owner', previousOwnerDisplay],
                              [
                                'Transaction ID',
                                artwork.certificate.transactionId || 'Pending Primary Settlement',
                              ],
                              [
                                'Ownership Transfer Date',
                                formatShortDate(
                                  artwork.certificate.ownershipTransferDate ||
                                    artwork.certificate.issueDate
                                ),
                              ],
                              ['Token Standard', artwork.certificate.tokenStandard],
                              ['Network', artwork.certificate.network],
                              [
                                'Contract / Issuer',
                                shortenStellarKey(artwork.certificate.contractAddress),
                              ],
                              [
                                'Token Asset Code',
                                artwork.stellarAssetCode ||
                                  artwork.certificate.tokenId ||
                                  deriveCertificateAssetCode(artwork.id),
                              ],
                              ['Certificate Status', artwork.certificate.status],
                            ].map(([label, val]) => (
                              <div
                                key={label}
                                className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 sm:gap-4"
                              >
                                <dt className="text-[#737373] font-light shrink-0">{label}</dt>
                                <dd className="text-[#E5E5E5] font-light sm:text-right font-mono text-xs break-all sm:break-normal sm:max-w-[300px]">
                                  {val}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </>
                      ) : (
                        <p className="text-xs text-[#737373]">
                          Digital certificate metadata has not been configured yet.
                        </p>
                      )}
                    </div>
                  )}

                  {activeTab === 'entitlement' && (
                    <div className="space-y-5">
                      <p className="text-xs sm:text-[13px] leading-[1.75] font-light text-[#CCCCCC]">
                        When this artwork is transferred, the acquiring collector enters the provenance chain and becomes eligible for algorithmic secondary-sale royalty allocation.
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <BentoCard className="sm:col-span-12 p-5 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-[9px] uppercase tracking-[0.18em] text-white">
                              YOUR ENTITLEMENT · NEXT BUYER POSITION
                            </p>
                            <p className="text-lg font-light text-white mt-1.5">
                              {artwork.nextBuyerEntitlement?.collectorPositionLabel ||
                                'First Collector'}
                            </p>
                          </div>
                          <span className="px-3 py-1 border border-[#333333] text-[10px] uppercase tracking-[0.14em] text-[#E5E5E5]">
                            {artwork.nextBuyerEntitlement?.rateMechanism === 'FIXED_RATE'
                              ? 'Fixed Rate'
                              : 'Progressive Reduction'}
                          </span>
                        </BentoCard>

                        <BentoCard className="sm:col-span-6 p-5">
                          <p className="text-[9px] uppercase tracking-[0.18em] text-[#737373]">
                            ROYALTY ENTITLEMENT
                          </p>
                          <p className="text-3xl font-light text-white mt-2">
                            {(
                              artwork.nextBuyerEntitlement?.royaltyEntitlementPercent ?? 1
                            ).toFixed(2)}
                            %
                          </p>
                          <p className="text-[11px] text-[#737373] mt-1.5">
                            Eligible secondary transfer allocation
                          </p>
                        </BentoCard>

                        <BentoCard className="sm:col-span-6 p-5">
                          <p className="text-[9px] uppercase tracking-[0.18em] text-[#737373]">
                            ROYALTY REDUCTION
                          </p>
                          <p className="text-3xl font-light text-white mt-2">
                            {(
                              artwork.nextBuyerEntitlement?.royaltyReductionPercent ?? 0
                            ).toFixed(2)}
                            %
                          </p>
                          <p className="text-[11px] text-[#737373] mt-1.5">
                            {artwork.nextBuyerEntitlement?.nextCollectorPosition === 1
                              ? 'Zero reduction for First Collector'
                              : 'Progressive taper across future transfers'}
                          </p>
                        </BentoCard>
                      </div>

                      {/* Collapsible Provenance Accordion */}
                      {artwork.maskedProvenance && artwork.maskedProvenance.length > 0 && (
                        <BentoCard className="overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setProvenanceOpen((prev) => !prev)}
                            aria-expanded={provenanceOpen}
                            className="w-full p-5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#0D0D0D] transition-colors"
                          >
                            <div className="flex items-center gap-2.5">
                              <span className="text-[10px] uppercase tracking-[0.18em] text-white font-medium">
                                Provenance
                              </span>
                              <span className="text-[10px] font-mono text-[#737373]">
                                ({artwork.maskedProvenance.length})
                              </span>
                            </div>
                            {provenanceOpen ? (
                              <ChevronUp className="w-4 h-4 text-[#A3A3A3] shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-[#A3A3A3] shrink-0" />
                            )}
                          </button>

                          <AnimatePresence initial={false}>
                            {provenanceOpen && (
                              <motion.div
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                exit={{ opacity: 0, height: 0 }}
                                transition={{ duration: 0.25, ease: MUSEUM_EASE }}
                                className="overflow-hidden border-t border-[#181818]"
                              >
                                <div className="px-5 pb-4 divide-y divide-[#1A1A1A] text-xs">
                                  {artwork.maskedProvenance.map((node, index) => (
                                    <div
                                      key={`${node.stage}-${index}`}
                                      className="py-3 flex items-center justify-between gap-3"
                                    >
                                      <div>
                                        <span className="text-[9px] font-mono uppercase tracking-[0.14em] text-[#737373]">
                                          {node.stage.replace(/_/g, ' ')}
                                        </span>
                                        <p className="text-white font-light mt-0.5">
                                          {node.label}
                                        </p>
                                        <p className="text-[10px] text-[#737373]">
                                          {formatShortDate(node.timestamp)}
                                        </p>
                                      </div>
                                      {node.stage !== 'ORIGINAL_ARTIST' &&
                                        typeof node.royaltyPercent === 'number' && (
                                          <div className="text-right font-mono text-[11px] text-[#E5E5E5]">
                                            {node.royaltyPercent.toFixed(2)}%
                                          </div>
                                        )}
                                    </div>
                                  ))}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </BentoCard>
                      )}
                    </div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Fixed Bottom Action Bar */}
            <div className="shrink-0 pt-4 border-t border-[#181818]">
              {activeTab === 'certificate' ? (
                artwork.certificate ? (
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => setProvenanceModalOpen(true)}
                      className="inline-flex items-center gap-2 bg-white text-black px-5 py-2.5 text-[11px] font-medium uppercase tracking-[0.12em] hover:bg-[#E2E2E2] transition-colors cursor-pointer"
                    >
                      <Award className="w-3.5 h-3.5" />
                      <span>VIEW PROVENANCE</span>
                    </button>

                    {buildStellarExpertTxUrl(
                      artwork.certificate.mintTxHash,
                      stellarConfig.explorerTxBaseUrl
                    ) && (
                      <a
                        href={
                          buildStellarExpertTxUrl(
                            artwork.certificate.mintTxHash,
                            stellarConfig.explorerTxBaseUrl
                          )!
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 border border-[#323232] bg-[#121212] px-4 py-2.5 text-[11px] uppercase tracking-[0.12em] text-white hover:border-white transition-colors"
                      >
                        <span>Verify on Stellar Explorer</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}

                    {buildStellarExpertAssetUrl(
                      artwork.certificate.tokenId,
                      artwork.certificate.contractAddress,
                      stellarConfig.explorerAssetBaseUrl
                    ) && (
                      <a
                        href={
                          buildStellarExpertAssetUrl(
                            artwork.certificate.tokenId,
                            artwork.certificate.contractAddress,
                            stellarConfig.explorerAssetBaseUrl
                          )!
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 border border-[#242424] bg-[#121212] px-4 py-2.5 text-[11px] uppercase tracking-[0.12em] text-[#CCCCCC] hover:text-white hover:border-[#555555] transition-colors"
                      >
                        <span>Inspect Certificate Asset</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="text-[11px] text-[#737373]">
                    Digital certificate issuance pending primary placement.
                  </p>
                )
              ) : (
                <div>
                  <button
                    type="button"
                    disabled={!askEnabled}
                    onClick={handleOpenAskModal}
                    aria-label="Acquisition Inquiry"
                    title={
                      askEnabled
                        ? 'Initiate private Acquisition Inquiry with current owner'
                        : artwork.isLockedForTransaction
                          ? 'Artwork locked during active settlement'
                          : isCurrentOwner
                            ? 'Manage Acquisition Inquiry status in My Vault'
                            : 'Acquisition Inquiry disabled by current owner'
                    }
                    className="w-full bg-white text-black py-3.5 text-xs sm:text-sm font-normal tracking-wide hover:bg-[#E2E2E2] active:scale-[0.99] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2"
                  >
                    {artwork.isLockedForTransaction ? (
                      <>
                        <Lock className="w-4 h-4" />
                        <span>Locked — Transaction in Progress</span>
                      </>
                    ) : isCurrentOwner ? (
                      <span>Owned by You (Manage Inquiry in My Vault)</span>
                    ) : artwork.askStatus !== 'ACTIVE' ? (
                      <span>Acquisition Inquiry Disabled by Owner</span>
                    ) : (
                      <>
                        <MessageCircle className="w-4 h-4" />
                        <span>Acquisition Inquiry</span>
                      </>
                    )}
                  </button>

                  <p className="mt-2.5 text-[11px] text-[#737373] leading-relaxed">
                    The acquisition process takes place privately through an Acquisition Inquiry with the current owner.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Direct ASK Owner Contact Drawer/Modal */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {askModalOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35, ease: MUSEUM_EASE }}
                className="th-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6 overflow-hidden overscroll-none"
                onClick={() => setAskModalOpen(false)}
              >
                <motion.div
                  initial={{ opacity: 0, y: 16, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.985 }}
                  transition={FAST_MUSEUM_TRANSITION}
                  className="relative flex flex-col w-full max-w-md max-h-[90dvh] bg-[#121212] border border-[#242424] rounded-2xl overflow-hidden text-white shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => setAskModalOpen(false)}
                    className="absolute top-5 right-5 z-10 text-[#737373] hover:text-white cursor-pointer"
                    aria-label="Close Acquisition Inquiry modal"
                  >
                    <X className="w-5 h-5" />
                  </button>

                  <div
                    data-lenis-prevent
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 sm:p-8"
                  >
                    {!askResult ? (
                      <form onSubmit={handleSubmitAsk} className="space-y-5">
                        <div className="pr-8">
                          <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
                            ACQUISITION INQUIRY · DIRECT OWNER CONTACT
                          </p>
                          <h3 className="text-xl font-light text-white mt-2">
                            Private Acquisition Inquiry
                          </h3>
                          <p className="text-xs text-[#9A9A9A] mt-1 leading-relaxed">
                            Target holder:{' '}
                            <span className="text-white">
                              {artwork.ownerSummary?.displayName || artistName}
                            </span>
                          </p>
                        </div>

                        {askError && (
                          <div className="border border-red-800/70 bg-red-950/40 p-3 text-xs text-red-300">
                            {askError}
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-3">
                          {(['WHATSAPP', 'TELEGRAM'] as const).map((channel) => (
                            <button
                              key={channel}
                              type="button"
                              onClick={() => setAskChannel(channel)}
                              className={`py-2.5 border text-xs tracking-wider cursor-pointer transition-colors ${
                                askChannel === channel
                                  ? 'bg-white text-black border-white font-medium'
                                  : 'bg-[#0B0B0B] text-[#888888] border-[#242424] hover:text-white'
                              }`}
                            >
                              {channel}
                            </button>
                          ))}
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                            PRE-FILLED INQUIRY MESSAGE
                          </label>
                          <textarea
                            rows={3}
                            value={askMessage}
                            onChange={(e) => setAskMessage(e.target.value)}
                            className="w-full bg-[#121212] border border-[#222222] px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-white resize-none"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={askSubmitting}
                          className="w-full bg-white text-black py-3 text-xs font-medium tracking-wide hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {askSubmitting
                            ? 'Logging Acquisition Inquiry...'
                            : `Submit Acquisition Inquiry via ${askChannel}`}
                        </button>
                      </form>
                    ) : (
                      <div className="space-y-5 text-center">
                        <MessageCircle className="w-8 h-8 mx-auto text-emerald-400 stroke-[1.5]" />
                        <div>
                          <h3 className="text-lg font-light text-white">
                            Acquisition Inquiry Logged
                          </h3>
                          <p className="text-xs text-[#9A9A9A] mt-1.5 leading-relaxed">
                            Connected with <span className="text-white">{askResult.ownerDisplayName}</span>{' '}
                            via {askResult.channel}. Agree terms offline, then complete escrow via your Quotation
                            in My Vault.
                          </p>
                        </div>
                        <a
                          href={askResult.redirectUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center justify-center gap-2 w-full bg-white text-black py-3 text-xs font-medium hover:bg-[#E2E2E2] transition-colors"
                        >
                          <span>Open {askResult.channel} Conversation</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    )}
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      <ArtworkProvenanceModal
        isOpen={provenanceModalOpen}
        onClose={() => setProvenanceModalOpen(false)}
        artwork={artwork}
        currentOwnerDisplay={currentOwnerDisplay}
        previousOwnerDisplay={previousOwnerDisplay}
      />
    </div>
  )
}
