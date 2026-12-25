import { useState } from 'react'
import { Check, Copy, Wallet } from 'lucide-react'
import { shortenStellarKey } from '../utils/media'

interface WalletConnectButtonProps {
  connected: boolean
  address?: string | null
  addressShort?: string
  balanceXlm?: string | null
  isWrongNetwork?: boolean
  connecting?: boolean
  compact?: boolean
  onConnect: () => void
  onDisconnect?: () => void
}

export default function WalletConnectButton({
  connected,
  address,
  addressShort,
  balanceXlm,
  isWrongNetwork = false,
  connecting = false,
  compact = false,
  onConnect,
  onDisconnect,
}: WalletConnectButtonProps) {
  const [copied, setCopied] = useState(false)

  const displayShort = addressShort || shortenStellarKey(address)

  const handleCopy = () => {
    const raw = address || addressShort
    if (!raw || raw === 'Not Bound') return
    navigator.clipboard?.writeText(raw)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  if (connected && displayShort && displayShort !== 'Not Bound') {
    const formattedBalance =
      balanceXlm !== null && balanceXlm !== undefined
        ? `${Number(balanceXlm).toLocaleString('en-US', {
            maximumFractionDigits: 2,
          })} XLM`
        : null

    return (
      <div
        className={`inline-flex items-center gap-2 border ${
          isWrongNetwork ? 'border-amber-600/80' : 'border-[#222222]'
        } bg-[#080808] ${
          compact ? 'px-3 py-1.5 text-[10px]' : 'px-3.5 py-2 text-[11px]'
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            isWrongNetwork ? 'bg-amber-400' : 'bg-emerald-400'
          }`}
          title={isWrongNetwork ? 'Wrong Stellar network (switch to Testnet)' : 'Testnet Connected'}
        />
        {!compact && (
          <Wallet className="w-3.5 h-3.5 text-[#CCCCCC] shrink-0 stroke-[1.5]" />
        )}
        <span className="font-mono text-white">{displayShort}</span>

        {formattedBalance && !isWrongNetwork && (
          <span className="hidden lg:inline border-l border-[#222222] pl-2 font-mono text-[#A3A3A3]">
            {formattedBalance}
          </span>
        )}

        {isWrongNetwork && (
          <span className="border-l border-[#222222] pl-2 text-[9px] uppercase tracking-wider text-amber-300">
            Switch Testnet
          </span>
        )}

        {address && (
          <button
            type="button"
            onClick={handleCopy}
            className="text-[#737373] hover:text-white transition-colors cursor-pointer"
            title="Copy Stellar address"
            aria-label="Copy Stellar address"
          >
            {copied ? (
              <Check className="w-3 h-3 text-emerald-400" />
            ) : (
              <Copy className="w-3 h-3" />
            )}
          </button>
        )}

        {onDisconnect && (
          <button
            type="button"
            onClick={onDisconnect}
            className="ml-0.5 pl-2 border-l border-[#222222] text-[10px] uppercase tracking-wider text-[#737373] hover:text-white transition-colors cursor-pointer"
          >
            Disconnect
          </button>
        )}
      </div>
    )
  }

  return (
    <button
      type="button"
      disabled={connecting}
      onClick={onConnect}
      className={`inline-flex items-center gap-2 bg-white text-black font-medium tracking-wide hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-60 ${
        compact
          ? 'px-3 py-1.5 text-[10px] uppercase tracking-[0.14em]'
          : 'px-4 py-2 text-[11px]'
      }`}
    >
      <Wallet className="w-3.5 h-3.5 stroke-[1.75]" />
      <span>
        {connecting
          ? 'Connecting...'
          : compact
            ? 'Connect Wallet'
            : 'Connect Stellar Wallet (Freighter)'}
      </span>
    </button>
  )
}
