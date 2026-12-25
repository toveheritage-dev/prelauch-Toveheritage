import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  LogOut,
  ShieldAlert,
  Wallet,
} from 'lucide-react'
import type {
  ApiBackofficeWalletOverview,
  TreasuryLedgerCategory,
} from '../../types/api'
import {
  buildStellarExpertAccountUrl,
  buildStellarExpertTxUrl,
} from '../../features/wallet/stellarConfig'
import {
  formatShortDate,
  formatUsdc,
  shortenStellarKey,
} from '../../utils/media'

type LedgerFilter = 'ALL' | TreasuryLedgerCategory

const LEDGER_FILTERS: Array<{ id: LedgerFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'INCOMING_ESCROW', label: 'Incoming Escrow' },
  { id: 'SELLER_GALLERY_PAYOUT', label: 'Seller & Gallery Payout' },
  { id: 'ARTIST_PAYOUT_ALLOCATION', label: 'Artist Payout Allocation' },
  { id: 'ARTIST_ROYALTY_ALLOCATION', label: 'Artist Royalty Allocation' },
  { id: 'ROYALTY_PAYOUT', label: 'Royalty Payout' },
  { id: 'PLATFORM_FEE', label: 'Platform Fee' },
  { id: 'SHIPPING_FEE', label: 'Shipment Fee' },
  { id: 'CERTIFICATE_ISSUED', label: 'Certificate Issued' },
]

interface BackofficeWalletTabProps {
  overview: ApiBackofficeWalletOverview | null
  explorerTxBaseUrl: string
  defaultEscrowPublicKey: string
  freighterConnected: boolean
  freighterAddress: string | null
  freighterConnecting: boolean
  isWrongNetwork: boolean
  walletError: string | null
  onConnectFreighter: () => Promise<void>
  onDisconnectFreighter: () => void
  onRefreshOverview: () => void
}

function resolveStatusClass(status: string): string {
  const s = status.toUpperCase()
  if (s === 'SETTLED' || s === 'VERIFIED' || s === 'SUCCEEDED' || s === 'ALLOCATED') {
    return 'border-[#10B981]/50 bg-[#10B981]/10 text-[#10B981]'
  }
  if (s === 'FAILED_RETRYABLE' || s === 'ESCROWED' || s === 'PENDING') {
    return 'border-[#F59E0B]/50 bg-[#1A1005] text-[#F59E0B]'
  }
  if (s === 'ARCHIVED') {
    return 'border-[#2A2A2A] bg-[#121212] text-[#737373]'
  }
  return 'border-[#262626] bg-black text-[#A3A3A3]'
}

export default function BackofficeWalletTab({
  overview,
  explorerTxBaseUrl,
  defaultEscrowPublicKey,
  freighterConnected,
  freighterAddress,
  freighterConnecting,
  isWrongNetwork,
  walletError,
  onConnectFreighter,
  onDisconnectFreighter,
}: BackofficeWalletTabProps) {
  const [filter, setFilter] = useState<LedgerFilter>('ALL')
  const [copiedEscrow, setCopiedEscrow] = useState(false)

  const escrowPublicKey = (
    overview?.stellarHealth.escrowPublicKey ||
    defaultEscrowPublicKey ||
    ''
  ).trim()
  const shortEscrow = escrowPublicKey ? shortenStellarKey(escrowPublicKey) : 'Not Configured'
  const accountExplorerUrl = buildStellarExpertAccountUrl(escrowPublicKey)

  const isFreighterMatched = Boolean(
    freighterConnected &&
      freighterAddress &&
      escrowPublicKey &&
      freighterAddress === escrowPublicKey &&
      !isWrongNetwork
  )

  const summary = overview?.summary
  const ledgerRows = overview?.ledger
  const filteredLedger = useMemo(() => {
    const rows = ledgerRows || []
    if (filter === 'ALL') return rows
    return rows.filter((row) => row.category === filter)
  }, [ledgerRows, filter])

  const handleCopyAddress = () => {
    if (!escrowPublicKey) return
    navigator.clipboard?.writeText(escrowPublicKey)
    setCopiedEscrow(true)
    window.setTimeout(() => setCopiedEscrow(false), 1600)
  }

  const kpiCards = [
    {
      label: 'Treasury / Escrow Balance',
      value: summary ? `${formatUsdc(Number(summary.escrowBalanceXlm || 0))} XLM` : '— XLM',
      sub: 'Live on Horizon Testnet',
    },
    {
      label: 'Platform Fee Revenue',
      value: summary ? `${formatUsdc(summary.platformFeeRevenue)} XLM` : '— XLM',
      sub: `${summary?.settledOrdersCount ?? 0} settled order(s)`,
    },
    {
      label: 'Pending Distribution',
      value: summary ? `${formatUsdc(summary.pendingDistribution)} XLM` : '— XLM',
      sub: `${summary?.pendingOrdersCount ?? 0} order(s) awaiting release`,
    },
    {
      label: 'Total Distributed',
      value: summary ? `${formatUsdc(summary.totalDistributed)} XLM` : '— XLM',
      sub: 'Seller, Gallery & Royalty payouts',
    },
  ]

  return (
    <div className="space-y-8">
      {/* 1. Escrow / Treasury Wallet Header Card */}
      <section className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
              TREASURY &amp; ESCROW SIGNER · STELLAR TESTNET
            </p>
            <h2 className="text-lg sm:text-xl font-light text-white tracking-wide">
              Tove Heritage Platform Escrow Wallet
            </h2>
            <p className="text-xs text-[#888888] max-w-2xl leading-relaxed">
              Sign on-chain Seller, Gallery, Royalty, and SEP-41 Digital Certificate releases directly via Freighter Wallet using the Escrow account below, or run server-side fallback when configured.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {freighterConnected ? (
              <>
                {isWrongNetwork ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#F59E0B]/60 bg-[#1A1005] text-[11px] font-mono text-[#F59E0B]">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    <span>Wrong Network — Switch Freighter to Testnet</span>
                  </span>
                ) : isFreighterMatched ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#10B981]/50 bg-[#10B981]/10 text-[11px] font-mono text-[#10B981]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Escrow Signer Connected</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#F59E0B]/60 bg-[#1A1005] text-[11px] font-mono text-[#F59E0B]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Wallet Mismatch — Switch Freighter to {shortEscrow}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={onDisconnectFreighter}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#262626] px-3.5 py-1.5 text-[11px] text-[#A3A3A3] hover:text-white hover:border-[#3A3A3A] cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Disconnect</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={freighterConnecting}
                onClick={() => void onConnectFreighter()}
                className="inline-flex items-center gap-2 rounded-full bg-white text-black px-5 py-2 text-xs font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-60"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>
                  {freighterConnecting ? 'Connecting Freighter...' : 'Connect Freighter Wallet'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Address & Explorer Row */}
        <div className="bg-black border border-[#1F1F1F] rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <p className="text-[10px] uppercase tracking-[0.16em] text-[#737373]">
              Escrow Public Key (TH_WALLET_PUBLIC_KEY)
            </p>
            <p className="text-xs font-mono text-white break-all">
              {escrowPublicKey || 'Not configured in backend/.env'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={!escrowPublicKey}
              onClick={handleCopyAddress}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#262626] bg-[#0A0A0A] px-3.5 py-1.5 text-[11px] text-[#CCCCCC] hover:text-white hover:border-[#404040] cursor-pointer disabled:opacity-40"
            >
              {copiedEscrow ? (
                <Check className="w-3.5 h-3.5 text-[#10B981]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedEscrow ? 'Copied' : 'Copy Address'}</span>
            </button>

            {accountExplorerUrl && (
              <a
                href={accountExplorerUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#262626] bg-[#0A0A0A] px-3.5 py-1.5 text-[11px] text-[#CCCCCC] hover:text-white hover:border-[#404040]"
              >
                <span>View on Stellar Expert</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>

        {/* Active Freighter Account & Actionable Guidance */}
        {freighterConnected && freighterAddress && (
          <div className="text-[11px] font-mono text-[#888888] flex flex-wrap items-center justify-between gap-2">
            <span className="break-all">
              Active Freighter Account:{' '}
              <span className="text-[#CCCCCC]">{freighterAddress}</span>
            </span>
            <span>Network Passphrase: Test SDF Network ; September 2015</span>
          </div>
        )}

        {walletError && (
          <div className="border border-[#78350F] bg-[#1A1005] rounded-lg px-4 py-3 text-xs text-[#F59E0B] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{walletError}</span>
          </div>
        )}

        {!isFreighterMatched && overview && !overview.stellarHealth.escrowConfigured && (
          <div className="border border-[#78350F] bg-[#1A1005] rounded-lg px-4 py-3 text-xs text-[#F59E0B]">
            {freighterConnected && freighterAddress && freighterAddress !== escrowPublicKey
              ? `Connected Freighter address (${shortenStellarKey(freighterAddress)}) does not match Escrow (${shortEscrow}). Switch account inside Freighter to enable one-click settlement signing.`
              : `Connect Escrow Wallet (${shortEscrow}) via Freighter above to sign pending fund & SEP-41 certificate distributions directly, or configure TH_WALLET_SECRET_KEY in backend/.env.`}
          </div>
        )}
      </section>

      {/* 2. 4 Financial KPI Summary Cards */}
      <section
        aria-label="Treasury wallet KPI metrics"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 space-y-2"
          >
            <p className="text-[10px] uppercase tracking-[0.16em] text-[#737373]">
              {card.label}
            </p>
            <p className="text-2xl font-light text-white font-mono tabular-nums">
              {card.value}
            </p>
            <p className="text-[11px] text-[#737373]">{card.sub}</p>
          </div>
        ))}
      </section>

      {/* 3. Treasury Transaction Ledger */}
      <section className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl overflow-hidden">
        <div className="p-6 border-b border-[#1F1F1F] flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-xs uppercase tracking-[0.2em] text-white">
              TREASURY TRANSACTION LEDGER
            </h3>
            <p className="text-[11px] text-[#737373] mt-0.5">
              On-chain inflows, Seller &amp; Gallery payouts, Soroban royalties, platform fees, and SEP-41 certificate issuances.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {LEDGER_FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`px-3 py-1.5 rounded-full text-[11px] border transition-colors cursor-pointer ${
                  filter === item.id
                    ? 'bg-white text-black border-white font-medium'
                    : 'border-[#1F1F1F] bg-black text-[#888888] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[820px] text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1F1F1F] bg-[#050505] text-[10px] uppercase tracking-[0.15em] text-[#737373]">
                <th className="py-3.5 px-5 font-normal">Date</th>
                <th className="py-3.5 px-5 font-normal">Order ID / Artwork</th>
                <th className="py-3.5 px-5 font-normal">Type</th>
                <th className="py-3.5 px-5 font-normal">Counterparty</th>
                <th className="py-3.5 px-5 font-normal text-right">Amount</th>
                <th className="py-3.5 px-5 font-normal">Status</th>
                <th className="py-3.5 px-5 font-normal text-right">Tx Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#181818]">
              {filteredLedger.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="py-10 px-5 text-center text-xs text-[#737373]"
                  >
                    No treasury ledger entries match the selected filter.
                  </td>
                </tr>
              ) : (
                filteredLedger.map((row) => {
                  const txUrl = buildStellarExpertTxUrl(row.txHash, explorerTxBaseUrl)
                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-[#111111]/60 transition-colors"
                    >
                      <td className="py-3.5 px-5 text-[#A3A3A3] whitespace-nowrap font-mono tabular-nums">
                        {formatShortDate(row.date)}
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="text-white font-medium">{row.artworkTitle}</div>
                        <div className="text-[11px] font-mono text-[#737373]">
                          {row.orderId}
                        </div>
                      </td>
                      <td className="py-3.5 px-5 text-[#E5E5E5] whitespace-nowrap">
                        {row.typeLabel}
                      </td>
                      <td className="py-3.5 px-5">
                        <div className="text-[#CCCCCC]">{row.counterpartyName}</div>
                        {row.counterpartyAddress && (
                          <div className="text-[10px] font-mono text-[#737373]">
                            {shortenStellarKey(row.counterpartyAddress)}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono tabular-nums text-white whitespace-nowrap">
                        {row.currency === 'SEP-41'
                          ? '1 SEP-41'
                          : `${formatUsdc(row.amountXlm)} ${row.currency}`}
                      </td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-mono uppercase ${resolveStatusClass(row.status)}`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {txUrl ? (
                          <a
                            href={txUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-[#10B981] hover:text-white"
                          >
                            <span>{shortenStellarKey(row.txHash || '')}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="font-mono text-[11px] text-[#525252]">—</span>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
