import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import type { OtpPurpose } from '@prisma/client'
import { AppError } from '../utils/AppError'
import { prisma } from '../utils/prisma'
import { sendOtpEmail } from './mailService'

const OTP_TTL_MS = 10 * 60 * 1000 // 10 minutes
const OTP_COOLDOWN_MS = 60 * 1000 // 60 seconds
const OTP_MAX_ATTEMPTS = 5

function generateSixDigitOtp(): string {
  return randomInt(100000, 1000000).toString()
}

function hashOtpCode(purpose: OtpPurpose, targetEmail: string, code: string): string {
  return createHash('sha256')
    .update(`${purpose}:${targetEmail.trim().toLowerCase()}:${code.trim()}`)
    .digest('hex')
}

function safeHashesEqual(expectedHex: string, candidateHex: string): boolean {
  const bufA = Buffer.from(expectedHex, 'hex')
  const bufB = Buffer.from(candidateHex, 'hex')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

/**
 * Generates a SHA-256-hashed 6-digit OTP bound to purpose + normalized email,
 * enforces a 60s resend cooldown when requested, and dispatches via mailService.
 */
export async function issueEmailOtp(params: {
  purpose: OtpPurpose
  targetEmail: string
  userId?: string | null
  username?: string | null
  enforceCooldown?: boolean
}): Promise<{ expiresAt: Date; cooldownSeconds: number }> {
  const normalizedEmail = params.targetEmail.trim().toLowerCase()
  const now = new Date()

  if (params.enforceCooldown) {
    const existing = await prisma.emailOtpChallenge.findUnique({
      where: {
        purpose_targetEmail: {
          purpose: params.purpose,
          targetEmail: normalizedEmail,
        },
      },
      select: { lastSentAt: true },
    })

    if (existing) {
      const elapsedMs = now.getTime() - existing.lastSentAt.getTime()
      if (elapsedMs < OTP_COOLDOWN_MS) {
        const waitSeconds = Math.max(1, Math.ceil((OTP_COOLDOWN_MS - elapsedMs) / 1000))
        throw new AppError(
          `Please wait ${waitSeconds}s before requesting another verification code.`,
          429,
          'OTP_RESEND_COOLDOWN'
        )
      }
    }
  }

  const code = generateSixDigitOtp()
  const codeHash = hashOtpCode(params.purpose, normalizedEmail, code)
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS)

  await prisma.emailOtpChallenge.upsert({
    where: {
      purpose_targetEmail: {
        purpose: params.purpose,
        targetEmail: normalizedEmail,
      },
    },
    update: {
      userId: params.userId ?? null,
      codeHash,
      expiresAt,
      attempts: 0,
      lastSentAt: now,
    },
    create: {
      userId: params.userId ?? null,
      purpose: params.purpose,
      targetEmail: normalizedEmail,
      codeHash,
      expiresAt,
      attempts: 0,
      lastSentAt: now,
    },
  })

  await sendOtpEmail({
    toEmail: normalizedEmail,
    code,
    purpose: params.purpose,
    username: params.username,
  })

  return { expiresAt, cooldownSeconds: 60 }
}

/**
 * Verifies a 6-digit OTP using constant-time SHA-256 comparison, enforces 10m expiry
 * and 5-attempt lockout, and immediately deletes the OTP challenge on completion or lockout.
 */
export async function verifyAndConsumeEmailOtp(params: {
  purpose: OtpPurpose
  targetEmail: string
  code: string
  expectedUserId?: string
}): Promise<{ userId: string | null }> {
  const normalizedEmail = params.targetEmail.trim().toLowerCase()
  const cleanCode = params.code.trim()

  const challenge = await prisma.emailOtpChallenge.findUnique({
    where: {
      purpose_targetEmail: {
        purpose: params.purpose,
        targetEmail: normalizedEmail,
      },
    },
  })

  if (!challenge) {
    throw new AppError(
      'No active verification code found. Please request a new code.',
      400,
      'OTP_NOT_FOUND'
    )
  }

  if (
    params.expectedUserId &&
    challenge.userId &&
    challenge.userId !== params.expectedUserId
  ) {
    throw new AppError(
      'Verification session mismatch. Request a new code.',
      403,
      'OTP_USER_MISMATCH'
    )
  }

  if (challenge.expiresAt <= new Date()) {
    await prisma.emailOtpChallenge
      .delete({ where: { id: challenge.id } })
      .catch(() => {})
    throw new AppError(
      'Verification code has expired. Please request a new code.',
      400,
      'OTP_EXPIRED'
    )
  }

  if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
    await prisma.emailOtpChallenge
      .delete({ where: { id: challenge.id } })
      .catch(() => {})
    throw new AppError(
      'Too many invalid attempts. Please request a new verification code.',
      429,
      'OTP_MAX_ATTEMPTS'
    )
  }

  const candidateHash = hashOtpCode(params.purpose, normalizedEmail, cleanCode)
  const matched = safeHashesEqual(challenge.codeHash, candidateHash)

  if (!matched) {
    const nextAttempts = challenge.attempts + 1
    if (nextAttempts >= OTP_MAX_ATTEMPTS) {
      await prisma.emailOtpChallenge
        .delete({ where: { id: challenge.id } })
        .catch(() => {})
      throw new AppError(
        'Too many invalid attempts. Please request a new verification code.',
        429,
        'OTP_MAX_ATTEMPTS'
      )
    }

    await prisma.emailOtpChallenge.update({
      where: { id: challenge.id },
      data: { attempts: nextAttempts },
    })

    throw new AppError(
      `Invalid verification code (${OTP_MAX_ATTEMPTS - nextAttempts} attempt(s) remaining).`,
      400,
      'OTP_INVALID'
    )
  }

  await prisma.emailOtpChallenge.delete({ where: { id: challenge.id } })
  return { userId: challenge.userId }
}
