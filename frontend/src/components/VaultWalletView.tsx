import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { Horizon } from '@stellar/stellar-sdk'
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Plus,
  Send,
  Wallet,
  X,
} from 'lucide-react'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import type { StellarTxStage } from '../features/wallet/StellarWalletContextObject'
import { buildStellarExpertTxUrl } from '../features/wallet/stellarConfig'
import type { ApiPortfolioResponse } from '../types/api'
import { formatShortDate, shortenStellarKey } from '../utils/media'

type WalletCategoryFilter =
  | 'ALL'
  | 'ACQUISITIONS'
  | 'SALES'
  | 'ROYALTIES'
  | 'TRANSFERS'

type DisplayUnit = 'XLM' | 'USD'

interface NormalizedWalletRow {
  id: string
  category: Exclude<WalletCategoryFilter, 'ALL'>
  title: string
  code: string
  asset: string
  networkLabel: string
  direction: 'IN' | 'OUT'
  amountXlm: number
  status: 'COMPLETED' | 'PENDING' | 'FAILED'
  txHash: string | null
  date: string
}

interface StoredLocalTransfer {
  id: string
  txHash: string
  destination: string
  amountXlm: number
  memo: string
  date: string
}

interface VaultWalletViewProps {
  portfolioData: ApiPortfolioResponse
  userId?: string
  copiedKey: string | null
  onCopyText: (key: string, value: string) => void
  updatingWalletBinding: boolean
  onConnectAndBind: () => Promise<void>
  onReload: () => Promise<void> | void
}

const XLM_TO_USD_ESTIMATE = 0.1

const WALLET_FILTERS: ReadonlyArray<{
  key: WalletCategoryFilter
  label: string
}> = [
  { key: 'ALL', label: 'All Transactions' },
  { key: 'ACQUISITIONS', label: 'Acquisitions' },
  { key: 'SALES', label: 'Sales' },
  { key: 'ROYALTIES', label: 'Royalties Received' },
  { key: 'TRANSFERS', label: 'Transfers' },
]

function parseFilterFromSearch(rawFilter: string | null): WalletCategoryFilter {
  const upper = (rawFilter || '').trim().toUpperCase()
  if (upper === 'ACQUISITIONS' || upper === 'OUTGOING') return 'ACQUISITIONS'
  if (upper === 'SALES' || upper === 'INCOMING') return 'SALES'
  if (upper === 'ROYALTIES' || upper === 'ROYALTY' || upper === 'ROYALTY_RECEIPTS') {
    return 'ROYALTIES'
  }
  if (upper === 'TRANSFERS' || upper === 'TRANSFER') return 'TRANSFERS'
  return 'ALL'
}

function normalizeStatus(raw: string | null | undefined): 'COMPLETED' | 'PENDING' | 'FAILED' {
  const upper = (raw || '').trim().toUpperCase()
  if (
    upper === 'PAYMENT_VERIFIED' ||
    upper === 'COMPLETED' ||
    upper === 'SETTLED' ||
    upper === 'SUCCEEDED'
  ) {
    return 'COMPLETED'
  }
  if (upper === 'FAILED' || upper === 'FAILED_RETRYABLE' || upper === 'REJECTED') {
    return 'FAILED'
  }
  return 'PENDING'
}

function formatAmountNumber(amount: number): string {
  return (Number.isFinite(amount) ? amount : 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function readStoredTransfers(userId?: string): StoredLocalTransfer[] {
  if (!userId || typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(`th_wallet_transfers_${userId}`)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as StoredLocalTransfer[]) : []
  } catch {
    return []
  }
}

function saveStoredTransfers(userId: string | undefined, items: StoredLocalTransfer[]) {
  if (!userId || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      `th_wallet_transfers_${userId}`,
      JSON.stringify(items.slice(0, 25))
    )
  } catch {
    // Ignore storage limits cleanly
  }
}

export default function VaultWalletView({
  portfolioData,
  userId,
  copiedKey,
  onCopyText,
  updatingWalletBinding,
  onConnectAndBind,
  onReload,
}: VaultWalletViewProps) {
  const [searchParams, setSearchParams] = useSearchParams()
  const {
    connected: walletConnected,
    address: freighterAddress,
    isWrongNetwork,
    xlmBalance,
    accountNeedsFunding,
    connecting: walletConnecting,
    stellarConfig,
    disconnectWallet,
    refreshBalance,
    fundWithFriendbot,
    sendEscrowPayment,
  } = useStellarWallet()

  const activeWalletKey =
    freighterAddress || portfolioData.walletSummary?.connectedAddress || null
  const networkDisplayName =
    stellarConfig.network === 'PUBLIC' ? 'Stellar Mainnet' : 'Stellar Testnet'

  const activeFilter = parseFilterFromSearch(searchParams.get('filter'))

  const [mainUnit, setMainUnit] = useState<DisplayUnit>('XLM')
  const [investedUnit, setInvestedUnit] = useState<DisplayUnit>('XLM')
  const [openUnitMenu, setOpenUnitMenu] = useState<'main' | 'invested' | null>(null)
  const [walletDropdownOpen, setWalletDropdownOpen] = useState(false)
  const [fundingBusy, setFundingBusy] = useState(false)
  const [friendbotError, setFriendbotError] = useState<string | null>(null)

  const [horizonState, setHorizonState] = useState<{
    key: string
    rows: NormalizedWalletRow[]
  }>({ key: '', rows: [] })
  const [localTransfers, setLocalTransfers] = useState<StoredLocalTransfer[]>(() =>
    readStoredTransfers(userId)
  )

  const horizonTransfers = useMemo(
    () =>
      activeWalletKey && horizonState.key === activeWalletKey
        ? horizonState.rows
        : [],
    [activeWalletKey, horizonState]
  )

  // Create transaction modal state
  const [createTxOpen, setCreateTxOpen] = useState(false)
  const [txDestination, setTxDestination] = useState('')
  const [txAmount, setTxAmount] = useState('')
  const [txMemo, setTxMemo] = useState('TH Transfer')
  const [txStage, setTxStage] = useState<StellarTxStage | 'IDLE' | 'CONFIRMED'>('IDLE')
  const [txError, setTxError] = useState<string | null>(null)
  const [lastTxHash, setLastTxHash] = useState<string | null>(null)

  useBodyScrollLock(createTxOpen)

  const headerCardRef = useRef<HTMLDivElement | null>(null)
  const mainUnitRef = useRef<HTMLDivElement | null>(null)
  const investedUnitRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node
      if (walletDropdownOpen && headerCardRef.current && !headerCardRef.current.contains(target)) {
        setWalletDropdownOpen(false)
      }
      if (
        openUnitMenu === 'main' &&
        mainUnitRef.current &&
        !mainUnitRef.current.contains(target)
      ) {
        setOpenUnitMenu(null)
      }
      if (
        openUnitMenu === 'invested' &&
        investedUnitRef.current &&
        !investedUnitRef.current.contains(target)
      ) {
        setOpenUnitMenu(null)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setWalletDropdownOpen(false)
      setOpenUnitMenu(null)
      if (createTxOpen && txStage === 'IDLE') {
        setCreateTxOpen(false)
      } else if (createTxOpen && txStage === 'CONFIRMED') {
        setCreateTxOpen(false)
      }
    }

    window.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('keydown', handleEscape)
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [walletDropdownOpen, openUnitMenu, createTxOpen, txStage])

  // Fetch recent native XLM transfers directly from Horizon for the bound Stellar account
  useEffect(() => {
    if (!activeWalletKey || !/^G[A-Z2-7]{55}$/.test(activeWalletKey)) {
      return
    }

    let active = true
    const server = new Horizon.Server(stellarConfig.horizonUrl)

    server
      .payments()
      .forAccount(activeWalletKey)
      .order('desc')
      .limit(15)
      .call()
      .then((page) => {
        if (!active) return
        const mapped: NormalizedWalletRow[] = []

        for (const rec of page.records) {
          const txHash = typeof rec.transaction_hash === 'string' ? rec.transaction_hash : null
          const createdAt =
            typeof rec.created_at === 'string' ? rec.created_at : new Date().toISOString()

          if (rec.type === 'payment' && rec.asset_type === 'native') {
            const fromAddr = String(rec.from || '')
            const toAddr = String(rec.to || '')
            const amt = Number(rec.amount || 0)
            const isIncoming = toAddr === activeWalletKey && fromAddr !== activeWalletKey
            const peer = isIncoming ? fromAddr : toAddr
            mapped.push({
              id: `hz-${String(rec.id || txHash || mapped.length)}`,
              category: 'TRANSFERS',
              title: isIncoming
                ? `XLM Received (${shortenStellarKey(peer)})`
                : `XLM Transfer (${shortenStellarKey(peer)})`,
              code: txHash ? `TXN-${txHash.slice(0, 8).toUpperCase()}` : 'TXN-STELLAR',
              asset: 'XLM',
              networkLabel: networkDisplayName,
              direction: isIncoming ? 'IN' : 'OUT',
              amountXlm: amt,
              status: 'COMPLETED',
              txHash,
              date: createdAt,
            })
          } else if (rec.type === 'create_account') {
            const accountAddr = String(rec.account || '')
            const funderAddr = String(rec.funder || '')
            const amt = Number(rec.starting_balance || 0)
            const isIncoming = accountAddr === activeWalletKey
            mapped.push({
              id: `hz-${String(rec.id || txHash || mapped.length)}`,
              category: 'TRANSFERS',
              title: isIncoming
                ? 'Account Funded (Stellar Network)'
                : `Funded ${shortenStellarKey(accountAddr)}`,
              code: txHash
                ? `TXN-${txHash.slice(0, 8).toUpperCase()}`
                : `TXN-${shortenStellarKey(funderAddr)}`,
              asset: 'XLM',
              networkLabel: networkDisplayName,
              direction: isIncoming ? 'IN' : 'OUT',
              amountXlm: amt,
              status: 'COMPLETED',
              txHash,
              date: createdAt,
            })
          }
        }

        setHorizonState({ key: activeWalletKey, rows: mapped })
      })
      .catch(() => {
        if (active) setHorizonState({ key: activeWalletKey, rows: [] })
      })

    return () => {
      active = false
    }
  }, [activeWalletKey, networkDisplayName, stellarConfig.horizonUrl])

  // Normalize all wallet ledger transactions + Horizon / user XLM transfers
  const allTransactions = useMemo<NormalizedWalletRow[]>(() => {
    const ledgerTxs = portfolioData.walletSummary?.transactions || []
    const knownHashes = new Set<string>()

    const normalizedLedger: NormalizedWalletRow[] = ledgerTxs.map((row) => {
      if (row.txHash) knownHashes.add(row.txHash)
      const category: NormalizedWalletRow['category'] =
        row.direction === 'OUTGOING'
          ? 'ACQUISITIONS'
          : row.direction === 'ROYALTY_RECEIPTS'
            ? 'ROYALTIES'
            : 'SALES'

      return {
        id: row.id,
        category,
        title: row.label,
        code: row.orderId ? `TXN-${row.orderId}` : `TXN-${row.id.slice(0, 8).toUpperCase()}`,
        asset: 'XLM',
        networkLabel: networkDisplayName,
        direction: row.direction === 'OUTGOING' ? 'OUT' : 'IN',
        amountXlm: Number(row.amount || 0),
        status: normalizeStatus(row.status),
        txHash: row.txHash,
        date: row.date,
      }
    })

    const normalizedLocal: NormalizedWalletRow[] = localTransfers
      .filter((item) => !knownHashes.has(item.txHash))
      .map((item) => {
        knownHashes.add(item.txHash)
        return {
          id: item.id,
          category: 'TRANSFERS' as const,
          title: item.memo
            ? `${item.memo} · ${shortenStellarKey(item.destination)}`
            : `XLM Transfer (${shortenStellarKey(item.destination)})`,
          code: `TXN-${item.txHash.slice(0, 8).toUpperCase()}`,
          asset: 'XLM',
          networkLabel: networkDisplayName,
          direction: 'OUT' as const,
          amountXlm: item.amountXlm,
          status: 'COMPLETED' as const,
          txHash: item.txHash,
          date: item.date,
        }
      })

    const dedupedHorizon = horizonTransfers.filter(
      (item) => !item.txHash || !knownHashes.has(item.txHash)
    )

    return [...normalizedLocal, ...normalizedLedger, ...dedupedHorizon].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    )
  }, [horizonTransfers, localTransfers, networkDisplayName, portfolioData.walletSummary])

  const filteredTransactions = useMemo(() => {
    if (activeFilter === 'ALL') return allTransactions
    return allTransactions.filter((row) => row.category === activeFilter)
  }, [activeFilter, allTransactions])

  const handleSelectFilter = (next: WalletCategoryFilter) => {
    const nextParams = new URLSearchParams(searchParams)
    if (next === 'ALL') {
      nextParams.delete('filter')
    } else {
      nextParams.set('filter', next)
    }
    setSearchParams(nextParams, { replace: true })
  }

  // Balances: live XLM from Stellar + verified artwork acquisitions total
  const liveXlmAmount = useMemo(() => {
    if (xlmBalance !== null && xlmBalance !== undefined && xlmBalance !== '') {
      const parsed = Number(xlmBalance)
      if (Number.isFinite(parsed)) return parsed
    }
    return 0
  }, [xlmBalance])

  const totalInvestedXlm = useMemo(() => {
    const acquisitions = allTransactions.filter((t) => t.category === 'ACQUISITIONS')
    const completed = acquisitions.filter((t) => t.status === 'COMPLETED')
    const source = completed.length > 0 ? completed : acquisitions
    return source.reduce((sum, row) => sum + (Number.isFinite(row.amountXlm) ? row.amountXlm : 0), 0)
  }, [allTransactions])

  const mainDisplayValue =
    mainUnit === 'USD' ? liveXlmAmount * XLM_TO_USD_ESTIMATE : liveXlmAmount
  const investedDisplayValue =
    investedUnit === 'USD' ? totalInvestedXlm * XLM_TO_USD_ESTIMATE : totalInvestedXlm

  const handleFriendbotFund = async () => {
    setFundingBusy(true)
    setFriendbotError(null)
    try {
      await fundWithFriendbot()
      await refreshBalance(activeWalletKey)
    } catch (err) {
      setFriendbotError(
        err instanceof Error ? err.message : 'Testnet Friendbot funding failed.'
      )
    } finally {
      setFundingBusy(false)
    }
  }

  const handleOpenCreateTxModal = () => {
    setTxError(null)
    setLastTxHash(null)
    setTxStage('IDLE')
    setCreateTxOpen(true)
  }

  const handleSubmitTransfer = async (e: FormEvent) => {
    e.preventDefault()
    if (txStage === 'SIGNING_FREIGHTER' || txStage === 'SUBMITTING_STELLAR') return

    const dest = txDestination.trim()
    const amtNum = Number(txAmount.trim())
    const cleanMemo = txMemo.trim() || 'TH Transfer'

    if (!/^G[A-Z2-7]{55}$/.test(dest)) {
      setTxError('Enter a valid 56-character Stellar public key starting with "G".')
      return
    }
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      setTxError('Enter a valid XLM amount greater than 0.')
      return
    }

    setTxError(null)
    setLastTxHash(null)
    try {
      const hash = await sendEscrowPayment({
        destination: dest,
        amount: amtNum,
        memoText: cleanMemo,
        onStageChange: (stage) => setTxStage(stage),
      })

      const entry: StoredLocalTransfer = {
        id: `local-${Date.now()}`,
        txHash: hash,
        destination: dest,
        amountXlm: amtNum,
        memo: cleanMemo,
        date: new Date().toISOString(),
      }

      const nextList = [entry, ...localTransfers]
      setLocalTransfers(nextList)
      saveStoredTransfers(userId, nextList)
      setLastTxHash(hash)
      setTxStage('CONFIRMED')
      setTxDestination('')
      setTxAmount('')
      void refreshBalance(activeWalletKey)
      void onReload()
    } catch (err) {
      setTxStage('IDLE')
      setTxError(
        err instanceof Error
          ? err.message
          : 'Failed to submit Stellar XLM transfer via Freighter.'
      )
    }
  }

  const activeFilterLabel =
    WALLET_FILTERS.find((f) => f.key === activeFilter)?.label || 'Transactions'

  return (
    <div className="w-full max-w-[1080px] mx-auto space-y-6">
      {/* 1. Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-2 text-xs sm:text-[13px] tracking-[0.01em]"
      >
        <span className="text-[#8A8A8A]">My Vault</span>
        <span className="text-[#525252]">/</span>
        <span className="text-white font-medium">Wallet</span>
      </nav>

      {/* 2. Wallet Connection Header Card */}
      <div
        ref={headerCardRef}
        className="relative rounded-2xl border border-[#242424] bg-[#121212] px-5 py-4 sm:px-6 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex flex-wrap items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-full border border-[#2C2C2C] bg-[#161616] flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4 text-[#E5E5E5]" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm sm:text-[15px] font-semibold text-white tracking-[-0.01em]">
                YourWallet
              </span>
              <span
                title={
                  isWrongNetwork
                    ? 'Freighter is on Mainnet — switch to Testnet'
                    : walletConnected
                      ? 'Freighter Testnet Connected'
                      : activeWalletKey
                        ? 'Saved address (Freighter offline)'
                        : 'Not connected'
                }
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isWrongNetwork
                    ? 'bg-amber-400'
                    : walletConnected
                      ? 'bg-emerald-400'
                      : 'bg-[#525252]'
                }`}
              />
            </div>
            <p className="text-xs font-mono text-[#8A8A8A] mt-0.5 truncate">
              {activeWalletKey ? shortenStellarKey(activeWalletKey) : 'Not connected'}
            </p>
          </div>

          <span aria-hidden="true" className="h-6 w-px bg-[#2A2A2A] mx-0.5" />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!activeWalletKey}
              onClick={() => activeWalletKey && onCopyText('wallet-header', activeWalletKey)}
              aria-label="Copy Stellar public key"
              title={activeWalletKey ? 'Copy public key' : 'No address to copy'}
              className="inline-flex items-center gap-1 rounded-lg p-1.5 text-[#8A8A8A] hover:text-white hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
            >
              {copiedKey === 'wallet-header' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-[10px] font-mono text-emerald-400">Copied</span>
                </>
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              disabled={updatingWalletBinding || walletConnecting}
              onClick={() => void onConnectAndBind()}
              aria-label="Add or switch Stellar wallet"
              title="Add or switch Freighter wallet"
              className="rounded-lg p-1.5 text-[#8A8A8A] hover:text-white hover:bg-white/5 transition-colors cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setWalletDropdownOpen((prev) => !prev)}
              aria-label="Toggle Stellar network details"
              aria-expanded={walletDropdownOpen}
              className="rounded-lg p-1.5 text-[#8A8A8A] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  walletDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>
        </div>

        <button
          type="button"
          disabled={updatingWalletBinding || walletConnecting}
          onClick={() => void onConnectAndBind()}
          className="rounded-[6px] bg-white text-black px-4 py-2.5 text-xs sm:text-[13px] font-medium inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity cursor-pointer shrink-0 disabled:opacity-50"
        >
          <Wallet className="w-4 h-4 shrink-0" />
          <span>
            {updatingWalletBinding || walletConnecting
              ? 'Connecting Freighter...'
              : 'Connect Stellar Wallet (Freighter)'}
          </span>
        </button>

        {/* Dropdown Details for Stellar Network & Disconnect */}
        {walletDropdownOpen && (
          <div className="absolute left-5 sm:left-6 top-[calc(100%+8px)] z-30 w-[min(calc(100%-2.5rem),340px)] rounded-2xl border border-[#242424] bg-[#161616] p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#8A8A8A]">
                NETWORK STATUS
              </span>
              <span
                className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                  isWrongNetwork
                    ? 'border-amber-600/60 bg-amber-950/30 text-amber-300'
                    : walletConnected
                      ? 'border-emerald-600/60 bg-emerald-950/30 text-emerald-300'
                      : 'border-[#333333] text-[#8A8A8A]'
                }`}
              >
                {isWrongNetwork
                  ? 'Wrong Network'
                  : walletConnected
                    ? networkDisplayName
                    : 'Offline'}
              </span>
            </div>

            <div className="rounded-xl border border-[#242424] bg-[#121212] p-3 space-y-1">
              <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#737373]">
                STELLAR PUBLIC KEY
              </p>
              <p className="text-[11px] font-mono text-white break-all">
                {activeWalletKey || 'No Stellar key connected yet'}
              </p>
            </div>

            {friendbotError && (
              <p className="text-[11px] text-red-400">{friendbotError}</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {walletConnected && accountNeedsFunding && stellarConfig.network !== 'PUBLIC' && (
                <button
                  type="button"
                  disabled={fundingBusy}
                  onClick={() => void handleFriendbotFund()}
                  className="rounded-lg border border-[#333333] px-3 py-1.5 text-[11px] text-white hover:border-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  {fundingBusy ? 'Funding...' : 'Fund Testnet XLM'}
                </button>
              )}

              {activeWalletKey && (
                <a
                  href={`https://stellar.expert/explorer/${
                    stellarConfig.network === 'PUBLIC' ? 'public' : 'testnet'
                  }/account/${activeWalletKey}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#A3A3A3] hover:text-white underline"
                >
                  <span>Stellar Expert</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}

              {walletConnected && (
                <button
                  type="button"
                  onClick={() => {
                    disconnectWallet()
                    setWalletDropdownOpen(false)
                  }}
                  className="ml-auto rounded-lg border border-[#333333] px-3 py-1.5 text-[11px] text-[#8A8A8A] hover:text-white hover:border-[#555555] transition-colors cursor-pointer"
                >
                  Disconnect
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 3. Summary Grid (Main Account + Total Invested) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Left Card: Main Account */}
        <div className="rounded-2xl border border-[#242424] bg-[#121212] p-6 sm:p-7 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs sm:text-[13px] font-normal text-[#8A8A8A]">
                Main Account
              </p>
              {walletConnected && accountNeedsFunding && stellarConfig.network !== 'PUBLIC' && (
                <button
                  type="button"
                  disabled={fundingBusy}
                  onClick={() => void handleFriendbotFund()}
                  className="text-[10px] font-mono uppercase tracking-[0.14em] text-amber-300 hover:underline cursor-pointer"
                >
                  {fundingBusy ? 'Funding...' : '+ Fund Testnet'}
                </button>
              )}
            </div>

            <div className="flex items-baseline gap-2.5 flex-wrap">
              <p className="text-3xl sm:text-[38px] font-light tabular-nums tracking-tight text-white leading-none">
                {mainUnit === 'USD' ? '$' : ''}
                {formatAmountNumber(mainDisplayValue)}
              </p>

              <div ref={mainUnitRef} className="relative inline-block">
                <button
                  type="button"
                  onClick={() =>
                    setOpenUnitMenu((prev) => (prev === 'main' ? null : 'main'))
                  }
                  aria-label="Select Main Account display unit"
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-[#A3A3A3] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <span>{mainUnit}</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {openUnitMenu === 'main' && (
                  <div className="absolute left-0 top-[calc(100%+4px)] z-20 w-24 rounded-xl border border-[#242424] bg-[#161616] p-1 shadow-xl">
                    {(['XLM', 'USD'] as const).map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        onClick={() => {
                          setMainUnit(unit)
                          setOpenUnitMenu(null)
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                          mainUnit === unit
                            ? 'bg-white text-black font-medium'
                            : 'text-[#CCCCCC] hover:bg-white/5'
                        }`}
                      >
                        {unit}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <p className="text-[11px] sm:text-xs text-[#737373] leading-relaxed m-0">
            Integrated with the Stellar wallet. Balances and transactions are read directly from
            the Stellar network.
          </p>
        </div>

        {/* Right Card: Total Invested */}
        <div className="rounded-2xl border border-[#242424] bg-[#121212] p-6 sm:p-7 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <p className="text-xs sm:text-[13px] font-normal text-[#8A8A8A]">
              Total Invested
            </p>

            <div className="flex items-baseline gap-2.5 flex-wrap">
              <p className="text-3xl sm:text-[38px] font-light tabular-nums tracking-tight text-white leading-none">
                {investedUnit === 'USD' ? '$' : ''}
                {formatAmountNumber(investedDisplayValue)}
              </p>

              <div ref={investedUnitRef} className="relative inline-block">
                <button
                  type="button"
                  onClick={() =>
                    setOpenUnitMenu((prev) => (prev === 'invested' ? null : 'invested'))
                  }
                  aria-label="Select Total Invested display unit"
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-[#A3A3A3] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <span>{investedUnit}</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {openUnitMenu === 'invested' && (
                  <div className="absolute left-0 top-[calc(100%+4px)] z-20 w-24 rounded-xl border border-[#242424] bg-[#161616] p-1 shadow-xl">
                    {(['XLM', 'USD'] as const).map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        onClick={() => {
                          setInvestedUnit(unit)
                          setOpenUnitMenu(null)
                        }}
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                          investedUnit === unit
                            ? 'bg-white text-black font-medium'
                            : 'text-[#CCCCCC] hover:bg-white/5'
                        }`}
                      >
                        {unit}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <p className="text-[11px] sm:text-xs text-[#737373] leading-relaxed m-0">
            Total amount spent on artwork acquisitions.
          </p>
        </div>
      </div>

      {/* 4. Primary Outlined Action Pill */}
      <div>
        <button
          type="button"
          onClick={handleOpenCreateTxModal}
          className="rounded-full border border-[#323232] bg-transparent px-6 py-2.5 text-xs sm:text-[13px] font-normal text-white hover:border-white transition-colors cursor-pointer"
        >
          Create a new transaction
        </button>
      </div>

      {/* 5. Transaction History + 5 Category Filter Pills + 4-Column Table */}
      <section className="space-y-4 pt-1">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <h2 className="text-base sm:text-lg font-medium text-white tracking-[-0.01em] m-0">
            Transaction History
          </h2>

          <div
            role="tablist"
            aria-label="Transaction history category filters"
            className="flex flex-wrap items-center gap-2"
          >
            {WALLET_FILTERS.map((filter) => {
              const selected = activeFilter === filter.key
              return (
                <button
                  key={filter.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleSelectFilter(filter.key)}
                  className={`rounded-full px-3.5 py-1.5 text-[11px] sm:text-xs border transition-colors cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'bg-white text-black border-white font-medium'
                      : 'border-[#2A2A2A] bg-transparent text-[#8A8A8A] hover:text-white hover:border-[#444444]'
                  }`}
                >
                  {filter.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-[#242424] bg-[#121212] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#242424]">
                  <th className="py-3.5 px-5 sm:px-6 text-[11px] font-medium text-[#8A8A8A] tracking-[0.04em]">
                    Transaction Detail
                  </th>
                  <th className="py-3.5 px-4 text-[11px] font-medium text-[#8A8A8A] tracking-[0.04em]">
                    Asset / Network
                  </th>
                  <th className="py-3.5 px-4 text-[11px] font-medium text-[#8A8A8A] tracking-[0.04em]">
                    Amount
                  </th>
                  <th className="py-3.5 px-5 sm:px-6 text-[11px] font-medium text-[#8A8A8A] tracking-[0.04em] text-right">
                    Status / Date
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E1E1E]">
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-6 py-12 text-center">
                      <p className="text-sm text-white font-light">
                        {activeFilter === 'ALL'
                          ? 'No transactions recorded yet.'
                          : `No ${activeFilterLabel.toLowerCase()} recorded yet.`}
                      </p>
                      <p className="text-xs text-[#737373] mt-1.5">
                        {activeWalletKey
                          ? 'Completed Freighter transactions and ledger activity will appear here automatically.'
                          : 'Connect your Freighter Stellar wallet to read live network transfers and balances.'}
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((row) => {
                    const explorerUrl = buildStellarExpertTxUrl(
                      row.txHash,
                      stellarConfig.explorerTxBaseUrl
                    )

                    const badgeStyle =
                      row.status === 'COMPLETED'
                        ? 'border-emerald-700/50 bg-emerald-950/30 text-emerald-300'
                        : row.status === 'FAILED'
                          ? 'border-red-700/50 bg-red-950/30 text-red-300'
                          : 'border-amber-700/50 bg-amber-950/30 text-amber-300'

                    return (
                      <tr
                        key={row.id}
                        className="hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="py-4 px-5 sm:px-6 align-middle">
                          <p className="text-xs sm:text-[13px] font-medium text-white">
                            {row.title}
                          </p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[11px] font-mono text-[#737373]">
                              {row.code}
                            </span>
                            {explorerUrl && (
                              <a
                                href={explorerUrl}
                                target="_blank"
                                rel="noreferrer"
                                aria-label="View transaction on Stellar Expert"
                                className="inline-flex items-center gap-1 text-[10px] font-mono text-[#8A8A8A] hover:text-white underline"
                              >
                                <span>Explorer</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </div>
                        </td>

                        <td className="py-4 px-4 align-middle">
                          <p className="text-xs sm:text-[13px] font-medium text-white">
                            {row.asset}
                          </p>
                          <p className="text-[11px] text-[#737373] mt-0.5">
                            {row.networkLabel}
                          </p>
                        </td>

                        <td className="py-4 px-4 align-middle">
                          <span
                            className={`text-xs sm:text-[13px] font-mono font-medium tabular-nums ${
                              row.direction === 'IN' ? 'text-emerald-300' : 'text-[#CCCCCC]'
                            }`}
                          >
                            {row.direction === 'IN' ? '+' : '-'}
                            {formatAmountNumber(row.amountXlm)} {row.asset}
                          </span>
                        </td>

                        <td className="py-4 px-5 sm:px-6 align-middle text-right">
                          <span
                            className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-[0.08em] ${badgeStyle}`}
                          >
                            {row.status}
                          </span>
                          <p className="text-[11px] text-[#737373] mt-1">
                            {formatShortDate(row.date)}
                          </p>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Freighter XLM Transfer Modal (triggered by "Create a new transaction") */}
      {createTxOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-send-xlm-title"
            onClick={(e) => {
              if (
                e.target === e.currentTarget &&
                txStage !== 'SIGNING_FREIGHTER' &&
                txStage !== 'SUBMITTING_STELLAR'
              ) {
                setCreateTxOpen(false)
              }
            }}
            className="th-modal-backdrop fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              data-lenis-prevent
              className="w-full max-w-md rounded-2xl border border-[#242424] bg-[#121212] p-6 space-y-5 shadow-2xl max-h-[90dvh] overflow-y-auto overscroll-contain"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#737373]">
                    {networkDisplayName}
                  </p>
                  <h3
                    id="wallet-send-xlm-title"
                    className="text-lg font-light text-white mt-1"
                  >
                    Create Stellar XLM Transaction
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={txStage === 'SIGNING_FREIGHTER' || txStage === 'SUBMITTING_STELLAR'}
                  onClick={() => setCreateTxOpen(false)}
                  aria-label="Close transaction modal"
                  className="rounded-lg p-1.5 text-[#8A8A8A] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!walletConnected && (
                <div className="rounded-xl border border-amber-700/50 bg-amber-950/30 p-3.5 flex items-center justify-between gap-3">
                  <p className="text-xs text-amber-300">
                    Connect Freighter first to sign and broadcast an XLM transfer.
                  </p>
                  <button
                    type="button"
                    disabled={walletConnecting}
                    onClick={() => void onConnectAndBind()}
                    className="rounded-lg bg-white text-black px-3 py-1.5 text-[11px] font-medium shrink-0 cursor-pointer"
                  >
                    Connect
                  </button>
                </div>
              )}

              <form onSubmit={(e) => void handleSubmitTransfer(e)} className="space-y-4">
                <div>
                  <label className="block text-[11px] uppercase tracking-[0.16em] text-[#8A8A8A] mb-1.5">
                    Recipient Stellar Address
                  </label>
                  <input
                    type="text"
                    required
                    value={txDestination}
                    onChange={(e) => setTxDestination(e.target.value)}
                    placeholder="G..."
                    className="w-full rounded-lg border border-[#242424] bg-[#0B0B0B] px-3.5 py-2.5 text-xs font-mono text-white focus:border-white focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <label className="uppercase tracking-[0.16em] text-[#8A8A8A]">
                      Amount (XLM)
                    </label>
                    <span className="font-mono text-[#737373]">
                      Available: {formatAmountNumber(liveXlmAmount)} XLM
                    </span>
                  </div>
                  <input
                    type="number"
                    min="0.0000001"
                    step="any"
                    required
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    placeholder="10.00"
                    className="w-full rounded-lg border border-[#242424] bg-[#0B0B0B] px-3.5 py-2.5 text-xs font-mono text-white focus:border-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-[0.16em] text-[#8A8A8A] mb-1.5">
                    Memo (Optional, max 28 bytes)
                  </label>
                  <input
                    type="text"
                    maxLength={28}
                    value={txMemo}
                    onChange={(e) => setTxMemo(e.target.value)}
                    placeholder="TH Transfer"
                    className="w-full rounded-lg border border-[#242424] bg-[#0B0B0B] px-3.5 py-2.5 text-xs font-mono text-white focus:border-white focus:outline-none"
                  />
                </div>

                {txError && (
                  <p className="rounded-xl border border-red-700/50 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-300">
                    {txError}
                  </p>
                )}

                {lastTxHash && txStage === 'CONFIRMED' && (
                  <div className="rounded-xl border border-emerald-700/50 bg-emerald-950/30 p-3.5 space-y-1.5">
                    <p className="text-xs font-medium text-emerald-300">
                      Transfer confirmed on {networkDisplayName}
                    </p>
                    <a
                      href={
                        buildStellarExpertTxUrl(lastTxHash, stellarConfig.explorerTxBaseUrl) ||
                        '#'
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-300 underline break-all"
                    >
                      <span>{shortenStellarKey(lastTxHash)}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={txStage === 'SIGNING_FREIGHTER' || txStage === 'SUBMITTING_STELLAR'}
                    onClick={() => setCreateTxOpen(false)}
                    className="rounded-lg border border-[#242424] px-4 py-2 text-xs text-[#8A8A8A] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={txStage === 'SIGNING_FREIGHTER' || txStage === 'SUBMITTING_STELLAR'}
                    className="rounded-lg bg-white text-black px-5 py-2 text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {txStage === 'SIGNING_FREIGHTER'
                        ? 'Signing in Freighter...'
                        : txStage === 'SUBMITTING_STELLAR'
                          ? 'Submitting to Stellar...'
                          : 'Send XLM via Freighter'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
