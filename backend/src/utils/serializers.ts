import type { ArtworkOwnerType, User } from '@prisma/client'

export type SafeUser<T extends Pick<User, 'passwordHash'>> = Omit<T, 'passwordHash'>

export function sanitizeUser<T extends Pick<User, 'passwordHash'>>(user: T): SafeUser<T> {
  const { passwordHash: _passwordHash, ...safe } = user
  return safe
}

export function serializeCollectorProfile<
  T extends Pick<
    User,
    | 'id'
    | 'email'
    | 'fullName'
    | 'profilePhoto'
    | 'role'
    | 'kycStatus'
    | 'kycDocumentUrl'
    | 'kycSelfieUrl'
    | 'kycRevisionNote'
    | 'phoneNumber'
    | 'whatsappLink'
    | 'country'
    | 'createdAt'
    | 'updatedAt'
  > & {
    username?: string | null
    memberCode?: string | null
    emailVerified?: boolean
    passwordHash?: unknown
    stellarPublicKey?: unknown
  },
>(user: T) {
  return {
    id: user.id,
    username: user.username || user.email.split('@')[0],
    memberCode: user.memberCode || user.id.slice(0, 6).toUpperCase(),
    tierBadge: 'PATRON' as const,
    email: user.email,
    emailVerified: user.emailVerified ?? true,
    fullName: user.fullName,
    profilePhoto: user.profilePhoto,
    role: user.role,
    kycStatus: user.kycStatus,
    kycDocumentUrl: user.kycDocumentUrl,
    kycSelfieUrl: user.kycSelfieUrl,
    kycRevisionNote: user.kycRevisionNote,
    phoneNumber: user.phoneNumber,
    whatsappLink: user.whatsappLink,
    contactLink: user.whatsappLink,
    country: user.country,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }
}

export function sanitizeBackofficeUser<
  T extends Pick<User, 'passwordHash'> & { stellarPublicKey?: unknown },
>(user: T): Omit<T, 'passwordHash' | 'stellarPublicKey'> {
  const {
    passwordHash: _passwordHash,
    stellarPublicKey: _stellarPublicKey,
    ...safe
  } = user
  return safe
}

export function maskPersonName(fullName?: string | null): string {
  if (!fullName) return 'Private Collector'
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'Private Collector'
  return parts
    .map((part, idx) => {
      if (part.length <= 2) return `${part[0] ?? '*'}*`
      if (idx === 0) return `${part.slice(0, 2)}${'*'.repeat(Math.min(4, part.length - 2))}`
      return `${part[0]}***`
    })
    .join(' ')
}

export function maskWalletAddress(stellarPublicKey?: string | null): string | null {
  if (!stellarPublicKey || stellarPublicKey.length < 10) return null
  return `${stellarPublicKey.slice(0, 5)}...${stellarPublicKey.slice(-4)}`
}

export function resolvePublicUsername(user?: {
  username?: string | null
  email?: string | null
  memberCode?: string | null
  fullName?: string | null
} | null): string {
  if (!user) return 'collector'
  if (user.username?.trim()) return user.username.trim()
  if (user.email?.includes('@')) return user.email.split('@')[0]
  if (user.memberCode?.trim()) return user.memberCode.trim().toLowerCase()
  const fallback = maskPersonName(user.fullName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return fallback || 'collector'
}

export function buildPublicOwnerSummary(params: {
  currentOwnerType: ArtworkOwnerType
  artist: {
    id: string
    name: string
    slug: string
    stellarPublicKey?: string | null
    whatsappLink?: string | null
    contactNumber?: string | null
  }
  currentOwner?: {
    id: string
    fullName: string
    username?: string | null
    email?: string | null
    memberCode?: string | null
    stellarPublicKey?: string | null
    whatsappLink?: string | null
  } | null
}) {
  if (params.currentOwnerType === 'COLLECTOR' && params.currentOwner) {
    return {
      ownerType: 'COLLECTOR' as const,
      id: params.currentOwner.id,
      displayName: `Verified Collector (${maskPersonName(params.currentOwner.fullName)})`,
      username: resolvePublicUsername(params.currentOwner),
      walletAddress: params.currentOwner.stellarPublicKey ?? null,
      maskedWallet: maskWalletAddress(params.currentOwner.stellarPublicKey),
      hasContactChannel: Boolean(
        params.currentOwner.whatsappLink || params.artist.whatsappLink
      ),
    }
  }

  return {
    ownerType: 'ARTIST' as const,
    id: params.artist.id,
    displayName: `${params.artist.name} (Original Artist / Gallery Desk)`,
    username: params.artist.slug,
    walletAddress: params.artist.stellarPublicKey ?? null,
    maskedWallet: maskWalletAddress(params.artist.stellarPublicKey),
    hasContactChannel: Boolean(
      params.artist.whatsappLink || params.artist.contactNumber
    ),
  }
}

export function buildPublicPreviousOwnerSummary(params: {
  currentOwnerType: ArtworkOwnerType
  artist: {
    id: string
    name: string
    slug: string
    stellarPublicKey?: string | null
  }
  ownershipHistory?: Array<{
    collectorPosition: number
    owner: {
      id: string
      fullName: string
      username?: string | null
      email?: string | null
      memberCode?: string | null
      stellarPublicKey?: string | null
    }
  }>
}) {
  const history = [...(params.ownershipHistory ?? [])].sort(
    (a, b) => a.collectorPosition - b.collectorPosition
  )

  if (params.currentOwnerType === 'COLLECTOR') {
    if (history.length >= 2) {
      const prev = history[history.length - 2].owner
      return {
        ownerType: 'COLLECTOR' as const,
        id: prev.id,
        displayName: `Verified Collector (${maskPersonName(prev.fullName)})`,
        username: resolvePublicUsername(prev),
        walletAddress: prev.stellarPublicKey ?? null,
        maskedWallet: maskWalletAddress(prev.stellarPublicKey),
      }
    }
    return {
      ownerType: 'ARTIST' as const,
      id: params.artist.id,
      displayName: params.artist.name,
      username: params.artist.slug,
      walletAddress: params.artist.stellarPublicKey ?? null,
      maskedWallet: maskWalletAddress(params.artist.stellarPublicKey),
    }
  }

  return {
    ownerType: 'ARTIST' as const,
    id: params.artist.id,
    displayName: params.artist.name,
    username: params.artist.slug,
    walletAddress: params.artist.stellarPublicKey ?? null,
    maskedWallet: maskWalletAddress(params.artist.stellarPublicKey),
  }
}

export function omitArtworkPricing<
  T extends {
    priceUsdc?: unknown
    detailImages?: unknown
    custodyStatus?: unknown
    currentLocation?: unknown
    lastAcquiredAt?: unknown
    shippingFee?: unknown
    shippingFeeRecipient?: unknown
  },
>(artwork: T) {
  const {
    priceUsdc: _omittedPrice,
    custodyStatus: _omittedCustody,
    currentLocation: _omittedLocation,
    lastAcquiredAt: _omittedAcquiredAt,
    shippingFee: _omittedShippingFee,
    shippingFeeRecipient: _omittedShippingRecipient,
    ...safe
  } = artwork as Record<string, unknown>
  const storyImages = Array.isArray(artwork.detailImages)
    ? (artwork.detailImages as string[]).filter((s) => typeof s === 'string' && s.trim().length > 0)
    : []
  return {
    ...(safe as Omit<
      T,
      | 'priceUsdc'
      | 'custodyStatus'
      | 'currentLocation'
      | 'lastAcquiredAt'
      | 'shippingFee'
      | 'shippingFeeRecipient'
    >),
    detailImages: storyImages,
    storyImages,
  }
}
