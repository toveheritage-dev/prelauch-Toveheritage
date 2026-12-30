import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CheckCircle2,
  ChevronLeft,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react'
import type { ApiBackofficeStellarHealth } from '../../types/api'
import { shortenStellarKey } from '../../utils/media'
import { BACKOFFICE_TABS, type BackofficeTab } from './backofficeTabs'
import ThemeToggleSwitch from '../ThemeToggleSwitch'

interface BackofficeHeaderProps {
  activeTab: BackofficeTab
  onSelectTab: (tab: BackofficeTab) => void
  onReload: () => void
  loading: boolean
  stellarHealth: ApiBackofficeStellarHealth | null
  escrowPublicKey: string
  freighterConnected: boolean
  freighterAddress: string | null
  freighterConnecting: boolean
  isWrongNetwork: boolean
  onConnectFreighter: () => Promise<void>
  onDisconnectFreighter: () => void
  attentionCount: number
  onLogout: () => void
}

export default function BackofficeHeader({
  activeTab,
  onSelectTab,
  onReload,
  loading,
  stellarHealth,
  escrowPublicKey,
  freighterConnected,
  freighterAddress,
  freighterConnecting,
  isWrongNetwork,
  onConnectFreighter,
  onDisconnectFreighter,
  attentionCount,
  onLogout,
}: BackofficeHeaderProps) {
  const [showHealthTip, setShowHealthTip] = useState(false)

  const resolvedEscrowKey = (stellarHealth?.escrowPublicKey || escrowPublicKey || '').trim()
  const serverEscrowOk = Boolean(stellarHealth?.escrowConfigured)
  const freighterMatchesEscrow = Boolean(
    freighterConnected &&
      freighterAddress &&
      resolvedEscrowKey &&
      freighterAddress === resolvedEscrowKey &&
      !isWrongNetwork
  )
  const hybridSignerReady = freighterMatchesEscrow || serverEscrowOk

  const shortPub = resolvedEscrowKey ? shortenStellarKey(resolvedEscrowKey) : 'Not Set'

  return (
    <header className="border-b border-[#242424] bg-[#0B0B0B] sticky top-0 z-40">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 md:px-12 py-3 md:py-0 md:min-h-16 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-[#737373] hover:text-white transition-colors shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Gallery</span>
          </Link>
          <span className="text-[#1F1F1F]">|</span>
          <span className="text-[11px] uppercase tracking-[0.2em] text-white truncate">
            TOVE HERITAGE · BACKOFFICE ADMIN
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          {/* Global Backoffice Freighter Escrow Signer Button / Status */}
          {!freighterConnected ? (
            <button
              type="button"
              disabled={freighterConnecting}
              onClick={() => void onConnectFreighter()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white text-black text-[11px] font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-60"
            >
              <Wallet className="w-3.5 h-3.5 shrink-0" />
              <span className="whitespace-nowrap">
                {freighterConnecting ? 'Connecting...' : 'Connect Freighter Wallet'}
              </span>
            </button>
          ) : (
            <div
              className={`inline-flex items-center gap-2 pl-3 pr-2 py-1 rounded-full border text-[11px] font-mono tabular-nums ${
                isWrongNetwork
                  ? 'border-[#F59E0B]/60 bg-[#1A1005] text-[#F59E0B]'
                  : freighterMatchesEscrow
                    ? 'border-[#10B981]/50 bg-[#10B981]/10 text-[#10B981]'
                    : 'border-[#F59E0B]/60 bg-[#1A1005] text-[#F59E0B]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <button
                type="button"
                onClick={() => onSelectTab('wallet')}
                className="whitespace-nowrap hover:underline cursor-pointer"
              >
                {isWrongNetwork
                  ? 'Wrong Network'
                  : freighterMatchesEscrow
                    ? `Escrow Signer Connected · ${shortenStellarKey(freighterAddress || '')}`
                    : `Mismatch · Switch to ${shortPub}`}
              </button>
              <button
                type="button"
                onClick={onDisconnectFreighter}
                aria-label="Disconnect Freighter wallet"
                title="Disconnect Freighter wallet"
                className="p-1 rounded-full hover:bg-white/10 text-current/70 hover:text-white cursor-pointer"
              >
                <LogOut className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Passive Escrow Health Indicator */}
          <div
            className="relative"
            onMouseEnter={() => setShowHealthTip(true)}
            onMouseLeave={() => setShowHealthTip(false)}
          >
            <button
              type="button"
              onClick={() => setShowHealthTip((v) => !v)}
              aria-label="Escrow configuration health"
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[11px] font-mono tabular-nums transition-colors cursor-pointer ${
                !stellarHealth
                  ? 'border-[#1F1F1F] bg-[#0A0A0A] text-[#737373]'
                  : hybridSignerReady
                    ? 'border-[#10B981]/50 bg-[#10B981]/10 text-[#10B981]'
                    : 'border-[#F59E0B]/60 bg-[#1A1005] text-[#F59E0B]'
              }`}
            >
              {hybridSignerReady ? (
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="whitespace-nowrap">
                {!stellarHealth
                  ? 'Escrow Syncing...'
                  : hybridSignerReady
                    ? `${freighterMatchesEscrow ? 'Escrow Signer Connected' : 'Server Escrow'} · ${shortPub} · ${stellarHealth.escrowBalanceXlm} XLM`
                    : `Signer Needed · ${shortPub}`}
              </span>
            </button>

            {showHealthTip && stellarHealth && !hybridSignerReady && (
              <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-[#0A0A0A] border border-[#78350F] rounded-xl p-3.5 shadow-2xl z-50 text-xs space-y-2">
                <p className="text-[10px] uppercase tracking-[0.16em] text-[#F59E0B]">
                  Escrow Signing Required
                </p>
                <p className="text-[#E5E5E5] leading-relaxed">
                  Connect Escrow Wallet ({shortPub}) via Freighter in the Wallet tab to sign distributions, or configure a matching server key.
                </p>
                {resolvedEscrowKey && (
                  <p className="text-[10px] font-mono text-[#737373] break-all">
                    Escrow Public Key: {resolvedEscrowKey}
                  </p>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onReload}
            className="p-2 rounded-lg border border-[#242424] bg-[#121212] text-[#A3A3A3] hover:text-white hover:border-[#3A3A3A] transition-colors cursor-pointer"
            aria-label="Reload backoffice data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <ThemeToggleSwitch />

          <button
            type="button"
            onClick={onLogout}
            className="rounded-lg border border-[#242424] px-3 py-1.5 text-[11px] uppercase tracking-[0.14em] text-[#A3A3A3] hover:text-white hover:border-[#3A3A3A] transition-colors cursor-pointer"
          >
            SIGN OUT
          </button>
        </div>
      </div>

      {/* Horizontal Scrollable Admin Tabs (Responsive Mobile -> Desktop) */}
      <nav aria-label="Backoffice Sections" className="border-t border-[#242424] bg-[#121212]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 md:px-12 flex items-center gap-6 sm:gap-8 overflow-x-auto whitespace-nowrap no-scrollbar">
          {BACKOFFICE_TABS.map((tab) => {
            const Icon = tab.icon
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                className={`py-3.5 text-xs inline-flex items-center gap-2 border-b-2 shrink-0 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'border-white text-white font-medium'
                    : 'border-transparent text-[#737373] hover:text-[#CCCCCC]'
                }`}
              >
                <Icon className="w-4 h-4 stroke-[1.5] shrink-0" />
                <span>{tab.label}</span>
                {tab.id === 'settlements' && attentionCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums bg-[#1A1005] text-[#F59E0B] border border-[#78350F]">
                    {attentionCount}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </nav>
    </header>
  )
}
