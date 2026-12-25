import { AlertTriangle, Coins, X } from 'lucide-react'
import { useState } from 'react'
import { useStellarWallet } from './useStellarWallet'

interface StellarNetworkAlertProps {
  className?: string
}

export default function StellarNetworkAlert({ className = '' }: StellarNetworkAlertProps) {
  const {
    connected,
    isWrongNetwork,
    network,
    accountNeedsFunding,
    walletError,
    clearWalletError,
    fundWithFriendbot,
  } = useStellarWallet()
  const [funding, setFunding] = useState(false)
  const [fundNotice, setFundNotice] = useState<string | null>(null)

  const handleFund = async () => {
    setFunding(true)
    setFundNotice(null)
    try {
      await fundWithFriendbot()
      setFundNotice('Funded 10,000 Testnet XLM via Stellar Friendbot.')
    } catch (err) {
      setFundNotice(err instanceof Error ? err.message : 'Friendbot failed')
    } finally {
      setFunding(false)
    }
  }

  if (!isWrongNetwork && !walletError && !(connected && accountNeedsFunding) && !fundNotice) {
    return null
  }

  return (
    <div className={`space-y-2 ${className}`}>
      {isWrongNetwork && (
        <div className="border border-amber-700/70 bg-amber-950/40 px-4 py-3 text-xs text-amber-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-white uppercase tracking-[0.12em] text-[10px]">
                STELLAR NETWORK MISMATCH · {network || 'MAINNET DETECTED'}
              </p>
              <p className="mt-1 text-amber-200/90 font-light">
                Your Freighter wallet is currently connected to a network other than Testnet. Open Freighter settings and switch the network to <strong>Testnet</strong> to authorize certificates and escrow transactions.
              </p>
            </div>
          </div>
        </div>
      )}

      {connected && !isWrongNetwork && accountNeedsFunding && (
        <div className="border border-[#333333] bg-[#0A0A0A] px-4 py-3 text-xs text-[#CCCCCC] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Coins className="w-4 h-4 text-white shrink-0" />
            <span>
              Stellar Testnet account is not active on Horizon yet (0 XLM). Quick-activate for testing:
            </span>
          </div>
          <button
            type="button"
            disabled={funding}
            onClick={() => void handleFund()}
            className="bg-white text-black px-3.5 py-1.5 text-[11px] font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-50"
          >
            {funding ? 'Funding...' : 'Fund Testnet XLM (Friendbot)'}
          </button>
        </div>
      )}

      {fundNotice && (
        <div className="border border-emerald-800/60 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200">
          {fundNotice}
        </div>
      )}

      {walletError && (
        <div className="border border-red-800/70 bg-red-950/40 px-4 py-3 text-xs text-red-200 flex items-center justify-between gap-3">
          <span>{walletError}</span>
          <button
            type="button"
            onClick={clearWalletError}
            className="text-red-300 hover:text-white cursor-pointer"
            aria-label="Dismiss wallet error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
