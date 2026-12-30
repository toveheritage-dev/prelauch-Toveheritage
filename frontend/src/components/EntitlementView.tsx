import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { Link } from 'react-router-dom'
import { collectorApi } from '../services/heritageApi'
import { prefetchArtwork } from '../services/galleryCache'
import type { ApiPortfolioResponse } from '../types/api'
import { resolveMediaUrl } from '../utils/media'

type EntitlementPayload = Pick<
  ApiPortfolioResponse,
  'entitlementSummary' | 'royaltyRecords' | 'royaltyReceipts'
>

interface NormalizedPosition {
  id: string
  artworkId: string
  artworkCode: string
  artworkTitle: string
  artworkImageUrl: string | null
  artistName: string | null
  collectorPosition: number
  tierShortLabel: string
  tierUpperLabel: string
  sharePercentText: string
  royaltyModel: 'FIXED_RATE' | 'DECAYING_SHARE'
  acquiredText: string
  settledDecimal: string
  pendingDecimal: string
  currency: string
}

interface EntitlementViewProps {
  /** Increment to force a live re-fetch from the API. */
  refreshNonce?: number
  /** Callback triggered when user clicks "View transactions in Wallet ->". */
  onViewWalletRoyalties: () => void
  /** Optional unit fallback when payload omits currency (defaults to USDC per spec). */
  fallbackCurrency?: string
}

const SANS_FONT =
  '-apple-system, BlinkMacSystemFont, "Inter", "Helvetica Neue", Arial, sans-serif'
const MONO_FONT =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace'

const ENTITLEMENT_TOKEN_VARS = {
  '--bg': 'var(--bg-primary, #0b0b0b)',
  '--panel': 'var(--bg-surface, #121212)',
  '--line': 'var(--border-subtle, #242424)',
  '--line2': 'var(--border-strong, #323232)',
  '--fg': 'var(--text-primary, #f2f2f2)',
  '--mid': 'var(--text-secondary, #a0a0a0)',
  '--dim': 'var(--text-dim, #737373)',
  '--mint': 'var(--text-pure, #ffffff)',
  '--amber': 'var(--text-pure, #ffffff)',
  '--glow': 'rgba(255, 255, 255, 0.22)',
} as CSSProperties

/**
 * Parses and formats a decimal string cleanly to 2 decimals with thousands separators
 * using pure string arithmetic (no JS float conversion or rounding drift).
 */
function formatDecimalString(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '0.00'
  const str = typeof raw === 'number' ? raw.toFixed(2) : String(raw).trim()
  if (!str) return '0.00'

  const negative = str.startsWith('-')
  const unsigned = negative ? str.slice(1) : str.startsWith('+') ? str.slice(1) : str
  if (!/^\d+(\.\d+)?$/.test(unsigned)) return '0.00'

  const [wholePartRaw, fracPartRaw = ''] = unsigned.split('.')
  let wholeDigits = (wholePartRaw || '0').replace(/^0+(?=\d)/, '')
  const fracPadded = `${fracPartRaw}000`
  let centsTwo = fracPadded.slice(0, 2)

  // String-only round half-up on 3rd decimal digit
  if (fracPadded[2] >= '5') {
    const incremented = Number(centsTwo) + 1
    if (incremented === 100) {
      centsTwo = '00'
      // Propagate carry over arbitrary-length integer string
      const chars = wholeDigits.split('')
      let carry = 1
      for (let i = chars.length - 1; i >= 0 && carry > 0; i--) {
        const sum = Number(chars[i]) + carry
        chars[i] = String(sum % 10)
        carry = Math.floor(sum / 10)
      }
      if (carry > 0) chars.unshift('1')
      wholeDigits = chars.join('')
    } else {
      centsTwo = String(incremented).padStart(2, '0')
    }
  }

  const withCommas = wholeDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative && (wholeDigits !== '0' || centsTwo !== '00') ? '-' : ''}${withCommas}.${centsTwo}`
}

function addDecimalStrings(values: Array<string | number | undefined>): string {
  let totalCents = 0n
  for (const val of values) {
    if (val === undefined) continue
    const raw = typeof val === 'number' ? val.toFixed(2) : String(val).trim()
    if (!/^-?\d+(\.\d+)?$/.test(raw)) continue
    const neg = raw.startsWith('-')
    const unsigned = neg ? raw.slice(1) : raw
    const [w = '0', f = ''] = unsigned.split('.')
    const cents = BigInt(w) * 100n + BigInt(`${f}00`.slice(0, 2))
    totalCents += neg ? -cents : cents
  }
  const neg = totalCents < 0n
  const abs = neg ? -totalCents : totalCents
  const whole = abs / 100n
  const frac = String(abs % 100n).padStart(2, '0')
  return `${neg ? '-' : ''}${whole.toString()}.${frac}`
}

function formatAcquiredDate(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return '—'
  const day = String(date.getDate()).padStart(2, '0')
  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ]
  const month = monthNames[date.getMonth()] || 'Jan'
  const year = date.getFullYear()
  return `${day} ${month} ${year}`
}

function formatCollectorTier(position: number, fallbackLabel?: string): {
  short: string
  upper: string
} {
  if (position === 1) {
    return { short: 'First Collector', upper: 'FIRST COLLECTOR' }
  }
  if (position === 2) {
    return { short: 'Sec. Collector', upper: 'SEC. COLLECTOR' }
  }
  const label = fallbackLabel || `Collector #${position}`
  return { short: label, upper: label.toUpperCase() }
}

function deriveFallbackCode(title: string, position: number): string {
  const words = title
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const prefix =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`
      : (words[0] || 'TH').slice(0, 2)
  return `${prefix.toUpperCase()}-${String(position).padStart(2, '0')}`
}

interface PositionCardProps {
  position: NormalizedPosition
}

function EntitlementPositionCard({ position }: PositionCardProps) {
  const cardRef = useRef<HTMLElement | null>(null)
  const [revealed, setRevealed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return true
    }
    return typeof IntersectionObserver === 'undefined'
  })

  useEffect(() => {
    if (revealed) return
    const node = cardRef.current
    if (!node || typeof IntersectionObserver === 'undefined') {
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealed(true)
            observer.disconnect()
            break
          }
        }
      },
      { threshold: 0.06 }
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [revealed])

  return (
    <article
      ref={cardRef}
      style={{
        opacity: revealed ? 1 : 0,
        transform: revealed ? 'translateY(0)' : 'translateY(12px)',
      }}
      className="th-entitlement-card bg-[var(--panel)] border border-[var(--line)] rounded-xl p-[20px] min-[900px]:p-[28px] grid grid-cols-1 min-[900px]:grid-cols-[230px_1fr] gap-[24px] min-[900px]:gap-[32px] items-center"
    >
      {/* Left Column: Artwork in White Mat */}
      <div className="w-full max-w-[340px] mx-auto min-[900px]:max-w-none">
        <Link
          to={`/artworks/${position.artworkId}`}
          onMouseEnter={() => prefetchArtwork(position.artworkId)}
          className="th-art-mat block bg-white p-[14px] rounded-[2px] shadow-[0_20px_40px_-24px_rgba(0,0,0,0.8)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-4 group"
        >
          <div className="th-photo-scrim aspect-square relative overflow-hidden bg-[#121212]">
            {position.artworkImageUrl ? (
              <img
                src={resolveMediaUrl(position.artworkImageUrl)}
                alt={`${position.artworkTitle} by ${position.artistName || 'Artist'}`}
                loading="eager"
                decoding="async"
                className="w-full h-full object-cover block"
              />
            ) : (
              <div
                aria-hidden="true"
                style={{
                  background:
                    'radial-gradient(circle at 30% 25%, #262626 0%, #101010 48%, #050505 100%)',
                }}
                className="w-full h-full"
              />
            )}

            {/* Subtle dark vignette for legible bottom label */}
            <div
              aria-hidden="true"
              style={{
                background:
                  'linear-gradient(to top, rgba(0,0,0,0.68) 0%, rgba(0,0,0,0.18) 38%, transparent 70%)',
              }}
              className="absolute inset-0 pointer-events-none"
            />

            {/* Decorative scanlines, inner hairline frame, and animated scan beam */}
            <div
              aria-hidden="true"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(0deg, rgba(255,255,255,0.035) 0 1px, transparent 1px 3px)',
              }}
              className="absolute inset-0 pointer-events-none"
            />
            <div
              aria-hidden="true"
              className="absolute inset-[12px] border border-white/12 pointer-events-none"
            />
            <div
              aria-hidden="true"
              className="th-entitlement-scan-line absolute left-0 right-0 top-0 h-px bg-gradient-to-r from-transparent via-white/35 to-transparent pointer-events-none"
            />

            <span
              style={{
                fontFamily: MONO_FONT,
                color: 'rgba(255, 255, 255, 0.78)',
              }}
              className="th-photo-keep absolute left-[14px] bottom-[12px] right-[14px] text-[10.5px] tracking-[0.16em] uppercase truncate"
            >
              {position.artworkCode} · {position.tierUpperLabel}
            </span>
          </div>
        </Link>
      </div>

      {/* Right Column: Position Details */}
      <div className="min-w-0">
        <Link
          to={`/artworks/${position.artworkId}`}
          onMouseEnter={() => prefetchArtwork(position.artworkId)}
          className="inline-block rounded-[4px] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-4"
        >
          <h3 className="text-[26px] font-light tracking-[-0.01em] text-[var(--fg)] leading-tight hover:text-white transition-colors">
            {position.artworkTitle}
          </h3>
        </Link>

        <p className="text-[14px] text-[var(--mid)] mt-1 mb-[22px]">
          {position.artistName || 'Tove Heritage Studio'}
        </p>

        {/* Facts Grid (4 Columns on >= 600px) */}
        <div className="bg-[var(--bg)] border border-[var(--line2)] rounded-lg overflow-hidden grid grid-cols-1 min-[600px]:grid-cols-[1.25fr_0.8fr_1fr_1fr] divide-y min-[600px]:divide-y-0 min-[600px]:divide-x divide-[var(--line2)]">
          <div className="px-[18px] py-[14px]">
            <span
              style={{ fontFamily: MONO_FONT }}
              className="block text-[10.5px] uppercase tracking-[0.18em] text-[var(--mid)]"
            >
              COLLECTOR TIER
            </span>
            <span className="mt-1.5 block text-[13.5px] text-[var(--fg)]">
              {position.tierShortLabel}
            </span>
          </div>

          <div className="px-[18px] py-[14px]">
            <span
              style={{ fontFamily: MONO_FONT }}
              className="block text-[10.5px] uppercase tracking-[0.18em] text-[var(--mid)]"
            >
              SHARE
            </span>
            <span
              style={{ fontFamily: MONO_FONT }}
              className="mt-1.5 block text-[13.5px] text-[var(--fg)] tabular-nums"
            >
              {position.sharePercentText}%
            </span>
          </div>

          <div className="px-[18px] py-[14px]">
            <span
              style={{ fontFamily: MONO_FONT }}
              className="block text-[10.5px] uppercase tracking-[0.18em] text-[var(--mid)]"
            >
              ROYALTY MODEL
            </span>
            <span
              style={{ fontFamily: MONO_FONT }}
              className="mt-1.5 block text-[13px] text-[var(--fg)]"
            >
              {position.royaltyModel}
            </span>
          </div>

          <div className="px-[18px] py-[14px]">
            <span
              style={{ fontFamily: MONO_FONT }}
              className="block text-[10.5px] uppercase tracking-[0.18em] text-[var(--mid)]"
            >
              ACQUIRED
            </span>
            <span
              style={{ fontFamily: MONO_FONT }}
              className="mt-1.5 block text-[13px] text-[var(--fg)] tabular-nums"
            >
              {position.acquiredText}
            </span>
          </div>
        </div>

        {/* Footer Settled / Pending Row */}
        <div
          style={{ fontFamily: MONO_FONT }}
          className="mt-[16px] flex flex-wrap items-center justify-between gap-[16px] text-[12px] text-[var(--mid)]"
        >
          <span>
            Settled{' '}
            <strong className="font-normal text-[var(--fg)] tabular-nums">
              {formatDecimalString(position.settledDecimal)} {position.currency}
            </strong>
          </span>
          <span>
            Pending{' '}
            <strong className="font-normal text-[var(--fg)] tabular-nums">
              {formatDecimalString(position.pendingDecimal)} {position.currency}
            </strong>
          </span>
        </div>
      </div>
    </article>
  )
}

export default function EntitlementView({
  refreshNonce = 0,
  onViewWalletRoyalties,
  fallbackCurrency = 'USDC',
}: EntitlementViewProps) {
  const [data, setData] = useState<EntitlementPayload | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [infoOpen, setInfoOpen] = useState<boolean>(false)

  const handleRetry = async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await collectorApi.getEntitlement()
      setData(response)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load entitlement positions.'
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    collectorApi
      .getEntitlement()
      .then((response) => {
        if (!active) return
        setData(response)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(
          err instanceof Error ? err.message : 'Unable to load entitlement positions.'
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshNonce])

  const summary = data?.entitlementSummary
  const hasAnyReceipts = (data?.royaltyReceipts?.length ?? 0) > 0
  const currencyUnit = hasAnyReceipts
    ? summary?.currency || fallbackCurrency
    : fallbackCurrency

  const positions = useMemo<NormalizedPosition[]>(() => {
    if (!data) return []

    const receipts = data.royaltyReceipts || []
    const receiptArtworksSettled = new Map<string, string[]>()
    const receiptArtworksPending = new Map<string, string[]>()

    for (const r of receipts) {
      const val = r.amountDecimal ?? r.amount.toFixed(2)
      const isSettled = r.status === 'SETTLED' || r.status === 'SUCCEEDED'
      const targetMap = isSettled ? receiptArtworksSettled : receiptArtworksPending
      const existingList = targetMap.get(r.artworkId) ?? []
      existingList.push(val)
      targetMap.set(r.artworkId, existingList)
    }

    const recordByArtwork = new Map(
      (data.royaltyRecords || []).map((rec) => [rec.artworkId, rec])
    )

    const rawPositions = summary?.entitledPositions || []
    if (rawPositions.length > 0) {
      return rawPositions.map((pos) => {
        const rec = recordByArtwork.get(pos.artworkId)
        const tier = formatCollectorTier(pos.collectorPosition, pos.collectorPositionLabel)
        const model: 'FIXED_RATE' | 'DECAYING_SHARE' =
          pos.royaltyModel ??
          (pos.rateMechanism === 'FIXED_RATE' || pos.collectorPosition === 1
            ? 'FIXED_RATE'
            : 'DECAYING_SHARE')

        const settledDecimal =
          pos.settledRoyaltyDecimal ??
          addDecimalStrings(receiptArtworksSettled.get(pos.artworkId) || [])
        const pendingDecimal =
          pos.pendingRoyaltyDecimal ??
          addDecimalStrings(receiptArtworksPending.get(pos.artworkId) || [])

        return {
          id: pos.id,
          artworkId: pos.artworkId,
          artworkCode:
            pos.artworkCode || deriveFallbackCode(pos.artworkTitle, pos.collectorPosition),
          artworkTitle: pos.artworkTitle,
          artworkImageUrl: pos.artworkImageUrl ?? rec?.artwork.imageUrl ?? null,
          artistName: pos.artistName ?? rec?.artwork.artist?.name ?? null,
          collectorPosition: pos.collectorPosition,
          tierShortLabel: tier.short,
          tierUpperLabel: tier.upper,
          sharePercentText: formatDecimalString(
            pos.royaltyPercentDecimal ?? pos.royaltyPercent.toFixed(2)
          ),
          royaltyModel: model,
          acquiredText: formatAcquiredDate(pos.acquiredAt),
          settledDecimal,
          pendingDecimal,
          currency:
            settledDecimal !== '0.00' || pendingDecimal !== '0.00'
              ? pos.currency || currencyUnit
              : fallbackCurrency,
        }
      })
    }

    return (data.royaltyRecords || []).map((rec) => {
      const tier = formatCollectorTier(rec.collectorPosition)
      const model: 'FIXED_RATE' | 'DECAYING_SHARE' =
        rec.collectorPosition === 1 ? 'FIXED_RATE' : 'DECAYING_SHARE'
      return {
        id: rec.id,
        artworkId: rec.artworkId,
        artworkCode: deriveFallbackCode(rec.artwork.title, rec.collectorPosition),
        artworkTitle: rec.artwork.title,
        artworkImageUrl: rec.artwork.imageUrl ?? null,
        artistName: rec.artwork.artist?.name ?? null,
        collectorPosition: rec.collectorPosition,
        tierShortLabel: tier.short,
        tierUpperLabel: tier.upper,
        sharePercentText: formatDecimalString(Number(rec.currentRoyaltyPercent).toFixed(2)),
        royaltyModel: model,
        acquiredText: formatAcquiredDate(rec.acquiredAt),
        settledDecimal: addDecimalStrings(receiptArtworksSettled.get(rec.artworkId) || []),
        pendingDecimal: addDecimalStrings(receiptArtworksPending.get(rec.artworkId) || []),
        currency: currencyUnit,
      }
    })
  }, [data, summary, currencyUnit, fallbackCurrency])

  const artworksOwnedCount = summary?.ownedCount ?? positions.length
  const settledSummaryText = formatDecimalString(
    summary?.accumulatedRoyaltyDecimal ?? summary?.accumulatedRoyalty
  )
  const pendingSummaryText = formatDecimalString(
    summary?.pendingDistributionDecimal ?? summary?.pendingDistribution
  )

  return (
    <div
      style={{
        ...ENTITLEMENT_TOKEN_VARS,
        fontFamily: SANS_FONT,
      }}
      className="w-full max-w-[1040px] mx-auto px-4 sm:px-6 pt-2 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-[calc(3rem+env(safe-area-inset-bottom))] text-[var(--fg)]"
    >
      {/* 1. Eyebrow & Summary Band */}
      <p
        style={{ fontFamily: MONO_FONT }}
        className="text-[11px] uppercase tracking-[0.2em] text-[var(--mid)] mb-4"
      >
        MY VAULT · ENTITLEMENT
      </p>

      {loading && !data ? (
        <div
          aria-busy="true"
          aria-label="Loading entitlement summary"
          className="bg-[var(--panel)] border border-[var(--line)] rounded-xl grid grid-cols-1 min-[900px]:grid-cols-3 divide-y min-[900px]:divide-y-0 min-[900px]:divide-x divide-[var(--line)] overflow-hidden"
        >
          {[0, 1, 2].map((cell) => (
            <div key={cell} className="px-6 py-5 space-y-3 animate-pulse">
              <div className="h-2.5 w-28 bg-[#181818] rounded" />
              <div className="h-6 w-36 bg-[#181818] rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-[var(--panel)] border border-[var(--line)] rounded-xl grid grid-cols-1 min-[900px]:grid-cols-3 divide-y min-[900px]:divide-y-0 min-[900px]:divide-x divide-[var(--line)] overflow-hidden">
          <div className="px-6 py-5">
            <span
              style={{ fontFamily: MONO_FONT }}
              className="block text-[10.5px] uppercase tracking-[0.18em] text-[var(--mid)]"
            >
              ARTWORKS OWNED
            </span>
            <p
              style={{ fontFamily: MONO_FONT }}
              className="mt-2.5 text-[24px] font-light text-[var(--fg)] tabular-nums"
            >
              {artworksOwnedCount}
            </p>
          </div>

          <div className="px-6 py-5">
            <span
              style={{ fontFamily: MONO_FONT }}
              className="block text-[10.5px] uppercase tracking-[0.18em] text-[var(--mid)]"
            >
              SETTLED ROYALTY
            </span>
            <p style={{ fontFamily: MONO_FONT }} className="mt-2.5 tabular-nums">
              <span
                style={{ color: 'var(--mint)' }}
                className="text-[24px] font-light"
              >
                {settledSummaryText}
              </span>{' '}
              <span className="text-[12px] text-[var(--mid)]">{currencyUnit}</span>
            </p>
            <button
              type="button"
              onClick={onViewWalletRoyalties}
              className="inline-block mt-3 text-[12px] text-[var(--fg)] border-b border-[#2c2c2c] hover:border-white pb-0.5 transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-4 cursor-pointer"
            >
              View transactions in Wallet →
            </button>
          </div>

          <div className="px-6 py-5">
            <span
              style={{ fontFamily: MONO_FONT }}
              className="block text-[10.5px] uppercase tracking-[0.18em] text-[var(--mid)]"
            >
              PENDING DISTRIBUTION
            </span>
            <p style={{ fontFamily: MONO_FONT }} className="mt-2.5 tabular-nums">
              <span
                style={{ color: 'var(--amber)' }}
                className="text-[24px] font-light"
              >
                {pendingSummaryText}
              </span>{' '}
              <span className="text-[12px] text-[var(--mid)]">{currencyUnit}</span>
            </p>
          </div>
        </div>
      )}

      {/* 2. Section Header (Enrolled positions) */}
      <div className="pt-[40px] pb-[8px] flex flex-wrap items-center justify-between gap-[12px]">
        <h2 className="text-[20px] font-normal text-[var(--fg)]">
          Enrolled positions
        </h2>

        <div className="flex items-center gap-3 ml-auto text-right">
          <p className="text-[13px] text-[var(--mid)]">
            Your involvement in an artwork continues to generate royalties every time it
            changes hands.
          </p>
          <button
            type="button"
            aria-label="More information"
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((prev) => !prev)}
            className="w-[26px] h-[26px] rounded-full border border-[var(--line2)] inline-flex items-center justify-center shrink-0 text-[var(--mid)] hover:text-[var(--fg)] hover:border-[var(--fg)] transition-[color,border-color] duration-300 focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-2 cursor-pointer"
          >
            <svg
              aria-hidden="true"
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
            >
              <circle cx="6" cy="3.1" r="0.85" fill="currentColor" />
              <path
                d="M6 5.25V9.1"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>

      {infoOpen && (
        <div
          role="note"
          className="mt-2 mb-4 border border-[var(--line2)] bg-[var(--panel)] rounded-lg px-5 py-4 text-[13px] text-[var(--mid)] leading-relaxed"
        >
          Primary acquisitions enroll you as <strong className="font-normal text-[var(--fg)]">First Collector</strong> under <span style={{ fontFamily: MONO_FONT }} className="text-[var(--fg)]">FIXED_RATE</span>, retaining a fixed 1.00% share across future transfers. Subsequent collector positions operate under <span style={{ fontFamily: MONO_FONT }} className="text-[var(--fg)]">DECAYING_SHARE</span>, distributing royalties proportionally from secondary Stellar settlements.
        </div>
      )}

      {/* 3. Position Cards Area (Loading / Error / Empty / Cards) */}
      <div className="mt-4">
        {loading && !data ? (
          <div className="space-y-[18px]" aria-label="Loading enrolled positions">
            {[0, 1].map((skeleton) => (
              <div
                key={skeleton}
                className="bg-[var(--panel)] border border-[var(--line)] rounded-xl p-[20px] min-[900px]:p-[28px] grid grid-cols-1 min-[900px]:grid-cols-[230px_1fr] gap-[24px] min-[900px]:gap-[32px] items-center animate-pulse"
              >
                <div className="w-full max-w-[340px] mx-auto aspect-square bg-[#141414] rounded-[2px]" />
                <div className="space-y-4">
                  <div className="h-7 w-56 bg-[#181818] rounded" />
                  <div className="h-4 w-36 bg-[#151515] rounded" />
                  <div className="h-20 w-full bg-[#121212] rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : error ? (
          <div
            role="alert"
            className="bg-[var(--panel)] border border-[var(--line2)] rounded-xl p-8 text-center space-y-4"
          >
            <p className="text-[14px] text-[var(--fg)]">{error}</p>
            <button
              type="button"
              onClick={() => void handleRetry()}
              className="rounded-full border border-[var(--line2)] px-5 py-2 text-[13px] text-[var(--fg)] hover:border-white transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-2 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : positions.length === 0 ? (
          <div className="bg-[var(--panel)] border border-[var(--line)] rounded-xl px-6 py-12 text-center space-y-3">
            <p className="text-[15px] text-[var(--fg)]">
              No enrolled collector positions yet.
            </p>
            <p className="text-[13px] text-[var(--mid)]">
              Acquire your first provenance artwork to automatically enroll in secondary
              transfer royalties.
            </p>
          </div>
        ) : (
          <div className="space-y-[18px]">
            {positions.map((pos) => (
              <EntitlementPositionCard key={pos.id} position={pos} />
            ))}
          </div>
        )}
      </div>

      {/* 4. Footer Disclaimer */}
      <footer className="mt-[40px] border-t border-[var(--line)] pt-[26px] pb-[40px] text-[12px] text-[var(--dim)]">
        Figures are illustrative until transactions settle on-chain. This page is
        informational and is not financial advice.
      </footer>
    </div>
  )
}
