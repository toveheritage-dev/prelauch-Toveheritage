import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import {
  Award,
  Download,
  ExternalLink,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import {
  buildStellarExpertAssetUrl,
  buildStellarExpertTxUrl,
} from '../features/wallet/stellarConfig'
import type { ApiDigitalCertificate } from '../types/api'
import {
  formatShortDate,
  resolveMediaUrl,
  shortenStellarKey,
} from '../utils/media'
import { FAST_MUSEUM_TRANSITION, MUSEUM_EASE } from '../utils/motion'

interface CertificateModalProps {
  isOpen: boolean
  onClose: () => void
  artworkTitle: string
  artworkId?: string
  artistName: string
  currentOwnerLabel?: string
  imageUrl: string
  certificate: ApiDigitalCertificate | null | undefined
}

async function generateCertificatePngDataUrl(params: {
  artworkTitle: string
  artworkId: string
  artistName: string
  currentOwner: string
  previousOwner: string
  transactionId: string
  ownershipTransferDate: string
  certificateId: string
  tokenStandard: string
  network: string
  blockchainTxHash: string
  status: string
  imageUrl: string
}): Promise<string> {
  const width = 1400
  const height = 980
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Unable to initialize canvas rendering context')
  }

  // Deep obsidian editorial background
  ctx.fillStyle = '#050505'
  ctx.fillRect(0, 0, width, height)

  // Hairline outer museum border
  ctx.strokeStyle = '#2A2A2A'
  ctx.lineWidth = 2
  ctx.strokeRect(36, 36, width - 72, height - 72)
  ctx.strokeStyle = '#181818'
  ctx.lineWidth = 1
  ctx.strokeRect(52, 52, width - 104, height - 104)

  // Header
  ctx.fillStyle = '#737373'
  ctx.font = '500 16px "Inter", "Segoe UI", sans-serif'
  ctx.fillText('TOVE HERITAGE  ·  DIGITAL CERTIFICATE OF AUTHENTICITY', 88, 110)

  ctx.fillStyle = '#FFFFFF'
  ctx.font = '300 42px "Georgia", serif'
  ctx.fillText(params.artworkTitle.toUpperCase(), 88, 170)

  ctx.fillStyle = '#A3A3A3'
  ctx.font = '300 20px "Inter", "Segoe UI", sans-serif'
  ctx.fillText(`${params.artistName}  ·  ${params.tokenStandard} · ${params.network}`, 88, 208)

  // Verification status pill
  const statusText = `STATUS: ${params.status}`
  ctx.strokeStyle = params.status === 'VERIFIED' || params.status === 'ISSUED' ? '#10B981' : '#555555'
  ctx.lineWidth = 1.5
  ctx.strokeRect(width - 330, 82, 240, 42)
  ctx.fillStyle = params.status === 'VERIFIED' || params.status === 'ISSUED' ? '#6EE7B7' : '#D4D4D4'
  ctx.font = '600 14px monospace'
  ctx.fillText(statusText, width - 306, 108)

  // White framed artwork preview box on left
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(88, 260, 460, 520)

  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('Image load error'))
      img.src = resolveMediaUrl(params.imageUrl)
    })
    const pad = 26
    const maxW = 460 - pad * 2
    const maxH = 520 - pad * 2
    const ratio = Math.min(maxW / img.width, maxH / img.height)
    const drawW = img.width * ratio
    const drawH = img.height * ratio
    const offsetX = 88 + (460 - drawW) / 2
    const offsetY = 260 + (520 - drawH) / 2
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH)
  } catch {
    ctx.fillStyle = '#111111'
    ctx.fillRect(114, 286, 408, 468)
    ctx.fillStyle = '#737373'
    ctx.font = '500 16px monospace'
    ctx.fillText('ARCHIVAL WORK PREVIEW', 210, 520)
  }

  // Provenance & Cryptographic Fields on right column
  const rows: Array<[string, string]> = [
    ['CERTIFICATE ID', params.certificateId],
    ['ARTWORK ID', params.artworkId],
    ['ARTWORK TITLE', params.artworkTitle],
    ['ORIGINAL ARTIST', params.artistName],
    ['CURRENT OWNER', params.currentOwner],
    ['PREVIOUS OWNER', params.previousOwner],
    ['TRANSACTION ID', params.transactionId],
    ['OWNERSHIP TRANSFER', params.ownershipTransferDate],
    ['TOKEN STANDARD', `${params.tokenStandard} (${params.network})`],
    ['STELLAR TX HASH', params.blockchainTxHash],
  ]

  let y = 278
  rows.forEach(([label, val]) => {
    ctx.fillStyle = '#737373'
    ctx.font = '500 13px monospace'
    ctx.fillText(label, 600, y)

    ctx.fillStyle = '#FFFFFF'
    ctx.font = '400 18px "Inter", "Segoe UI", sans-serif'
    const truncated = val.length > 46 ? `${val.slice(0, 24)}...${val.slice(-14)}` : val
    ctx.fillText(truncated, 600, y + 24)

    ctx.strokeStyle = '#1B1B1B'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(600, y + 36)
    ctx.lineTo(width - 88, y + 36)
    ctx.stroke()

    y += 58
  })

  // Footer
  ctx.fillStyle = '#555555'
  ctx.font = '400 13px monospace'
  ctx.fillText(
    'Issued by Tove Heritage Curatorial & Provenance Ledger · Verifiable on Stellar Horizon Testnet',
    88,
    height - 76
  )

  return canvas.toDataURL('image/png')
}

export default function CertificateModal({
  isOpen,
  onClose,
  artworkTitle,
  artworkId,
  artistName,
  currentOwnerLabel,
  imageUrl,
  certificate,
}: CertificateModalProps) {
  const { stellarConfig } = useStellarWallet()
  const [downloading, setDownloading] = useState(false)

  useBodyScrollLock(isOpen)

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  if (!certificate) return null

  const txExplorerUrl = buildStellarExpertTxUrl(
    certificate.mintTxHash,
    stellarConfig.explorerTxBaseUrl
  )
  const assetExplorerUrl = buildStellarExpertAssetUrl(
    certificate.tokenId,
    certificate.contractAddress,
    stellarConfig.explorerAssetBaseUrl
  )

  const displayCurrentOwner =
    certificate.currentOwnerNameSnapshot || currentOwnerLabel || artistName
  const displayPreviousOwner =
    certificate.previousOwnerNameSnapshot || artistName
  const displayTxId = certificate.transactionId || 'Pending First Settlement'
  const displayTransferDate = formatShortDate(
    certificate.ownershipTransferDate || certificate.issueDate
  )
  const resolvedArtworkId = artworkId || certificate.artworkId

  const handleDownloadPng = async () => {
    setDownloading(true)
    try {
      const dataUrl = await generateCertificatePngDataUrl({
        artworkTitle: certificate.artworkTitleSnapshot || artworkTitle,
        artworkId: resolvedArtworkId,
        artistName: certificate.artistNameSnapshot || artistName,
        currentOwner: displayCurrentOwner,
        previousOwner: displayPreviousOwner,
        transactionId: displayTxId,
        ownershipTransferDate: displayTransferDate,
        certificateId: certificate.certificateId,
        tokenStandard: certificate.tokenStandard,
        network: certificate.network,
        blockchainTxHash: certificate.mintTxHash || 'Pending On-Chain Issuance',
        status: certificate.status,
        imageUrl,
      })

      const link = document.createElement('a')
      link.href = dataUrl
      link.download = `TOVE-HERITAGE-${certificate.certificateId.replace(/[^A-Za-z0-9-]/g, '')}.png`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } finally {
      setDownloading(false)
    }
  }

  const modalTree = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: MUSEUM_EASE }}
          className="th-modal-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/85 backdrop-blur-sm p-3 sm:p-6 overflow-hidden overscroll-none"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.985 }}
            transition={FAST_MUSEUM_TRANSITION}
            className="relative flex flex-col w-full max-w-2xl max-h-[90dvh] bg-[#121212] border border-[#242424] rounded-2xl overflow-hidden text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between flex-wrap gap-3 px-6 sm:px-9 pt-6 sm:pt-8 pb-4 border-b border-[#242424]">
              <div className="flex items-center gap-3 min-w-0">
                <Award className="w-5 h-5 text-white stroke-[1.5] shrink-0" />
                <p className="text-[10px] uppercase tracking-[0.22em] text-[#888888] truncate">
                  DIGITAL CERTIFICATE · {certificate.tokenStandard} · {certificate.network}
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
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
                <button
                  type="button"
                  onClick={onClose}
                  className="text-[#737373] hover:text-white transition-colors cursor-pointer p-1"
                  aria-label="Close certificate"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div
              data-lenis-prevent
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 sm:px-9 py-6"
            >
              <div className="border border-[#242424] bg-[#0B0B0B] p-5 sm:p-6 flex flex-col sm:flex-row items-center gap-6">
                <div className="th-art-mat bg-white p-2.5 w-32 h-32 shrink-0 flex items-center justify-center">
                  <img
                    src={resolveMediaUrl(imageUrl)}
                    alt={artworkTitle}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <div className="text-center sm:text-left">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    CERTIFIED ARTWORK ARCHIVE
                  </p>
                  <h3 className="font-serif text-xl sm:text-2xl text-white mt-1">
                    {certificate.artworkTitleSnapshot || artworkTitle}
                  </h3>
                  <p className="text-xs text-[#A3A3A3] mt-1">
                    {certificate.artistNameSnapshot || artistName}
                  </p>
                  <p className="text-[11px] font-mono text-[#737373] mt-2">
                    Issuer: {certificate.issuer} · Asset Code: {certificate.tokenId}
                  </p>
                </div>
              </div>

              <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 border-t border-[#222222] pt-5 text-xs">
                {[
                  ['Certificate ID', certificate.certificateId],
                  ['Artwork ID', resolvedArtworkId.slice(0, 14) + '...'],
                  ['Current Owner', displayCurrentOwner],
                  ['Previous Owner', displayPreviousOwner],
                  ['Transaction ID', displayTxId],
                  ['Ownership Transfer', displayTransferDate],
                  ['Token Standard', `${certificate.tokenStandard} (${certificate.network})`],
                  ['Issuer Contract', shortenStellarKey(certificate.contractAddress)],
                  ['Verification Status', certificate.status],
                  [
                    'Blockchain Tx Hash',
                    certificate.mintTxHash
                      ? `${certificate.mintTxHash.slice(0, 12)}...${certificate.mintTxHash.slice(-8)}`
                      : 'Pending Issuance',
                  ],
                ].map(([label, val]) => (
                  <div
                    key={label}
                    className="flex items-baseline justify-between gap-3 border-b border-[#141414] pb-2.5"
                  >
                    <dt className="text-[#737373] text-[10px] uppercase tracking-[0.1em]">
                      {label}
                    </dt>
                    <dd className="text-white font-mono text-[11px] text-right truncate max-w-[190px]">
                      {val}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-6 sm:px-9 py-4 border-t border-[#242424] bg-[#121212]">
              <div className="flex flex-wrap items-center gap-2.5">
                {txExplorerUrl ? (
                  <a
                    href={txExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 border border-[#333333] px-3.5 py-2 text-[11px] uppercase tracking-[0.1em] text-[#CCCCCC] hover:text-white hover:border-white transition-colors"
                  >
                    <span>Verify on Stellar Explorer</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : assetExplorerUrl ? (
                  <a
                    href={assetExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 border border-[#333333] px-3.5 py-2 text-[11px] uppercase tracking-[0.1em] text-[#CCCCCC] hover:text-white hover:border-white transition-colors"
                  >
                    <span>Inspect Asset on Stellar</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : null}

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 border border-[#222222] px-3.5 py-2 text-[11px] uppercase tracking-[0.1em] text-[#A3A3A3] hover:text-white hover:border-[#555555] transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print / PDF</span>
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownloadPng()}
                  className="inline-flex items-center gap-1.5 bg-white text-black px-5 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloading ? 'Rendering...' : 'Download Certificate'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="border border-[#333333] px-4 py-2.5 text-xs text-white hover:border-white transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )

  return typeof document !== 'undefined' ? createPortal(modalTree, document.body) : modalTree
}
