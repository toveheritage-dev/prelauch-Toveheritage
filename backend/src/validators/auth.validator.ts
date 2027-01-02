import { StrKey } from '@stellar/stellar-sdk'
import { z } from 'zod'

export const stellarPublicKeySchema = z
  .string()
  .trim()
  .transform((val) => val.toUpperCase())
  .refine(
    (val) => StrKey.isValidEd25519PublicKey(val),
    'Invalid Stellar public key format (expected G... 56 chars)'
  )

export const usernameValueSchema = z
  .string()
  .trim()
  .transform((val) => val.replace(/^@+/, '').toLowerCase())
  .pipe(
    z
      .string()
      .regex(
        /^[a-z0-9._-]{3,30}$/,
        'Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens (no spaces)'
      )
  )

export const registerSchema = z.object({
  username: usernameValueSchema,
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password too long'),
  fullName: z.string().trim().max(120).optional(),
  country: z.string().trim().min(2).max(80).optional(),
  phoneNumber: z.string().trim().min(5).max(40).optional(),
  whatsappLink: z.string().trim().min(5).max(300).optional(),
  // MVP v1.0: Public signup is strictly Collector-only (Artists are managed non-platform records by Backoffice).
  role: z.literal('COLLECTOR').optional().default('COLLECTOR'),
})

export const checkUsernameQuerySchema = z.object({
  username: z.string().trim().max(60).optional().default(''),
})

export const verifyEmailOtpSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification code must be 6 digits'),
})

export const resendVerificationCodeSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
})

export const requestEmailChangeSchema = z.object({
  newEmail: z.string().trim().email('Please enter a valid email address').toLowerCase(),
})

export const verifyEmailChangeSchema = z.object({
  newEmail: z.string().trim().email('Valid email is required').toLowerCase(),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Verification code must be 6 digits'),
})

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
})

export const freighterChallengeSchema = z.object({
  publicKey: stellarPublicKeySchema,
})

export const freighterVerifySchema = z.object({
  publicKey: stellarPublicKeySchema,
  nonce: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{64}$/i, 'Invalid Freighter challenge nonce'),
  signature: z
    .string()
    .trim()
    .min(32, 'Cryptographic signature is required')
    .max(512, 'Invalid cryptographic signature length'),
})
