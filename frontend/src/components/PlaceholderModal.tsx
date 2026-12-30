import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { X, CheckCircle2, Wallet } from 'lucide-react'
import { resolveMediaUrl, shortenStellarKey } from '../utils/media'
import { FAST_MUSEUM_TRANSITION, MUSEUM_EASE } from '../utils/motion'

export type ModalMode =
  | 'connect-wallet'
  | 'ask-to-buy'
  | 'quotation'
  | 'pay-with-stellar'

export interface ModalArtworkPreview {
  title: string
  artistName?: string
  imageUrl: string
  priceUsdc?: string | number
}

export interface ModalConfirmPayload {
  mode: ModalMode
  amount: string
  note: string
}

interface PlaceholderModalProps {
  isOpen: boolean
  onClose: () => void
  mode: ModalMode
  title: string
  subtitle?: string
  artwork?: ModalArtworkPreview | null
  defaultAmount?: string
  walletConnected: boolean
  walletAddress?: string | null
  onConnectWallet?: () => Promise<void> | void
  onConfirmAction?: (payload: ModalConfirmPayload) => Promise<void> | void
}

function ModalBody({
  onClose,
  mode,
  title,
  subtitle,
  artwork,
  defaultAmount = '',
  walletConnected,
  walletAddress,
  onConnectWallet,
  onConfirmAction,
}: Omit<PlaceholderModalProps, 'isOpen'>) {
  const [amount, setAmount] = useState(defaultAmount)
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorMsg(null)

    try {
      if (mode === 'connect-wallet') {
        await onConnectWallet?.()
      } else {
        await onConfirmAction?.({
          mode,
          amount: amount || defaultAmount,
          note,
        })
      }
      setSubmitted(true)
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to process request'
      )
    } finally {
      setSubmitting(false)
    }
  }

  useBodyScrollLock(true)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4, ease: MUSEUM_EASE }}
      className="th-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6 overflow-hidden overscroll-none"
      onClick={onClose}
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
          onClick={onClose}
          className="absolute top-5 right-5 z-10 text-[#737373] hover:text-white transition-colors cursor-pointer"
          aria-label="Close modal"
        >
          <X className="w-5 h-5" />
        </button>

        <div
          data-lenis-prevent
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 sm:p-8"
        >

        {!submitted ? (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
                TOVE HERITAGE · LIVE BACKEND ACTION
              </p>
              <h3 className="text-xl font-light tracking-wide text-white mt-2">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-[#9A9A9A] mt-1.5 leading-relaxed">
                  {subtitle}
                </p>
              )}
            </div>

            {errorMsg && (
              <div className="border border-red-800/70 bg-red-950/40 p-3 text-xs text-red-300">
                {errorMsg}
              </div>
            )}

            {artwork && (
              <div className="flex items-center gap-4 border border-[#242424] rounded-xl p-3 bg-[#0B0B0B]">
                <div className="th-art-mat bg-white p-1 w-14 h-12 shrink-0 flex items-center justify-center">
                  <img
                    src={resolveMediaUrl(artwork.imageUrl)}
                    alt={artwork.title}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-white truncate">
                    {artwork.title}
                  </p>
                  {artwork.artistName && (
                    <p className="text-[11px] text-[#888888] truncate">
                      {artwork.artistName}
                    </p>
                  )}
                </div>
              </div>
            )}

            {(mode === 'connect-wallet' || mode === 'pay-with-stellar') && (
              <div className="space-y-3">
                <div className="border border-[#242424] rounded-xl p-4 bg-[#0B0B0B] flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Wallet className="w-5 h-5 text-white stroke-[1.5]" />
                    <div>
                      <p className="text-xs font-medium text-white">
                        Freighter · Stellar Wallet
                      </p>
                      <p className="text-[11px] text-[#737373]">
                        {mode === 'pay-with-stellar'
                          ? 'Initiates transaction & escrow confirmation on backend'
                          : 'Binds Stellar public key to your profile'}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 border border-[#222222] text-[#A3A3A3]">
                    Testnet
                  </span>
                </div>
                {mode === 'pay-with-stellar' && (
                  <div className="border border-[#242424] rounded-xl p-3.5 bg-[#0B0B0B] space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#737373]">Escrow Status Flow</span>
                      <span className="font-mono text-[#CCCCCC]">
                        PENDING_PAYMENT → PAYMENT_VERIFIED
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#737373]">Asset</span>
                      <span className="text-white">XLM / USDC (Stellar SEP-41)</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {mode === 'ask-to-buy' && (
              <>
                <div className="flex items-center justify-between border border-[#242424] rounded-lg px-3.5 py-2.5 bg-[#0B0B0B]">
                  <span className="text-xs text-[#888888]">Stellar Wallet Status</span>
                  {walletConnected && walletAddress ? (
                    <span className="text-xs font-mono text-emerald-400">
                      {shortenStellarKey(walletAddress)}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onConnectWallet?.()}
                      className="text-[11px] uppercase tracking-wider text-white underline underline-offset-4 hover:opacity-75 cursor-pointer"
                    >
                      Bind Stellar Wallet
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    Proposed Offer Note (XLM / USDC)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    placeholder="Enter private offer..."
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full bg-[#141414] border border-[#222222] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    Owner Contact / Negotiation Note
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Send offer & custody inquiry to the artwork owner..."
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="w-full bg-[#141414] border border-[#222222] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white resize-none"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-white text-black rounded-full py-3 text-xs sm:text-sm font-medium tracking-wide hover:bg-[#E2E2E2] active:scale-[0.99] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer disabled:opacity-50"
            >
              {submitting
                ? 'Processing...'
                : mode === 'connect-wallet'
                  ? 'Connect Stellar Wallet (Freighter)'
                  : mode === 'pay-with-stellar'
                    ? 'Confirm Stellar Escrow Payment'
                    : 'Submit Inquiry to Owner'}
            </button>
          </form>
        ) : (
          <div className="py-6 text-center space-y-4">
            <CheckCircle2 className="w-10 h-10 text-white mx-auto stroke-[1.5]" />
            <h4 className="text-lg font-light text-white">
              {mode === 'connect-wallet'
                ? 'Stellar Wallet Connected'
                : mode === 'pay-with-stellar'
                  ? 'Escrow Payment Confirmed'
                  : 'Inquiry Sent to Owner'}
            </h4>
            <p className="text-xs text-[#9A9A9A] leading-relaxed max-w-xs mx-auto">
              {mode === 'pay-with-stellar'
                ? 'Funds are verified in Tove Heritage Wallet (PAYMENT_VERIFIED). Backoffice will distribute funds and issue your SEP-41 certificate.'
                : 'Your action has been saved directly to the Tove Heritage backend database.'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 px-8 py-2.5 rounded-full border border-[#333333] text-xs uppercase tracking-widest text-white hover:bg-[#141414] transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        )}
        </div>
      </motion.div>
    </motion.div>
  )
}

export default function PlaceholderModal(props: PlaceholderModalProps) {
  const modalTree = (
    <AnimatePresence>
      {props.isOpen && (
        <ModalBody key={`${props.mode}-${props.defaultAmount || ''}`} {...props} />
      )}
    </AnimatePresence>
  )

  return typeof document !== 'undefined' ? createPortal(modalTree, document.body) : modalTree
}
