import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { Horizon } from '@stellar/stellar-sdk'
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  RefreshCw,
  Send,
  Wallet,
  X,
} from 'lucide-react'
import { useTheme } from '../context/useTheme'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import type { StellarTxStage } from '../features/wallet/StellarWalletContextObject'
import { buildStellarExpertTxUrl } from '../features/wallet/stellarConfig'
import type { ApiPortfolioResponse } from '../types/api'
import { formatShortDate, shortenStellarKey } from '../utils/media'
import ConfirmPermanentBindModal from './ConfirmPermanentBindModal'

type WalletCategoryFilter =
  | 'ALL'
  | 'ACQUISITIONS'
  | 'SALES'
  | 'ROYALTIES'
  | 'TRANSFERS'

type DisplayCurrency = 'USDC' | 'XLM'

interface NormalizedWalletRow {
  id: string
  category: Exclude<WalletCategoryFilter, 'ALL'>
  title: string
  code: string
  asset: string
  networkLabel: string
  direction: 'IN' | 'OUT'
  amount: number
  status: 'COMPLETED' | 'PENDING' | 'FAILED'
  txHash: string | null
  date: string
}

interface StoredLocalTransfer {
  id: string
  txHash: string
  destination: string
  amount: number
  asset: DisplayCurrency
  memo: string
  date: string
}

interface LegacyStoredTransfer {
  id: string
  txHash: string
  destination: string
  amount?: number
  amountXlm?: number
  asset?: DisplayCurrency
  memo: string
  date: string
}

interface VaultWalletViewProps {
  portfolioData: ApiPortfolioResponse
  userId?: string
  copiedKey: string | null
  onCopyText: (key: string, value: string) => void
  onReload: () => Promise<void> | void
}

const CURRENCY_OPTIONS: ReadonlyArray<DisplayCurrency> = ['USDC', 'XLM']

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
    if (!Array.isArray(parsed)) return []
    return (parsed as LegacyStoredTransfer[]).map((item) => ({
      id: item.id,
      txHash: item.txHash,
      destination: item.destination,
      amount: Number(item.amount ?? item.amountXlm ?? 0),
      asset: item.asset === 'USDC' ? 'USDC' : 'XLM',
      memo: item.memo,
      date: item.date,
    }))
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
  onReload,
}: VaultWalletViewProps) {
  const { theme } = useTheme()
  const isLight = theme === 'light'
  const [searchParams, setSearchParams] = useSearchParams()
  const {
    connected: walletConnected,
    linkedAddress,
    freighterMismatch,
    isWrongNetwork,
    xlmBalance,
    balanceLoading,
    accountNeedsFunding,
    connecting: walletConnecting,
    stellarConfig,
    connectWallet,
    bindPermanentWallet,
    refreshBalance,
    fundWithFriendbot,
    sendEscrowPayment,
  } = useStellarWallet()

  const activeWalletKey = linkedAddress
  const [pendingBindAddress, setPendingBindAddress] = useState<string | null>(null)
  const [bindConfirmOpen, setBindConfirmOpen] = useState(false)
  const [bindBusy, setBindBusy] = useState(false)
  const [bindError, setBindError] = useState<string | null>(null)
  const [connectError, setConnectError] = useState<string | null>(null)

  const handleOpenBindConfirm = async () => {
    setConnectError(null)
    setBindError(null)
    try {
      const detectedAddr = await connectWallet()
      if (!detectedAddr) {
        throw new Error('Freighter did not return a public key.')
      }
      setPendingBindAddress(detectedAddr)
      setBindConfirmOpen(true)
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : 'Unable to connect Freighter Wallet.'
      )
    }
  }

  const handleConfirmBindWallet = async () => {
    if (!pendingBindAddress || bindBusy) return
    setBindError(null)
    setBindBusy(true)
    try {
      await bindPermanentWallet(pendingBindAddress)
      setBindConfirmOpen(false)
      setPendingBindAddress(null)
      onReload()
    } catch (err) {
      setBindError(
        err instanceof Error ? err.message : 'Unable to bind Stellar wallet.'
      )
    } finally {
      setBindBusy(false)
    }
  }
  const networkDisplayName =
    stellarConfig.network === 'PUBLIC' ? 'Stellar Mainnet' : 'Stellar Testnet'

  const activeFilter = parseFilterFromSearch(searchParams.get('filter'))

  const [mainCurrency, setMainCurrency] = useState<DisplayCurrency>('USDC')
  const [investedCurrency, setInvestedCurrency] = useState<DisplayCurrency>('USDC')
  const [openCurrencyMenu, setOpenCurrencyMenu] = useState<'main' | 'invested' | null>(null)
  const [walletDropdownOpen, setWalletDropdownOpen] = useState(false)
  const [fundingBusy, setFundingBusy] = useState(false)
  const [friendbotError, setFriendbotError] = useState<string | null>(null)
  const [refreshingHorizon, setRefreshingHorizon] = useState(false)
  const [horizonRefreshNonce, setHorizonRefreshNonce] = useState(0)

  const [horizonState, setHorizonState] = useState<{
    key: string
    usdcBalance: number
    xlmBalance: number
    rows: NormalizedWalletRow[]
  }>({ key: '', usdcBalance: 0, xlmBalance: 0, rows: [] })

  const [localTransfers, setLocalTransfers] = useState<StoredLocalTransfer[]>(() =>
    readStoredTransfers(userId)
  )

  const activeHorizonSnapshot = useMemo(() => {
    if (!activeWalletKey || horizonState.key !== activeWalletKey) {
      return { usdcBalance: 0, xlmBalance: 0, rows: [] as NormalizedWalletRow[] }
    }
    return horizonState
  }, [activeWalletKey, horizonState])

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
  const mainCurrencyRef = useRef<HTMLDivElement | null>(null)
  const investedCurrencyRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node
      if (walletDropdownOpen && headerCardRef.current && !headerCardRef.current.contains(target)) {
        setWalletDropdownOpen(false)
      }
      if (
        openCurrencyMenu === 'main' &&
        mainCurrencyRef.current &&
        !mainCurrencyRef.current.contains(target)
      ) {
        setOpenCurrencyMenu(null)
      }
      if (
        openCurrencyMenu === 'invested' &&
        investedCurrencyRef.current &&
        !investedCurrencyRef.current.contains(target)
      ) {
        setOpenCurrencyMenu(null)
      }
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setWalletDropdownOpen(false)
      setOpenCurrencyMenu(null)
      if (createTxOpen && (txStage === 'IDLE' || txStage === 'CONFIRMED')) {
        setCreateTxOpen(false)
      }
    }

    window.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('keydown', handleEscape)
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('keydown', handleEscape)
    }
  }, [walletDropdownOpen, openCurrencyMenu, createTxOpen, txStage])

  // Fetch live USDC/XLM balances & recent transfers directly from Horizon for the Stellar account
  useEffect(() => {
    if (!activeWalletKey || !/^G[A-Z2-7]{55}$/.test(activeWalletKey)) {
      return
    }

    let active = true
    const server = new Horizon.Server(stellarConfig.horizonUrl)

    Promise.allSettled([
      server.loadAccount(activeWalletKey),
      server.payments().forAccount(activeWalletKey).order('desc').limit(15).call(),
    ])
      .then(([accountRes, paymentsRes]) => {
        if (!active) return

        let usdcTotal = 0
        let xlmTotal = 0

        if (accountRes.status === 'fulfilled') {
          for (const line of accountRes.value.balances) {
            if (line.asset_type === 'native') {
              const parsed = Number(line.balance || 0)
              if (Number.isFinite(parsed)) xlmTotal = parsed
            } else if (
              'asset_code' in line &&
              typeof line.asset_code === 'string' &&
              line.asset_code.toUpperCase() === 'USDC'
            ) {
              const parsed = Number(line.balance || 0)
              if (Number.isFinite(parsed)) usdcTotal += parsed
            }
          }
        }

        const mappedRows: NormalizedWalletRow[] = []
        if (paymentsRes.status === 'fulfilled') {
          for (const rec of paymentsRes.value.records) {
            const txHash =
              typeof rec.transaction_hash === 'string' ? rec.transaction_hash : null
            const createdAt =
              typeof rec.created_at === 'string' ? rec.created_at : new Date().toISOString()

            if (rec.type === 'payment') {
              const fromAddr = String(rec.from || '')
              const toAddr = String(rec.to || '')
              const amt = Number(rec.amount || 0)
              const isIncoming = toAddr === activeWalletKey && fromAddr !== activeWalletKey
              const peer = isIncoming ? fromAddr : toAddr

              if (rec.asset_type === 'native') {
                mappedRows.push({
                  id: `hz-${String(rec.id || txHash || mappedRows.length)}`,
                  category: 'TRANSFERS',
                  title: isIncoming
                    ? `XLM Received (${shortenStellarKey(peer)})`
                    : `XLM Transfer (${shortenStellarKey(peer)})`,
                  code: txHash
                    ? `TXN-${txHash.slice(0, 8).toUpperCase()}`
                    : 'TXN-STELLAR',
                  asset: 'XLM',
                  networkLabel: 'Stellar Network',
                  direction: isIncoming ? 'IN' : 'OUT',
                  amount: amt,
                  status: 'COMPLETED',
                  txHash,
                  date: createdAt,
                })
              } else {
                const rawCode =
                  'asset_code' in rec && typeof rec.asset_code === 'string'
                    ? rec.asset_code.toUpperCase()
                    : ''
                // Exclude 1-stroop SEP-41 digital certificate transfers from currency ledger
                if (rawCode === 'USDC' || (rawCode && !rawCode.startsWith('THC') && amt >= 0.01)) {
                  mappedRows.push({
                    id: `hz-${String(rec.id || txHash || mappedRows.length)}`,
                    category: 'TRANSFERS',
                    title: isIncoming
                      ? `${rawCode} Received (${shortenStellarKey(peer)})`
                      : `${rawCode} Transfer (${shortenStellarKey(peer)})`,
                    code: txHash
                      ? `TXN-${txHash.slice(0, 8).toUpperCase()}`
                      : 'TXN-STELLAR',
                    asset: rawCode,
                    networkLabel: 'Stellar Network',
                    direction: isIncoming ? 'IN' : 'OUT',
                    amount: amt,
                    status: 'COMPLETED',
                    txHash,
                    date: createdAt,
                  })
                }
              }
            } else if (rec.type === 'create_account') {
              const accountAddr = String(rec.account || '')
              const funderAddr = String(rec.funder || '')
              const amt = Number(rec.starting_balance || 0)
              const isIncoming = accountAddr === activeWalletKey
              mappedRows.push({
                id: `hz-${String(rec.id || txHash || mappedRows.length)}`,
                category: 'TRANSFERS',
                title: isIncoming
                  ? 'Account Funded (Stellar Network)'
                  : `Funded ${shortenStellarKey(accountAddr)}`,
                code: txHash
                  ? `TXN-${txHash.slice(0, 8).toUpperCase()}`
                  : `TXN-${shortenStellarKey(funderAddr)}`,
                asset: 'XLM',
                networkLabel: 'Stellar Network',
                direction: isIncoming ? 'IN' : 'OUT',
                amount: amt,
                status: 'COMPLETED',
                txHash,
                date: createdAt,
              })
            }
          }
        }

        setHorizonState({
          key: activeWalletKey,
          usdcBalance: usdcTotal,
          xlmBalance: xlmTotal,
          rows: mappedRows,
        })
      })
      .finally(() => {
        if (active) setRefreshingHorizon(false)
      })

    return () => {
      active = false
    }
  }, [activeWalletKey, horizonRefreshNonce, stellarConfig.horizonUrl])

  // Normalize all platform vault ledger transactions + Horizon / local Stellar transfers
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

      const assetCode = (row.currency || 'USDC').toUpperCase()

      return {
        id: row.id,
        category,
        title: row.label,
        code: row.orderId
          ? `TXN-${row.orderId}`
          : `TXN-${row.id.slice(0, 8).toUpperCase()}`,
        asset: assetCode,
        networkLabel: 'Stewardship Vault',
        direction: row.direction === 'OUTGOING' ? 'OUT' : 'IN',
        amount: Number(row.amount || 0),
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
            : `${item.asset} Transfer (${shortenStellarKey(item.destination)})`,
          code: `TXN-${item.txHash.slice(0, 8).toUpperCase()}`,
          asset: item.asset,
          networkLabel: 'Stellar Network',
          direction: 'OUT' as const,
          amount: item.amount,
          status: 'COMPLETED' as const,
          txHash: item.txHash,
          date: item.date,
        }
      })

    const dedupedHorizon = activeHorizonSnapshot.rows.filter(
      (item) => !item.txHash || !knownHashes.has(item.txHash)
    )

    return [...normalizedLocal, ...normalizedLedger, ...dedupedHorizon].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    )
  }, [activeHorizonSnapshot.rows, localTransfers, portfolioData.walletSummary])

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

  // Live Stellar balances for USDC (trustline) and XLM (native)
  const liveXlmAmount = useMemo(() => {
    if (xlmBalance !== null && xlmBalance !== undefined && xlmBalance !== '') {
      const parsed = Number(xlmBalance)
      if (Number.isFinite(parsed)) return parsed
    }
    return activeHorizonSnapshot.xlmBalance
  }, [activeHorizonSnapshot.xlmBalance, xlmBalance])

  const liveUsdcAmount = activeHorizonSnapshot.usdcBalance

  const mainDisplayValue = mainCurrency === 'USDC' ? liveUsdcAmount : liveXlmAmount

  // Dynamic Total Invested aggregated strictly from real artwork acquisitions per currency
  const investedByCurrency = useMemo(() => {
    const acquisitions = allTransactions.filter((t) => t.category === 'ACQUISITIONS')
    const completed = acquisitions.filter((t) => t.status === 'COMPLETED')
    const source = completed.length > 0 ? completed : acquisitions

    let usdc = 0
    let xlm = 0
    for (const row of source) {
      const amt = Number.isFinite(row.amount) ? row.amount : 0
      if (row.asset === 'USDC') usdc += amt
      else if (row.asset === 'XLM') xlm += amt
    }
    return { USDC: usdc, XLM: xlm }
  }, [allTransactions])

  const investedDisplayValue = investedByCurrency[investedCurrency]

  const handleRefreshWallet = async () => {
    setRefreshingHorizon(true)
    setHorizonRefreshNonce((n) => n + 1)
    try {
      await Promise.all([refreshBalance(activeWalletKey), Promise.resolve(onReload())])
    } finally {
      setRefreshingHorizon(false)
    }
  }

  const handleFriendbotFund = async () => {
    setFundingBusy(true)
    setFriendbotError(null)
    try {
      await fundWithFriendbot()
      await refreshBalance(activeWalletKey)
      setHorizonRefreshNonce((n) => n + 1)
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
        amount: amtNum,
        asset: 'XLM',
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
      setHorizonRefreshNonce((n) => n + 1)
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

  const surfaceBorderClass = isLight ? 'border-[#0B0B0B]/15' : 'border-white/[0.10]'
  const popoverSurfaceClass = isLight
    ? 'bg-[#F8F8F6] border-[#0B0B0B]/15'
    : 'bg-[#0B0B0B] border-white/[0.14]'

  return (
    <div className="w-full">
      {/* 1. Open-Canvas Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="hidden md:flex items-center gap-2 font-sans text-[13px] mb-6"
      >
        <span
          className={
            isLight ? 'text-[#0B0B0B]/45 font-normal' : 'text-[#6E6E73] font-normal'
          }
        >
          My Vault
        </span>
        <span className={isLight ? 'text-[#0B0B0B]/30' : 'text-[#4A4A4E]'}>/</span>
        <span
          className={isLight ? 'text-[#0B0B0B] font-medium' : 'text-white font-medium'}
        >
          Wallet
        </span>
      </nav>

      {/* 2. Top Wallet Bar (Identical interior surface to outer canvas) */}
      <div
        ref={headerCardRef}
        className={`relative w-full rounded-[16px] bg-transparent border ${surfaceBorderClass} px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 mb-5`}
      >
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div
            className={`w-8 h-8 rounded-full border bg-transparent flex items-center justify-center shrink-0 ${
              isLight
                ? 'border-[#0B0B0B]/15 text-[#0B0B0B]/80'
                : 'border-white/[0.12] text-white/80'
            }`}
          >
            <Wallet className="w-4 h-4" />
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`text-[13px] font-medium whitespace-nowrap ${
                isLight ? 'text-[#0B0B0B]' : 'text-white'
              }`}
            >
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
                    : isLight
                      ? 'bg-[#0B0B0B]/25'
                      : 'bg-white/25'
              }`}
            />
          </div>

          <span
            className={`font-mono text-[13px] tracking-[0.02em] truncate ${
              isLight ? 'text-[#0B0B0B]/55' : 'text-white/55'
            }`}
          >
            {activeWalletKey ? shortenStellarKey(activeWalletKey) : 'Not connected'}
          </span>

          <span
            aria-hidden="true"
            className={`h-4 w-px mx-1 shrink-0 ${
              isLight ? 'bg-[#0B0B0B]/15' : 'bg-white/[0.14]'
            }`}
          />

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={!activeWalletKey}
              onClick={() => activeWalletKey && onCopyText('wallet-header', activeWalletKey)}
              aria-label="Copy Stellar public key"
              title={activeWalletKey ? 'Copy public key' : 'No address to copy'}
              className={`inline-flex items-center gap-1 rounded-lg p-1.5 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                isLight
                  ? 'text-[#0B0B0B]/45 hover:text-[#0B0B0B]'
                  : 'text-white/45 hover:text-white'
              }`}
            >
              {copiedKey === 'wallet-header' ? (
                <>
                  <Check
                    className={`w-3.5 h-3.5 ${
                      isLight ? 'text-emerald-700' : 'text-emerald-400'
                    }`}
                  />
                  <span
                    className={`text-[10px] font-mono ${
                      isLight ? 'text-emerald-700' : 'text-emerald-400'
                    }`}
                  >
                    Copied
                  </span>
                </>
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleRefreshWallet()}
              aria-label="Refresh Stellar balance and transactions"
              title="Refresh Stellar balance & transactions"
              className={`rounded-lg p-1.5 transition-colors cursor-pointer ${
                isLight
                  ? 'text-[#0B0B0B]/45 hover:text-[#0B0B0B]'
                  : 'text-white/45 hover:text-white'
              }`}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  refreshingHorizon || balanceLoading ? 'animate-spin' : ''
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => setWalletDropdownOpen((prev) => !prev)}
              aria-label="Toggle Stellar network details"
              aria-expanded={walletDropdownOpen}
              className={`rounded-lg p-1.5 transition-colors cursor-pointer ${
                isLight
                  ? 'text-[#0B0B0B]/45 hover:text-[#0B0B0B]'
                  : 'text-white/45 hover:text-white'
              }`}
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  walletDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>
        </div>

        {!activeWalletKey && (
          <button
            type="button"
            disabled={walletConnecting}
            onClick={() => void handleOpenBindConfirm()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-[6px] bg-white text-[#0B0B0B] text-[12px] font-medium hover:opacity-90 transition-opacity cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-50"
          >
            <Wallet className="w-3.5 h-3.5 shrink-0" />
            <span>
              {walletConnecting
                ? 'Connecting Freighter...'
                : 'Connect Stellar Wallet (Freighter)'}
            </span>
          </button>
        )}

        {/* Dropdown Details for Stellar Network & Disconnect */}
        {walletDropdownOpen && (
          <div
            className={`absolute left-5 top-[calc(100%+8px)] z-30 w-[min(calc(100%-2.5rem),340px)] rounded-[16px] border ${popoverSurfaceClass} p-4 shadow-2xl space-y-3`}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`text-[10px] font-mono uppercase tracking-[0.18em] ${
                  isLight ? 'text-[#0B0B0B]/55' : 'text-white/55'
                }`}
              >
                NETWORK STATUS
              </span>
              <span
                className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                  isWrongNetwork
                    ? isLight
                      ? 'border-amber-600/40 text-amber-700'
                      : 'border-amber-500/40 text-amber-300'
                    : walletConnected
                      ? isLight
                        ? 'border-emerald-600/40 text-emerald-700'
                        : 'border-emerald-500/40 text-emerald-300'
                      : isLight
                        ? 'border-[#0B0B0B]/20 text-[#0B0B0B]/55'
                        : 'border-white/[0.14] text-white/55'
                }`}
              >
                {isWrongNetwork
                  ? 'Wrong Network'
                  : walletConnected
                    ? networkDisplayName
                    : 'Offline'}
              </span>
            </div>

            <div className={`rounded-[10px] border ${surfaceBorderClass} bg-transparent p-3 space-y-1`}>
              <p
                className={`text-[10px] font-mono uppercase tracking-[0.16em] ${
                  isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                }`}
              >
                STELLAR PUBLIC KEY
              </p>
              <p
                className={`text-[11px] font-mono break-all ${
                  isLight ? 'text-[#0B0B0B]' : 'text-white'
                }`}
              >
                {activeWalletKey || 'No Stellar key connected yet'}
              </p>
            </div>

            {friendbotError && <p className="text-[11px] text-red-400">{friendbotError}</p>}
            {freighterMismatch && activeWalletKey && (
              <p className="text-[11px] text-amber-400 leading-relaxed">
                Freighter extension is currently on a different account. Switch Freighter back to{' '}
                <span className="font-mono">{shortenStellarKey(activeWalletKey)}</span> before signing.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {walletConnected && accountNeedsFunding && stellarConfig.network !== 'PUBLIC' && (
                <button
                  type="button"
                  disabled={fundingBusy}
                  onClick={() => void handleFriendbotFund()}
                  className={`rounded-lg border px-3 py-1.5 text-[11px] transition-colors cursor-pointer disabled:opacity-50 ${
                    isLight
                      ? 'border-[#0B0B0B]/25 text-[#0B0B0B] hover:border-[#0B0B0B]'
                      : 'border-white/[0.16] text-white hover:border-white'
                  }`}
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
                  className={`inline-flex items-center gap-1 text-[11px] underline ${
                    isLight
                      ? 'text-[#0B0B0B]/65 hover:text-[#0B0B0B]'
                      : 'text-white/65 hover:text-white'
                  }`}
                >
                  <span>Stellar Expert</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      {connectError && !activeWalletKey && (
        <p role="alert" className="-mt-2 mb-4 text-[11.5px] text-red-400">
          {connectError}
        </p>
      )}

      <ConfirmPermanentBindModal
        isOpen={bindConfirmOpen}
        pendingAddress={pendingBindAddress}
        busy={bindBusy}
        error={bindError}
        onCancel={() => {
          if (bindBusy) return
          setBindConfirmOpen(false)
          setPendingBindAddress(null)
          setBindError(null)
        }}
        onConfirm={handleConfirmBindWallet}
      />

      {/* 3. Asymmetric 2-Column Metric Cards Row (Identical interior surface to outer canvas) */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.35fr_1fr] gap-5 mb-5">
        {/* Left Card: Main Account */}
        <div
          className={`rounded-[16px] bg-transparent border ${surfaceBorderClass} p-6 flex flex-col justify-between min-h-[168px]`}
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <p
                className={`text-[13px] font-normal ${
                  isLight ? 'text-[#0B0B0B]/65' : 'text-white/65'
                }`}
              >
                Main Account
              </p>
              {walletConnected && accountNeedsFunding && stellarConfig.network !== 'PUBLIC' && (
                <button
                  type="button"
                  disabled={fundingBusy}
                  onClick={() => void handleFriendbotFund()}
                  className={`text-[10px] font-mono uppercase tracking-[0.14em] hover:underline cursor-pointer ${
                    isLight ? 'text-amber-700' : 'text-amber-400'
                  }`}
                >
                  {fundingBusy ? 'Funding...' : '+ Fund Testnet'}
                </button>
              )}
            </div>

            <div className="flex items-baseline gap-2.5 mt-4 mb-5 flex-wrap">
              <p
                className={`font-sans text-[34px] sm:text-[38px] font-normal tracking-[-0.02em] tabular-nums leading-none ${
                  isLight ? 'text-[#0B0B0B]' : 'text-white'
                }`}
              >
                {formatAmountNumber(mainDisplayValue)}
              </p>

              <div ref={mainCurrencyRef} className="relative inline-block">
                <button
                  type="button"
                  onClick={() =>
                    setOpenCurrencyMenu((prev) => (prev === 'main' ? null : 'main'))
                  }
                  aria-label="Select Main Account currency"
                  aria-haspopup="listbox"
                  aria-expanded={openCurrencyMenu === 'main'}
                  className={`inline-flex items-center gap-1.5 text-[13px] font-normal cursor-pointer transition-colors ${
                    isLight
                      ? 'text-[#0B0B0B]/60 hover:text-[#0B0B0B]'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  <span>{mainCurrency}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      openCurrencyMenu === 'main' ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {openCurrencyMenu === 'main' && (
                  <div
                    role="listbox"
                    aria-label="Main Account currency options"
                    className={`absolute left-0 top-[calc(100%+6px)] border ${popoverSurfaceClass} rounded-[10px] py-1 min-w-[92px] z-30 shadow-xl`}
                  >
                    {CURRENCY_OPTIONS.map((unit) => {
                      const selected = mainCurrency === unit
                      return (
                        <button
                          key={unit}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            setMainCurrency(unit)
                            setOpenCurrencyMenu(null)
                          }}
                          className={`w-full text-left px-3 py-1.5 text-[12px] cursor-pointer transition-colors ${
                            selected
                              ? isLight
                                ? 'bg-[#0B0B0B]/10 text-[#0B0B0B] font-medium'
                                : 'bg-white/[0.12] text-white font-medium'
                              : isLight
                                ? 'text-[#0B0B0B]/70 hover:bg-[#0B0B0B]/[0.05]'
                                : 'text-white/70 hover:bg-white/[0.06]'
                          }`}
                        >
                          {unit}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          <p
            className={`text-[11px] leading-relaxed ${
              isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
            }`}
          >
            Integrated with the Stellar wallet. Balances and transactions are read directly from
            the Stellar network
          </p>
        </div>

        {/* Right Card: Total invested */}
        <div
          className={`rounded-[16px] bg-transparent border ${surfaceBorderClass} p-6 flex flex-col justify-between min-h-[168px]`}
        >
          <div>
            <p
              className={`text-[13px] font-normal ${
                isLight ? 'text-[#0B0B0B]/65' : 'text-white/65'
              }`}
            >
              Total invested
            </p>

            <div className="flex items-baseline gap-2.5 mt-4 mb-5 flex-wrap">
              <p
                className={`font-sans text-[34px] sm:text-[38px] font-normal tracking-[-0.02em] tabular-nums leading-none ${
                  isLight ? 'text-[#0B0B0B]' : 'text-white'
                }`}
              >
                {formatAmountNumber(investedDisplayValue)}
              </p>

              <div ref={investedCurrencyRef} className="relative inline-block">
                <button
                  type="button"
                  onClick={() =>
                    setOpenCurrencyMenu((prev) => (prev === 'invested' ? null : 'invested'))
                  }
                  aria-label="Select Total invested currency"
                  aria-haspopup="listbox"
                  aria-expanded={openCurrencyMenu === 'invested'}
                  className={`inline-flex items-center gap-1.5 text-[13px] font-normal cursor-pointer transition-colors ${
                    isLight
                      ? 'text-[#0B0B0B]/60 hover:text-[#0B0B0B]'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  <span>{investedCurrency}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      openCurrencyMenu === 'invested' ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {openCurrencyMenu === 'invested' && (
                  <div
                    role="listbox"
                    aria-label="Total invested currency options"
                    className={`absolute left-0 top-[calc(100%+6px)] border ${popoverSurfaceClass} rounded-[10px] py-1 min-w-[92px] z-30 shadow-xl`}
                  >
                    {CURRENCY_OPTIONS.map((unit) => {
                      const selected = investedCurrency === unit
                      return (
                        <button
                          key={unit}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            setInvestedCurrency(unit)
                            setOpenCurrencyMenu(null)
                          }}
                          className={`w-full text-left px-3 py-1.5 text-[12px] cursor-pointer transition-colors ${
                            selected
                              ? isLight
                                ? 'bg-[#0B0B0B]/10 text-[#0B0B0B] font-medium'
                                : 'bg-white/[0.12] text-white font-medium'
                              : isLight
                                ? 'text-[#0B0B0B]/70 hover:bg-[#0B0B0B]/[0.05]'
                                : 'text-white/70 hover:bg-white/[0.06]'
                          }`}
                        >
                          {unit}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          <p
            className={`text-[11px] leading-relaxed ${
              isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
            }`}
          >
            Total amount spent on artwork acquisitions.
          </p>
        </div>
      </div>

      {/* 4. Primary Outlined Action Pill */}
      <div className="mb-7">
        <button
          type="button"
          onClick={handleOpenCreateTxModal}
          className={`inline-flex items-center justify-center rounded-full bg-transparent border px-5 py-2.5 text-[12.5px] font-normal transition-colors cursor-pointer ${
            isLight
              ? 'border-[#0B0B0B]/20 text-[#0B0B0B]/85 hover:border-[#0B0B0B]/50 hover:text-[#0B0B0B]'
              : 'border-white/[0.16] text-white/85 hover:border-white/40 hover:text-white'
          }`}
        >
          Create a new transaction
        </button>
      </div>

      {/* 5. Transaction History + Category Filter Pills + 4-Column Table */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
          <h2
            className={`text-[14px] font-medium ${
              isLight ? 'text-[#0B0B0B]/90' : 'text-white/90'
            }`}
          >
            Transaction History
          </h2>

          <div
            role="tablist"
            aria-label="Transaction history category filters"
            className="flex flex-wrap items-center gap-1.5"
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
                  className={`rounded-full px-3 py-1 text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                    selected
                      ? isLight
                        ? 'border-[#0B0B0B] bg-[#0B0B0B]/10 text-[#0B0B0B] font-medium'
                        : 'border-white/40 bg-white/[0.10] text-white font-medium'
                      : isLight
                        ? 'border-[#0B0B0B]/15 bg-transparent text-[#0B0B0B]/55 hover:text-[#0B0B0B] hover:border-[#0B0B0B]/35'
                        : 'border-white/[0.12] bg-transparent text-white/50 hover:text-white/85 hover:border-white/25'
                  }`}
                >
                  {filter.label}
                </button>
              )
            })}
          </div>
        </div>

        <div
          className={`w-full rounded-[16px] bg-transparent border ${surfaceBorderClass} overflow-x-auto`}
        >
          <table className="w-full min-w-[640px] border-collapse">
            <thead>
              <tr
                className={`border-b ${
                  isLight ? 'border-[#0B0B0B]/10' : 'border-white/[0.08]'
                }`}
              >
                <th
                  className={`text-left px-6 py-4 text-[11px] font-normal ${
                    isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                  }`}
                >
                  Transaction Detail
                </th>
                <th
                  className={`text-left px-6 py-4 text-[11px] font-normal ${
                    isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                  }`}
                >
                  Asset / Network
                </th>
                <th
                  className={`text-right px-6 py-4 text-[11px] font-normal ${
                    isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                  }`}
                >
                  Amount
                </th>
                <th
                  className={`text-right px-6 py-4 text-[11px] font-normal ${
                    isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                  }`}
                >
                  Status / Date
                </th>
              </tr>
            </thead>
            <tbody
              className={`divide-y ${
                isLight ? 'divide-[#0B0B0B]/10' : 'divide-white/[0.08]'
              }`}
            >
              {filteredTransactions.length === 0 ? (
                <tr className="bg-transparent">
                  <td colSpan={4} className="px-6 py-12 text-center">
                    <p
                      className={`text-[13px] font-normal ${
                        isLight ? 'text-[#0B0B0B]/80' : 'text-white/80'
                      }`}
                    >
                      {activeFilter === 'ALL'
                        ? 'No transactions recorded yet.'
                        : `No ${activeFilterLabel.toLowerCase()} recorded yet.`}
                    </p>
                    <p
                      className={`text-[11px] mt-1.5 ${
                        isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                      }`}
                    >
                      {activeWalletKey
                        ? 'Completed Freighter transfers and stewardship settlements will appear here automatically.'
                        : 'Connect your Freighter Stellar wallet to read live network balances and transactions.'}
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
                      ? isLight
                        ? 'bg-emerald-600/10 text-emerald-700 border border-emerald-600/25'
                        : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                      : row.status === 'FAILED'
                        ? isLight
                          ? 'bg-red-600/10 text-red-700 border border-red-600/25'
                          : 'bg-red-500/15 text-red-400 border border-red-500/25'
                        : isLight
                          ? 'bg-amber-600/10 text-amber-700 border border-amber-600/25'
                          : 'bg-amber-500/15 text-amber-400 border border-amber-500/25'

                  return (
                    <tr
                      key={row.id}
                      className={`bg-transparent transition-colors ${
                        isLight ? 'hover:bg-[#0B0B0B]/[0.02]' : 'hover:bg-white/[0.02]'
                      }`}
                    >
                      <td className="px-6 py-4 text-left align-middle">
                        <p
                          className={`text-[13px] font-medium ${
                            isLight ? 'text-[#0B0B0B]' : 'text-white'
                          }`}
                        >
                          {row.title}
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          <span
                            className={`text-[11px] font-mono ${
                              isLight ? 'text-[#0B0B0B]/45' : 'text-white/40'
                            }`}
                          >
                            {row.code}
                          </span>
                          {explorerUrl && (
                            <a
                              href={explorerUrl}
                              target="_blank"
                              rel="noreferrer"
                              aria-label="View transaction on Stellar Expert"
                              className={`inline-flex items-center gap-1 text-[10px] font-mono underline ${
                                isLight
                                  ? 'text-[#0B0B0B]/55 hover:text-[#0B0B0B]'
                                  : 'text-white/50 hover:text-white'
                              }`}
                            >
                              <span>Explorer</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      </td>

                      <td className="px-6 py-4 text-left align-middle">
                        <p
                          className={`text-[13px] font-medium ${
                            isLight ? 'text-[#0B0B0B]' : 'text-white'
                          }`}
                        >
                          {row.asset}
                        </p>
                        <p
                          className={`text-[11px] mt-1 ${
                            isLight ? 'text-[#0B0B0B]/45' : 'text-white/40'
                          }`}
                        >
                          {row.networkLabel}
                        </p>
                      </td>

                      <td className="px-6 py-4 text-right align-middle whitespace-nowrap">
                        <span
                          className={`font-medium text-[13px] tabular-nums ${
                            row.direction === 'IN'
                              ? isLight
                                ? 'text-emerald-700'
                                : 'text-emerald-400'
                              : isLight
                                ? 'text-[#0B0B0B]'
                                : 'text-white'
                          }`}
                        >
                          {row.direction === 'IN' ? '+' : '-'}
                          {formatAmountNumber(row.amount)}
                        </span>
                        <span
                          className={`text-[10.5px] ml-1 font-normal ${
                            isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                          }`}
                        >
                          {row.asset}
                        </span>
                      </td>

                      <td className="px-6 py-4 text-right align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[9.5px] font-semibold uppercase tracking-[0.06em] ${badgeStyle}`}
                        >
                          {row.status}
                        </span>
                        <p
                          className={`text-[11px] mt-1.5 ${
                            isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                          }`}
                        >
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
              className={`w-full max-w-md rounded-[16px] border ${popoverSurfaceClass} p-6 space-y-5 shadow-2xl max-h-[90dvh] overflow-y-auto overscroll-contain`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p
                    className={`text-[10px] font-mono uppercase tracking-[0.2em] ${
                      isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                    }`}
                  >
                    {networkDisplayName}
                  </p>
                  <h3
                    id="wallet-send-xlm-title"
                    className={`text-lg font-light mt-1 ${
                      isLight ? 'text-[#0B0B0B]' : 'text-white'
                    }`}
                  >
                    Create Stellar XLM Transaction
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={txStage === 'SIGNING_FREIGHTER' || txStage === 'SUBMITTING_STELLAR'}
                  onClick={() => setCreateTxOpen(false)}
                  aria-label="Close transaction modal"
                  className={`rounded-lg p-1.5 transition-colors cursor-pointer disabled:opacity-40 ${
                    isLight
                      ? 'text-[#0B0B0B]/55 hover:text-[#0B0B0B]'
                      : 'text-white/55 hover:text-white'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!walletConnected && (
                <div
                  className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                    isLight
                      ? 'border-amber-600/35 bg-amber-500/10'
                      : 'border-amber-500/35 bg-amber-500/10'
                  }`}
                >
                  <p className={`text-xs ${isLight ? 'text-amber-800' : 'text-amber-300'}`}>
                    {activeWalletKey
                      ? `Ensure Freighter is unlocked on your bound wallet (${shortenStellarKey(activeWalletKey)}) to sign this XLM transfer.`
                      : 'Connect Freighter first to bind a Stellar wallet and sign an XLM transfer.'}
                  </p>
                  {!activeWalletKey && (
                    <button
                      type="button"
                      disabled={walletConnecting}
                      onClick={() => void handleOpenBindConfirm()}
                      className="rounded-lg bg-white text-[#0B0B0B] px-3 py-1.5 text-[11px] font-medium shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
                    >
                      Connect
                    </button>
                  )}
                </div>
              )}

              <form onSubmit={(e) => void handleSubmitTransfer(e)} className="space-y-4">
                <div>
                  <label
                    className={`block text-[11px] uppercase tracking-[0.16em] mb-1.5 ${
                      isLight ? 'text-[#0B0B0B]/60' : 'text-white/60'
                    }`}
                  >
                    Recipient Stellar Address
                  </label>
                  <input
                    type="text"
                    required
                    value={txDestination}
                    onChange={(e) => setTxDestination(e.target.value)}
                    placeholder="G..."
                    className={`w-full rounded-lg border px-3.5 py-2.5 text-xs font-mono bg-transparent focus:outline-none ${
                      isLight
                        ? 'border-[#0B0B0B]/20 text-[#0B0B0B] focus:border-[#0B0B0B]'
                        : 'border-white/[0.14] text-white focus:border-white'
                    }`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1.5">
                    <label
                      className={`uppercase tracking-[0.16em] ${
                        isLight ? 'text-[#0B0B0B]/60' : 'text-white/60'
                      }`}
                    >
                      Amount (XLM)
                    </label>
                    <span
                      className={`font-mono ${
                        isLight ? 'text-[#0B0B0B]/50' : 'text-white/45'
                      }`}
                    >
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
                    className={`w-full rounded-lg border px-3.5 py-2.5 text-xs font-mono bg-transparent focus:outline-none ${
                      isLight
                        ? 'border-[#0B0B0B]/20 text-[#0B0B0B] focus:border-[#0B0B0B]'
                        : 'border-white/[0.14] text-white focus:border-white'
                    }`}
                  />
                </div>

                <div>
                  <label
                    className={`block text-[11px] uppercase tracking-[0.16em] mb-1.5 ${
                      isLight ? 'text-[#0B0B0B]/60' : 'text-white/60'
                    }`}
                  >
                    Memo (Optional, max 28 bytes)
                  </label>
                  <input
                    type="text"
                    maxLength={28}
                    value={txMemo}
                    onChange={(e) => setTxMemo(e.target.value)}
                    placeholder="TH Transfer"
                    className={`w-full rounded-lg border px-3.5 py-2.5 text-xs font-mono bg-transparent focus:outline-none ${
                      isLight
                        ? 'border-[#0B0B0B]/20 text-[#0B0B0B] focus:border-[#0B0B0B]'
                        : 'border-white/[0.14] text-white focus:border-white'
                    }`}
                  />
                </div>

                {txError && (
                  <p className="rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400">
                    {txError}
                  </p>
                )}

                {lastTxHash && txStage === 'CONFIRMED' && (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 space-y-1.5">
                    <p
                      className={`text-xs font-medium ${
                        isLight ? 'text-emerald-700' : 'text-emerald-300'
                      }`}
                    >
                      Transfer confirmed on {networkDisplayName}
                    </p>
                    <a
                      href={
                        buildStellarExpertTxUrl(lastTxHash, stellarConfig.explorerTxBaseUrl) ||
                        '#'
                      }
                      target="_blank"
                      rel="noreferrer"
                      className={`inline-flex items-center gap-1.5 text-[11px] font-mono underline break-all ${
                        isLight ? 'text-emerald-700' : 'text-emerald-300'
                      }`}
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
                    className={`rounded-lg border px-4 py-2 text-xs transition-colors cursor-pointer disabled:opacity-40 ${
                      isLight
                        ? 'border-[#0B0B0B]/20 text-[#0B0B0B]/65 hover:text-[#0B0B0B]'
                        : 'border-white/[0.14] text-white/60 hover:text-white'
                    }`}
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={txStage === 'SIGNING_FREIGHTER' || txStage === 'SUBMITTING_STELLAR'}
                    className="rounded-lg bg-white text-[#0B0B0B] px-5 py-2 text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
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
