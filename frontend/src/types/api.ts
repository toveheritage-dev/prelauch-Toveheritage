export type UserRole = 'COLLECTOR' | 'BACKOFFICE'

export type KycStatus =
  | 'NOT_SUBMITTED'
  | 'UNDER_REVIEW'
  | 'VERIFIED'
  | 'REJECTED'
  | 'REQUIRES_REVISION'

export type ArtworkOwnerType = 'ARTIST' | 'COLLECTOR'
export type AskStatus = 'ACTIVE' | 'INACTIVE'
export type ArtworkStatus = 'AVAILABLE' | 'IN_NEGOTIATION' | 'SOLD'

export type CertificateStatus =
  | 'PENDING_ISSUANCE'
  | 'PROCESSING'
  | 'ISSUED'
  | 'VERIFIED'

export type QuotationCreatorRole = 'COLLECTOR' | 'BACKOFFICE'

export type QuotationStatus =
  | 'DRAFT'
  | 'SENT'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'COMPLETED'

export type OrderStatus = 'PENDING' | 'COMPLETED' | 'FAILED'

export type PaymentStatus =
  | 'PENDING_PAYMENT'
  | 'PAYMENT_SUBMITTED'
  | 'PAYMENT_VERIFIED'
  | 'PAYMENT_FAILED'
  | 'REFUNDED'

export type SettlementMode = 'IMMEDIATE' | 'MANAGED'

export type CustodyStatus =
  | 'WITH_ARTIST'
  | 'TOVE_VAULT'
  | 'WITH_COLLECTOR'
  | 'ON_EXHIBITION'

export type ShippingFeeRecipient = 'SELLER' | 'PLATFORM'

export type BlockchainStepStatus = 'PENDING' | 'SETTLED' | 'SUCCEEDED' | 'FAILED_RETRYABLE'

export type BuyerMatchedBy = 'username' | 'email' | 'address'

export interface ApiBuyerSearchResult {
  id: string
  username: string | null
  email: string
  stellarAddress: string | null
  matchedBy: BuyerMatchedBy
}

export interface ApiUser {
  id: string
  username?: string | null
  email: string
  emailVerified?: boolean
  fullName: string
  profilePhoto: string | null
  role: UserRole
  memberCode?: string
  tierBadge?: string
  kycStatus: KycStatus
  kycDocumentUrl: string | null
  kycSelfieUrl: string | null
  kycRevisionNote: string | null
  country: string | null
  phoneNumber: string | null
  whatsappLink: string | null
  contactLink?: string | null
  stellarPublicKey?: string | null
  createdAt: string
  updatedAt: string
  _count?: {
    ownedArtworks: number
    buyerQuotations: number
    sellerQuotations: number
  }
}

export interface ApiAuthPayload {
  user?: ApiUser
  token?: string
  requiresVerification?: boolean
  email?: string
  username?: string
  message?: string
}

export interface ApiArtist {
  id: string
  slug: string
  name: string
  discipline: string | null
  bio: string
  artistStatement: string | null
  portraitUrl: string
  bannerUrl: string | null
  contactInfo: string | null
  whatsappLink: string | null
  contactNumber: string | null
  stellarPublicKey: string | null
  curatorName: string
  curatorPhotoUrl: string
  curatorQuote: string
  createdAt: string
  updatedAt: string
  _count?: {
    artworks: number
  }
  artworks?: ApiArtwork[]
}

export interface ApiDigitalCertificate {
  id: string
  artworkId: string
  certificateId: string
  artworkTitleSnapshot: string | null
  artistNameSnapshot: string | null
  currentOwnerNameSnapshot: string | null
  previousOwnerNameSnapshot: string | null
  transactionId: string | null
  ownershipTransferDate: string | null
  tokenStandard: string
  network: string
  contractAddress: string
  tokenId: string
  mintTxHash?: string | null
  issueDate: string | null
  verifiedAt?: string | null
  issuer: string
  status: CertificateStatus
  createdAt: string
  updatedAt: string
}

export interface ApiOwnershipHistory {
  id: string
  artworkId: string
  ownerId: string
  collectorPosition: number
  previousOwnerLabel: string | null
  transactionId: string | null
  baseRoyaltyPercent: string | number
  currentRoyaltyPercent: string | number
  reductionPercent: string | number
  acquiredAt: string
  owner?: {
    id: string
    fullName: string
    stellarPublicKey: string | null
  }
}

export interface ApiMaskedProvenanceNode {
  stage:
    | 'ORIGINAL_ARTIST'
    | 'INITIAL_OWNERSHIP'
    | 'PREVIOUS_TRANSFER'
    | 'CURRENT_OWNERSHIP'
    | string
  collectorPosition?: number
  label: string
  sublabel: string
  username?: string | null
  walletAddress?: string | null
  maskedWallet: string | null
  royaltyPercent?: number
  timestamp: string
  transactionId?: string | null
  certificateRef?: string | null
}

export interface ApiPublicOwnerSummary {
  ownerType: ArtworkOwnerType
  id: string
  displayName: string
  username?: string | null
  walletAddress?: string | null
  maskedWallet: string | null
  hasContactChannel?: boolean
}

export interface ApiNextBuyerEntitlement {
  nextCollectorPosition: number
  collectorPositionLabel: string
  rateMechanism: 'FIXED_RATE' | 'PROGRESSIVE_REDUCTION'
  baseRoyaltyPercent: number
  royaltyEntitlementPercent: number
  royaltyReductionPercent: number
}

export interface ApiArtwork {
  id: string
  artistId: string
  currentOwnerType: ArtworkOwnerType
  currentOwnerId: string | null
  title: string
  medium: string
  year: number
  dimension: string
  uniqueness: string
  artMovement: string
  priceUsdc?: string | number
  imageUrl: string
  storyText: string
  detailImages: string[]
  storyImages?: string[]
  askStatus: AskStatus
  isLockedForTransaction: boolean
  status: ArtworkStatus
  acquisitionDate?: string
  ownershipStatus?: string
  ownershipBadge?: string
  certificateStatus?: CertificateStatus
  collectorPosition?: number
  collectorPositionLabel?: string
  royaltyEntitlementPercent?: number
  stellarAssetCode?: string | null
  createdAt: string
  updatedAt: string
  artist?: Pick<ApiArtist, 'id' | 'slug' | 'name'> & Partial<ApiArtist>
  certificate?: ApiDigitalCertificate | null
  ownerSummary?: ApiPublicOwnerSummary
  previousOwnerSummary?: ApiPublicOwnerSummary | null
  maskedProvenance?: ApiMaskedProvenanceNode[]
  ownershipHistory?: ApiOwnershipHistory[]
  nextBuyerEntitlement?: ApiNextBuyerEntitlement
  quotations?: Array<{
    id: string
    quotationCode: string
    transaction?: ApiTransaction | null
  }>
}

export interface ApiAskResolveResponse {
  askLogId: string
  artworkId: string
  artworkTitle: string
  ownerType: ArtworkOwnerType
  ownerDisplayName: string
  channel: 'WHATSAPP' | 'TELEGRAM'
  contactTarget: string
  prefilledMessage: string
  redirectUrl: string
}

export interface ApiPayoutOperationTarget {
  destination: string
  amount: number
  roleLabel: string
  isDirectRecipientWallet: boolean
}

export interface ApiValidatedPayoutPlan {
  settlementMode?: SettlementMode
  operations: ApiPayoutOperationTarget[]
  recipients: Array<{
    role: 'SELLER' | 'GALLERY_SPLIT' | 'ARTIST_ROYALTY' | 'COLLECTOR_ROYALTY' | 'PLATFORM_FEE'
    label: string
    intendedWallet: string | null
    routedDestination: string
    amount: number
    percent: number
    routedViaEscrowFallback: boolean
  }>
  escrowFallbackRecipients: string[]
  subtotalAmount: number
  totalOperationCount: number
}

export interface ApiRoyaltyBreakdown {
  artworkPrice: number
  shippingFee?: number
  shippingFeeRecipient?: ShippingFeeRecipient
  sellerShippingAmount?: number
  platformShippingAmount?: number
  totalSellerPayout?: number
  isPrimarySale: boolean
  totalAmount: number
  subtotalPayment: number
  artistRoyaltyPercent: number
  artistRoyaltyAmount: number
  collectorRoyaltyPercent: number
  totalRoyaltyPercent: number
  totalCollectorRoyalties: number
  platformFeePercent: number
  platformFee: number
  sellerAmount: number
  isGalleryCollab?: boolean
  sellerSplitPct?: number
  gallerySplitPct?: number
  netSellerProceeds?: number
  netGalleryProceeds?: number
  nextCollectorPosition: number
  nextCollectorInitialPercent: number
  nextCollectorReductionPercent: number
  collectorRoyalties: Array<{
    ownerId: string
    ownerName?: string
    stellarPublicKey: string | null
    collectorPosition: number
    rateMechanism: 'FIXED_RATE' | 'PROGRESSIVE_REDUCTION'
    baseRoyaltyPercent: number
    royaltyPercent: number
    reductionPercent: number
    amount: number
  }>
  currency?: 'XLM' | 'USDC'
  settlementMode?: SettlementMode
  artistRoyaltyPct?: number
  collectorRoyaltyPct?: number
  platformFeePct?: number
  platformFeeAmount?: number
  gasFeeEstimate?: number
  priorityFeeStroops?: number
  estimatedOperationsCount?: number
  totalPayment?: number
  estimatedTotalWithGas?: number
  contractSource?: 'SOROBAN_RPC_SIMULATION' | 'SOROBAN_SYNCHRONIZED_SPEC'
  sorobanContractId?: string | null
  sorobanRpcUrl?: string
  networkPassphrase?: string
  payoutPlan?: ApiValidatedPayoutPlan
}

export interface ApiQuotationBreakdown extends ApiRoyaltyBreakdown {
  shippingFee: number
  shippingFeeRecipient: ShippingFeeRecipient
  sellerShippingAmount: number
  platformShippingAmount: number
  totalSellerPayout: number
  currency: 'XLM' | 'USDC'
  settlementMode: SettlementMode
  isGalleryCollab: boolean
  sellerSplitPct: number
  gallerySplitPct: number
  netSellerProceeds: number
  netGalleryProceeds: number
  gasFeeEstimate: number
  priorityFeeStroops: number
  estimatedOperationsCount: number
  totalPayment: number
  estimatedTotalWithGas: number
  contractSource: 'SOROBAN_RPC_SIMULATION' | 'SOROBAN_SYNCHRONIZED_SPEC'
  sorobanContractId: string | null
  sorobanRpcUrl: string
  networkPassphrase: string
}

export interface ApiTransaction {
  id: string
  orderId: string
  quotationId: string
  buyerWallet: string
  thEscrowWallet: string
  sellerWallet: string
  agreedPrice: string | number
  shippingFee?: string | number
  shippingFeeRecipient?: ShippingFeeRecipient
  artistRoyaltyPercent: string | number
  artistRoyaltyAmount: string | number
  collectorRoyaltyPercent: string | number
  collectorRoyaltyAmount: string | number
  platformFeePercent: string | number
  applicableFees: string | number
  estimatedGasFee: string | number
  totalAmount: string | number
  currency: string
  stellarTxHash: string | null
  orderStatus: OrderStatus
  paymentStatus: PaymentStatus
  settlementStatus: BlockchainStepStatus
  settlementTxHash: string | null
  certificateDeliveryStatus: BlockchainStepStatus
  certificateTxHash: string | null
  completedAt: string | null
  settlementMode?: SettlementMode
  isGalleryCollab?: boolean
  galleryName?: string | null
  galleryWallet?: string | null
  sellerSplitPct?: string | number
  gallerySplitPct?: string | number
  sellerNetAmount?: string | number
  galleryNetAmount?: string | number
  blockchainErrorLog: string | null
  royaltyBreakdown: ApiRoyaltyBreakdown
  recoveryWarning?: string | null
  createdAt: string
  updatedAt: string
  quotation?: {
    quotationCode?: string
    status?: QuotationStatus
    artwork: Pick<ApiArtwork, 'id' | 'title' | 'imageUrl'> & {
      currentOwnerType?: ArtworkOwnerType
      currentOwnerId?: string | null
      isLockedForTransaction?: boolean
      artist?: Pick<ApiArtist, 'id' | 'name' | 'slug' | 'stellarPublicKey'>
      certificate?: ApiDigitalCertificate | null
    }
    buyer: {
      id: string
      fullName: string
      email?: string
      stellarPublicKey: string | null
    }
    seller?: {
      id: string
      fullName: string
      email?: string
      stellarPublicKey: string | null
    } | null
    sellerArtist?: {
      id: string
      name: string
      slug: string
      stellarPublicKey: string | null
    } | null
  }
}

export interface ApiPublicStellarConfig {
  network: 'TESTNET' | 'PUBLIC'
  networkPassphrase: string
  horizonUrl: string
  sorobanRpcUrl?: string
  thWalletPublicKey: string
  explorerTxBaseUrl: string
  explorerAssetBaseUrl: string
}

export interface ApiBackofficeStellarHealth {
  escrowConfigured: boolean
  escrowPublicKey: string
  escrowBalanceXlm: string
  network: 'TESTNET' | 'PUBLIC'
  issue?: string
}

export type TreasuryLedgerCategory =
  | 'INCOMING_ESCROW'
  | 'ARTIST_PAYOUT_ALLOCATION'
  | 'ARTIST_ROYALTY_ALLOCATION'
  | 'SELLER_GALLERY_PAYOUT'
  | 'ROYALTY_PAYOUT'
  | 'PLATFORM_FEE'
  | 'SHIPPING_FEE'
  | 'CERTIFICATE_ISSUED'

export interface ApiShippingBreakdownAddon {
  shippingFee?: string | number
  shippingFeeRecipient?: ShippingFeeRecipient
  sellerShippingAmount?: number
  platformShippingAmount?: number
  totalSellerPayout?: number
}

export interface ApiTreasuryLedgerRow {
  id: string
  date: string
  orderId: string
  artworkTitle: string
  category: TreasuryLedgerCategory
  typeLabel: string
  counterpartyName: string
  counterpartyAddress: string | null
  amountXlm: number
  currency: string
  status: string
  txHash: string | null
}

export interface ApiBackofficeWalletOverview {
  stellarHealth: ApiBackofficeStellarHealth
  summary: {
    escrowBalanceXlm: string
    platformFeeRevenue: number
    pendingDistribution: number
    totalDistributed: number
    settledOrdersCount: number
    pendingOrdersCount: number
  }
  ledger: ApiTreasuryLedgerRow[]
}

export interface ApiArtworkProvenanceTransferItem {
  id: string
  collectorPosition: number
  collectorSequence: string
  fromOwnerName: string
  toOwnerName: string
  toOwnerEmail: string
  orderId: string | null
  agreedPrice: number | null
  currency: string
  certificateTxHash: string | null
  transferredAt: string
}

export interface ApiBackofficeArtworkProvenanceItem {
  id: string
  title: string
  medium: string
  year: number
  dimension: string
  imageUrl: string
  artist: { id: string; name: string; slug: string }
  currentOwnerType: ArtworkOwnerType
  currentOwnerId: string | null
  currentOwnerName: string
  currentOwnerEmail: string | null
  collectorPosition: number
  collectorSequenceLabel: string
  custodyStatus: CustodyStatus
  currentLocation: string
  lastAcquiredAt: string | null
  askStatus: AskStatus
  certificateStatus: CertificateStatus
  certificateId: string | null
  latestCertificateTxHash: string | null
  transferCount: number
  transferHistory: ApiArtworkProvenanceTransferItem[]
}

export interface ApiBackofficeArtworksProvenanceResponse {
  summary: {
    totalArtworks: number
    acquiredByCollectors: number
    heldByArtistOrVault: number
    totalOwnershipTransfers: number
  }
  artworks: ApiBackofficeArtworkProvenanceItem[]
}

export interface ApiBackofficeBuildSettlementXdrResponse {
  orderId: string
  transactionId: string
  signerPublicKey: string
  unsignedXdr: string
  networkPassphrase: string
  priorityFeeStroops: number
  certificateMode: 'SEP41_ASSET_TRANSFER' | 'COA_MANAGE_DATA_ANCHOR'
  certificateAssetCode: string
  operationsCount: number
  escrowFallbackRecipients: string[]
  payoutOperations: ApiPayoutOperationTarget[]
  breakdown: ApiRoyaltyBreakdown
}

export interface ApiQuotation {
  id: string
  quotationCode: string
  artworkId: string
  buyerId: string
  sellerId: string | null
  sellerArtistId: string | null
  sellerWalletAddress: string
  createdByRole: QuotationCreatorRole
  status: QuotationStatus
  agreedPrice: string | number
  shippingFee?: string | number
  shippingFeeRecipient?: ShippingFeeRecipient
  currency: string
  artistRoyaltyPercent: string | number
  artistRoyaltyAmount: string | number
  collectorRoyaltyPercent: string | number
  collectorRoyaltyAmount: string | number
  platformFeePercent: string | number
  applicableFees: string | number
  estimatedGasFee: string | number
  totalPayment: string | number
  breakdownSnapshot?: ApiQuotationBreakdown | null
  isGalleryCollab: boolean
  galleryName: string | null
  galleryWalletAddress: string | null
  sellerSplitPct: string | number
  gallerySplitPct: string | number
  settlementMode: SettlementMode
  quotationDate: string
  expirationDate: string
  additionalTerms: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
  artwork: ApiArtwork & {
    artist?: Pick<ApiArtist, 'id' | 'name' | 'slug' | 'stellarPublicKey'>
    certificate?: ApiDigitalCertificate | null
  }
  buyer: {
    id: string
    fullName: string
    username?: string | null
    memberCode?: string | null
    email: string
    stellarPublicKey: string | null
    phoneNumber?: string | null
  }
  seller?: {
    id: string
    fullName: string
    email?: string
    role: UserRole
    stellarPublicKey: string | null
  } | null
  sellerArtist?: {
    id: string
    name: string
    slug: string
    stellarPublicKey: string | null
  } | null
  transaction?: ApiTransaction | null
}

export interface ApiWalletTransactionRow {
  id: string
  direction: 'OUTGOING' | 'INCOMING' | 'ROYALTY_RECEIPTS'
  label: string
  orderId: string
  amount: number
  currency: string
  status: string
  txHash: string | null
  date: string
}

export interface ApiPortfolioResponse {
  ownedArtworks: Array<
    ApiArtwork & {
      maskedProvenance?: ApiMaskedProvenanceNode[]
    }
  >
  entitlementSummary: {
    ownedCount?: number
    royaltyEligibility: boolean
    enrollmentStatus?: 'Enrolled' | 'Not Yet Enrolled'
    royaltyWeight: string
    accumulatedRoyalty: number
    accumulatedRoyaltyDecimal?: string
    pendingDistribution: number
    pendingDistributionDecimal?: string
    availableBalance: number
    availableBalanceDecimal?: string
    currency: string
    entitledPositions?: Array<{
      id: string
      artworkId: string
      artworkCode?: string
      artworkTitle: string
      artworkImageUrl?: string | null
      artistName?: string | null
      collectorPosition: number
      collectorPositionLabel: string
      rateMechanism: 'FIXED_RATE' | 'PROGRESSIVE_REDUCTION'
      royaltyModel?: 'FIXED_RATE' | 'DECAYING_SHARE'
      royaltyPercent: number
      royaltyPercentDecimal?: string
      reductionPercent: number
      settledRoyaltyDecimal?: string
      pendingRoyaltyDecimal?: string
      currency?: string
      acquiredAt: string
      enrollmentStatus: 'Enrolled'
    }>
  }
  royaltyRecords: Array<
    ApiOwnershipHistory & {
      artwork: Pick<
        ApiArtwork,
        'id' | 'title' | 'imageUrl' | 'askStatus' | 'isLockedForTransaction'
      > & {
        artist?: { name: string }
      }
    }
  >
  royaltyReceipts: Array<{
    transactionId: string
    orderId: string
    artworkId: string
    artworkTitle: string
    currency: string
    amount: number
    amountDecimal?: string
    royaltyPercent: number
    royaltyPercentDecimal?: string
    rateMechanism: string
    status: BlockchainStepStatus
    settlementTxHash: string | null
    date: string
  }>
  walletSummary: {
    connectedAddress: string | null
    currency: string
    totalBalance: number
    availableBalance: number
    pendingBalance: number
    transactions: ApiWalletTransactionRow[]
  }
  buyerTransactions: ApiTransaction[]
}

export interface ApiAskLog {
  id: string
  artworkId: string
  requesterId: string
  ownerType: ArtworkOwnerType
  contactChannel: string
  contactTarget: string
  prefilledMessage: string
  status: string
  createdAt: string
  artwork: { id: string; title: string; artist: { name: string } }
  requester: { id: string; fullName: string; email: string }
  ownerCollector?: { id: string; fullName: string; email: string } | null
  ownerArtist?: { id: string; name: string } | null
}

export interface ApiActivityLog {
  id: string
  actorId: string | null
  actorRole: string | null
  actorName: string | null
  action: string
  entityType: string
  entityId: string | null
  summary: string
  metadata: Record<string, unknown> | null
  createdAt: string
  actor?: { id: string; fullName: string; email: string; role: string } | null
}
