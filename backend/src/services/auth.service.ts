import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { Keypair, StrKey } from '@stellar/stellar-sdk'
import { AppError } from '../utils/AppError'
import { signAccessToken } from '../utils/jwt'
import { prisma } from '../utils/prisma'
import { sanitizeUser } from '../utils/serializers'
import { logActivityAsync } from './audit.service'
import { issueEmailOtp, verifyAndConsumeEmailOtp } from './otp.service'

const USERNAME_FORMAT_REGEX = /^[a-z0-9._-]{3,30}$/
const FREIGHTER_CHALLENGE_TTL_MS = 5 * 60 * 1000
const SEP53_MESSAGE_PREFIX = Buffer.from('Stellar Signed Message:\n', 'utf8')

interface FreighterChallengeRecord {
  publicKey: string
  message: string
  expiresAt: number
}

const freighterChallengeStore = new Map<string, FreighterChallengeRecord>()

function pruneExpiredFreighterChallenges(now = Date.now()) {
  for (const [key, entry] of freighterChallengeStore.entries()) {
    if (entry.expiresAt <= now) {
      freighterChallengeStore.delete(key)
    }
  }
}

function decodeStellarSignatureBytes(rawSignature: string): Buffer | null {
  const clean = rawSignature.trim()
  if (!clean) return null

  if (/^[0-9a-fA-F]{128}$/.test(clean)) {
    const hexBuf = Buffer.from(clean, 'hex')
    return hexBuf.length === 64 ? hexBuf : null
  }

  const b64Buf = Buffer.from(clean, 'base64')
  return b64Buf.length === 64 ? b64Buf : null
}

/** Computes the SEP-53 SHA-256 digest expected from Freighter `signMessage`. */
export function buildSep53MessageDigest(message: string): Buffer {
  return createHash('sha256')
    .update(Buffer.concat([SEP53_MESSAGE_PREFIX, Buffer.from(message, 'utf8')]))
    .digest()
}

export async function checkUsernameAvailability(
  rawUsername: string,
  excludeUserId?: string
): Promise<{ available: boolean; valid: boolean; username: string }> {
  const normalized = rawUsername.trim().replace(/^@+/, '').toLowerCase()
  if (!USERNAME_FORMAT_REGEX.test(normalized)) {
    return { available: false, valid: false, username: normalized }
  }

  const existing = await prisma.user.findFirst({
    where: {
      username: { equals: normalized, mode: 'insensitive' },
      ...(excludeUserId ? { NOT: { id: excludeUserId } } : {}),
    },
    select: { id: true },
  })

  return {
    available: !existing,
    valid: true,
    username: normalized,
  }
}

export async function registerUser(input: {
  username: string
  email: string
  password: string
  fullName?: string
  country?: string
  phoneNumber?: string
  whatsappLink?: string
  role?: 'COLLECTOR'
}) {
  const cleanUsername = input.username.trim().replace(/^@+/, '').toLowerCase()
  const cleanEmail = input.email.trim().toLowerCase()

  const existingByEmail = await prisma.user.findUnique({
    where: { email: cleanEmail },
    select: { id: true, emailVerified: true },
  })

  if (existingByEmail && existingByEmail.emailVerified) {
    throw new AppError('Email is already registered', 409, 'EMAIL_ALREADY_EXISTS')
  }

  const existingByUsername = await prisma.user.findFirst({
    where: {
      username: { equals: cleanUsername, mode: 'insensitive' },
      ...(existingByEmail ? { NOT: { id: existingByEmail.id } } : {}),
    },
    select: { id: true },
  })

  if (existingByUsername) {
    throw new AppError('This username is already taken.', 409, 'USERNAME_IN_USE')
  }

  const passwordHash = await bcrypt.hash(input.password, 10)

  const user = existingByEmail
    ? await prisma.user.update({
        where: { id: existingByEmail.id },
        data: {
          username: cleanUsername,
          fullName: cleanUsername,
          passwordHash,
          country: input.country,
          phoneNumber: input.phoneNumber,
          whatsappLink: input.whatsappLink,
          emailVerified: false,
        },
      })
    : await prisma.user.create({
        data: {
          email: cleanEmail,
          emailVerified: false,
          username: cleanUsername,
          passwordHash,
          fullName: cleanUsername,
          country: input.country,
          phoneNumber: input.phoneNumber,
          whatsappLink: input.whatsappLink,
          role: 'COLLECTOR',
          kycStatus: 'NOT_SUBMITTED',
        },
      })

  await issueEmailOtp({
    purpose: 'REGISTER',
    targetEmail: user.email,
    userId: user.id,
    username: user.username,
    enforceCooldown: false,
  })

  logActivityAsync({
    actorId: user.id,
    actorRole: user.role,
    actorName: user.username || user.email,
    action: 'USER_REGISTERED_PENDING_EMAIL_OTP',
    entityType: 'USER',
    entityId: user.id,
    summary: `Registration OTP sent to @${user.username || cleanUsername} (${user.email})`,
  })

  return {
    requiresVerification: true,
    email: user.email,
    username: user.username || cleanUsername,
    message: 'A 6-digit verification code has been sent to your email.',
  }
}

export async function verifyRegistrationEmail(input: {
  email: string
  code: string
}) {
  const cleanEmail = input.email.trim().toLowerCase()
  const existing = await prisma.user.findUnique({
    where: { email: cleanEmail },
  })

  if (!existing) {
    throw new AppError('Account not found for this email.', 404, 'USER_NOT_FOUND')
  }

  if (existing.emailVerified) {
    throw new AppError(
      'Email is already verified. Please log in.',
      400,
      'EMAIL_ALREADY_VERIFIED'
    )
  }

  await verifyAndConsumeEmailOtp({
    purpose: 'REGISTER',
    targetEmail: cleanEmail,
    code: input.code,
    expectedUserId: existing.id,
  })

  const verifiedUser = await prisma.user.update({
    where: { id: existing.id },
    data: { emailVerified: true },
  })

  logActivityAsync({
    actorId: verifiedUser.id,
    actorRole: verifiedUser.role,
    actorName: verifiedUser.username || verifiedUser.email,
    action: 'USER_EMAIL_VERIFIED',
    entityType: 'USER',
    entityId: verifiedUser.id,
    summary: `Email verified for @${verifiedUser.username || verifiedUser.email.split('@')[0]} (${verifiedUser.email})`,
  })

  const token = signAccessToken({
    sub: verifiedUser.id,
    email: verifiedUser.email,
    role: verifiedUser.role,
  })

  return {
    user: sanitizeUser(verifiedUser),
    token,
  }
}

export async function resendRegistrationCode(input: { email: string }) {
  const cleanEmail = input.email.trim().toLowerCase()
  const existing = await prisma.user.findUnique({
    where: { email: cleanEmail },
    select: { id: true, email: true, username: true, emailVerified: true },
  })

  if (!existing) {
    throw new AppError('Account not found for this email.', 404, 'USER_NOT_FOUND')
  }

  if (existing.emailVerified) {
    throw new AppError(
      'This email is already verified. Please log in.',
      400,
      'EMAIL_ALREADY_VERIFIED'
    )
  }

  const { cooldownSeconds } = await issueEmailOtp({
    purpose: 'REGISTER',
    targetEmail: existing.email,
    userId: existing.id,
    username: existing.username,
    enforceCooldown: true,
  })

  return {
    sent: true,
    email: existing.email,
    cooldownSeconds,
  }
}

export async function loginUser(input: { email: string; password: string }) {
  const user = await prisma.user.findUnique({
    where: { email: input.email.trim().toLowerCase() },
  })

  if (!user) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS')
  }

  const passwordValid = await bcrypt.compare(input.password, user.passwordHash)
  if (!passwordValid) {
    throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS')
  }

  if (!user.emailVerified) {
    await issueEmailOtp({
      purpose: 'REGISTER',
      targetEmail: user.email,
      userId: user.id,
      username: user.username,
      enforceCooldown: true,
    }).catch(() => {
      // Allow clean redirect to verification screen even within 60s resend cooldown
    })

    return {
      requiresVerification: true,
      email: user.email,
      username: user.username,
      message: 'Please verify your email with the 6-digit code sent to your inbox.',
    }
  }

  const token = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  })

  logActivityAsync({
    actorId: user.id,
    actorRole: user.role,
    actorName: user.username || user.fullName,
    action: 'USER_LOGIN',
    entityType: 'USER',
    entityId: user.id,
    summary: `Authenticated session started for ${user.email}`,
  })

  return {
    user: sanitizeUser(user),
    token,
  }
}

export async function createFreighterChallenge(rawPublicKey: string) {
  const publicKey = rawPublicKey.trim().toUpperCase()
  if (!StrKey.isValidEd25519PublicKey(publicKey)) {
    throw new AppError(
      'Invalid Stellar public key format (expected G... 56 chars)',
      400,
      'INVALID_STELLAR_KEY'
    )
  }

  const user = await prisma.user.findUnique({
    where: { stellarPublicKey: publicKey },
    select: {
      id: true,
      emailVerified: true,
    },
  })

  if (!user) {
    throw new AppError(
      'No account is bound to this Stellar wallet. Please sign in with email and bind your wallet in My Account first.',
      404,
      'WALLET_NOT_BOUND'
    )
  }

  if (!user.emailVerified) {
    throw new AppError(
      'Please verify your account email before signing in with Freighter.',
      403,
      'EMAIL_NOT_VERIFIED'
    )
  }

  pruneExpiredFreighterChallenges()

  const nonce = randomBytes(32).toString('hex')
  const issuedAt = new Date().toISOString()
  const message = `Sign in to Tove Heritage\nWallet: ${publicKey}\nNonce: ${nonce}\nIssued At: ${issuedAt}`

  freighterChallengeStore.set(nonce, {
    publicKey,
    message,
    expiresAt: Date.now() + FREIGHTER_CHALLENGE_TTL_MS,
  })

  return {
    nonce,
    message,
  }
}

export async function verifyFreighterChallenge(input: {
  publicKey: string
  nonce: string
  signature: string
}) {
  const publicKey = input.publicKey.trim().toUpperCase()
  const nonce = input.nonce.trim().toLowerCase()

  pruneExpiredFreighterChallenges()

  const entry = freighterChallengeStore.get(nonce)
  // Consume single-use challenge immediately regardless of verification outcome
  freighterChallengeStore.delete(nonce)

  if (!entry || entry.publicKey !== publicKey || entry.expiresAt <= Date.now()) {
    throw new AppError(
      'Freighter login challenge has expired or is invalid. Please try again.',
      401,
      'CHALLENGE_EXPIRED'
    )
  }

  const sigBytes = decodeStellarSignatureBytes(input.signature)
  if (!sigBytes) {
    throw new AppError('Invalid cryptographic signature format.', 401, 'INVALID_SIGNATURE')
  }

  let signatureValid = false
  try {
    const keypair = Keypair.fromPublicKey(publicKey)
    const digest = buildSep53MessageDigest(entry.message)
    signatureValid = keypair.verify(digest, sigBytes)
  } catch {
    signatureValid = false
  }

  if (!signatureValid) {
    throw new AppError('Freighter signature verification failed.', 401, 'INVALID_SIGNATURE')
  }

  const user = await prisma.user.findUnique({
    where: { stellarPublicKey: publicKey },
  })

  if (!user) {
    throw new AppError(
      'No account is bound to this Stellar wallet. Please sign in with email and bind your wallet in My Account first.',
      404,
      'WALLET_NOT_BOUND'
    )
  }

  if (!user.emailVerified) {
    throw new AppError(
      'Please verify your account email before signing in with Freighter.',
      403,
      'EMAIL_NOT_VERIFIED'
    )
  }

  const token = signAccessToken({
    sub: user.id,
    email: user.email,
    role: user.role,
  })

  logActivityAsync({
    actorId: user.id,
    actorRole: user.role,
    actorName: user.username || user.fullName,
    action: 'USER_LOGIN_FREIGHTER',
    entityType: 'USER',
    entityId: user.id,
    summary: `Authenticated session started via Freighter (${publicKey.slice(0, 6)}...${publicKey.slice(-4)})`,
  })

  return {
    user: sanitizeUser(user),
    token,
  }
}

export async function getCurrentUserProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      _count: {
        select: {
          ownedArtworks: true,
          buyerQuotations: true,
          sellerQuotations: true,
        },
      },
    },
  })

  if (!user) {
    throw new AppError('User account not found', 404, 'USER_NOT_FOUND')
  }

  return sanitizeUser(user)
}
