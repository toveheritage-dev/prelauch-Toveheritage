import { AppError } from '../utils/AppError'
import { prisma } from '../utils/prisma'
import { buildPublicOwnerSummary, omitArtworkPricing } from '../utils/serializers'
import { logActivity } from './audit.service'

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export async function listArtists(search?: string) {
  const q = search?.trim()
  return prisma.artistProfile.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { slug: { contains: q, mode: 'insensitive' } },
            { discipline: { contains: q, mode: 'insensitive' } },
          ],
        }
      : undefined,
    orderBy: { name: 'asc' },
    include: {
      _count: {
        select: { artworks: true },
      },
    },
  })
}

export async function getArtistByIdOrSlug(idOrSlug: string) {
  const artist = await prisma.artistProfile.findFirst({
    where: {
      OR: [{ id: idOrSlug }, { slug: idOrSlug }],
    },
    include: {
      artworks: {
        orderBy: { year: 'desc' },
        include: {
          certificate: true,
          currentOwner: {
            select: {
              id: true,
              fullName: true,
              username: true,
              email: true,
              memberCode: true,
              stellarPublicKey: true,
              whatsappLink: true,
            },
          },
        },
      },
    },
  })

  if (!artist) {
    throw new AppError('Artist not found', 404, 'ARTIST_NOT_FOUND')
  }

  return {
    ...artist,
    artworks: artist.artworks.map((artwork) => {
      const publicOwner = buildPublicOwnerSummary({
        currentOwnerType: artwork.currentOwnerType,
        artist,
        currentOwner: artwork.currentOwner,
      })

      const { currentOwner: _rawOwner, ...rest } = artwork
      return omitArtworkPricing({
        ...rest,
        ownerSummary: publicOwner,
      })
    }),
  }
}

export async function createArtist(
  actorId: string,
  input: {
    slug?: string
    name: string
    discipline?: string
    bio: string
    artistStatement?: string
    portraitUrl: string
    bannerUrl?: string
    contactInfo?: string
    whatsappLink?: string
    contactNumber?: string
    stellarPublicKey?: string
    curatorName: string
    curatorPhotoUrl: string
    curatorQuote: string
  }
) {
  const generatedSlug = input.slug || slugify(input.name)
  const existingSlug = await prisma.artistProfile.findUnique({
    where: { slug: generatedSlug },
    select: { id: true },
  })

  if (existingSlug) {
    throw new AppError('An artist with this slug already exists', 409, 'SLUG_CONFLICT')
  }

  const created = await prisma.artistProfile.create({
    data: {
      ...input,
      slug: generatedSlug,
    },
  })

  await logActivity({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'BACKOFFICE_ARTIST_CREATED',
    entityType: 'ARTIST',
    entityId: created.id,
    summary: `Backoffice registered artist ${created.name}`,
  })

  return created
}

export async function updateArtist(
  actorId: string,
  artistId: string,
  input: Partial<{
    slug: string
    name: string
    discipline: string
    bio: string
    artistStatement: string
    portraitUrl: string
    bannerUrl: string
    contactInfo: string
    whatsappLink: string
    contactNumber: string
    stellarPublicKey: string
    curatorName: string
    curatorPhotoUrl: string
    curatorQuote: string
  }>
) {
  const existing = await prisma.artistProfile.findUnique({
    where: { id: artistId },
    select: { id: true, name: true },
  })

  if (!existing) {
    throw new AppError('Artist not found', 404, 'ARTIST_NOT_FOUND')
  }

  if (input.slug) {
    const slugOwner = await prisma.artistProfile.findFirst({
      where: { slug: input.slug, NOT: { id: artistId } },
      select: { id: true },
    })
    if (slugOwner) {
      throw new AppError('Slug is already in use by another artist', 409, 'SLUG_CONFLICT')
    }
  }

  const updated = await prisma.artistProfile.update({
    where: { id: artistId },
    data: input,
  })

  await logActivity({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'BACKOFFICE_ARTIST_UPDATED',
    entityType: 'ARTIST',
    entityId: updated.id,
    summary: `Backoffice updated artist profile ${updated.name}`,
  })

  return updated
}

export async function deleteArtist(actorId: string, artistId: string) {
  const existing = await prisma.artistProfile.findUnique({
    where: { id: artistId },
    select: { id: true, name: true },
  })

  if (!existing) {
    throw new AppError('Artist not found', 404, 'ARTIST_NOT_FOUND')
  }

  await prisma.artistProfile.delete({ where: { id: artistId } })

  await logActivity({
    actorId,
    actorRole: 'BACKOFFICE',
    action: 'BACKOFFICE_ARTIST_DELETED',
    entityType: 'ARTIST',
    entityId: artistId,
    summary: `Backoffice removed artist profile ${existing.name}`,
  })

  return { deleted: true, id: artistId }
}
