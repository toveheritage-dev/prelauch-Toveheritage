-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('COLLECTOR', 'BACKOFFICE');

-- CreateEnum
CREATE TYPE "KycStatus" AS ENUM ('NOT_SUBMITTED', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'REQUIRES_REVISION');

-- CreateEnum
CREATE TYPE "ArtworkOwnerType" AS ENUM ('ARTIST', 'COLLECTOR');

-- CreateEnum
CREATE TYPE "AskStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ArtworkStatus" AS ENUM ('AVAILABLE', 'IN_NEGOTIATION', 'SOLD');

-- CreateEnum
CREATE TYPE "CertificateStatus" AS ENUM ('PENDING_ISSUANCE', 'PROCESSING', 'ISSUED', 'VERIFIED');

-- CreateEnum
CREATE TYPE "QuotationCreatorRole" AS ENUM ('COLLECTOR', 'BACKOFFICE');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING_PAYMENT', 'PAYMENT_SUBMITTED', 'PAYMENT_VERIFIED', 'PAYMENT_FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "BlockchainStepStatus" AS ENUM ('PENDING', 'SETTLED', 'SUCCEEDED', 'FAILED_RETRYABLE');

-- CreateEnum
CREATE TYPE "SettlementMode" AS ENUM ('IMMEDIATE', 'MANAGED');

-- CreateEnum
CREATE TYPE "CustodyStatus" AS ENUM ('WITH_ARTIST', 'TOVE_VAULT', 'WITH_COLLECTOR', 'ON_EXHIBITION');

-- CreateEnum
CREATE TYPE "ShippingFeeRecipient" AS ENUM ('SELLER', 'PLATFORM');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "username" TEXT,
    "memberCode" TEXT,
    "passwordHash" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "profilePhoto" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'COLLECTOR',
    "kycStatus" "KycStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
    "kycDocumentUrl" TEXT,
    "kycSelfieUrl" TEXT,
    "kycRevisionNote" TEXT,
    "phoneNumber" TEXT,
    "whatsappLink" TEXT,
    "country" TEXT,
    "stellarPublicKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArtistProfile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "discipline" TEXT,
    "bio" TEXT NOT NULL,
    "artistStatement" TEXT,
    "portraitUrl" TEXT NOT NULL,
    "bannerUrl" TEXT,
    "contactInfo" TEXT,
    "whatsappLink" TEXT,
    "contactNumber" TEXT,
    "stellarPublicKey" TEXT,
    "curatorName" TEXT NOT NULL,
    "curatorPhotoUrl" TEXT NOT NULL,
    "curatorQuote" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ArtistProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Artwork" (
    "id" TEXT NOT NULL,
    "artistId" TEXT NOT NULL,
    "currentOwnerType" "ArtworkOwnerType" NOT NULL DEFAULT 'ARTIST',
    "currentOwnerId" TEXT,
    "title" TEXT NOT NULL,
    "medium" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "dimension" TEXT NOT NULL,
    "uniqueness" TEXT NOT NULL,
    "artMovement" TEXT NOT NULL,
    "priceUsdc" DECIMAL(18,2) NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "storyText" TEXT NOT NULL,
    "detailImages" JSONB NOT NULL DEFAULT '[]',
    "askStatus" "AskStatus" NOT NULL DEFAULT 'ACTIVE',
    "isLockedForTransaction" BOOLEAN NOT NULL DEFAULT false,
    "status" "ArtworkStatus" NOT NULL DEFAULT 'AVAILABLE',
    "custodyStatus" "CustodyStatus" NOT NULL DEFAULT 'WITH_ARTIST',
    "currentLocation" TEXT,
    "lastAcquiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Artwork_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigitalCertificate" (
    "id" TEXT NOT NULL,
    "artworkId" TEXT NOT NULL,
    "certificateId" TEXT NOT NULL,
    "artworkTitleSnapshot" TEXT,
    "artistNameSnapshot" TEXT,
    "currentOwnerNameSnapshot" TEXT,
    "previousOwnerNameSnapshot" TEXT,
    "transactionId" TEXT,
    "ownershipTransferDate" TIMESTAMP(3),
    "tokenStandard" TEXT NOT NULL DEFAULT 'SEP-41',
    "network" TEXT NOT NULL DEFAULT 'Stellar Testnet',
    "contractAddress" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "mintTxHash" TEXT,
    "issueDate" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "issuer" TEXT NOT NULL DEFAULT 'Tove Heritage',
    "status" "CertificateStatus" NOT NULL DEFAULT 'PENDING_ISSUANCE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DigitalCertificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quotation" (
    "id" TEXT NOT NULL,
    "quotationCode" TEXT NOT NULL,
    "artworkId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "sellerId" TEXT,
    "sellerArtistId" TEXT,
    "sellerWalletAddress" TEXT NOT NULL,
    "createdByRole" "QuotationCreatorRole" NOT NULL,
    "status" "QuotationStatus" NOT NULL DEFAULT 'DRAFT',
    "agreedPrice" DECIMAL(18,2) NOT NULL,
    "shippingFee" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "shippingFeeRecipient" "ShippingFeeRecipient" NOT NULL DEFAULT 'SELLER',
    "currency" TEXT NOT NULL DEFAULT 'XLM',
    "artistRoyaltyPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "artistRoyaltyAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "collectorRoyaltyPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "collectorRoyaltyAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "platformFeePercent" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "applicableFees" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "estimatedGasFee" DECIMAL(18,6) NOT NULL DEFAULT 0.0005,
    "totalPayment" DECIMAL(18,2) NOT NULL,
    "breakdownSnapshot" JSONB,
    "isGalleryCollab" BOOLEAN NOT NULL DEFAULT false,
    "galleryName" TEXT,
    "galleryWalletAddress" TEXT,
    "sellerSplitPct" DECIMAL(5,2) NOT NULL DEFAULT 100,
    "gallerySplitPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "settlementMode" "SettlementMode" NOT NULL DEFAULT 'IMMEDIATE',
    "quotationDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expirationDate" TIMESTAMP(3) NOT NULL,
    "additionalTerms" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Quotation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipHistory" (
    "id" TEXT NOT NULL,
    "artworkId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "collectorPosition" INTEGER NOT NULL,
    "previousOwnerLabel" TEXT,
    "fromOwnerName" TEXT,
    "toOwnerName" TEXT,
    "collectorSequence" TEXT,
    "orderId" TEXT,
    "agreedPrice" DECIMAL(18,2),
    "currency" TEXT DEFAULT 'XLM',
    "certificateTxHash" TEXT,
    "transferredAt" TIMESTAMP(3),
    "transactionId" TEXT,
    "baseRoyaltyPercent" DECIMAL(5,2) NOT NULL,
    "currentRoyaltyPercent" DECIMAL(5,2) NOT NULL,
    "reductionPercent" DECIMAL(5,2) NOT NULL,
    "acquiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OwnershipHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "quotationId" TEXT NOT NULL,
    "buyerWallet" TEXT NOT NULL,
    "thEscrowWallet" TEXT NOT NULL,
    "sellerWallet" TEXT NOT NULL,
    "agreedPrice" DECIMAL(18,2) NOT NULL,
    "shippingFee" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "shippingFeeRecipient" "ShippingFeeRecipient" NOT NULL DEFAULT 'SELLER',
    "artistRoyaltyPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "artistRoyaltyAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "collectorRoyaltyPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "collectorRoyaltyAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "platformFeePercent" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "applicableFees" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "estimatedGasFee" DECIMAL(18,6) NOT NULL DEFAULT 0.0005,
    "totalAmount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'XLM',
    "stellarTxHash" TEXT,
    "orderStatus" "OrderStatus" NOT NULL DEFAULT 'PENDING',
    "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "settlementStatus" "BlockchainStepStatus" NOT NULL DEFAULT 'PENDING',
    "settlementTxHash" TEXT,
    "certificateDeliveryStatus" "BlockchainStepStatus" NOT NULL DEFAULT 'PENDING',
    "certificateTxHash" TEXT,
    "completedAt" TIMESTAMP(3),
    "settlementMode" "SettlementMode" NOT NULL DEFAULT 'IMMEDIATE',
    "isGalleryCollab" BOOLEAN NOT NULL DEFAULT false,
    "galleryName" TEXT,
    "galleryWallet" TEXT,
    "sellerSplitPct" DECIMAL(5,2) NOT NULL DEFAULT 100,
    "gallerySplitPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "sellerNetAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "galleryNetAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "blockchainErrorLog" TEXT,
    "royaltyBreakdown" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AskLog" (
    "id" TEXT NOT NULL,
    "artworkId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "ownerType" "ArtworkOwnerType" NOT NULL,
    "ownerCollectorId" TEXT,
    "ownerArtistId" TEXT,
    "contactChannel" TEXT NOT NULL DEFAULT 'WHATSAPP',
    "contactTarget" TEXT NOT NULL,
    "prefilledMessage" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REDIRECTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AskLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "actorRole" TEXT,
    "actorName" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_memberCode_key" ON "User"("memberCode");

-- CreateIndex
CREATE UNIQUE INDEX "User_stellarPublicKey_key" ON "User"("stellarPublicKey");

-- CreateIndex
CREATE INDEX "User_role_kycStatus_idx" ON "User"("role", "kycStatus");

-- CreateIndex
CREATE UNIQUE INDEX "ArtistProfile_slug_key" ON "ArtistProfile"("slug");

-- CreateIndex
CREATE INDEX "Artwork_artistId_status_idx" ON "Artwork"("artistId", "status");

-- CreateIndex
CREATE INDEX "Artwork_currentOwnerId_idx" ON "Artwork"("currentOwnerId");

-- CreateIndex
CREATE INDEX "Artwork_currentOwnerId_currentOwnerType_idx" ON "Artwork"("currentOwnerId", "currentOwnerType");

-- CreateIndex
CREATE INDEX "Artwork_askStatus_isLockedForTransaction_idx" ON "Artwork"("askStatus", "isLockedForTransaction");

-- CreateIndex
CREATE INDEX "Artwork_custodyStatus_idx" ON "Artwork"("custodyStatus");

-- CreateIndex
CREATE UNIQUE INDEX "DigitalCertificate_artworkId_key" ON "DigitalCertificate"("artworkId");

-- CreateIndex
CREATE UNIQUE INDEX "DigitalCertificate_certificateId_key" ON "DigitalCertificate"("certificateId");

-- CreateIndex
CREATE UNIQUE INDEX "DigitalCertificate_mintTxHash_key" ON "DigitalCertificate"("mintTxHash");

-- CreateIndex
CREATE UNIQUE INDEX "Quotation_quotationCode_key" ON "Quotation"("quotationCode");

-- CreateIndex
CREATE INDEX "Quotation_buyerId_status_idx" ON "Quotation"("buyerId", "status");

-- CreateIndex
CREATE INDEX "Quotation_sellerId_status_idx" ON "Quotation"("sellerId", "status");

-- CreateIndex
CREATE INDEX "Quotation_sellerArtistId_status_idx" ON "Quotation"("sellerArtistId", "status");

-- CreateIndex
CREATE INDEX "Quotation_artworkId_status_idx" ON "Quotation"("artworkId", "status");

-- CreateIndex
CREATE INDEX "Quotation_quotationCode_idx" ON "Quotation"("quotationCode");

-- CreateIndex
CREATE INDEX "OwnershipHistory_ownerId_idx" ON "OwnershipHistory"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "OwnershipHistory_artworkId_collectorPosition_key" ON "OwnershipHistory"("artworkId", "collectorPosition");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_orderId_key" ON "Transaction"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_quotationId_key" ON "Transaction"("quotationId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_stellarTxHash_key" ON "Transaction"("stellarTxHash");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_settlementTxHash_key" ON "Transaction"("settlementTxHash");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_certificateTxHash_key" ON "Transaction"("certificateTxHash");

-- CreateIndex
CREATE INDEX "Transaction_quotationId_idx" ON "Transaction"("quotationId");

-- CreateIndex
CREATE INDEX "Transaction_stellarTxHash_idx" ON "Transaction"("stellarTxHash");

-- CreateIndex
CREATE INDEX "Transaction_settlementTxHash_idx" ON "Transaction"("settlementTxHash");

-- CreateIndex
CREATE INDEX "Transaction_paymentStatus_orderStatus_idx" ON "Transaction"("paymentStatus", "orderStatus");

-- CreateIndex
CREATE INDEX "Transaction_settlementStatus_certificateDeliveryStatus_idx" ON "Transaction"("settlementStatus", "certificateDeliveryStatus");

-- CreateIndex
CREATE INDEX "AskLog_artworkId_createdAt_idx" ON "AskLog"("artworkId", "createdAt");

-- CreateIndex
CREATE INDEX "AskLog_requesterId_idx" ON "AskLog"("requesterId");

-- CreateIndex
CREATE INDEX "ActivityLog_entityType_createdAt_idx" ON "ActivityLog"("entityType", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityLog_action_createdAt_idx" ON "ActivityLog"("action", "createdAt");

-- AddForeignKey
ALTER TABLE "Artwork" ADD CONSTRAINT "Artwork_artistId_fkey" FOREIGN KEY ("artistId") REFERENCES "ArtistProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Artwork" ADD CONSTRAINT "Artwork_currentOwnerId_fkey" FOREIGN KEY ("currentOwnerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DigitalCertificate" ADD CONSTRAINT "DigitalCertificate_artworkId_fkey" FOREIGN KEY ("artworkId") REFERENCES "Artwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_artworkId_fkey" FOREIGN KEY ("artworkId") REFERENCES "Artwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quotation" ADD CONSTRAINT "Quotation_sellerArtistId_fkey" FOREIGN KEY ("sellerArtistId") REFERENCES "ArtistProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnershipHistory" ADD CONSTRAINT "OwnershipHistory_artworkId_fkey" FOREIGN KEY ("artworkId") REFERENCES "Artwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OwnershipHistory" ADD CONSTRAINT "OwnershipHistory_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "Quotation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AskLog" ADD CONSTRAINT "AskLog_artworkId_fkey" FOREIGN KEY ("artworkId") REFERENCES "Artwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AskLog" ADD CONSTRAINT "AskLog_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AskLog" ADD CONSTRAINT "AskLog_ownerCollectorId_fkey" FOREIGN KEY ("ownerCollectorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AskLog" ADD CONSTRAINT "AskLog_ownerArtistId_fkey" FOREIGN KEY ("ownerArtistId") REFERENCES "ArtistProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

