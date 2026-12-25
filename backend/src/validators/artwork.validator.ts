import { z } from 'zod'

export const listArtworksQuerySchema = z.object({
  search: z.string().trim().optional(),
  artistId: z.string().trim().optional(),
  artistSlug: z.string().trim().optional(),
  status: z.enum(['AVAILABLE', 'IN_NEGOTIATION', 'SOLD']).optional(),
  askStatus: z.enum(['ACTIVE', 'INACTIVE']).optional(),
})

const certificateInputSchema = z.object({
  certificateId: z.string().trim().min(3),
  tokenStandard: z.string().trim().default('SEP-41'),
  network: z.string().trim().default('Stellar Testnet'),
  contractAddress: z.string().trim().optional(),
  tokenId: z.string().trim().min(1),
  issueDate: z.coerce.date().optional(),
  issuer: z.string().trim().default('Tove Heritage'),
  status: z
    .enum(['PENDING_ISSUANCE', 'PROCESSING', 'ISSUED', 'VERIFIED'])
    .default('PENDING_ISSUANCE'),
})

export const createArtworkSchema = z.object({
  artistId: z.string().trim().min(1),
  currentOwnerType: z.enum(['ARTIST', 'COLLECTOR']).default('ARTIST'),
  currentOwnerId: z.string().trim().min(1).nullable().optional(),
  title: z.string().trim().min(2).max(200),
  medium: z.string().trim().min(2).max(150),
  year: z.coerce.number().int().min(1000).max(2100),
  dimension: z.string().trim().min(2).max(120),
  uniqueness: z.string().trim().min(2).max(150),
  artMovement: z.string().trim().min(2).max(150),
  priceUsdc: z.coerce.number().min(0).default(0),
  imageUrl: z.string().trim().min(1),
  storyText: z.string().trim().min(10),
  detailImages: z.array(z.string().trim()).optional(),
  storyImages: z.array(z.string().trim()).optional(),
  askStatus: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  status: z.enum(['AVAILABLE', 'IN_NEGOTIATION', 'SOLD']).default('AVAILABLE'),
  certificate: certificateInputSchema.optional(),
})

export const updateArtworkSchema = z
  .object({
    artistId: z.string().trim().min(1).optional(),
    currentOwnerType: z.enum(['ARTIST', 'COLLECTOR']).optional(),
    currentOwnerId: z.string().trim().min(1).nullable().optional(),
    title: z.string().trim().min(2).max(200).optional(),
    medium: z.string().trim().min(2).max(150).optional(),
    year: z.coerce.number().int().min(1000).max(2100).optional(),
    dimension: z.string().trim().min(2).max(120).optional(),
    uniqueness: z.string().trim().min(2).max(150).optional(),
    artMovement: z.string().trim().min(2).max(150).optional(),
    priceUsdc: z.coerce.number().min(0).optional(),
    imageUrl: z.string().trim().min(1).optional(),
    storyText: z.string().trim().min(10).optional(),
    detailImages: z.array(z.string().trim()).optional(),
    storyImages: z.array(z.string().trim()).optional(),
    askStatus: z.enum(['ACTIVE', 'INACTIVE']).optional(),
    status: z.enum(['AVAILABLE', 'IN_NEGOTIATION', 'SOLD']).optional(),
    certificate: certificateInputSchema.partial().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one artwork field must be provided for update',
  })
