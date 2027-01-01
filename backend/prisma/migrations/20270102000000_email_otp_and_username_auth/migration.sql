-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('REGISTER', 'CHANGE_EMAIL');

-- AlterTable: Add emailVerified cleanly and mark existing accounts verified
ALTER TABLE "User" ADD COLUMN "emailVerified" BOOLEAN NOT NULL DEFAULT false;
UPDATE "User" SET "emailVerified" = true WHERE "emailVerified" = false;

-- CreateTable: EmailOtpChallenge
CREATE TABLE "EmailOtpChallenge" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "purpose" "OtpPurpose" NOT NULL,
    "targetEmail" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailOtpChallenge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailOtpChallenge_purpose_targetEmail_key" ON "EmailOtpChallenge"("purpose", "targetEmail");

-- CreateIndex
CREATE INDEX "EmailOtpChallenge_targetEmail_purpose_idx" ON "EmailOtpChallenge"("targetEmail", "purpose");

-- CreateIndex
CREATE INDEX "EmailOtpChallenge_userId_idx" ON "EmailOtpChallenge"("userId");

-- AddForeignKey
ALTER TABLE "EmailOtpChallenge" ADD CONSTRAINT "EmailOtpChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
