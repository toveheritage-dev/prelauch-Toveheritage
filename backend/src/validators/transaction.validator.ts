import { z } from 'zod'
import { stellarPublicKeySchema } from './auth.validator'

export const initiateTransactionSchema = z
  .object({
    quotationId: z.string().trim().min(1, 'Quotation ID is required'),
    buyerWallet: stellarPublicKeySchema.optional(),
  })
  .strict()

export const verifyPaymentSchema = z
  .object({
    quotationId: z.string().trim().min(1, 'Quotation ID is required'),
    txHash: z
      .string()
      .trim()
      .regex(
        /^[a-fA-F0-9]{64}$/,
        'Valid 64-character hexadecimal Stellar transaction hash is required'
      ),
  })
  .strict()

export const confirmEscrowSchema = z
  .object({
    stellarTxHash: z
      .string()
      .trim()
      .regex(/^[a-fA-F0-9]{64}$/, 'Valid 64-character Stellar transaction hash is required'),
  })
  .strict()
