import { z } from 'zod'
import { stellarPublicKeySchema } from './auth.validator'

export const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    profilePhoto: z.string().trim().min(3).max(500).optional(),
    country: z.string().trim().min(2).max(80).optional(),
    phoneNumber: z.string().trim().min(5).max(40).optional(),
    whatsappLink: z.string().trim().min(5).max(300).optional(),
    stellarPublicKey: z.union([stellarPublicKeySchema, z.literal(''), z.null()]).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided',
  })

export const submitKycSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  profilePhoto: z.string().trim().min(3).max(500).optional(),
  country: z.string().trim().min(2).max(80).optional(),
  phoneNumber: z.string().trim().min(5).max(40).optional(),
  whatsappLink: z.string().trim().min(5).max(300).optional(),
  stellarPublicKey: z.union([stellarPublicKeySchema, z.literal(''), z.null()]).optional(),
  kycDocumentUrl: z.string().trim().min(3, 'KYC document URL or file reference is required'),
  kycSelfieUrl: z.string().trim().min(3).optional(),
})

export const kycApprovalSchema = z
  .object({
    status: z.enum(['VERIFIED', 'REJECTED', 'REQUIRES_REVISION']),
    kycRevisionNote: z.string().trim().max(500).optional(),
  })
  .refine(
    (data) =>
      data.status === 'VERIFIED' ||
      Boolean(data.kycRevisionNote && data.kycRevisionNote.length >= 4),
    {
      message: 'A revision or rejection note is required when declining or requesting revision',
      path: ['kycRevisionNote'],
    }
  )

export const kycQueueQuerySchema = z.object({
  kycStatus: z
    .enum([
      'NOT_SUBMITTED',
      'UNDER_REVIEW',
      'VERIFIED',
      'REJECTED',
      'REQUIRES_REVISION',
    ])
    .optional(),
  role: z.enum(['COLLECTOR', 'BACKOFFICE']).optional(),
  search: z.string().trim().max(120).optional(),
})

export const collectorProfileUpdateSchema = z
  .object({
    profilePhoto: z.string().trim().min(3).max(2_000_000).optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    phoneNumber: z.string().trim().min(5).max(40).optional(),
    whatsappLink: z.string().trim().min(5).max(300).optional(),
    contactLink: z.string().trim().min(5).max(300).optional(),
    country: z.string().trim().min(2).max(80).optional(),
    kycDocumentUrl: z.string().trim().min(3).max(2_000_000).optional(),
    kycSelfieUrl: z.string().trim().min(3).max(2_000_000).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one editable profile field must be provided',
  })

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters')
      .max(100),
    confirmPassword: z.string().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.confirmPassword === undefined || data.newPassword === data.confirmPassword,
    {
      message: 'New password and confirmation do not match',
      path: ['confirmPassword'],
    }
  )

export const lookupCollectorQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .min(1, 'Enter a buyer username, email, or Stellar address')
    .max(120),
  artworkId: z.string().trim().max(120).optional(),
})

export const searchBuyersQuerySchema = z.object({
  q: z.string().trim().max(120).optional().default(''),
  artworkId: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(30).optional().default(12),
})

function isValidCollectorContactLink(value: string): boolean {
  if (value === '') return true
  if (/\s/.test(value)) return false
  try {
    const parsed = new URL(value)
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'wa.me' || parsed.hostname === 't.me') &&
      parsed.pathname.replace(/\//g, '').length > 0
    )
  } catch {
    return false
  }
}

export const profileUpdateSchema = z
  .object({
    username: z
      .string()
      .trim()
      .regex(
        /^[a-z0-9._-]{3,30}$/,
        'Username must be 3–30 characters using lowercase letters, numbers, dots, underscores, or hyphens'
      )
      .optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email('Please enter a valid email address')
      .max(160)
      .optional(),
    contactLink: z
      .preprocess(
        (val) => (val === null ? '' : typeof val === 'string' ? val.trim() : val),
        z
          .string()
          .max(300)
          .refine(isValidCollectorContactLink, {
            message:
              'Contact link must start with https://wa.me/ or https://t.me/ (or leave empty to clear)',
          })
      )
      .optional(),
    whatsappLink: z
      .preprocess(
        (val) => (val === null ? '' : typeof val === 'string' ? val.trim() : val),
        z
          .string()
          .max(300)
          .refine(isValidCollectorContactLink, {
            message:
              'Contact link must start with https://wa.me/ or https://t.me/ (or leave empty to clear)',
          })
      )
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided',
  })
