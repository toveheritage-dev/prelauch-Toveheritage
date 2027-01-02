import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, ShieldCheck, X } from 'lucide-react'
import { useTheme } from '../context/useTheme'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'

interface ConfirmPermanentBindModalProps {
  isOpen: boolean
  pendingAddress: string | null
  busy: boolean
  error: string | null
  onCancel: () => void
  onConfirm: () => Promise<void> | void
}

function formatMiddleKey(address: string, head = 6, tail = 4): string {
  if (address.length <= head + tail + 3) return address
  return `${address.slice(0, head)}...${address.slice(-tail)}`
}

export default function ConfirmPermanentBindModal({
  isOpen,
  pendingAddress,
  busy,
  error,
  onCancel,
  onConfirm,
}: ConfirmPermanentBindModalProps) {
  const { theme } = useTheme()
  const isLight = theme === 'light'

  useBodyScrollLock(isOpen)

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onCancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, busy, onCancel])

  if (!isOpen || !pendingAddress || typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-permanent-bind-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel()
        }
      }}
      className="th-modal-backdrop fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        data-lenis-prevent
        className={`rounded-[16px] border p-6 w-full max-w-[440px] shadow-2xl space-y-5 max-h-[90dvh] overflow-y-auto overscroll-contain ${
          isLight
            ? 'bg-[#F8F8F6] border-[#0B0B0B]/15 text-[#0B0B0B]'
            : 'bg-[#0B0B0B] border-white/[0.12] text-white'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p
              className={`text-[10px] font-mono uppercase tracking-[0.18em] ${
                isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
              }`}
            >
              PERMANENT WALLET BINDING
            </p>
            <h3
              id="confirm-permanent-bind-title"
              className="text-lg font-light mt-1 tracking-wide"
            >
              Bind this Stellar wallet permanently?
            </h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close wallet confirmation modal"
            className={`rounded-lg p-1.5 transition-colors cursor-pointer disabled:opacity-40 ${
              isLight
                ? 'text-[#0B0B0B]/55 hover:text-[#0B0B0B]'
                : 'text-white/55 hover:text-white'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className={`rounded-[10px] border px-4 py-3 space-y-1.5 ${
            isLight
              ? 'border-[#0B0B0B]/12 bg-[#FFFFFF]'
              : 'border-white/[0.10] bg-[#111111]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[10px] font-mono uppercase tracking-[0.16em] ${
                isLight ? 'text-[#0B0B0B]/50' : 'text-white/45'
              }`}
            >
              DETECTED FREIGHTER ADDRESS
            </span>
            <span
              className={`font-mono text-[10.5px] ${
                isLight ? 'text-emerald-700' : 'text-emerald-400'
              }`}
            >
              {formatMiddleKey(pendingAddress)}
            </span>
          </div>
          <p className="font-mono text-[12px] break-all leading-relaxed select-all">
            {pendingAddress}
          </p>
        </div>

        <div className="flex items-start gap-2.5 text-xs leading-relaxed">
          <ShieldCheck
            strokeWidth={1.6}
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              isLight ? 'text-[#0B0B0B]/70' : 'text-white/70'
            }`}
          />
          <p className={isLight ? 'text-[#0B0B0B]/75' : 'text-white/75'}>
            Each Tove Heritage account can only be bound to one Stellar wallet. Once
            bound, it cannot be disconnected or changed.
          </p>
        </div>

        {error && (
          <p
            role="alert"
            className={`inline-flex items-start gap-1.5 text-[11.5px] leading-relaxed ${
              isLight ? 'text-red-600' : 'text-red-400/90'
            }`}
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className={`rounded-full bg-transparent border px-5 py-2 text-[12.5px] font-normal transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap ${
              isLight
                ? 'border-[#0B0B0B]/20 text-[#0B0B0B]/80 hover:border-[#0B0B0B]/50 hover:text-[#0B0B0B]'
                : 'border-white/[0.16] text-white/80 hover:border-white/40 hover:text-white'
            }`}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className="th-mv-btn-solid rounded-full px-5 py-2 text-[12.5px] font-medium hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-45 whitespace-nowrap"
          >
            {busy ? 'Binding Wallet...' : 'Confirm & Bind Wallet'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
