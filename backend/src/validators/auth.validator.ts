import { z } from 'zod'

export const stellarPublicKeySchema = z
  .string()
  .trim()
  .regex(/^G[A-Z2-7]{55}$/, 'Invalid Stellar public key format (expected G... 56 chars)')

export const registerSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password too long'),
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  country: z.string().trim().min(2).max(80).optional(),
  phoneNumber: z.string().trim().min(5).max(40).optional(),
  whatsappLink: z.string().trim().min(5).max(300).optional(),
  // MVP v1.0: Public signup is strictly Collector-only (Artists are managed non-platform records by Backoffice).
  role: z.literal('COLLECTOR').optional().default('COLLECTOR'),
})

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
})
