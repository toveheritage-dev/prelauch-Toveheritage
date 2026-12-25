import { z } from 'zod'

export const createArtistSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9-]+$/, 'Slug may contain only lowercase letters, numbers, and hyphens')
    .optional(),
  name: z.string().trim().min(2).max(120),
  discipline: z.string().trim().max(150).optional(),
  bio: z.string().trim().min(10).max(5000),
  artistStatement: z.string().trim().max(4000).optional(),
  portraitUrl: z.string().trim().min(1),
  bannerUrl: z.string().trim().optional(),
  contactInfo: z.string().trim().max(500).optional(),
  whatsappLink: z.string().trim().max(300).optional(),
  contactNumber: z.string().trim().max(40).optional(),
  curatorName: z.string().trim().min(2).max(120),
  curatorPhotoUrl: z.string().trim().min(1),
  curatorQuote: z.string().trim().min(10).max(3000),
})

export const updateArtistSchema = createArtistSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'At least one artist field must be provided for update' }
)
