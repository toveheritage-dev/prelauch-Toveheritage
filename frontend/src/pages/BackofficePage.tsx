import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import {
  artistsApi,
  artworksApi,
  auditApi,
  backofficeApi,
  quotationsApi,
  transactionsApi,
  usersApi,
} from '../services/heritageApi'
import {
  invalidateAndRefetchOwnershipCaches,
  invalidateGalleryCache,
} from '../services/galleryCache'
import type {
  ApiActivityLog,
  ApiArtist,
  ApiArtwork,
  ApiAskLog,
  ApiBackofficeArtworksProvenanceResponse,
  ApiBackofficeStellarHealth,
  ApiBackofficeWalletOverview,
  ApiQuotation,
  ApiTransaction,
  ApiUser,
  CustodyStatus,
} from '../types/api'
import { shortenStellarKey } from '../utils/media'
import BackofficeHeader from '../components/backoffice/BackofficeHeader'
import { type BackofficeTab } from '../components/backoffice/backofficeTabs'
import BackofficeKpiStrip from '../components/backoffice/BackofficeKpiStrip'
import UsersManagementTab from '../components/backoffice/UsersManagementTab'
import PlatformContentTab from '../components/backoffice/PlatformContentTab'
import ArtworkProvenanceTab from '../components/backoffice/ArtworkProvenanceTab'
import SettlementsTab from '../components/backoffice/SettlementsTab'
import LogsAuditTab from '../components/backoffice/LogsAuditTab'
import BackofficeWalletTab from '../components/backoffice/BackofficeWalletTab'
import QuotationFlowModal from '../components/QuotationFlowModal'

export default function BackofficePage() {
  const { logout } = useAuth()
  const {
    stellarConfig,
    connected: freighterConnected,
    address: freighterAddress,
    connecting: freighterConnecting,
    isWrongNetwork,
    walletError,
    connectWallet,
    disconnectWallet,
    signAndSubmitXdr,
  } = useStellarWallet()

  const [activeTab, setActiveTab] = useState<BackofficeTab>('users')
  const [loading, setLoading] = useState(true)
  const [apiError, setApiError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [settlingTxId, setSettlingTxId] = useState<string | null>(null)
  const [settlingStageLabel, setSettlingStageLabel] = useState<string | null>(null)

  const [stellarHealth, setStellarHealth] = useState<ApiBackofficeStellarHealth | null>(null)
  const [walletOverview, setWalletOverview] = useState<ApiBackofficeWalletOverview | null>(null)
  const [kycUsers, setKycUsers] = useState<ApiUser[]>([])
  const [artists, setArtists] = useState<ApiArtist[]>([])
  const [artworks, setArtworks] = useState<ApiArtwork[]>([])
  const [quotations, setQuotations] = useState<ApiQuotation[]>([])
  const [transactions, setTransactions] = useState<ApiTransaction[]>([])
  const [activityLogs, setActivityLogs] = useState<ApiActivityLog[]>([])
  const [askLogs, setAskLogs] = useState<ApiAskLog[]>([])
  const [provenanceData, setProvenanceData] =
    useState<ApiBackofficeArtworksProvenanceResponse | null>(null)

  const [boFlowModal, setBoFlowModal] = useState<{
    isOpen: boolean
    initialQuotation?: ApiQuotation | null
  }>({ isOpen: false })

  const loadBackofficeData = useCallback(async () => {
    setLoading(true)
    setApiError(null)
    try {
      const [
        walletOverviewData,
        healthData,
        usersList,
        artistsList,
        artworksList,
        provenanceRes,
        quotesList,
        txList,
        logsList,
        asksList,
      ] = await Promise.all([
        backofficeApi.getWalletOverview().catch(() => null),
        backofficeApi.getStellarHealth().catch(() => null),
        backofficeApi.getUsers().catch(() => usersApi.listAll()),
        artistsApi.list(),
        artworksApi.listAdmin(),
        backofficeApi.getArtworksProvenance().catch(() => null),
        quotationsApi.list(),
        transactionsApi.list(),
        auditApi.list({ limit: 100 }),
        artworksApi.getAskLogs(),
      ])
      setWalletOverview(walletOverviewData)
      setStellarHealth(walletOverviewData?.stellarHealth || healthData)
      setKycUsers(usersList)
      setArtists(artistsList)
      setArtworks(artworksList)
      setProvenanceData(provenanceRes)
      setQuotations(quotesList)
      setTransactions(txList)
      setActivityLogs(logsList)
      setAskLogs(asksList)
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to load backoffice records'
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([
      backofficeApi.getWalletOverview().catch(() => null),
      backofficeApi.getStellarHealth().catch(() => null),
      backofficeApi.getUsers().catch(() => usersApi.listAll()),
      artistsApi.list(),
      artworksApi.listAdmin(),
      backofficeApi.getArtworksProvenance().catch(() => null),
      quotationsApi.list(),
      transactionsApi.list(),
      auditApi.list({ limit: 100 }),
      artworksApi.getAskLogs(),
    ])
      .then(
        ([
          walletOverviewData,
          healthData,
          usersList,
          artistsList,
          artworksList,
          provenanceRes,
          quotesList,
          txList,
          logsList,
          asksList,
        ]) => {
          if (!active) return
          setWalletOverview(walletOverviewData)
          setStellarHealth(walletOverviewData?.stellarHealth || healthData)
          setKycUsers(usersList)
          setArtists(artistsList)
          setArtworks(artworksList)
          setProvenanceData(provenanceRes)
          setQuotations(quotesList)
          setTransactions(txList)
          setActivityLogs(logsList)
          setAskLogs(asksList)
        }
      )
      .catch((err) => {
        if (!active) return
        setApiError(
          err instanceof Error ? err.message : 'Failed to load backoffice records'
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const kpiMetrics = useMemo(() => {
    const isArchived = (t: ApiTransaction) =>
      Boolean(t.blockchainErrorLog?.startsWith('[ARCHIVED_LEGACY_ESCROW]')) ||
      t.orderStatus === 'FAILED' ||
      t.quotation?.status === 'CANCELLED'

    const activeOrders = transactions.filter((t) => !isArchived(t))
    const settledOrders = activeOrders.filter(
      (t) =>
        t.paymentStatus === 'PAYMENT_VERIFIED' &&
        (t.settlementStatus === 'SETTLED' || t.settlementStatus === 'SUCCEEDED') &&
        (t.certificateDeliveryStatus === 'SUCCEEDED' ||
          t.certificateDeliveryStatus === 'SETTLED')
    ).length
    const pendingSettlement = activeOrders.length - settledOrders
    const attentionCount = activeOrders.filter(
      (t) =>
        t.settlementStatus === 'FAILED_RETRYABLE' ||
        t.certificateDeliveryStatus === 'FAILED_RETRYABLE' ||
        (t.paymentStatus === 'PAYMENT_VERIFIED' && t.settlementStatus === 'PENDING')
    ).length
    const collectorsCount = kycUsers.filter((u) => u.role === 'COLLECTOR').length
    return {
      pendingSettlement,
      settledOrders,
      publishedArtworks: artworks.length,
      collectorsCount,
      attentionCount,
    }
  }, [transactions, artworks, kycUsers])

  const handleVerifyKyc = async (targetUserId: string) => {
    setApiError(null)
    setNotice(null)
    try {
      const updated = await usersApi.reviewKyc(targetUserId, { status: 'VERIFIED' })
      setKycUsers((prev) =>
        prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
      )
      setNotice(`Collector KYC marked VERIFIED for ${updated.email}.`)
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to verify KYC')
    }
  }

  const handleRevisionOrReject = async (
    targetUserId: string,
    mode: 'REQUIRES_REVISION' | 'REJECTED',
    note: string
  ) => {
    setApiError(null)
    setNotice(null)
    try {
      const updated = await usersApi.reviewKyc(targetUserId, {
        status: mode,
        kycRevisionNote: note,
      })
      setKycUsers((prev) =>
        prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
      )
      setNotice(`Collector KYC marked ${mode} with compliance note.`)
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to update KYC status')
    }
  }

  const handleSaveArtist = async (
    editingId: string | null,
    form: {
      name: string
      slug: string
      discipline: string
      bio: string
      artistStatement: string
      portraitUrl: string
      bannerUrl: string
      contactInfo: string
      whatsappLink: string
      contactNumber: string
      curatorName: string
      curatorPhotoUrl: string
      curatorQuote: string
    }
  ) => {
    setApiError(null)
    setNotice(null)
    try {
      const payload = {
        ...form,
        bannerUrl: form.bannerUrl.trim() || undefined,
        artistStatement: form.artistStatement.trim() || undefined,
        contactInfo: form.contactInfo.trim() || undefined,
        whatsappLink: form.whatsappLink.trim() || undefined,
        contactNumber: form.contactNumber.trim() || undefined,
        slug: form.slug.trim() || undefined,
      }
      if (editingId) {
        await artistsApi.update(editingId, payload)
        setNotice(`Non-platform Artist "${form.name}" updated.`)
      } else {
        await artistsApi.create(payload)
        setNotice(`Non-platform Artist "${form.name}" registered.`)
      }
      invalidateGalleryCache()
      await loadBackofficeData()
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to save artist')
    }
  }

  const handleDeleteArtist = async (id: string) => {
    setApiError(null)
    try {
      await artistsApi.delete(id)
      invalidateGalleryCache()
      setNotice('Artist profile deleted.')
      await loadBackofficeData()
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Cannot delete artist')
    }
  }

  const handleSaveArtwork = async (
    editingId: string | null,
    form: {
      artistId: string
      title: string
      medium: string
      year: string
      dimension: string
      uniqueness: string
      artMovement: string
      priceUsdc: string
      imageUrl: string
      storyImages: string[]
      storyText: string
      certificateId: string
      contractAddress: string
      tokenId: string
      issuer: string
    }
  ) => {
    setApiError(null)
    try {
      const cleanedImages = form.storyImages.map((s) => s.trim()).filter(Boolean)
      const storyImageList = cleanedImages.length > 0 ? cleanedImages : [form.imageUrl]
      const payload = {
        artistId: form.artistId,
        title: form.title,
        medium: form.medium,
        year: Number(form.year),
        dimension: form.dimension,
        uniqueness: form.uniqueness,
        artMovement: form.artMovement,
        priceUsdc: Number(form.priceUsdc || 0),
        imageUrl: form.imageUrl,
        storyText: form.storyText,
        detailImages: storyImageList,
        storyImages: storyImageList,
        askStatus: 'ACTIVE' as const,
        status: 'AVAILABLE' as const,
        certificate: {
          certificateId: form.certificateId,
          tokenStandard: 'SEP-41',
          network: 'Stellar Testnet',
          contractAddress: form.contractAddress,
          tokenId: form.tokenId,
          issuer: form.issuer,
          status: 'PENDING_ISSUANCE' as const,
        },
      }
      if (editingId) {
        await artworksApi.update(editingId, payload)
        setNotice(`Artwork "${form.title}" updated.`)
      } else {
        await artworksApi.create(payload)
        setNotice(`Artwork "${form.title}" cataloged under Artist studio.`)
      }
      invalidateGalleryCache()
      await loadBackofficeData()
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to save artwork')
    }
  }

  const handleDeleteArtwork = async (id: string) => {
    setApiError(null)
    try {
      await artworksApi.delete(id)
      invalidateGalleryCache()
      setNotice('Artwork removed from catalog.')
      await loadBackofficeData()
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Cannot delete artwork')
    }
  }

  const handleCreateQuotation = async (payload: {
    artworkId: string
    buyerEmail: string
    sellerWalletAddress?: string
    agreedPrice: number
    shippingFee?: number
    shippingFeeRecipient?: 'SELLER' | 'PLATFORM'
    currency: 'XLM' | 'USDC'
    expirationDate: string
    additionalTerms?: string
  }) => {
    setApiError(null)
    setNotice(null)
    try {
      const created = await quotationsApi.createByBackoffice({
        ...payload,
        sendImmediately: true,
      })
      setNotice(`Backoffice Quotation ${created.quotationCode} created (${created.status}).`)
      await loadBackofficeData()
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to create quotation')
    }
  }

  const handleConfirmEscrow = async (txId: string, hash: string) => {
    const clean = hash.trim()
    if (!/^[a-fA-F0-9]{64}$/.test(clean)) {
      setApiError('Enter a valid 64-character Horizon Testnet transaction hash first.')
      return
    }
    setSettlingTxId(txId)
    setApiError(null)
    setNotice(null)
    try {
      await transactionsApi.confirmEscrow(txId, { stellarTxHash: clean })
      setNotice('Escrow funds verified on Horizon Testnet & ownership synced.')
      await Promise.all([loadBackofficeData(), invalidateAndRefetchOwnershipCaches()])
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to verify escrow hash')
    } finally {
      setSettlingTxId(null)
    }
  }

  const handleSyncOwnership = async (txId: string) => {
    setSettlingTxId(txId)
    setApiError(null)
    setNotice(null)
    try {
      const synced = await transactionsApi.syncOwnership(txId)
      setNotice(
        `Order ${synced.orderId}: Artwork custody, OwnershipHistory, and Buyer Vault synced.`
      )
      await Promise.all([loadBackofficeData(), invalidateAndRefetchOwnershipCaches()])
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to sync artwork ownership')
    } finally {
      setSettlingTxId(null)
    }
  }

  const escrowPublicKey = (
    walletOverview?.stellarHealth.escrowPublicKey ||
    stellarHealth?.escrowPublicKey ||
    stellarConfig.thWalletPublicKey ||
    ''
  ).trim()

  const freighterMatchesEscrow = Boolean(
    freighterConnected &&
      freighterAddress &&
      escrowPublicKey &&
      freighterAddress === escrowPublicKey &&
      !isWrongNetwork
  )
  const serverEscrowConfigured = Boolean(
    walletOverview?.stellarHealth.escrowConfigured ?? stellarHealth?.escrowConfigured
  )
  const hybridSignerReady = freighterMatchesEscrow || serverEscrowConfigured
  const signingModeLabel: 'FREIGHTER_ESCROW' | 'SERVER_ESCROW' | 'NONE' =
    freighterMatchesEscrow
      ? 'FREIGHTER_ESCROW'
      : serverEscrowConfigured
        ? 'SERVER_ESCROW'
        : 'NONE'

  const handleConnectFreighter = async () => {
    setApiError(null)
    setNotice(null)
    try {
      const addr = await connectWallet()
      if (addr && escrowPublicKey && addr !== escrowPublicKey) {
        setApiError(
          `Active Freighter wallet (${shortenStellarKey(addr)}) does not match Escrow (${shortenStellarKey(escrowPublicKey)}). Switch accounts in the Freighter extension to sign settlement.`
        )
      } else if (addr) {
        setNotice(`Freighter Escrow Signer connected (${shortenStellarKey(addr)}).`)
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Unable to connect Freighter Wallet')
    }
  }

  const runHybridSettlement = async (tx: ApiTransaction, isRetry: boolean) => {
    const canFreighterSign = Boolean(freighterMatchesEscrow && freighterAddress)

    if (!canFreighterSign && !serverEscrowConfigured) {
      setApiError(
        `Connect Escrow Wallet (${escrowPublicKey ? shortenStellarKey(escrowPublicKey) : 'Configured Escrow Wallet'}) via Freighter in the Wallet tab to sign distribution, or configure TH_WALLET_SECRET_KEY on the server.`
      )
      return
    }

    setSettlingTxId(tx.id)
    setSettlingStageLabel(null)
    setApiError(null)
    setNotice(null)

    try {
      // Mode 1: Freighter Wallet Escrow Signing (Priority when Admin connected matching Escrow signer)
      if (canFreighterSign && freighterAddress) {
        setSettlingStageLabel('Building atomic Stellar XDR...')
        const built = await backofficeApi.buildSettlementXdr(tx.orderId, {
          signerPublicKey: freighterAddress,
        })

        const txHash = await signAndSubmitXdr({
          unsignedXdr: built.unsignedXdr,
          networkPassphrase: built.networkPassphrase,
          requiredSignerAddress: built.signerPublicKey,
          onStageChange: (stage) => {
            if (stage === 'SIGNING_FREIGHTER') {
              setSettlingStageLabel('Waiting Freighter signature...')
            } else if (stage === 'SUBMITTING_STELLAR') {
              setSettlingStageLabel('Submitting to Stellar Testnet (~5s)...')
            }
          },
        })

        setSettlingStageLabel('Verifying on Horizon & issuing SEP-41...')
        const confirmed = await backofficeApi.confirmSettlement(tx.orderId, {
          txHash,
          signerPublicKey: freighterAddress,
        })

        setNotice(
          `Order ${confirmed.orderId}: Payout & SEP-41 Digital Certificate verified on Stellar Testnet (${txHash.slice(0, 12)}...).`
        )
        await Promise.all([loadBackofficeData(), invalidateAndRefetchOwnershipCaches()])
        return
      }

      // Mode 2: Server Keypair Fallback (if TH_WALLET_SECRET_KEY is configured cleanly)
      setSettlingStageLabel(isRetry ? 'Retrying server settlement...' : 'Submitting to Horizon...')
      const updated =
        tx.settlementStatus !== 'SETTLED' && tx.settlementStatus !== 'SUCCEEDED'
          ? await transactionsApi.releaseSettlement(tx.id)
          : await transactionsApi.retryCertificate(tx.id)

      if (updated.recoveryWarning) {
        setApiError(updated.recoveryWarning)
      } else {
        setNotice(
          `Order ${updated.orderId}: Payout & SEP-41 Digital Certificate succeeded on Stellar Testnet.`
        )
      }
      await Promise.all([loadBackofficeData(), invalidateAndRefetchOwnershipCaches()])
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to execute Stellar settlement'
      )
    } finally {
      setSettlingStageLabel(null)
      setSettlingTxId(null)
    }
  }

  const handleDistribute = async (tx: ApiTransaction) => {
    await runHybridSettlement(tx, false)
  }

  const handleRetryBlockchain = async (tx: ApiTransaction) => {
    await runHybridSettlement(tx, true)
  }

  const handleUpdateArtworkPosition = async (
    artworkId: string,
    payload: { custodyStatus: CustodyStatus; currentLocation?: string }
  ) => {
    setApiError(null)
    setNotice(null)
    try {
      const updated = await backofficeApi.updateArtworkPosition(artworkId, payload)
      setNotice(
        `Updated physical position for "${updated.title}" -> ${updated.custodyStatus} (${updated.currentLocation || 'Recorded'}).`
      )
      await loadBackofficeData()
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to update artwork position'
      )
    }
  }

  const handleArchiveLegacyOrder = async (tx: ApiTransaction) => {
    setSettlingTxId(tx.id)
    setSettlingStageLabel('Archiving test order...')
    setApiError(null)
    setNotice(null)
    try {
      const archived = await backofficeApi.archiveLegacyOrder(tx.orderId, {
        reason: 'Legacy Escrow test order archived from Backoffice queue',
      })
      setNotice(
        `Order ${archived.orderId} marked Cancelled / Archived and artwork unlocked.`
      )
      await Promise.all([loadBackofficeData(), invalidateAndRefetchOwnershipCaches()])
    } catch (err) {
      setApiError(
        err instanceof Error ? err.message : 'Failed to archive test order'
      )
    } finally {
      setSettlingStageLabel(null)
      setSettlingTxId(null)
    }
  }

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white flex flex-col">
      <BackofficeHeader
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onReload={() => void loadBackofficeData()}
        loading={loading}
        stellarHealth={stellarHealth}
        escrowPublicKey={escrowPublicKey}
        freighterConnected={freighterConnected}
        freighterAddress={freighterAddress}
        freighterConnecting={freighterConnecting}
        isWrongNetwork={isWrongNetwork}
        onConnectFreighter={handleConnectFreighter}
        onDisconnectFreighter={disconnectWallet}
        attentionCount={kpiMetrics.attentionCount}
        onLogout={logout}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 md:px-12 py-6 sm:py-8 pb-16 space-y-6">
        <BackofficeKpiStrip
          pendingSettlementCount={kpiMetrics.pendingSettlement}
          settledOrdersCount={kpiMetrics.settledOrders}
          publishedArtworksCount={kpiMetrics.publishedArtworks}
          collectorsCount={kpiMetrics.collectorsCount}
        />

        {apiError && (
          <div className="border border-[#78350F] bg-[#1A1005] rounded-xl p-4 text-xs text-[#F59E0B] flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{apiError}</span>
          </div>
        )}

        {notice && (
          <div className="border border-[#10B981]/50 bg-[#10B981]/10 rounded-xl p-4 text-xs text-[#10B981]">
            {notice}
          </div>
        )}

        {activeTab === 'users' && (
          <UsersManagementTab
            users={kycUsers}
            onVerifyKyc={handleVerifyKyc}
            onSubmitRevisionOrReject={handleRevisionOrReject}
          />
        )}

        {activeTab === 'content' && (
          <PlatformContentTab
            artists={artists}
            artworks={artworks}
            defaultThWalletPublicKey={stellarConfig.thWalletPublicKey || ''}
            onSaveArtist={handleSaveArtist}
            onDeleteArtist={handleDeleteArtist}
            onSaveArtwork={handleSaveArtwork}
            onDeleteArtwork={handleDeleteArtwork}
          />
        )}

        {activeTab === 'provenance' && (
          <ArtworkProvenanceTab
            data={provenanceData}
            explorerTxBaseUrl={stellarConfig.explorerTxBaseUrl}
            onUpdatePosition={handleUpdateArtworkPosition}
          />
        )}

        {activeTab === 'settlements' && (
          <SettlementsTab
            artworks={artworks}
            quotations={quotations}
            transactions={transactions}
            explorerTxBaseUrl={stellarConfig.explorerTxBaseUrl}
            settlingTxId={settlingTxId}
            settlingStageLabel={settlingStageLabel}
            hybridSignerReady={hybridSignerReady}
            signingModeLabel={signingModeLabel}
            escrowPublicKey={escrowPublicKey}
            onGoToWalletTab={() => setActiveTab('wallet')}
            onOpenSplitModal={(q) =>
              setBoFlowModal({ isOpen: true, initialQuotation: q || null })
            }
            onCreateQuotation={handleCreateQuotation}
            onConfirmEscrow={handleConfirmEscrow}
            onSyncOwnership={handleSyncOwnership}
            onDistribute={handleDistribute}
            onRetryBlockchain={handleRetryBlockchain}
            onArchiveLegacyOrder={handleArchiveLegacyOrder}
          />
        )}

        {activeTab === 'logs' && (
          <LogsAuditTab activityLogs={activityLogs} askLogs={askLogs} />
        )}

        {activeTab === 'wallet' && (
          <BackofficeWalletTab
            overview={walletOverview}
            explorerTxBaseUrl={stellarConfig.explorerTxBaseUrl}
            defaultEscrowPublicKey={escrowPublicKey}
            freighterConnected={freighterConnected}
            freighterAddress={freighterAddress}
            freighterConnecting={freighterConnecting}
            isWrongNetwork={isWrongNetwork}
            walletError={walletError}
            onConnectFreighter={handleConnectFreighter}
            onDisconnectFreighter={disconnectWallet}
            onRefreshOverview={() => void loadBackofficeData()}
          />
        )}
      </main>

      <QuotationFlowModal
        isOpen={boFlowModal.isOpen}
        onClose={() => setBoFlowModal({ isOpen: false })}
        availableArtworks={artworks.filter((w) => !w.isLockedForTransaction)}
        initialQuotation={boFlowModal.initialQuotation}
        onQuotationCreated={async (created) => {
          setNotice(
            `Backoffice Quotation ${created.quotationCode} created (${created.settlementMode}).`
          )
          await loadBackofficeData()
        }}
        onQuotationUpdated={async () => {
          await loadBackofficeData()
        }}
        onPaymentVerified={async () => {
          await Promise.all([loadBackofficeData(), invalidateAndRefetchOwnershipCaches()])
        }}
      />
    </div>
  )
}
