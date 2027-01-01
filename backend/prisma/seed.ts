import 'dotenv/config'
import bcrypt from 'bcryptjs'
import type { ArtworkOwnerType, ArtworkStatus, CertificateStatus, CustodyStatus } from '@prisma/client'
import { prisma } from '../src/utils/prisma'
import { getPublicThWalletKey } from '../src/services/stellar.service'

const BCRYPT_SALT_ROUNDS = 10

interface SeedAccountSpec {
  email: string
  password: string
  fullName: string
  role: 'BACKOFFICE' | 'COLLECTOR'
  memberCode?: string
  phoneNumber?: string
  whatsappLink?: string
  country: string
  kycStatus: 'VERIFIED'
}

interface SeedArtistSpec {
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
  curatorName: string
  curatorPhotoUrl: string
  curatorQuote: string
}

interface SeedArtworkSpec {
  certificateId: string
  tokenId: string
  artistSlug: string
  artistName: string
  title: string
  medium: string
  year: number
  dimension: string
  uniqueness: string
  artMovement: string
  priceUsdc: number
  imageUrl: string
  detailImages: string[]
  storyText: string
  ownerType: ArtworkOwnerType
  ownerEmail?: string
  custodyStatus: CustodyStatus
  currentLocation: string
  acquiredDaysAgo?: number
  status: ArtworkStatus
  certificateStatus: CertificateStatus
}

const SEED_ACCOUNTS: SeedAccountSpec[] = [
  {
    email: 'admin@toveheritage.org',
    password: 'ToveAdmin#2026',
    fullName: 'Tove Heritage Admin',
    role: 'BACKOFFICE',
    country: 'Indonesia',
    kycStatus: 'VERIFIED',
  },
  {
    email: 'collector1@toveheritage.org',
    password: 'Collector1#2026',
    fullName: 'Aria Mahendra',
    role: 'COLLECTOR',
    memberCode: 'TH-C001',
    phoneNumber: '+628111000101',
    whatsappLink: 'https://wa.me/628111000101',
    country: 'Indonesia',
    kycStatus: 'VERIFIED',
  },
  {
    email: 'collector2@toveheritage.org',
    password: 'Collector2#2026',
    fullName: 'Nadia Kusuma',
    role: 'COLLECTOR',
    memberCode: 'TH-C002',
    phoneNumber: '+628111000102',
    whatsappLink: 'https://wa.me/628111000102',
    country: 'Indonesia',
    kycStatus: 'VERIFIED',
  },
  {
    email: 'collector3@toveheritage.org',
    password: 'Collector3#2026',
    fullName: 'Damar Santoso',
    role: 'COLLECTOR',
    memberCode: 'TH-C003',
    phoneNumber: '+628111000103',
    whatsappLink: 'https://wa.me/628111000103',
    country: 'Indonesia',
    kycStatus: 'VERIFIED',
  },
]

const SEED_ARTISTS: SeedArtistSpec[] = [
  {
    slug: 'rei-romero',
    name: 'Rei Romero',
    discipline: 'Contemporary Figuration & Oil',
    bio: 'Rei Romero examines architectural silence, tonal restraint, and human intimacy across monumental monochrome and deep-shadow canvases curated between Madrid and Jakarta.',
    artistStatement:
      'A painting should hold tension without raising its voice; provenance is the quiet memory that stays with the canvas long after it leaves the studio.',
    portraitUrl: '/assets/artist-rei-romero.jpg',
    bannerUrl: '/assets/art-the-lovers.jpg',
    contactInfo: 'Ship’s Cabin Curatorial Desk · Represented Studio',
    whatsappLink: 'https://wa.me/628111000201',
    contactNumber: '+628111000201',
    curatorName: 'Roteer Hum',
    curatorPhotoUrl: '/assets/curator-roteer-hum.jpg',
    curatorQuote:
      'Rei Romero builds atmospheric stillness with surgical tonal discipline—each work bridges classical figurative gravity with enduring modern stewardship.',
  },
  {
    slug: 'kenji-watanabe',
    name: 'Kenji Watanabe',
    discipline: 'Abstract Monochrome & Mixed Media',
    bio: 'Kenji Watanabe works between Tokyo and Singapore with mineral pigments, raw charcoal, and structural linen, translating horizon geometry and geological strata into meditative surfaces.',
    artistStatement:
      'Charcoal, oil, and raw weave record every subtle pressure of the hand, giving collectors an unrepeatable physical artifact.',
    portraitUrl: '/assets/artist-al-deniro.jpg',
    bannerUrl: '/assets/art-starry-night.jpg',
    contactInfo: 'Ship’s Cabin Curatorial Desk · Tokyo / Asia-Pacific Studio',
    whatsappLink: 'https://wa.me/628111000202',
    contactNumber: '+628111000202',
    curatorName: 'Roteer Hum',
    curatorPhotoUrl: '/assets/curator-roteer-hum.jpg',
    curatorQuote:
      'Kenji Watanabe strips gesture down to weight, texture, and enduring light—work built to live across generations of serious collections.',
  },
  {
    slug: 'soraya-halim',
    name: 'Soraya Halim',
    discipline: 'Chiaroscuro Figuration & Mineral Pigment',
    bio: 'Soraya Halim works between Jakarta and Amsterdam investigating velvet shadow, architectural drapery, and stillness through multi-layered oil and cold-wax surfaces.',
    artistStatement:
      'Every shadow holds an architecture of its own; when light touches raw mineral pigment, the painting keeps the quiet weight of time.',
    portraitUrl: '/assets/artist-dark-pattinson.jpg',
    bannerUrl: '/assets/art-lady-jane-grey.jpg',
    contactInfo: 'Soraya Halim (1988–Present) · Jakarta, Indonesia',
    whatsappLink: 'https://wa.me/628111000203',
    contactNumber: '+628111000203',
    curatorName: 'Roteer Hum',
    curatorPhotoUrl: '/assets/curator-roteer-hum.jpg',
    curatorQuote:
      'Soraya Halim brings museum-grade theatrical poise to contemporary monochrome—balancing classical tonal weight with transparent long-term provenance.',
  },
]

const SEED_ARTWORKS: SeedArtworkSpec[] = [
  // Primary Sale Artwork (still held by Artist Studio for Artist -> Collector tests)
  {
    certificateId: '#COA-TH-2026-001',
    tokenId: 'THART001',
    artistSlug: 'rei-romero',
    artistName: 'Rei Romero',
    title: 'The Quiet Sovereign',
    medium: 'Oil on Canvas',
    year: 2026,
    dimension: '150 x 110 cm',
    uniqueness: '1 of 1 Original',
    artMovement: 'Contemporary Editorial',
    priceUsdc: 2500,
    imageUrl: '/assets/art-the-lovers.jpg',
    detailImages: [
      '/assets/art-lovers-detail-1.jpg',
      '/assets/art-lovers-detail-2.jpg',
      '/assets/art-of-living.jpg',
    ],
    storyText:
      'Painted in deep sepia and lamp-black glazes over seven weeks, The Quiet Sovereign anchors Rei Romero’s primary studio archive on Tove Heritage prior to inaugural collector placement.\n\nClose studies reveal dry-brush transitions along the drapery and subtle impasto highlights built for gallery matting.',
    ownerType: 'ARTIST',
    custodyStatus: 'WITH_ARTIST',
    currentLocation: 'Rei Romero Studio Archive',
    status: 'AVAILABLE',
    certificateStatus: 'PENDING_ISSUANCE',
  },
  // Collector 1 (Aria Mahendra) — Genuine Owned Artwork #1
  {
    certificateId: '#COA-TH-2025-101',
    tokenId: 'THART101',
    artistSlug: 'rei-romero',
    artistName: 'Rei Romero',
    title: 'Nocturne in Charcoal I',
    medium: 'Oil on Canvas',
    year: 2025,
    dimension: '120 × 90 cm',
    uniqueness: '1 of 1 Original',
    artMovement: 'Contemporary Monochrome',
    priceUsdc: 1800,
    imageUrl: '/images/artworks/painting-aria.jpg',
    detailImages: [
      '/images/artworks/story-aria-1.jpg',
      '/images/artworks/story-aria-2.jpg',
      '/images/artworks/story-aria-3.jpg',
    ],
    storyText:
      'Nocturne in Charcoal I explores veiled intimacy through chiaroscuro balance and hand-ground pigment layers.\n\nAcquired directly from the inaugural studio release by Aria Mahendra, the work carries verified First Collector royalty entitlement on Stellar Testnet.',
    ownerType: 'COLLECTOR',
    ownerEmail: 'collector1@toveheritage.org',
    custodyStatus: 'WITH_COLLECTOR',
    currentLocation: 'Indonesia — Collector Custody',
    acquiredDaysAgo: 21,
    status: 'SOLD',
    certificateStatus: 'VERIFIED',
  },
  // Collector 2 (Nadia Kusuma) — Genuine Owned Artwork #2
  {
    certificateId: '#COA-TH-2025-102',
    tokenId: 'THART102',
    artistSlug: 'kenji-watanabe',
    artistName: 'Kenji Watanabe',
    title: 'Silent Horizon II',
    medium: 'Acrylic & Charcoal on Linen',
    year: 2025,
    dimension: '100 × 100 cm',
    uniqueness: '1 of 1 Original',
    artMovement: 'Abstract Expressionism',
    priceUsdc: 2100,
    imageUrl: '/images/artworks/painting-nadia.jpg',
    detailImages: [
      '/images/artworks/story-nadia-1.jpg',
      '/images/artworks/story-nadia-2.jpg',
      '/images/artworks/story-nadia-3.jpg',
    ],
    storyText:
      'Silent Horizon II layers swept charcoal lines beneath translucent acrylic tides across raw Belgian linen.\n\nStewarded in private custody by Nadia Kusuma, this piece remains cataloged inside Kenji Watanabe’s curatorial record with full ASK inquiry continuity.',
    ownerType: 'COLLECTOR',
    ownerEmail: 'collector2@toveheritage.org',
    custodyStatus: 'WITH_COLLECTOR',
    currentLocation: 'Indonesia — Collector Custody',
    acquiredDaysAgo: 14,
    status: 'SOLD',
    certificateStatus: 'VERIFIED',
  },
  // Collector 3 (Damar Santoso) — Genuine Owned Artwork #3
  {
    certificateId: '#COA-TH-2026-103',
    tokenId: 'THART103',
    artistSlug: 'kenji-watanabe',
    artistName: 'Kenji Watanabe',
    title: 'Monolith Study III',
    medium: 'Mixed Media on Canvas',
    year: 2026,
    dimension: '140 × 110 cm',
    uniqueness: '1 of 1 Original',
    artMovement: 'Minimalist Fine Art',
    priceUsdc: 2400,
    imageUrl: '/images/artworks/painting-damar.jpg',
    detailImages: [
      '/images/artworks/story-damar-1.jpg',
      '/images/artworks/story-damar-2.jpg',
      '/images/artworks/story-damar-3.jpg',
    ],
    storyText:
      'Monolith Study III pairs matte mineral grounds with razor-edged tonal blocks inspired by monastic basalt chambers.\n\nHeld by verified patron Damar Santoso under a SEP-41 Digital Certificate issued through Tove Heritage Escrow.',
    ownerType: 'COLLECTOR',
    ownerEmail: 'collector3@toveheritage.org',
    custodyStatus: 'WITH_COLLECTOR',
    currentLocation: 'Indonesia — Collector Custody',
    acquiredDaysAgo: 7,
    status: 'SOLD',
    certificateStatus: 'VERIFIED',
  },
  // Artist #3 (Soraya Halim) — Curated Studio Works
  {
    certificateId: '#COA-TH-2025-201',
    tokenId: 'THART201',
    artistSlug: 'soraya-halim',
    artistName: 'Soraya Halim',
    title: 'Nocturne of the Veiled Court',
    medium: 'Oil & Charcoal Glaze on Belgian Linen',
    year: 2025,
    dimension: '165 × 125 cm',
    uniqueness: '1 of 1 Original',
    artMovement: 'Contemporary Chiaroscuro',
    priceUsdc: 2950,
    imageUrl: '/assets/art-lady-jane-grey.jpg',
    detailImages: [
      '/assets/art-arnolfini.jpg',
      '/assets/art-son-of-man.jpg',
      '/assets/art-of-living.jpg',
    ],
    storyText:
      'Constructed from eleven successive lamp-black and warm umber glazes, Nocturne of the Veiled Court reinterprets classical court composition through suspended stillness.\n\nCataloged directly from Soraya Halim’s Jakarta studio archive with complete SEP-41 authentication readiness for primary collector stewardship.',
    ownerType: 'ARTIST',
    custodyStatus: 'WITH_ARTIST',
    currentLocation: 'Soraya Halim Studio Archive · Jakarta',
    status: 'AVAILABLE',
    certificateStatus: 'PENDING_ISSUANCE',
  },
  {
    certificateId: '#COA-TH-2026-202',
    tokenId: 'THART202',
    artistSlug: 'soraya-halim',
    artistName: 'Soraya Halim',
    title: 'Stillness in Obsidian Fold',
    medium: 'Mineral Pigment & Cold Wax on Panel',
    year: 2026,
    dimension: '130 × 100 cm',
    uniqueness: '1 of 1 Original',
    artMovement: 'Architectural Monochrome',
    priceUsdc: 2250,
    imageUrl: '/assets/art-son-of-man.jpg',
    detailImages: [
      '/assets/art-dr-gachet.jpg',
      '/assets/art-potato-eaters.jpg',
      '/assets/art-pollock-drip.png',
    ],
    storyText:
      'Stillness in Obsidian Fold pairs hand-burnished bone black pigment with beeswax impasto to preserve crisp contour planes under grazing gallery light.\n\nSigned verso by the artist and accompanied by primary curatorial inspection notes for inaugural placement on Tove Heritage.',
    ownerType: 'ARTIST',
    custodyStatus: 'WITH_ARTIST',
    currentLocation: 'Soraya Halim Studio Archive · Jakarta',
    status: 'AVAILABLE',
    certificateStatus: 'PENDING_ISSUANCE',
  },
]

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000)
}

async function main() {
  const escrowPublicKey = getPublicThWalletKey()
  console.log('[seed] Upserting 1 Backoffice & 3 Verified Collector accounts (idempotent)...')

  const userByEmail = new Map<
    string,
    { id: string; email: string; fullName: string; role: string; memberCode: string | null }
  >()

  for (const account of SEED_ACCOUNTS) {
    const legacyEmail = account.email.replace(/@toveheritage\.org$/, '@toveheritage.com')
    if (legacyEmail !== account.email) {
      const [legacyUser, targetUser] = await Promise.all([
        prisma.user.findUnique({ where: { email: legacyEmail }, select: { id: true } }),
        prisma.user.findUnique({ where: { email: account.email }, select: { id: true } }),
      ])
      if (legacyUser && !targetUser) {
        await prisma.user.update({
          where: { id: legacyUser.id },
          data: { email: account.email },
        })
      }
    }

    const passwordHash = await bcrypt.hash(account.password, BCRYPT_SALT_ROUNDS)
    const user = await prisma.user.upsert({
      where: { email: account.email },
      update: {
        fullName: account.fullName,
        emailVerified: true,
        role: account.role,
        memberCode: account.memberCode ?? null,
        phoneNumber: account.phoneNumber ?? null,
        whatsappLink: account.whatsappLink ?? null,
        country: account.country,
        kycStatus: account.kycStatus,
        passwordHash,
      },
      create: {
        email: account.email,
        emailVerified: true,
        passwordHash,
        fullName: account.fullName,
        role: account.role,
        memberCode: account.memberCode ?? null,
        phoneNumber: account.phoneNumber ?? null,
        whatsappLink: account.whatsappLink ?? null,
        country: account.country,
        kycStatus: account.kycStatus,
        stellarPublicKey: null,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        memberCode: true,
      },
    })
    userByEmail.set(user.email, user)
  }

  console.log('[seed] Upserting Non-Platform Artists...')
  const artistBySlug = new Map<string, { id: string; name: string; slug: string }>()
  for (const artistSpec of SEED_ARTISTS) {
    const artist = await prisma.artistProfile.upsert({
      where: { slug: artistSpec.slug },
      update: {
        name: artistSpec.name,
        discipline: artistSpec.discipline,
        bio: artistSpec.bio,
        artistStatement: artistSpec.artistStatement,
        portraitUrl: artistSpec.portraitUrl,
        bannerUrl: artistSpec.bannerUrl,
        contactInfo: artistSpec.contactInfo,
        whatsappLink: artistSpec.whatsappLink,
        contactNumber: artistSpec.contactNumber,
        stellarPublicKey: null,
        curatorName: artistSpec.curatorName,
        curatorPhotoUrl: artistSpec.curatorPhotoUrl,
        curatorQuote: artistSpec.curatorQuote,
      },
      create: {
        slug: artistSpec.slug,
        name: artistSpec.name,
        discipline: artistSpec.discipline,
        bio: artistSpec.bio,
        artistStatement: artistSpec.artistStatement,
        portraitUrl: artistSpec.portraitUrl,
        bannerUrl: artistSpec.bannerUrl,
        contactInfo: artistSpec.contactInfo,
        whatsappLink: artistSpec.whatsappLink,
        contactNumber: artistSpec.contactNumber,
        stellarPublicKey: null,
        curatorName: artistSpec.curatorName,
        curatorPhotoUrl: artistSpec.curatorPhotoUrl,
        curatorQuote: artistSpec.curatorQuote,
      },
      select: { id: true, name: true, slug: true },
    })
    artistBySlug.set(artist.slug, artist)
  }

  console.log('[seed] Upserting Artist studio & Collector-owned artworks with certificates...')
  for (const spec of SEED_ARTWORKS) {
    const artist = artistBySlug.get(spec.artistSlug)
    if (!artist) {
      throw new Error(`Missing seeded artist for slug: ${spec.artistSlug}`)
    }
    const ownerUser = spec.ownerEmail ? userByEmail.get(spec.ownerEmail) : undefined
    if (spec.ownerType === 'COLLECTOR' && !ownerUser) {
      throw new Error(`Missing seeded collector for email: ${spec.ownerEmail}`)
    }

    const acquiredDate = spec.acquiredDaysAgo ? daysAgo(spec.acquiredDaysAgo) : new Date()
    const existingCert = await prisma.digitalCertificate.findUnique({
      where: { certificateId: spec.certificateId },
      select: { artworkId: true },
    })

    const artworkPayload = {
      artistId: artist.id,
      currentOwnerType: spec.ownerType,
      currentOwnerId: ownerUser ? ownerUser.id : null,
      title: spec.title,
      medium: spec.medium,
      year: spec.year,
      dimension: spec.dimension,
      uniqueness: spec.uniqueness,
      artMovement: spec.artMovement,
      priceUsdc: spec.priceUsdc,
      imageUrl: spec.imageUrl,
      storyText: spec.storyText,
      detailImages: spec.detailImages,
      askStatus: 'ACTIVE' as const,
      isLockedForTransaction: false,
      status: spec.status,
      custodyStatus: spec.custodyStatus,
      currentLocation: spec.currentLocation,
      lastAcquiredAt: spec.ownerType === 'COLLECTOR' ? acquiredDate : null,
    }

    const artwork = existingCert
      ? await prisma.artwork.update({
          where: { id: existingCert.artworkId },
          data: {
            ...artworkPayload,
            certificate: {
              update: {
                artworkTitleSnapshot: spec.title,
                artistNameSnapshot: artist.name,
                currentOwnerNameSnapshot: ownerUser ? ownerUser.fullName : artist.name,
                previousOwnerNameSnapshot: ownerUser ? artist.name : null,
                ownershipTransferDate: spec.ownerType === 'COLLECTOR' ? acquiredDate : null,
                tokenStandard: 'SEP-41',
                network: 'Stellar Testnet',
                contractAddress: escrowPublicKey,
                tokenId: spec.tokenId,
                issueDate: spec.ownerType === 'COLLECTOR' ? acquiredDate : null,
                verifiedAt: spec.certificateStatus === 'VERIFIED' ? acquiredDate : null,
                issuer: 'Tove Heritage',
                status: spec.certificateStatus,
              },
            },
          },
          select: { id: true, title: true },
        })
      : await prisma.artwork.create({
          data: {
            ...artworkPayload,
            certificate: {
              create: {
                certificateId: spec.certificateId,
                artworkTitleSnapshot: spec.title,
                artistNameSnapshot: artist.name,
                currentOwnerNameSnapshot: ownerUser ? ownerUser.fullName : artist.name,
                previousOwnerNameSnapshot: ownerUser ? artist.name : null,
                ownershipTransferDate: spec.ownerType === 'COLLECTOR' ? acquiredDate : null,
                tokenStandard: 'SEP-41',
                network: 'Stellar Testnet',
                contractAddress: escrowPublicKey,
                tokenId: spec.tokenId,
                issueDate: spec.ownerType === 'COLLECTOR' ? acquiredDate : null,
                verifiedAt: spec.certificateStatus === 'VERIFIED' ? acquiredDate : null,
                issuer: 'Tove Heritage',
                status: spec.certificateStatus,
              },
            },
          },
          select: { id: true, title: true },
        })

    if (spec.ownerType === 'COLLECTOR' && ownerUser) {
      await prisma.ownershipHistory.upsert({
        where: {
          artworkId_collectorPosition: {
            artworkId: artwork.id,
            collectorPosition: 1,
          },
        },
        update: {
          ownerId: ownerUser.id,
          previousOwnerLabel: `${artist.name} Studio`,
          fromOwnerName: `${artist.name} (Original Artist)`,
          toOwnerName: ownerUser.fullName,
          collectorSequence: 'First Collector',
          agreedPrice: spec.priceUsdc,
          currency: 'XLM',
          transferredAt: acquiredDate,
          baseRoyaltyPercent: 1.0,
          currentRoyaltyPercent: 1.0,
          reductionPercent: 0,
          acquiredAt: acquiredDate,
        },
        create: {
          artworkId: artwork.id,
          ownerId: ownerUser.id,
          collectorPosition: 1,
          previousOwnerLabel: `${artist.name} Studio`,
          fromOwnerName: `${artist.name} (Original Artist)`,
          toOwnerName: ownerUser.fullName,
          collectorSequence: 'First Collector',
          agreedPrice: spec.priceUsdc,
          currency: 'XLM',
          transferredAt: acquiredDate,
          baseRoyaltyPercent: 1.0,
          currentRoyaltyPercent: 1.0,
          reductionPercent: 0,
          acquiredAt: acquiredDate,
        },
      })
    }
  }

  console.log('\n[seed] Tove Heritage Seed Complete (0 pending/failed orders):')
  console.log('  Accounts:')
  for (const acc of SEED_ACCOUNTS) {
    console.log(
      `    - ${acc.role.padEnd(10)} | ${acc.fullName.padEnd(20)} | ${acc.email.padEnd(28)} | ${acc.password} | ${acc.memberCode ?? '-'} | KYC: ${acc.kycStatus}`
    )
  }
  console.log('  Seeded Artworks:')
  for (const w of SEED_ARTWORKS) {
    console.log(
      `    - ${w.title.padEnd(24)} | ${w.ownerType.padEnd(9)} | ${w.ownerEmail || w.artistName} | ${w.certificateId} (${w.certificateStatus})`
    )
  }
}

main()
  .catch((err) => {
    console.error('[seed] Failed:', err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
