import assert from 'node:assert/strict'
import test from 'node:test'
import { Keypair } from '@stellar/stellar-sdk'
import {
  buildPublicOwnerSummary,
  maskPersonName,
  maskWalletAddress,
} from '../utils/serializers'
import {
  collectorCreateQuotationSchema,
  backofficeCreateQuotationSchema,
} from '../validators/quotation.validator'
import { kycApprovalSchema } from '../validators/user.validator'

test('maskPersonName & maskWalletAddress shield collector PII while preserving verification readability', () => {
  assert.equal(maskPersonName('Lorenzo de Medici'), 'Lo**** d* M***')
  assert.equal(maskPersonName('Sophia Chen'), 'So**** C***')
  assert.equal(maskPersonName(null), 'Private Collector')

  const wallet = Keypair.random().publicKey()
  const masked = maskWalletAddress(wallet)
  assert.ok(masked && masked.includes('...') && masked.length < wallet.length)
  assert.equal(masked?.startsWith(wallet.slice(0, 5)), true)
  assert.equal(masked?.endsWith(wallet.slice(-4)), true)
})

test('buildPublicOwnerSummary renders Artist Studio or masked Collector holder after custody transfer', () => {
  const artist = {
    id: 'artist-rei',
    name: 'REI ROMERO',
    slug: 'rei-romero',
    stellarPublicKey: Keypair.random().publicKey(),
    whatsappLink: 'https://wa.me/34910004422',
    contactNumber: '+34910004422',
  }

  const artistOwned = buildPublicOwnerSummary({
    currentOwnerType: 'ARTIST',
    artist,
    currentOwner: null,
  })
  assert.equal(artistOwned.ownerType, 'ARTIST')
  assert.match(artistOwned.displayName, /REI ROMERO/)
  assert.equal(artistOwned.hasContactChannel, true)

  const collectorOwned = buildPublicOwnerSummary({
    currentOwnerType: 'COLLECTOR',
    artist,
    currentOwner: {
      id: 'col-sophia',
      fullName: 'Sophia Chen',
      stellarPublicKey: Keypair.random().publicKey(),
      whatsappLink: 'https://wa.me/6591234567',
    },
  })
  assert.equal(collectorOwned.ownerType, 'COLLECTOR')
  assert.equal(collectorOwned.displayName.includes('Sophia Chen'), false)
  assert.match(collectorOwned.displayName, /Verified Collector/)
})

test('KYC review schema supports all 3 Backoffice outcomes and requires kycRevisionNote for revision/rejection', () => {
  assert.equal(kycApprovalSchema.safeParse({ status: 'VERIFIED' }).success, true)
  assert.equal(kycApprovalSchema.safeParse({ status: 'REQUIRES_REVISION' }).success, false)
  assert.equal(kycApprovalSchema.safeParse({ status: 'REJECTED' }).success, false)

  assert.equal(
    kycApprovalSchema.safeParse({
      status: 'REQUIRES_REVISION',
      kycRevisionNote: 'Please upload uncropped passport MRZ scan.',
    }).success,
    true
  )
})

test('Collector and Backoffice Quotation Zod schemas accept lean automated pricing inputs and reject manual fee/shipping overrides', () => {
  const exp = new Date(Date.now() + 86400_000).toISOString()

  const validCollector = collectorCreateQuotationSchema.safeParse({
    artworkId: 'art-1',
    buyerEmail: 'sophia@atelier.org',
    agreedPrice: 1200,
    currency: 'XLM',
    expirationDate: exp,
  })
  assert.equal(validCollector.success, true)

  const rejectManualFee = collectorCreateQuotationSchema.safeParse({
    artworkId: 'art-1',
    buyerEmail: 'sophia@atelier.org',
    agreedPrice: 1200,
    currency: 'XLM',
    applicableFees: 50,
    shippingCost: 75,
    expirationDate: exp,
  })
  assert.equal(rejectManualFee.success, false)

  const missingBuyer = collectorCreateQuotationSchema.safeParse({
    artworkId: 'art-1',
    agreedPrice: 1200,
    expirationDate: exp,
  })
  assert.equal(missingBuyer.success, false)

  const validBackoffice = backofficeCreateQuotationSchema.safeParse({
    artworkId: 'art-1',
    buyerId: 'user-buyer-1',
    sellerWalletAddress: Keypair.random().publicKey(),
    agreedPrice: 14500,
    currency: 'USDC',
    expirationDate: exp,
  })
  assert.equal(validBackoffice.success, true)
})
