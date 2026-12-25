import { z } from 'zod'
import { stellarPublicKeySchema } from './auth.validator'

export const buildSettlementXdrSchema = z
  .object({
    signerPublicKey: stellarPublicKeySchema,
  })
  .strict()

export const confirmBackofficeSettlementSchema = z
  .object({
    txHash: z
      .string()
      .trim()
      .regex(
        /^[a-fA-F0-9]{64}$/,
        'Valid 64-character hexadecimal Stellar transaction hash is required'
      ),
    signerPublicKey: stellarPublicKeySchema.optional(),
  })
  .strict()

export const archiveLegacyOrderSchema = z
  .object({
    reason: z.string().trim().max(300).optional(),
  })
  .strict()

export const backofficeArtworkProvenanceQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  custodyStatus: z
    .enum(['ALL', 'WITH_ARTIST', 'TOVE_VAULT', 'WITH_COLLECTOR', 'ON_EXHIBITION'])
    .optional()
    .default('ALL'),
  ownerType: z.enum(['ALL', 'ARTIST', 'COLLECTOR']).optional().default('ALL'),
})

export const updateArtworkPositionSchema = z
  .object({
    custodyStatus: z.enum([
      'WITH_ARTIST',
      'TOVE_VAULT',
      'WITH_COLLECTOR',
      'ON_EXHIBITION',
    ]),
    currentLocation: z
      .string()
      .trim()
      .min(2, 'Current location description is required')
      .max(200),
  })
  .strict()
