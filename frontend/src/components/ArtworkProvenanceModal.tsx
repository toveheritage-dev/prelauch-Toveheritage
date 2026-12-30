import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Award, ExternalLink, ShieldCheck, X } from 'lucide-react'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import {
  buildStellarExpertAssetUrl,
  buildStellarExpertTxUrl,
} from '../features/wallet/stellarConfig'
import type { ApiArtwork } from '../types/api'
import {
  formatShortDate,
  resolveMediaUrl,
  shortenStellarKey,
} from '../utils/media'
import { FAST_MUSEUM_TRANSITION, MUSEUM_EASE } from '../utils/motion'

interface ArtworkProvenanceModalProps {
  isOpen: boolean
  onClose: () => void
  artwork: ApiArtwork | null | undefined
  currentOwnerDisplay: string
  previousOwnerDisplay: string
}

export default function ArtworkProvenanceModal({
  isOpen,
  onClose,
  artwork,
  currentOwnerDisplay,
  previousOwnerDisplay,
}: ArtworkProvenanceModalProps) {
  const { stellarConfig } = useStellarWallet()

  useBodyScrollLock(isOpen)

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  if (!artwork) return null

  const certificate = artwork.certificate
  const artistName = artwork.artist?.name || 'Tove Heritage Artist'
  const provenanceNodes = artwork.maskedProvenance || []

  const txExplorerUrl = buildStellarExpertTxUrl(
    certificate?.mintTxHash,
    stellarConfig.explorerTxBaseUrl
  )
  const assetExplorerUrl =
    certificate &&
    buildStellarExpertAssetUrl(
      certificate.tokenId,
      certificate.contractAddress,
      stellarConfig.explorerAssetBaseUrl
    )

  const modalTree = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: MUSEUM_EASE }}
          className="th-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-6 overflow-hidden overscroll-none"
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Provenance record for ${artwork.title}`}
            initial={{ opacity: 0, y: 16, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.985 }}
            transition={FAST_MUSEUM_TRANSITION}
            className="relative flex flex-col w-full max-w-2xl max-h-[90dvh] bg-[#121212] border border-[#242424] rounded-2xl overflow-hidden text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Sticky Header */}
            <div className="shrink-0 flex items-center justify-between flex-wrap gap-3 px-6 sm:px-8 pt-6 pb-4 border-b border-[#242424]">
              <div className="flex items-center gap-3 min-w-0">
                <Award className="w-5 h-5 text-white stroke-[1.5] shrink-0" />
                <p className="text-[10px] uppercase tracking-[0.22em] text-[#888888] truncate">
                  ARTWORK PROVENANCE · {certificate?.tokenStandard || 'SEP-41'} REGISTRY
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {certificate && (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 border text-[10px] uppercase tracking-[0.14em] ${
                      certificate.status === 'VERIFIED' || certificate.status === 'ISSUED'
                        ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300'
                        : 'border-amber-700/60 bg-amber-950/50 text-amber-300'
                    }`}
                  >
                    <ShieldCheck className="w-3 h-3" />
                    {certificate.status}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="text-[#737373] hover:text-white transition-colors cursor-pointer p-1"
                  aria-label="Close provenance view"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div
              data-lenis-prevent
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 sm:px-8 py-6 space-y-6 th-subtle-scrollbar"
            >
              {/* Artwork Identity Header Card */}
              <div className="border border-[#242424] bg-[#0B0B0B] p-5 flex flex-col sm:flex-row items-center gap-5">
                <div className="th-art-mat bg-white p-2.5 w-28 h-24 sm:w-32 sm:h-28 shrink-0 flex items-center justify-center">
                  <img
                    src={resolveMediaUrl(artwork.imageUrl)}
                    alt={artwork.title}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <div className="min-w-0 text-center sm:text-left">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    {certificate?.certificateId || 'DIGITAL PROVENANCE RECORD'}
                  </p>
                  <h3 className="text-lg sm:text-xl font-light tracking-wide text-white mt-1">
                    {artwork.title}
                  </h3>
                  <p className="text-xs text-[#A3A3A3] mt-0.5">
                    {artistName} · {artwork.year}
                  </p>
                  <p className="text-[11px] font-mono text-[#737373] mt-2">
                    {artwork.medium} · {artwork.dimension}
                  </p>
                </div>
              </div>

              {/* Owner & Certificate Summary */}
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 border-t border-[#1C1C1C] pt-4 text-xs">
                <div className="flex flex-col gap-0.5 border-b border-[#141414] pb-2.5">
                  <dt className="text-[#737373] text-[10px] uppercase tracking-[0.1em]">
                    Current Owner
                  </dt>
                  <dd className="text-white font-mono text-[11px] break-all">
                    {currentOwnerDisplay}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5 border-b border-[#141414] pb-2.5">
                  <dt className="text-[#737373] text-[10px] uppercase tracking-[0.1em]">
                    Previous Owner
                  </dt>
                  <dd className="text-white font-mono text-[11px] break-all">
                    {previousOwnerDisplay}
                  </dd>
                </div>
                {certificate && (
                  <>
                    <div className="flex flex-col gap-0.5 border-b border-[#141414] pb-2.5">
                      <dt className="text-[#737373] text-[10px] uppercase tracking-[0.1em]">
                        Issuer Contract
                      </dt>
                      <dd className="text-[#D4D4D4] font-mono text-[11px]">
                        {shortenStellarKey(certificate.contractAddress)} · {certificate.tokenId}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5 border-b border-[#141414] pb-2.5">
                      <dt className="text-[#737373] text-[10px] uppercase tracking-[0.1em]">
                        Ownership Transfer Date
                      </dt>
                      <dd className="text-[#D4D4D4] font-mono text-[11px]">
                        {formatShortDate(
                          certificate.ownershipTransferDate || certificate.issueDate
                        )}
                      </dd>
                    </div>
                  </>
                )}
              </dl>

              {/* Chronological Ownership History Timeline */}
              <div className="border border-[#242424] bg-[#0B0B0B] p-4 sm:p-5 space-y-3">
                <p className="text-[10px] uppercase tracking-[0.18em] text-white">
                  OWNERSHIP HISTORY TIMELINE
                </p>

                {provenanceNodes.length === 0 ? (
                  <p className="text-xs text-[#737373]">
                    Primary studio creation record initialized for archival release.
                  </p>
                ) : (
                  <div className="divide-y divide-[#161616] text-xs">
                    {provenanceNodes.map((node, i) => {
                      const shortWallet =
                        node.maskedWallet ||
                        (node.walletAddress
                          ? shortenStellarKey(node.walletAddress)
                          : null)
                      const nodeUsername = node.username ? `@${node.username}` : null
                      return (
                        <div
                          key={`${node.stage}-${i}`}
                          className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span className="text-[9px] font-mono uppercase tracking-[0.14em] text-[#737373] block">
                              {node.stage.replace(/_/g, ' ')}
                            </span>
                            <p className="text-white font-light mt-0.5">
                              {node.label}
                              {nodeUsername && (
                                <span className="ml-2 font-mono text-[11px] text-[#A3A3A3]">
                                  {nodeUsername}
                                </span>
                              )}
                            </p>
                            <p className="text-[10px] text-[#737373] mt-0.5 font-mono">
                              {formatShortDate(node.timestamp)}
                              {shortWallet ? ` · ${shortWallet}` : ''}
                            </p>
                          </div>

                          <div className="text-left sm:text-right font-mono text-[11px] text-[#E5E5E5] shrink-0">
                            {typeof node.royaltyPercent === 'number'
                              ? `${node.royaltyPercent.toFixed(2)}% Royalty`
                              : node.stage === 'ORIGINAL_ARTIST'
                                ? 'ORIGIN'
                                : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Sticky Footer */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-6 sm:px-8 py-4 border-t border-[#242424] bg-[#121212]">
              <div className="flex flex-wrap items-center gap-2.5">
                {txExplorerUrl && (
                  <a
                    href={txExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 border border-[#333333] px-3.5 py-2 text-[11px] uppercase tracking-[0.1em] text-[#CCCCCC] hover:text-white hover:border-white transition-colors"
                  >
                    <span>Verify on Stellar Explorer</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
                {assetExplorerUrl && (
                  <a
                    href={assetExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 border border-[#222222] px-3.5 py-2 text-[11px] uppercase tracking-[0.1em] text-[#A3A3A3] hover:text-white hover:border-[#555555] transition-colors"
                  >
                    <span>Inspect Asset</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              <button
                type="button"
                onClick={onClose}
                className="bg-white text-black px-5 py-2 text-xs font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  return typeof document !== 'undefined' ? createPortal(modalTree, document.body) : modalTree
}
