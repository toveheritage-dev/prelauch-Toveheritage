import { api } from './api'
import type {
  ApiActivityLog,
  ApiArtist,
  ApiArtwork,
  ApiAskLog,
  ApiAskResolveResponse,
  ApiAuthPayload,
  ApiBackofficeArtworksProvenanceResponse,
  ApiBackofficeBuildSettlementXdrResponse,
  ApiBackofficeStellarHealth,
  ApiBackofficeWalletOverview,
  ApiBuyerSearchResult,
  ApiPortfolioResponse,
  ApiPublicStellarConfig,
  ApiQuotation,
  ApiQuotationBreakdown,
  ApiTransaction,
  ApiUser,
  ArtworkOwnerType,
  AskStatus,
  CertificateStatus,
  CustodyStatus,
  KycStatus,
  QuotationStatus,
  SettlementMode,
  ShippingFeeRecipient,
  UserRole,
} from '../types/api'

export const authApi = {
  checkUsername: (username: string) =>
    api.get<{ available: boolean; valid: boolean; username: string }>(
      '/auth/check-username',
      { username }
    ),

  register: (payload: {
    username: string
    email: string
    password: string
    country?: string
    phoneNumber?: string
    whatsappLink?: string
    role?: 'COLLECTOR'
  }) => api.post<ApiAuthPayload>('/auth/register', payload, { skipAuth: true }),

  verifyEmail: (payload: { email: string; code: string }) =>
    api.post<{ user: ApiUser; token: string }>('/auth/verify-email', payload, {
      skipAuth: true,
    }),

  resendVerificationCode: (payload: { email: string }) =>
    api.post<{ sent: boolean; email: string; cooldownSeconds: number }>(
      '/auth/resend-verification-code',
      payload,
      { skipAuth: true }
    ),

  login: (payload: { email: string; password: string }) =>
    api.post<ApiAuthPayload>('/auth/login', payload, { skipAuth: true }),

  freighterChallenge: (payload: { publicKey: string }) =>
    api.post<{ nonce: string; message: string }>(
      '/auth/freighter/challenge',
      payload,
      { skipAuth: true }
    ),

  freighterVerify: (payload: {
    publicKey: string
    nonce: string
    signature: string
  }) =>
    api.post<{ user: ApiUser; token: string }>(
      '/auth/freighter/verify',
      payload,
      { skipAuth: true }
    ),

  getMe: () => api.get<ApiUser>('/auth/me'),

  changePassword: (payload: {
    currentPassword: string
    newPassword: string
    confirmPassword?: string
  }) => api.post<{ changed: boolean; updatedAt: string }>('/auth/password', payload),
}

export const accountApi = {
  requestEmailChange: (payload: { newEmail: string }) =>
    api.post<{ sent: boolean; newEmail: string; cooldownSeconds: number }>(
      '/account/email/request-change',
      payload
    ),

  verifyEmailChange: (payload: { newEmail: string; code: string }) =>
    api.post<ApiUser>('/account/email/verify-change', payload),
}

export const profileApi = {
  get: () => api.get<ApiUser>('/profile'),
  update: (payload: {
    username?: string
    contactLink?: string
  }) => api.patch<ApiUser>('/profile', payload),
}

export const usersApi = {
  updateProfile: (payload: {
    fullName?: string
    profilePhoto?: string
    country?: string
    phoneNumber?: string
    whatsappLink?: string
    stellarPublicKey?: string | null
  }) => api.patch<ApiUser>('/users/me/profile', payload),

  submitKyc: (payload: {
    fullName?: string
    profilePhoto?: string
    country?: string
    phoneNumber?: string
    whatsappLink?: string
    stellarPublicKey?: string
    kycDocumentUrl: string
    kycSelfieUrl?: string
  }) => api.post<ApiUser>('/users/me/kyc', payload),

  listAll: (query?: { kycStatus?: KycStatus; role?: UserRole; search?: string }) =>
    api.get<ApiUser[]>('/users', query),

  getKycQueue: (query?: { kycStatus?: KycStatus; role?: UserRole; search?: string }) =>
    api.get<ApiUser[]>('/users/kyc-queue', query),

  searchBuyers: (query?: { q?: string; artworkId?: string; limit?: number }) =>
    api.get<ApiBuyerSearchResult[]>('/users/search-buyers', query),

  lookupCollector: (query: { q: string; artworkId?: string }) =>
    api.get<ApiBuyerSearchResult>('/collectors/lookup', query),

  reviewKyc: (
    userId: string,
    payload: {
      status: 'VERIFIED' | 'REJECTED' | 'REQUIRES_REVISION'
      kycRevisionNote?: string
    }
  ) => api.patch<ApiUser>(`/users/${userId}/kyc`, payload),
}

export const artistsApi = {
  list: (search?: string) =>
    api.get<ApiArtist[]>('/artists', search ? { search } : undefined),
  getByIdOrSlug: (idOrSlug: string) => api.get<ApiArtist>(`/artists/${idOrSlug}`),
  create: (payload: {
    slug?: string
    name: string
    discipline?: string
    bio: string
    artistStatement?: string
    portraitUrl: string
    bannerUrl?: string
    contactInfo?: string
    whatsappLink?: string
    contactNumber?: string
    curatorName: string
    curatorPhotoUrl: string
    curatorQuote: string
  }) => api.post<ApiArtist>('/artists', payload),
  update: (id: string, payload: Record<string, unknown>) =>
    api.patch<ApiArtist>(`/artists/${id}`, payload),
  delete: (id: string) => api.delete<{ deleted: boolean; id: string }>(`/artists/${id}`),
}

export interface UploadedImageApiResponse {
  url: string
  storage: 'supabase' | 'local'
  path: string
  mimeType: string
  sizeBytes: number
  originalName: string
}

export const uploadsApi = {
  uploadImage: (
    file: File,
    scope: 'artists' | 'artworks' | 'story' | 'general' = 'general'
  ) => {
    const fd = new FormData()
    fd.append('scope', scope)
    fd.append('file', file)
    return api.upload<UploadedImageApiResponse>('/uploads/image', fd)
  },

  uploadImages: (
    files: File[],
    scope: 'artists' | 'artworks' | 'story' | 'general' = 'story'
  ) => {
    const fd = new FormData()
    fd.append('scope', scope)
    files.forEach((f) => fd.append('files', f))
    return api.upload<UploadedImageApiResponse[]>('/uploads/images', fd)
  },
}

export const artworksApi = {
  list: (query?: {
    search?: string
    artistId?: string
    artistSlug?: string
    status?: string
    askStatus?: AskStatus
  }) => api.get<ApiArtwork[]>('/artworks', query),

  listAdmin: () => api.get<ApiArtwork[]>('/backoffice/artworks'),

  getById: (id: string) => api.get<ApiArtwork>(`/artworks/${id}`),

  recordAsk: (
    artworkId: string,
    payload?: { message?: string; preferredChannel?: 'WHATSAPP' | 'TELEGRAM' }
  ) => api.post<ApiAskResolveResponse>(`/artworks/${artworkId}/ask`, payload || {}),

  getAskLogs: () => api.get<ApiAskLog[]>('/artworks/asks/logs'),

  create: (payload: {
    artistId: string
    currentOwnerType?: 'ARTIST' | 'COLLECTOR'
    currentOwnerId?: string | null
    title: string
    medium: string
    year: number
    dimension: string
    uniqueness: string
    artMovement: string
    priceUsdc?: number
    imageUrl: string
    storyText: string
    detailImages: string[]
    storyImages?: string[]
    askStatus: AskStatus
    status: 'AVAILABLE' | 'IN_NEGOTIATION' | 'SOLD'
    certificate?: {
      certificateId: string
      tokenStandard?: string
      network?: string
      contractAddress: string
      tokenId: string
      issuer?: string
      status?: CertificateStatus
    }
  }) => api.post<ApiArtwork>('/artworks', payload),

  update: (id: string, payload: Record<string, unknown>) =>
    api.patch<ApiArtwork>(`/artworks/${id}`, payload),

  delete: (id: string) => api.delete<{ deleted: boolean; id: string }>(`/artworks/${id}`),
}

export const quotationsApi = {
  list: (status?: QuotationStatus) =>
    api.get<ApiQuotation[]>('/quotations', status ? { status } : undefined),

  getByCode: (code: string) =>
    api.get<ApiQuotation>(`/quotations/code/${encodeURIComponent(code)}`),

  previewBreakdown: (payload: {
    artworkId: string
    agreedPrice: number
    shippingFee?: number
    shippingFeeRecipient?: ShippingFeeRecipient
    currency?: 'XLM' | 'USDC'
    isGalleryCollab?: boolean
    sellerSplitPct?: number
    gallerySplitPct?: number
    settlementMode?: SettlementMode
  }) => api.post<ApiQuotationBreakdown>('/quotations/preview-breakdown', payload),

  create: (payload: {
    artworkId: string
    buyerId?: string
    buyerUsername?: string
    buyerEmail?: string
    buyerWalletAddress?: string
    sellerWalletAddress?: string
    agreedPrice: number
    shippingFee?: number
    shippingFeeRecipient?: ShippingFeeRecipient
    currency?: 'XLM' | 'USDC'
    isGalleryCollab?: boolean
    galleryName?: string
    galleryWalletAddress?: string
    sellerSplitPct?: number
    gallerySplitPct?: number
    settlementMode?: SettlementMode
    expirationDate?: string
    expiresAt?: string
    expiresTime?: string
    tzOffsetMinutes?: number
    additionalTerms?: string
    notes?: string
    status?: 'DRAFT' | 'SENT'
    sendImmediately?: boolean
  }) => api.post<ApiQuotation>('/quotations', payload),

  createByCollector: (payload: {
    artworkId: string
    buyerId?: string
    buyerUsername?: string
    buyerEmail?: string
    buyerWalletAddress?: string
    agreedPrice: number
    shippingFee?: number
    shippingFeeRecipient?: ShippingFeeRecipient
    currency?: 'XLM' | 'USDC'
    isGalleryCollab?: boolean
    galleryName?: string
    galleryWalletAddress?: string
    sellerSplitPct?: number
    gallerySplitPct?: number
    settlementMode?: SettlementMode
    expirationDate?: string
    expiresAt?: string
    expiresTime?: string
    tzOffsetMinutes?: number
    additionalTerms?: string
    notes?: string
    status?: 'DRAFT' | 'SENT'
    sendImmediately?: boolean
  }) => api.post<ApiQuotation>('/quotations/collector', payload),

  createByBackoffice: (payload: {
    artworkId: string
    buyerId?: string
    buyerUsername?: string
    buyerEmail?: string
    buyerWalletAddress?: string
    sellerWalletAddress?: string
    agreedPrice: number
    shippingFee?: number
    shippingFeeRecipient?: ShippingFeeRecipient
    currency?: 'XLM' | 'USDC'
    isGalleryCollab?: boolean
    galleryName?: string
    galleryWalletAddress?: string
    sellerSplitPct?: number
    gallerySplitPct?: number
    settlementMode?: SettlementMode
    expirationDate?: string
    expiresAt?: string
    expiresTime?: string
    tzOffsetMinutes?: number
    additionalTerms?: string
    notes?: string
    status?: 'DRAFT' | 'SENT'
    sendImmediately?: boolean
  }) => api.post<ApiQuotation>('/quotations/backoffice', payload),

  manage: (
    quotationId: string,
    payload: {
      action: 'SEND' | 'CANCEL' | 'UPDATE_DRAFT'
      artworkId?: string
      buyerId?: string
      buyerUsername?: string
      buyerEmail?: string
      buyerWalletAddress?: string
      agreedPrice?: number
      shippingFee?: number
      shippingFeeRecipient?: ShippingFeeRecipient
      currency?: 'XLM' | 'USDC'
      expirationDate?: string
      expiresAt?: string
      expiresTime?: string
      tzOffsetMinutes?: number
      additionalTerms?: string
      notes?: string
    }
  ) => api.patch<ApiQuotation>(`/quotations/${quotationId}/manage`, payload),

  deleteDraft: (quotationId: string) =>
    api.delete<{ deleted: boolean; id: string }>(`/quotations/${quotationId}`),

  respond: (
    quotationId: string,
    payload: {
      decision: 'ACCEPTED' | 'REJECTED'
      notes?: string
    }
  ) => api.patch<ApiQuotation>(`/quotations/${quotationId}/respond`, payload),
}

export const collectorApi = {
  getGalleries: () => api.get<ApiArtwork[]>('/collector/galleries'),
  getEntitlement: () =>
    api.get<
      Pick<ApiPortfolioResponse, 'entitlementSummary' | 'royaltyRecords' | 'royaltyReceipts'>
    >('/collector/entitlement'),
  getProfile: () => api.get<ApiUser>('/collector/profile'),
  updateProfile: (payload: {
    profilePhoto?: string
    fullName?: string
    country?: string
    phoneNumber?: string
    whatsappLink?: string
    contactLink?: string
    kycDocumentUrl?: string
    kycSelfieUrl?: string
  }) => api.patch<ApiUser>('/collector/profile', payload),
  changePassword: (payload: {
    currentPassword: string
    newPassword: string
    confirmPassword?: string
  }) => api.post<{ changed: boolean; updatedAt: string }>('/collector/change-password', payload),
}

export const portfolioApi = {
  get: () => api.get<ApiPortfolioResponse>('/portfolio'),
  toggleAsk: (artworkId: string, askStatus: AskStatus) =>
    api.patch<ApiArtwork>(`/portfolio/${artworkId}/ask`, { askStatus }),
}

export const transactionsApi = {
  getStellarConfig: () =>
    api.get<ApiPublicStellarConfig>('/transactions/stellar-config'),

  list: () => api.get<ApiTransaction[]>('/transactions'),

  initiate: (payload: { quotationId: string; buyerWallet?: string }) =>
    api.post<ApiTransaction>('/transactions/initiate', payload),

  verifyPayment: (payload: { quotationId: string; txHash: string }) =>
    api.post<ApiTransaction>('/transactions/verify-payment', payload),

  confirmEscrow: (transactionId: string, payload: { stellarTxHash: string }) =>
    api.patch<ApiTransaction>(`/transactions/${transactionId}/confirm-escrow`, payload),

  syncOwnership: (transactionId: string) =>
    api.patch<ApiTransaction>(`/transactions/${transactionId}/sync-ownership`),

  distribute: (transactionId: string) =>
    api.patch<ApiTransaction>(`/transactions/${transactionId}/distribute`),

  releaseSettlement: (transactionId: string) =>
    api.patch<ApiTransaction>(`/transactions/${transactionId}/release-settlement`),

  retrySettlement: (transactionId: string) =>
    api.patch<ApiTransaction>(`/transactions/${transactionId}/retry-settlement`),

  retryCertificate: (transactionId: string) =>
    api.patch<ApiTransaction>(`/transactions/${transactionId}/retry-certificate`),
}

export const backofficeApi = {
  getOverview: () =>
    api.get<{
      collectorsCount: number
      kycPendingCount: number
      artistsCount: number
      artworksCount: number
      collectorOwnedArtworksCount: number
      artistHeldArtworksCount: number
      activeQuotationsCount: number
      verifiedTransactionsCount: number
      settledTransactionsCount: number
    }>('/backoffice/overview'),

  getUsers: (query?: { kycStatus?: KycStatus; role?: UserRole; search?: string }) =>
    api.get<ApiUser[]>('/backoffice/users', query),

  getCollectors: (query?: { kycStatus?: KycStatus; search?: string }) =>
    api.get<ApiUser[]>('/backoffice/collectors', query),

  getStellarHealth: () =>
    api.get<ApiBackofficeStellarHealth>('/backoffice/stellar-health'),

  getWalletOverview: () =>
    api.get<ApiBackofficeWalletOverview>('/backoffice/wallet/overview'),

  buildSettlementXdr: (orderId: string, payload: { signerPublicKey: string }) =>
    api.post<ApiBackofficeBuildSettlementXdrResponse>(
      `/backoffice/orders/${encodeURIComponent(orderId)}/build-settlement-xdr`,
      payload
    ),

  confirmSettlement: (
    orderId: string,
    payload: { txHash: string; signerPublicKey?: string }
  ) =>
    api.post<ApiTransaction>(
      `/backoffice/orders/${encodeURIComponent(orderId)}/confirm-settlement`,
      payload
    ),

  archiveLegacyOrder: (orderId: string, payload?: { reason?: string }) =>
    api.patch<ApiTransaction>(
      `/backoffice/orders/${encodeURIComponent(orderId)}/archive`,
      payload || {}
    ),

  getArtworksProvenance: (query?: {
    search?: string
    custodyStatus?: 'ALL' | CustodyStatus
    ownerType?: 'ALL' | ArtworkOwnerType
  }) =>
    api.get<ApiBackofficeArtworksProvenanceResponse>(
      '/backoffice/artworks/provenance',
      query
    ),

  updateArtworkPosition: (
    artworkId: string,
    payload: { custodyStatus: CustodyStatus; currentLocation?: string }
  ) =>
    api.patch<{
      id: string
      title: string
      custodyStatus: CustodyStatus
      currentLocation: string | null
      lastAcquiredAt: string | null
    }>(`/backoffice/artworks/${encodeURIComponent(artworkId)}/position`, payload),
}

export const auditApi = {
  list: (query?: { entityType?: string; action?: string; limit?: number }) =>
    api.get<ApiActivityLog[]>('/audit-logs', query),
}
