import { z } from 'zod'
import { stellarPublicKeySchema } from './auth.validator'

export const askArtworkSchema = z.object({
  message: z.string().trim().max(600).optional(),
  preferredChannel: z.enum(['WHATSAPP', 'TELEGRAM']).optional().default('WHATSAPP'),
})

export const toggleAskSchema = z.object({
  askStatus: z.enum(['ACTIVE', 'INACTIVE']),
})

export const previewQuotationBreakdownSchema = z
  .object({
    artworkId: z.string().trim().min(1, 'Artwork ID is required'),
    agreedPrice: z.coerce.number().positive('Artwork price must be greater than zero'),
    shippingFee: z.coerce
      .number()
      .min(0, 'Shipping fee cannot be negative')
      .max(100_000_000)
      .default(0),
    shippingFeeRecipient: z.enum(['SELLER', 'PLATFORM']).default('SELLER'),
    currency: z.enum(['XLM', 'USDC']).default('XLM'),
    isGalleryCollab: z.boolean().default(false),
    sellerSplitPct: z.coerce.number().min(0).max(100).default(100),
    gallerySplitPct: z.coerce.number().min(0).max(100).default(0),
    settlementMode: z.enum(['IMMEDIATE', 'MANAGED']).default('IMMEDIATE'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.isGalleryCollab &&
      Math.abs((data.sellerSplitPct ?? 100) + (data.gallerySplitPct ?? 0) - 100) > 0.01
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Seller and Gallery revenue split percentages must total 100%',
        path: ['gallerySplitPct'],
      })
    }
  })

// Smart contract determines all Artist Royalty, Collector Royalty, and Platform Fee values automatically.
// Manual fee/royalty/shipping inputs are excluded by strict validation.
const baseQuotationFields = {
  artworkId: z.string().trim().min(1, 'Artwork ID is required'),
  buyerId: z.string().trim().min(1).optional(),
  buyerEmail: z.string().trim().email('Valid buyer email is required').toLowerCase().optional(),
  agreedPrice: z.coerce.number().positive('Agreed artwork price must be greater than zero'),
  shippingFee: z.coerce
    .number()
    .min(0, 'Shipping fee cannot be negative')
    .max(100_000_000)
    .default(0),
  shippingFeeRecipient: z.enum(['SELLER', 'PLATFORM']).default('SELLER'),
  currency: z.enum(['XLM', 'USDC']).default('XLM'),
  isGalleryCollab: z.boolean().default(false),
  galleryName: z.string().trim().max(120).optional().or(z.literal('')),
  galleryWalletAddress: z.string().trim().optional().or(z.literal('')),
  sellerSplitPct: z.coerce.number().min(0).max(100).default(100),
  gallerySplitPct: z.coerce.number().min(0).max(100).default(0),
  settlementMode: z.enum(['IMMEDIATE', 'MANAGED']).default('IMMEDIATE'),
  expirationDate: z.coerce.date().optional(),
  additionalTerms: z.string().trim().max(2000).optional(),
  notes: z.string().trim().max(1000).optional(),
  status: z.enum(['DRAFT', 'SENT']).optional(),
  sendImmediately: z.boolean().default(true),
}

function validateQuotationBusinessRules(
  data: {
    buyerId?: string
    buyerEmail?: string
    isGalleryCollab: boolean
    galleryName?: string
    galleryWalletAddress?: string
    sellerSplitPct: number
    gallerySplitPct: number
    settlementMode: 'IMMEDIATE' | 'MANAGED'
  },
  ctx: z.RefinementCtx
) {
  if (!data.buyerId && !data.buyerEmail) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Either buyerId or buyerEmail must be provided',
      path: ['buyerEmail'],
    })
  }

  const trimmedGalleryWallet = data.galleryWalletAddress?.trim() || ''
  if (trimmedGalleryWallet) {
    const parsedWallet = stellarPublicKeySchema.safeParse(trimmedGalleryWallet)
    if (!parsedWallet.success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Gallery Stellar Wallet must be a valid G... public key',
        path: ['galleryWalletAddress'],
      })
    }
  }

  if (data.isGalleryCollab) {
    if (!data.galleryName || data.galleryName.trim().length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Gallery Name is required when Gallery Collaboration is enabled',
        path: ['galleryName'],
      })
    }
    if (Math.abs(data.sellerSplitPct + data.gallerySplitPct - 100) > 0.01) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Seller Split % and Gallery Split % must sum to exactly 100%',
        path: ['gallerySplitPct'],
      })
    }
    if (data.settlementMode === 'IMMEDIATE' && !trimmedGalleryWallet) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Gallery Stellar Wallet is required for Immediate Settlement when Gallery Collaboration is enabled',
        path: ['galleryWalletAddress'],
      })
    }
  }
}

export const collectorCreateQuotationSchema = z
  .object(baseQuotationFields)
  .strict()
  .superRefine(validateQuotationBusinessRules)

export const backofficeCreateQuotationSchema = z
  .object({
    ...baseQuotationFields,
    sellerWalletAddress: stellarPublicKeySchema.optional(),
  })
  .strict()
  .superRefine(validateQuotationBusinessRules)

export const unifiedCreateQuotationSchema = z
  .object({
    ...baseQuotationFields,
    sellerWalletAddress: stellarPublicKeySchema.optional(),
  })
  .strict()
  .superRefine(validateQuotationBusinessRules)

export const manageQuotationSchema = z
  .object({
    action: z.enum(['SEND', 'CANCEL', 'UPDATE_DRAFT']).default('SEND'),
    artworkId: z.string().trim().min(1).optional(),
    buyerId: z.string().trim().min(1).optional(),
    buyerEmail: z.string().trim().email('Valid buyer email is required').toLowerCase().optional(),
    agreedPrice: z.coerce.number().positive().optional(),
    shippingFee: z.coerce.number().min(0).max(100_000_000).optional(),
    shippingFeeRecipient: z.enum(['SELLER', 'PLATFORM']).optional(),
    currency: z.enum(['XLM', 'USDC']).optional(),
    expirationDate: z.coerce.date().optional(),
    additionalTerms: z.string().trim().max(2000).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict()

export const respondQuotationSchema = z
  .object({
    decision: z.enum(['ACCEPTED', 'REJECTED']),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict()
