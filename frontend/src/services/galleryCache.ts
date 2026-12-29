import {
  artistsApi,
  artworksApi,
  portfolioApi,
  quotationsApi,
  transactionsApi,
} from './heritageApi'
import type {
  ApiArtist,
  ApiArtwork,
  ApiPortfolioResponse,
  ApiQuotation,
  ApiTransaction,
} from '../types/api'
import { resolveMediaUrl } from '../utils/media'

const PUBLIC_ARTISTS_STORAGE_KEY = 'th_cache_artists_v2'
const PUBLIC_ARTWORKS_STORAGE_KEY = 'th_cache_artworks_v2'
const CACHE_TTL_MS = 60_000

const CANVA_HERO_PRELOADS = [
  '/assets/mona-unboxing.jpg',
  '/assets/mona-administration.jpg',
  '/assets/castelli-warhol.jpg',
  '/assets/artist-rei-romero.jpg',
  '/assets/artist-al-deniro.jpg',
  '/assets/artist-dark-pattinson.jpg',
  '/assets/art-the-lovers.jpg',
  '/assets/art-arnolfini.jpg',
  '/assets/art-pollock-drip.png',
  '/assets/curator-roteer-hum.jpg',
]

interface DashboardSnapshot {
  quotations: ApiQuotation[]
  portfolio: ApiPortfolioResponse
  transactions: ApiTransaction[]
  updatedAt: number
}

const preloadedImageUrls = new Set<string>()

let artistsList: ApiArtist[] | null = null
let artistsFetchedAt = 0
const artistBySlug = new Map<string, ApiArtist>()

let artworksList: ApiArtwork[] | null = null
let artworksFetchedAt = 0
const artworkById = new Map<string, ApiArtwork>()

const dashboardByUser = new Map<string, DashboardSnapshot>()

let inflightArtists: Promise<ApiArtist[]> | null = null
const inflightArtistDetail = new Map<string, Promise<ApiArtist>>()
const inflightArtworksList = new Map<string, Promise<ApiArtwork[]>>()
const inflightArtworkDetail = new Map<string, Promise<ApiArtwork>>()
const inflightDashboard = new Map<string, Promise<DashboardSnapshot>>()

function hydratePublicStorageOnce() {
  if (typeof window === 'undefined') return
  try {
    if (!artistsList) {
      const rawArtists = window.sessionStorage.getItem(PUBLIC_ARTISTS_STORAGE_KEY)
      if (rawArtists) {
        const parsed = JSON.parse(rawArtists) as ApiArtist[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          artistsList = parsed
          parsed.forEach((a) => {
            artistBySlug.set(a.slug, a)
            artistBySlug.set(a.id, a)
          })
        }
      }
    }
    if (!artworksList) {
      const rawArtworks = window.sessionStorage.getItem(PUBLIC_ARTWORKS_STORAGE_KEY)
      if (rawArtworks) {
        const parsed = JSON.parse(rawArtworks) as ApiArtwork[]
        if (Array.isArray(parsed) && parsed.length > 0) {
          artworksList = parsed
          parsed.forEach((w) => artworkById.set(w.id, w))
        }
      }
    }
  } catch {
    // Ignore storage read issues
  }
}

function persistPublicStorage() {
  if (typeof window === 'undefined') return
  try {
    if (artistsList) {
      window.sessionStorage.setItem(
        PUBLIC_ARTISTS_STORAGE_KEY,
        JSON.stringify(artistsList)
      )
    }
    if (artworksList) {
      window.sessionStorage.setItem(
        PUBLIC_ARTWORKS_STORAGE_KEY,
        JSON.stringify(artworksList)
      )
    }
  } catch {
    // Ignore quota limits
  }
}

export function preloadImage(src?: string | null): void {
  if (typeof window === 'undefined' || !src) return
  const resolved = resolveMediaUrl(src)
  if (preloadedImageUrls.has(resolved)) return
  preloadedImageUrls.add(resolved)

  const img = new Image()
  img.decoding = 'async'
  img.src = resolved
}

export function preloadArtistMedia(artist: ApiArtist): void {
  preloadImage(artist.portraitUrl)
  preloadImage(artist.bannerUrl)
  preloadImage(artist.curatorPhotoUrl)
  artist.artworks?.slice(0, 6).forEach((work) => {
    preloadImage(work.imageUrl)
  })
}

export function preloadArtworkMedia(artwork: ApiArtwork): void {
  preloadImage(artwork.imageUrl)
  if (Array.isArray(artwork.detailImages)) {
    artwork.detailImages.slice(0, 4).forEach((src) => preloadImage(src))
  }
}

function indexArtist(artist: ApiArtist): ApiArtist {
  artistBySlug.set(artist.slug, artist)
  artistBySlug.set(artist.id, artist)
  if (Array.isArray(artist.artworks)) {
    artist.artworks.forEach((work) => {
      const enriched: ApiArtwork = {
        ...work,
        artist: work.artist || {
          id: artist.id,
          slug: artist.slug,
          name: artist.name,
        },
      }
      const prev = artworkById.get(enriched.id)
      artworkById.set(enriched.id, prev ? { ...prev, ...enriched } : enriched)
    })
  }
  return artist
}

export function getCachedArtists(): ApiArtist[] {
  hydratePublicStorageOnce()
  return artistsList ?? []
}

export function getCachedArtist(idOrSlug?: string): ApiArtist | null {
  if (!idOrSlug) return null
  hydratePublicStorageOnce()

  const direct = artistBySlug.get(idOrSlug)
  if (direct) return direct

  const fromList = (artistsList || []).find(
    (a) => a.slug === idOrSlug || a.id === idOrSlug
  )
  return fromList || null
}

export function getCachedArtworks(artistId?: string): ApiArtwork[] {
  hydratePublicStorageOnce()
  if (!artworksList) {
    if (artistId) {
      return getCachedArtist(artistId)?.artworks || []
    }
    return []
  }
  if (!artistId) return artworksList
  return artworksList.filter((w) => w.artistId === artistId)
}

export function getCachedArtwork(id?: string): ApiArtwork | null {
  if (!id) return null
  hydratePublicStorageOnce()

  const direct = artworkById.get(id)
  if (direct) return direct

  const fromList = (artworksList || []).find((w) => w.id === id)
  if (fromList) return fromList

  for (const artist of artistBySlug.values()) {
    const match = artist.artworks?.find((w) => w.id === id)
    if (match) {
      return {
        ...match,
        artist: match.artist || {
          id: artist.id,
          slug: artist.slug,
          name: artist.name,
        },
      }
    }
  }
  return null
}

export function getCachedDashboard(userId?: string): DashboardSnapshot | null {
  if (!userId) return null
  return dashboardByUser.get(userId) || null
}

export function fetchArtistsCached(force = false): Promise<ApiArtist[]> {
  hydratePublicStorageOnce()
  if (!force && artistsList && Date.now() - artistsFetchedAt < CACHE_TTL_MS) {
    return Promise.resolve(artistsList)
  }
  if (inflightArtists) return inflightArtists

  inflightArtists = artistsApi
    .list()
    .then((rows) => {
      artistsList = rows
      artistsFetchedAt = Date.now()
      rows.forEach((artist) => {
        const existing = artistBySlug.get(artist.slug)
        indexArtist(
          existing?.artworks
            ? { ...artist, artworks: artist.artworks || existing.artworks }
            : artist
        )
        preloadArtistMedia(artist)
      })
      persistPublicStorage()
      return rows
    })
    .finally(() => {
      inflightArtists = null
    })

  return inflightArtists
}

export function fetchArtistCached(
  idOrSlug: string,
  force = false
): Promise<ApiArtist> {
  const existing = artistBySlug.get(idOrSlug)
  if (!force && existing?.artworks && Date.now() - artistsFetchedAt < CACHE_TTL_MS) {
    preloadArtistMedia(existing)
    return Promise.resolve(existing)
  }

  const inflight = inflightArtistDetail.get(idOrSlug)
  if (inflight) return inflight

  const req = artistsApi
    .getByIdOrSlug(idOrSlug)
    .then((artist) => {
      indexArtist(artist)
      if (artistsList) {
        artistsList = artistsList.map((item) =>
          item.id === artist.id ? { ...item, ...artist } : item
        )
      }
      persistPublicStorage()
      preloadArtistMedia(artist)
      return artist
    })
    .finally(() => {
      inflightArtistDetail.delete(idOrSlug)
    })

  inflightArtistDetail.set(idOrSlug, req)
  return req
}

export function fetchArtworksCached(
  query?: {
    search?: string
    artistId?: string
    artistSlug?: string
    status?: string
    askStatus?: 'ACTIVE' | 'INACTIVE'
  },
  force = false
): Promise<ApiArtwork[]> {
  hydratePublicStorageOnce()
  const key = JSON.stringify(query || {})
  const isUnfiltered = !query || Object.values(query).every((v) => v === undefined)

  if (!force && isUnfiltered && artworksList && Date.now() - artworksFetchedAt < CACHE_TTL_MS) {
    return Promise.resolve(artworksList)
  }

  const inflight = inflightArtworksList.get(key)
  if (inflight) return inflight

  const req = artworksApi
    .list(query)
    .then((rows) => {
      if (isUnfiltered) {
        artworksList = rows
        artworksFetchedAt = Date.now()
        persistPublicStorage()
      }
      rows.forEach((w) => {
        const prev = artworkById.get(w.id)
        artworkById.set(w.id, prev ? { ...prev, ...w } : w)
      })
      return rows
    })
    .finally(() => {
      inflightArtworksList.delete(key)
    })

  inflightArtworksList.set(key, req)
  return req
}

export function fetchArtworkCached(
  id: string,
  force = false
): Promise<ApiArtwork> {
  const existing = artworkById.get(id)
  if (!force && existing?.nextBuyerEntitlement && Date.now() - artworksFetchedAt < CACHE_TTL_MS) {
    preloadArtworkMedia(existing)
    return Promise.resolve(existing)
  }

  const inflight = inflightArtworkDetail.get(id)
  if (inflight) return inflight

  const req = artworksApi
    .getById(id)
    .then((work) => {
      artworkById.set(work.id, work)
      preloadArtworkMedia(work)
      return work
    })
    .finally(() => {
      inflightArtworkDetail.delete(id)
    })

  inflightArtworkDetail.set(id, req)
  return req
}

export function fetchDashboardCached(
  userId: string,
  force = false
): Promise<DashboardSnapshot> {
  const existing = dashboardByUser.get(userId)
  if (!force && existing && Date.now() - existing.updatedAt < CACHE_TTL_MS) {
    return Promise.resolve(existing)
  }

  const inflight = inflightDashboard.get(userId)
  if (inflight) return inflight

  const req = Promise.all([
    quotationsApi.list(),
    portfolioApi.get(),
    transactionsApi.list(),
  ])
    .then(([quotations, portfolio, transactions]) => {
      const snapshot: DashboardSnapshot = {
        quotations,
        portfolio,
        transactions,
        updatedAt: Date.now(),
      }
      dashboardByUser.set(userId, snapshot)
      portfolio.ownedArtworks.forEach((w) => {
        artworkById.set(w.id, w)
        preloadImage(w.imageUrl)
      })
      return snapshot
    })
    .finally(() => {
      inflightDashboard.delete(userId)
    })

  inflightDashboard.set(userId, req)
  return req
}

export function applyOptimisticPaymentVerified(
  userId: string,
  quotation: ApiQuotation,
  verifiedTx: ApiTransaction
): DashboardSnapshot | null {
  const current = dashboardByUser.get(userId)
  const nextQuotations = (current?.quotations || []).map((q) =>
    q.id === quotation.id
      ? { ...q, status: 'COMPLETED' as const, transaction: verifiedTx }
      : q
  )

  const existingBuyerTx = (current?.portfolio.buyerTransactions || []).some(
    (t) => t.id === verifiedTx.id
  )
  const nextBuyerTxs = existingBuyerTx
    ? (current?.portfolio.buyerTransactions || []).map((t) =>
        t.id === verifiedTx.id ? verifiedTx : t
      )
    : [verifiedTx, ...(current?.portfolio.buyerTransactions || [])]

  const prevWallet = current?.portfolio.walletSummary
  const existingWalletRow = (prevWallet?.transactions || []).some(
    (w) => w.orderId === verifiedTx.orderId && w.direction === 'OUTGOING'
  )
  const nextWalletRows = existingWalletRow
    ? prevWallet!.transactions
    : [
        {
          id: `out-${verifiedTx.id}`,
          direction: 'OUTGOING' as const,
          label: `Escrow Purchase · ${quotation.artwork.title}`,
          orderId: verifiedTx.orderId,
          amount: Number(verifiedTx.totalAmount),
          currency: verifiedTx.currency,
          status: verifiedTx.paymentStatus,
          txHash: verifiedTx.stellarTxHash,
          date: verifiedTx.createdAt,
        },
        ...(prevWallet?.transactions || []),
      ]

  const existingOwned = (current?.portfolio.ownedArtworks || []).some(
    (art) => art.id === quotation.artworkId
  )
  const certTxHash =
    verifiedTx.certificateTxHash || verifiedTx.stellarTxHash || null
  const transferredCertificate = verifiedTx.quotation?.artwork.certificate || {
    ...(quotation.artwork.certificate || {
      id: `cert-${quotation.artworkId}`,
      artworkId: quotation.artworkId,
      certificateId: `#COA-TH-${quotation.artworkId.slice(-6).toUpperCase()}`,
      artworkTitleSnapshot: quotation.artwork.title,
      artistNameSnapshot: quotation.artwork.artist?.name || null,
      currentOwnerNameSnapshot: null,
      previousOwnerNameSnapshot: null,
      tokenStandard: 'SEP-41',
      network: 'Stellar Testnet',
      contractAddress: verifiedTx.thEscrowWallet,
      tokenId: quotation.artwork.stellarAssetCode || quotation.artworkId,
      issuer: 'Tove Heritage',
      createdAt: verifiedTx.createdAt,
      updatedAt: verifiedTx.updatedAt,
    }),
    transactionId: verifiedTx.orderId,
    ownershipTransferDate: verifiedTx.completedAt || verifiedTx.createdAt,
    mintTxHash: certTxHash,
    issueDate: verifiedTx.completedAt || verifiedTx.createdAt,
    verifiedAt: verifiedTx.completedAt || verifiedTx.createdAt,
    status: 'VERIFIED' as const,
  }

  const acquiredArtworkEntry: ApiArtwork & {
    maskedProvenance?: ApiArtwork['maskedProvenance']
  } = {
    ...quotation.artwork,
    currentOwnerType: 'COLLECTOR',
    currentOwnerId: userId,
    status: 'SOLD',
    askStatus: 'INACTIVE',
    isLockedForTransaction: false,
    acquisitionDate: verifiedTx.completedAt || verifiedTx.createdAt,
    ownershipStatus: 'VERIFIED_OWNER',
    ownershipBadge: 'OWNED · CERTIFICATE VERIFIED',
    certificateStatus: 'VERIFIED',
    certificate: transferredCertificate,
  }

  const nextOwnedArtworks = existingOwned
    ? (current?.portfolio.ownedArtworks || []).map((art) =>
        art.id === quotation.artworkId ? { ...art, ...acquiredArtworkEntry } : art
      )
    : [acquiredArtworkEntry, ...(current?.portfolio.ownedArtworks || [])]

  const cachedArtwork = artworkById.get(quotation.artworkId)
  if (cachedArtwork) {
    artworkById.set(quotation.artworkId, {
      ...cachedArtwork,
      currentOwnerType: 'COLLECTOR',
      currentOwnerId: userId,
      isLockedForTransaction: false,
      status: 'SOLD',
      askStatus: 'INACTIVE',
    })
  }
  invalidateGalleryCache()

  if (!current) return null

  const prevEntitlement = current.portfolio.entitlementSummary
  const nextSnapshot: DashboardSnapshot = {
    quotations: nextQuotations,
    portfolio: {
      ...current.portfolio,
      ownedArtworks: nextOwnedArtworks,
      entitlementSummary: {
        ...prevEntitlement,
        royaltyEligibility: true,
        enrollmentStatus: 'Enrolled',
        royaltyWeight: prevEntitlement.royaltyEligibility
          ? prevEntitlement.royaltyWeight
          : 'First Collector — 1.00% (Fixed Rate)',
      },
      buyerTransactions: nextBuyerTxs,
      walletSummary: {
        ...current.portfolio.walletSummary,
        transactions: nextWalletRows,
      },
    },
    transactions: [
      verifiedTx,
      ...current.transactions.filter((t) => t.id !== verifiedTx.id),
    ],
    updatedAt: Date.now(),
  }
  dashboardByUser.set(userId, nextSnapshot)
  return nextSnapshot
}

export function applyOptimisticAskToggle(
  userId: string,
  updatedArtwork: ApiArtwork
): DashboardSnapshot | null {
  const cachedArt = artworkById.get(updatedArtwork.id)
  artworkById.set(
    updatedArtwork.id,
    cachedArt ? { ...cachedArt, askStatus: updatedArtwork.askStatus } : updatedArtwork
  )
  if (artworksList) {
    artworksList = artworksList.map((w) =>
      w.id === updatedArtwork.id ? { ...w, askStatus: updatedArtwork.askStatus } : w
    )
    persistPublicStorage()
  }

  const current = dashboardByUser.get(userId)
  if (!current) return null

  const nextSnapshot: DashboardSnapshot = {
    ...current,
    portfolio: {
      ...current.portfolio,
      ownedArtworks: current.portfolio.ownedArtworks.map((w) =>
        w.id === updatedArtwork.id ? { ...w, askStatus: updatedArtwork.askStatus } : w
      ),
    },
    updatedAt: Date.now(),
  }
  dashboardByUser.set(userId, nextSnapshot)
  return nextSnapshot
}

export function applyOptimisticQuotation(
  userId: string,
  quotation: ApiQuotation
): DashboardSnapshot | null {
  const current = dashboardByUser.get(userId)
  if (!current) return null

  const exists = current.quotations.some((q) => q.id === quotation.id)
  const nextQuotations = exists
    ? current.quotations.map((q) => (q.id === quotation.id ? quotation : q))
    : [quotation, ...current.quotations]

  const nextSnapshot: DashboardSnapshot = {
    ...current,
    quotations: nextQuotations,
    updatedAt: Date.now(),
  }
  dashboardByUser.set(userId, nextSnapshot)
  return nextSnapshot
}

export function removeOptimisticQuotation(
  userId: string,
  quotationId: string
): DashboardSnapshot | null {
  const current = dashboardByUser.get(userId)
  if (!current) return null

  const nextSnapshot: DashboardSnapshot = {
    ...current,
    quotations: current.quotations.filter((q) => q.id !== quotationId),
    updatedAt: Date.now(),
  }
  dashboardByUser.set(userId, nextSnapshot)
  return nextSnapshot
}

export function invalidateGalleryCache(): void {
  artistsFetchedAt = 0
  artworksFetchedAt = 0
  artistBySlug.clear()
  artworkById.clear()
  artistsList = null
  artworksList = null
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(PUBLIC_ARTISTS_STORAGE_KEY)
      window.sessionStorage.removeItem(PUBLIC_ARTWORKS_STORAGE_KEY)
    } catch {
      // ignore
    }
  }
}

export function clearPrivateCache(): void {
  dashboardByUser.clear()
}

export async function invalidateAndRefetchOwnershipCaches(options?: {
  userId?: string
  artworkId?: string
  artistSlug?: string
}): Promise<DashboardSnapshot | null> {
  invalidateGalleryCache()
  if (!options?.userId) {
    clearPrivateCache()
  }

  const publicRefetches: Promise<unknown>[] = [
    fetchArtistsCached(true).catch(() => []),
    fetchArtworksCached(undefined, true).catch(() => []),
  ]
  if (options?.artworkId) {
    publicRefetches.push(fetchArtworkCached(options.artworkId, true).catch(() => null))
  }
  if (options?.artistSlug) {
    publicRefetches.push(fetchArtistCached(options.artistSlug, true).catch(() => null))
  }

  if (options?.userId) {
    const [freshDash] = await Promise.all([
      fetchDashboardCached(options.userId, true),
      ...publicRefetches,
    ])
    return freshDash
  }

  await Promise.all(publicRefetches)
  return null
}

export function prefetchGalleryCore(): void {
  CANVA_HERO_PRELOADS.forEach((src) => preloadImage(src))
  void fetchArtistsCached().catch(() => {})
  void fetchArtworksCached().catch(() => {})
}

export function prefetchArtist(idOrSlug: string): void {
  void fetchArtistCached(idOrSlug).catch(() => {})
}

export function prefetchArtwork(id: string): void {
  void fetchArtworkCached(id).catch(() => {})
}
