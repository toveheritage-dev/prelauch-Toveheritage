import assert from 'node:assert/strict'
import test from 'node:test'
import { Keypair } from '@stellar/stellar-sdk'
import {
  calculateRoyaltyDistribution,
  previewNextBuyerEntitlement,
} from '../services/royalty.service'
import {
  calculateContractBreakdown,
  resolveValidatedPayoutPlan,
} from '../services/soroban.service'
import { validateImageUploadFile } from '../services/upload.service'
import { createArtistSchema } from '../validators/artist.validator'

test('Primary sale (Artist -> Collector #1) adds 10% platform fee, 0% artist royalty, 0% collector royalty', () => {
  const result = calculateRoyaltyDistribution({
    saleAmount: 1000,
    isPrimarySale: true,
    sellerId: 'ARTIST:artist-rei',
    ownershipHistory: [],
  })

  assert.equal(result.isPrimarySale, true)
  assert.equal(result.artistRoyaltyPercent, 0)
  assert.equal(result.artistRoyaltyAmount, 0)
  assert.equal(result.collectorRoyaltyPercent, 0)
  assert.equal(result.totalCollectorRoyalties, 0)
  assert.equal(result.platformFeePercent, 10)
  assert.equal(result.platformFee, 100)
  assert.equal(result.sellerAmount, 1000)
  assert.equal(result.subtotalPayment, 1100)
  assert.equal(result.nextCollectorPosition, 1)
  assert.equal(result.nextCollectorInitialPercent, 1.0)
  assert.equal(result.nextCollectorReductionPercent, 0)
  assert.deepEqual(result.collectorRoyalties, [])
})

test('Resale #1 (Collector #1 -> Collector #2) adds 5% artist royalty and 10% platform fee with 0% prior collector royalties', () => {
  const result = calculateRoyaltyDistribution({
    saleAmount: 2000,
    isPrimarySale: false,
    sellerId: 'collector-1',
    ownershipHistory: [
      {
        ownerId: 'collector-1',
        ownerName: 'Lorenzo de M.',
        stellarPublicKey: 'GCOLL1',
        collectorPosition: 1,
        baseRoyaltyPercent: 1.0,
      },
    ],
  })

  assert.equal(result.isPrimarySale, false)
  assert.equal(result.artistRoyaltyPercent, 5)
  assert.equal(result.artistRoyaltyAmount, 100)
  assert.equal(result.totalCollectorRoyalties, 0)
  assert.equal(result.platformFee, 200)
  assert.equal(result.sellerAmount, 2000)
  assert.equal(result.subtotalPayment, 2300)
  assert.equal(result.nextCollectorPosition, 2)
  assert.equal(result.nextCollectorInitialPercent, 0.75)
  assert.equal(result.nextCollectorReductionPercent, 0.25)
})

test('Resale #2 (Collector #2 -> Collector #3) pays 5% Artist + 1.00% Collector #1 fixed + 10% Platform on top of price', () => {
  const result = calculateRoyaltyDistribution({
    saleAmount: 2000,
    isPrimarySale: false,
    sellerId: 'collector-2',
    ownershipHistory: [
      {
        ownerId: 'collector-1',
        ownerName: 'Lorenzo de M.',
        stellarPublicKey: 'GCOLL1',
        collectorPosition: 1,
        baseRoyaltyPercent: 1.0,
      },
      {
        ownerId: 'collector-2',
        ownerName: 'Elena Rostova',
        stellarPublicKey: 'GCOLL2',
        collectorPosition: 2,
        baseRoyaltyPercent: 1.0,
      },
    ],
  })

  assert.equal(result.artistRoyaltyAmount, 100)
  assert.equal(result.platformFee, 200)
  assert.equal(result.collectorRoyalties.length, 1)
  assert.equal(result.collectorRoyalties[0].ownerId, 'collector-1')
  assert.equal(result.collectorRoyalties[0].rateMechanism, 'FIXED_RATE')
  assert.equal(result.collectorRoyalties[0].royaltyPercent, 1.0)
  assert.equal(result.collectorRoyalties[0].amount, 20)
  assert.equal(result.sellerAmount, 2000)
  assert.equal(result.subtotalPayment, 2320)
})

test('Resale #4 keeps Pos 1 fixed at 1.00% while Pos 2 & 3 decay progressively under additive Soroban math', () => {
  const result = calculateRoyaltyDistribution({
    saleAmount: 10000,
    isPrimarySale: false,
    sellerId: 'collector-4',
    ownershipHistory: [
      {
        ownerId: 'collector-1',
        stellarPublicKey: 'GCOLL1',
        collectorPosition: 1,
        baseRoyaltyPercent: 1.0,
      },
      {
        ownerId: 'collector-2',
        stellarPublicKey: 'GCOLL2',
        collectorPosition: 2,
        baseRoyaltyPercent: 1.0,
      },
      {
        ownerId: 'collector-3',
        stellarPublicKey: 'GCOLL3',
        collectorPosition: 3,
        baseRoyaltyPercent: 1.0,
      },
      {
        ownerId: 'collector-4',
        stellarPublicKey: 'GCOLL4',
        collectorPosition: 4,
        baseRoyaltyPercent: 1.0,
      },
    ],
  })

  assert.equal(result.collectorRoyalties.length, 3)

  const [pos1, pos2, pos3] = result.collectorRoyalties
  assert.equal(pos1.collectorPosition, 1)
  assert.equal(pos1.royaltyPercent, 1.0)
  assert.equal(pos1.amount, 100)

  assert.equal(pos2.collectorPosition, 2)
  assert.equal(pos2.rateMechanism, 'PROGRESSIVE_REDUCTION')
  assert.equal(pos2.royaltyPercent, 0.6)
  assert.equal(pos2.amount, 60)

  assert.equal(pos3.collectorPosition, 3)
  assert.equal(pos3.rateMechanism, 'PROGRESSIVE_REDUCTION')
  assert.equal(pos3.royaltyPercent, 0.5)
  assert.equal(pos3.amount, 50)

  assert.equal(result.artistRoyaltyAmount, 500)
  assert.equal(result.platformFee, 1000)
  assert.equal(result.totalCollectorRoyalties, 210)
  assert.equal(result.sellerAmount, 10000)
  assert.equal(
    result.sellerAmount +
      result.artistRoyaltyAmount +
      result.totalCollectorRoyalties +
      result.platformFee,
    result.subtotalPayment
  )
  assert.equal(result.subtotalPayment, 11710)
})

test('calculateContractBreakdown & resolveValidatedPayoutPlan include Gas Fee estimate and group multi-op splits cleanly', async () => {
  const sellerKey = Keypair.random().publicKey()
  const artistKey = Keypair.random().publicKey()
  const col1Key = Keypair.random().publicKey()

  const breakdown = await calculateContractBreakdown({
    agreedPrice: 1000,
    currency: 'XLM',
    isPrimarySale: false,
    sellerId: 'col-2',
    sellerPublicKey: sellerKey,
    ownershipHistory: [
      {
        ownerId: 'col-1',
        ownerName: 'Lorenzo',
        stellarPublicKey: col1Key,
        collectorPosition: 1,
        baseRoyaltyPercent: 1.0,
      },
      {
        ownerId: 'col-2',
        ownerName: 'Marcus',
        stellarPublicKey: sellerKey,
        collectorPosition: 2,
        baseRoyaltyPercent: 1.0,
      },
    ],
  })

  assert.equal(breakdown.artworkPrice, 1000)
  assert.equal(breakdown.artistRoyaltyAmount, 50)
  assert.equal(breakdown.totalCollectorRoyalties, 10)
  assert.equal(breakdown.platformFee, 100)
  assert.equal(breakdown.totalPayment, 1160)
  assert.ok(breakdown.gasFeeEstimate > 0)
  assert.equal(
    Number((breakdown.totalPayment + breakdown.gasFeeEstimate).toFixed(6)),
    breakdown.estimatedTotalWithGas
  )

  const plan = await resolveValidatedPayoutPlan({
    breakdown,
    sellerWallet: sellerKey,
    artistWallet: artistKey,
    artistName: 'Rei Romero',
    sellerName: 'Marcus Vance',
    verifyDestinationsOnHorizon: false,
  })

  const sumOps = Number(
    plan.operations.reduce((s, o) => s + o.amount, 0).toFixed(2)
  )
  assert.equal(sumOps, 1160)
  assert.equal(plan.recipients.length, 4)
})

test('previewNextBuyerEntitlement returns First Collector fixed 1.00% on primary and progressive on secondary', () => {
  const first = previewNextBuyerEntitlement(0)
  assert.equal(first.collectorPositionLabel, 'First Collector')
  assert.equal(first.royaltyEntitlementPercent, 1.0)
  assert.equal(first.royaltyReductionPercent, 0)

  const second = previewNextBuyerEntitlement(1)
  assert.equal(second.collectorPositionLabel, 'Second Collector')
  assert.equal(second.rateMechanism, 'PROGRESSIVE_REDUCTION')
  assert.equal(second.royaltyEntitlementPercent, 0.75)
  assert.equal(second.royaltyReductionPercent, 0.25)
})

test('Gallery Collaboration split divides Seller net proceeds cleanly across IMMEDIATE vs MANAGED settlement plans', async () => {
  const sellerKey = Keypair.random().publicKey()
  const galleryKey = Keypair.random().publicKey()
  const artistKey = Keypair.random().publicKey()

  const immediateBd = await calculateContractBreakdown({
    agreedPrice: 1000,
    currency: 'XLM',
    settlementMode: 'IMMEDIATE',
    isPrimarySale: true,
    sellerId: 'ARTIST:1',
    sellerPublicKey: sellerKey,
    isGalleryCollab: true,
    sellerSplitPct: 70,
    gallerySplitPct: 30,
    ownershipHistory: [],
  })

  assert.equal(immediateBd.isGalleryCollab, true)
  assert.equal(immediateBd.sellerSplitPct, 70)
  assert.equal(immediateBd.gallerySplitPct, 30)
  assert.equal(immediateBd.netSellerProceeds, 700)
  assert.equal(immediateBd.netGalleryProceeds, 300)
  assert.equal(immediateBd.sellerAmount, 1000)
  assert.equal(immediateBd.totalPayment, 1100)

  const immediatePlan = await resolveValidatedPayoutPlan({
    breakdown: immediateBd,
    settlementMode: 'IMMEDIATE',
    sellerWallet: sellerKey,
    galleryWallet: galleryKey,
    galleryName: 'Castelli Curatorial Desk',
    artistWallet: artistKey,
    verifyDestinationsOnHorizon: false,
  })
  assert.equal(immediatePlan.operations.length, 3)
  assert.equal(
    immediatePlan.recipients.some((r) => r.role === 'GALLERY_SPLIT' && r.amount === 300),
    true
  )

  const managedPlan = await resolveValidatedPayoutPlan({
    breakdown: immediateBd,
    settlementMode: 'MANAGED',
    sellerWallet: sellerKey,
    galleryWallet: null,
    galleryName: 'Castelli Curatorial Desk',
    artistWallet: artistKey,
    verifyDestinationsOnHorizon: false,
  })
  assert.equal(managedPlan.settlementMode, 'MANAGED')
  assert.equal(managedPlan.operations.length, 1)
  assert.equal(managedPlan.operations[0].amount, 1100)
})

test('Shipping Fee never inflates Artist/Collector Royalty or Platform Fee and routes SELLER vs PLATFORM allocation accurately', async () => {
  const sellerKey = Keypair.random().publicKey()
  const artistKey = Keypair.random().publicKey()
  const col1Key = Keypair.random().publicKey()

  // Case A: Secondary sale with SELLER shipping allocation
  const sellerShippingBd = calculateRoyaltyDistribution({
    saleAmount: 2000,
    shippingFee: 150,
    shippingFeeRecipient: 'SELLER',
    isPrimarySale: false,
    sellerId: 'collector-2',
    ownershipHistory: [
      {
        ownerId: 'collector-1',
        ownerName: 'Lorenzo de M.',
        stellarPublicKey: col1Key,
        collectorPosition: 1,
        baseRoyaltyPercent: 1.0,
      },
      {
        ownerId: 'collector-2',
        ownerName: 'Elena Rostova',
        stellarPublicKey: sellerKey,
        collectorPosition: 2,
        baseRoyaltyPercent: 1.0,
      },
    ],
  })

  // Strict percentage calculation ONLY on agreedPrice (2000): 5% = 100, 1% = 20, 10% = 200
  assert.equal(sellerShippingBd.artworkPrice, 2000)
  assert.equal(sellerShippingBd.shippingFee, 150)
  assert.equal(sellerShippingBd.shippingFeeRecipient, 'SELLER')
  assert.equal(sellerShippingBd.artistRoyaltyAmount, 100)
  assert.equal(sellerShippingBd.totalCollectorRoyalties, 20)
  assert.equal(sellerShippingBd.platformFee, 200)
  assert.equal(sellerShippingBd.sellerShippingAmount, 150)
  assert.equal(sellerShippingBd.platformShippingAmount, 0)
  assert.equal(sellerShippingBd.totalSellerPayout, 2150)
  assert.equal(sellerShippingBd.subtotalPayment, 2470)

  const sellerPlan = await resolveValidatedPayoutPlan({
    breakdown: sellerShippingBd,
    settlementMode: 'IMMEDIATE',
    sellerWallet: sellerKey,
    artistWallet: artistKey,
    verifyDestinationsOnHorizon: false,
  })
  const sellerRecipient = sellerPlan.recipients.find((r) => r.role === 'SELLER')
  assert.ok(sellerRecipient)
  assert.equal(sellerRecipient.amount, 2150)
  assert.equal(
    sellerPlan.recipients.some((r) => r.role === 'PLATFORM_SHIPPING'),
    false
  )

  // Case B: PLATFORM shipping allocation retains shipping fee in TH Treasury / Escrow
  const platformShippingBd = await calculateContractBreakdown({
    agreedPrice: 2000,
    shippingFee: 150,
    shippingFeeRecipient: 'PLATFORM',
    currency: 'XLM',
    settlementMode: 'IMMEDIATE',
    isPrimarySale: false,
    sellerId: 'collector-2',
    sellerPublicKey: sellerKey,
    ownershipHistory: [
      {
        ownerId: 'collector-1',
        ownerName: 'Lorenzo de M.',
        stellarPublicKey: col1Key,
        collectorPosition: 1,
        baseRoyaltyPercent: 1.0,
      },
      {
        ownerId: 'collector-2',
        ownerName: 'Elena Rostova',
        stellarPublicKey: sellerKey,
        collectorPosition: 2,
        baseRoyaltyPercent: 1.0,
      },
    ],
  })

  assert.equal(platformShippingBd.artistRoyaltyAmount, 100)
  assert.equal(platformShippingBd.totalCollectorRoyalties, 20)
  assert.equal(platformShippingBd.platformFee, 200)
  assert.equal(platformShippingBd.sellerShippingAmount, 0)
  assert.equal(platformShippingBd.platformShippingAmount, 150)
  assert.equal(platformShippingBd.totalSellerPayout, 2000)
  assert.equal(platformShippingBd.totalPayment, 2470)

  const platformPlan = await resolveValidatedPayoutPlan({
    breakdown: platformShippingBd,
    settlementMode: 'IMMEDIATE',
    sellerWallet: sellerKey,
    artistWallet: artistKey,
    verifyDestinationsOnHorizon: false,
  })
  const sellerOnlyRecipient = platformPlan.recipients.find((r) => r.role === 'SELLER')
  const platformShipRecipient = platformPlan.recipients.find(
    (r) => r.role === 'PLATFORM_SHIPPING'
  )
  assert.ok(sellerOnlyRecipient)
  assert.ok(platformShipRecipient)
  assert.equal(sellerOnlyRecipient.amount, 2000)
  assert.equal(platformShipRecipient.amount, 150)
  assert.equal(
    Number(platformPlan.operations.reduce((s, o) => s + o.amount, 0).toFixed(2)),
    2470
  )
})

test('Non-platform Artist without stellarPublicKey routes Artist Payout & Artist Royalty into Treasury Custody cleanly', async () => {
  const col1Key = Keypair.random().publicKey()
  const col2Key = Keypair.random().publicKey()

  const primaryBreakdown = await calculateContractBreakdown({
    agreedPrice: 1500,
    currency: 'XLM',
    settlementMode: 'IMMEDIATE',
    isPrimarySale: true,
    sellerId: 'ARTIST:rei-romero',
    sellerPublicKey: '',
    ownershipHistory: [],
  })

  const primaryPlan = await resolveValidatedPayoutPlan({
    breakdown: primaryBreakdown,
    settlementMode: 'IMMEDIATE',
    sellerWallet: null,
    sellerName: 'Rei Romero',
    artistWallet: null,
    artistName: 'Rei Romero',
    verifyDestinationsOnHorizon: false,
  })

  assert.equal(primaryPlan.escrowFallbackRecipients.length, 0)
  const primarySellerTarget = primaryPlan.recipients.find((r) => r.role === 'SELLER')
  assert.ok(primarySellerTarget)
  assert.equal(primarySellerTarget.label, 'Artist Payout Allocation (Rei Romero)')
  assert.equal(primarySellerTarget.routedViaEscrowFallback, false)

  const resaleBreakdown = await calculateContractBreakdown({
    agreedPrice: 2000,
    currency: 'XLM',
    settlementMode: 'IMMEDIATE',
    isPrimarySale: false,
    sellerId: 'collector-2',
    sellerPublicKey: col2Key,
    ownershipHistory: [
      {
        ownerId: 'collector-1',
        ownerName: 'Aria Mahendra',
        stellarPublicKey: col1Key,
        collectorPosition: 1,
        baseRoyaltyPercent: 1.0,
      },
      {
        ownerId: 'collector-2',
        ownerName: 'Nadia Kusuma',
        stellarPublicKey: col2Key,
        collectorPosition: 2,
        baseRoyaltyPercent: 1.0,
      },
    ],
  })

  const resalePlan = await resolveValidatedPayoutPlan({
    breakdown: resaleBreakdown,
    settlementMode: 'IMMEDIATE',
    sellerWallet: col2Key,
    sellerName: 'Nadia Kusuma',
    artistWallet: null,
    artistName: 'Rei Romero',
    verifyDestinationsOnHorizon: false,
  })

  assert.equal(resalePlan.escrowFallbackRecipients.length, 0)
  const artistRoyaltyTarget = resalePlan.recipients.find((r) => r.role === 'ARTIST_ROYALTY')
  assert.ok(artistRoyaltyTarget)
  assert.equal(artistRoyaltyTarget.label, 'Artist Royalty Allocation (Rei Romero)')
  assert.equal(artistRoyaltyTarget.amount, 100)
  assert.equal(artistRoyaltyTarget.routedViaEscrowFallback, false)

  const sellerDirectTarget = resalePlan.recipients.find((r) => r.role === 'SELLER')
  assert.ok(sellerDirectTarget)
  assert.equal(sellerDirectTarget.routedDestination, col2Key)
  assert.equal(sellerDirectTarget.routedViaEscrowFallback, false)
})

test('validateImageUploadFile enforces PNG/JPG/WebP types and 10 MB size limits', () => {
  const validPng = validateImageUploadFile({
    mimetype: 'image/png',
    size: 2048,
    originalname: 'portrait.png',
  })
  assert.deepEqual(validPng, { ext: 'png', normalizedMime: 'image/png' })

  const validWebp = validateImageUploadFile({
    mimetype: 'IMAGE/WEBP',
    size: 1024,
    originalname: 'story.webp',
  })
  assert.deepEqual(validWebp, { ext: 'webp', normalizedMime: 'image/webp' })

  assert.throws(
    () =>
      validateImageUploadFile({
        mimetype: 'image/svg+xml',
        size: 512,
        originalname: 'unsafe.svg',
      }),
    (err: unknown) => (err as { code?: string })?.code === 'INVALID_IMAGE_TYPE'
  )

  assert.throws(
    () =>
      validateImageUploadFile({
        mimetype: 'image/jpeg',
        size: 0,
        originalname: 'empty.jpg',
      }),
    (err: unknown) => (err as { code?: string })?.code === 'EMPTY_IMAGE_FILE'
  )

  assert.throws(
    () =>
      validateImageUploadFile({
        mimetype: 'image/jpeg',
        size: 10 * 1024 * 1024 + 1,
        originalname: 'oversized.jpg',
      }),
    (err: unknown) => (err as { code?: string })?.code === 'IMAGE_TOO_LARGE'
  )
})

test('createArtistSchema accepts non-platform Artist without stellarPublicKey', () => {
  const parsed = createArtistSchema.parse({
    name: 'Rei Romero',
    discipline: 'Contemporary Oil',
    bio: 'Contemporary painter based in Jakarta exploring silence and memory.',
    portraitUrl: '/uploads/artists/portrait.jpg',
    curatorName: 'Roteer Hum',
    curatorPhotoUrl: '/uploads/artists/curator.jpg',
    curatorQuote: 'Rei Romero paints atmospheric silence with rare architectural restraint.',
  })

  assert.equal(parsed.name, 'Rei Romero')
  assert.equal('stellarPublicKey' in parsed, false)
})
