import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import test, { after } from 'node:test'

process.env.NODE_ENV = 'test'

import { Keypair } from '@stellar/stellar-sdk'
import { createApp } from '../app'
import { buildSep53MessageDigest } from '../services/auth.service'
import {
  filterOwnershipHistoryBeforeOrder,
  reconcileOrderFinancials,
} from '../services/transaction.service'
import { getLocalUploadsRoot } from '../services/upload.service'
import {
  omitArtworkPricing,
  serializeCollectorProfile,
} from '../utils/serializers'
import { profileUpdateSchema } from '../validators/user.validator'
import { signAccessToken } from '../utils/jwt'
import { prisma } from '../utils/prisma'

after(async () => {
  await prisma.$disconnect()
})

async function startTestServer() {
  const app = createApp()
  const server = http.createServer(app)
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind test server')
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  }
}

test('GET /api/health returns service status and Stellar network config', async () => {
  const srv = await startTestServer()
  try {
    const res = await fetch(`${srv.baseUrl}/api/health`)
    assert.equal(res.status, 200)
    const body = (await res.json()) as {
      success: boolean
      service: string
      stellarNetwork: string
    }
    assert.equal(body.success, true)
    assert.equal(body.service, 'tove-heritage-backend')
    assert.equal(body.stellarNetwork, 'TESTNET')
  } finally {
    await srv.close()
  }
})

test('Protected endpoints reject unauthenticated requests with 401 UNAUTHORIZED', async () => {
  const srv = await startTestServer()
  try {
    const res = await fetch(`${srv.baseUrl}/api/auth/me`)
    assert.equal(res.status, 401)
    const body = (await res.json()) as { success: boolean; error: { code: string } }
    assert.equal(body.success, false)
    assert.equal(body.error.code, 'UNAUTHORIZED')
  } finally {
    await srv.close()
  }
})

test('RBAC middleware enforces strict role isolation (COLLECTOR blocked from BACKOFFICE routes; public signup rejects ARTIST)', async () => {
  const srv = await startTestServer()
  try {
    const collectorToken = signAccessToken({
      sub: 'user-col-1',
      email: 'collector@toveheritage.org',
      role: 'COLLECTOR',
    })

    const backofficeRes = await fetch(`${srv.baseUrl}/api/users/kyc-queue`, {
      headers: { Authorization: `Bearer ${collectorToken}` },
    })
    assert.equal(backofficeRes.status, 403)
    const backofficeBody = (await backofficeRes.json()) as {
      error: { code: string }
    }
    assert.equal(backofficeBody.error.code, 'FORBIDDEN')

    const auditRes = await fetch(`${srv.baseUrl}/api/audit-logs`, {
      headers: { Authorization: `Bearer ${collectorToken}` },
    })
    assert.equal(auditRes.status, 403)

    const backofficeQuoteRes = await fetch(
      `${srv.baseUrl}/api/quotations/backoffice`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${collectorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    )
    assert.equal(backofficeQuoteRes.status, 403)

    const registerArtistRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'artist.nonplatform@example.com',
        password: 'Password123!',
        fullName: 'Artist Attempt',
        role: 'ARTIST',
      }),
    })
    assert.equal(registerArtistRes.status, 400)
  } finally {
    await srv.close()
  }
})

test('Zod validation middleware enforces Stellar key regex, strict checkout without shipping, and KYC revision note', async () => {
  const srv = await startTestServer()
  try {
    const collectorToken = signAccessToken({
      sub: 'user-col-1',
      email: 'collector@toveheritage.org',
      role: 'COLLECTOR',
    })

    const backofficeToken = signAccessToken({
      sub: 'user-bo-1',
      email: 'backoffice@toveheritage.org',
      role: 'BACKOFFICE',
    })

    const profileRes = await fetch(`${srv.baseUrl}/api/users/me/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ stellarPublicKey: 'INVALID_STELLAR_KEY' }),
    })
    assert.equal(profileRes.status, 400)
    const profileBody = (await profileRes.json()) as { error: { code: string } }
    assert.equal(profileBody.error.code, 'VALIDATION_ERROR')

    const kycRevRes = await fetch(`${srv.baseUrl}/api/users/user-col-1/kyc`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${backofficeToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'REQUIRES_REVISION' }),
    })
    assert.equal(kycRevRes.status, 400)

    const txInitRes = await fetch(`${srv.baseUrl}/api/transactions/initiate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        quotationId: 'q-1',
        shippingAddress: { recipientName: 'A' },
      }),
    })
    assert.equal(txInitRes.status, 400)
  } finally {
    await srv.close()
  }
})

test('Unknown routes return structured 404 NOT_FOUND JSON error', async () => {
  const srv = await startTestServer()
  try {
    const res = await fetch(`${srv.baseUrl}/api/does-not-exist`)
    assert.equal(res.status, 404)
    const body = (await res.json()) as { success: boolean; error: { code: string } }
    assert.equal(body.success, false)
    assert.equal(body.error.code, 'NOT_FOUND')
  } finally {
    await srv.close()
  }
})

test('Auth rate limiter attaches RateLimit headers and CORS blocks unauthorized origins', async () => {
  const srv = await startTestServer()
  try {
    const authRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(authRes.status, 400)
    assert.ok(
      authRes.headers.has('ratelimit') || authRes.headers.has('ratelimit-limit'),
      'Expected standard RateLimit header on /api/auth'
    )

    const corsRes = await fetch(`${srv.baseUrl}/api/artists`, {
      headers: { Origin: 'https://malicious-phishing-site.example' },
    })
    assert.equal(corsRes.status, 403)
    const corsBody = (await corsRes.json()) as { error: { code: string } }
    assert.equal(corsBody.error.code, 'CORS_NOT_ALLOWED')
  } finally {
    await srv.close()
  }
})

test('Backoffice user directory enforces RBAC & Backoffice reset-password endpoints are completely removed', async () => {
  const srv = await startTestServer()
  try {
    const collectorToken = signAccessToken({
      sub: 'user-col-1',
      email: 'collector@toveheritage.org',
      role: 'COLLECTOR',
    })
    const backofficeToken = signAccessToken({
      sub: 'user-bo-1',
      email: 'backoffice@toveheritage.org',
      role: 'BACKOFFICE',
    })

    const colUsersList = await fetch(`${srv.baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${collectorToken}` },
    })
    assert.equal(colUsersList.status, 403)

    const removedLegacyReset = await fetch(
      `${srv.baseUrl}/api/users/user-col-1/reset-password`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${backofficeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    )
    assert.equal(removedLegacyReset.status, 404)

    const removedBackofficeReset = await fetch(
      `${srv.baseUrl}/api/backoffice/users/user-col-1/reset-password`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${backofficeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    )
    assert.equal(removedBackofficeReset.status, 404)
  } finally {
    await srv.close()
  }
})

test('Deleted shipping/fulfillment/receipt endpoints return 404 & manual fee inputs are rejected on Quotations', async () => {
  const srv = await startTestServer()
  try {
    const collectorToken = signAccessToken({
      sub: 'seller-1',
      email: 'seller@toveheritage.org',
      role: 'COLLECTOR',
    })

    const removedEndpoints: Array<{ method: string; path: string }> = [
      { method: 'GET', path: '/api/orders/seller-fulfillments' },
      { method: 'PATCH', path: '/api/orders/TH-ORD-2026-DEMO/fulfillment' },
      { method: 'PATCH', path: '/api/transactions/tx-1/preparation' },
      { method: 'PATCH', path: '/api/transactions/tx-1/shipping' },
      { method: 'PATCH', path: '/api/transactions/tx-1/confirm-receipt' },
      { method: 'PATCH', path: '/api/transactions/tx-1/report-issue' },
      { method: 'PATCH', path: '/api/transactions/tx-1/resolve-issue' },
    ]

    for (const ep of removedEndpoints) {
      const res = await fetch(`${srv.baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          Authorization: `Bearer ${collectorToken}`,
          'Content-Type': 'application/json',
        },
        body: ep.method === 'PATCH' ? JSON.stringify({}) : undefined,
      })
      assert.equal(res.status, 404, `Expected 404 for deleted endpoint ${ep.method} ${ep.path}`)
    }

    const previewUnauth = await fetch(`${srv.baseUrl}/api/quotations/preview-breakdown`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ artworkId: 'art-1', agreedPrice: 1000 }),
    })
    assert.equal(previewUnauth.status, 401)

    const manualFeeReject = await fetch(`${srv.baseUrl}/api/quotations/collector`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        artworkId: 'art-1',
        buyerEmail: 'buyer@toveheritage.org',
        agreedPrice: 1000,
        applicableFees: 50,
        shippingCost: 25,
        expirationDate: new Date(Date.now() + 86_400_000).toISOString(),
      }),
    })
    assert.equal(manualFeeReject.status, 400)
  } finally {
    await srv.close()
  }
})

test('Atomic ownership transfer helper & new collector/sync-ownership endpoints enforce RBAC and idempotency', async () => {
  // 1. Before settlement runs on an already-transferred primary purchase, prior history excludes Pos 1 created at PAYMENT_VERIFIED
  const afterPrimaryVerify = [
    { ownerId: 'buyer-a', collectorPosition: 1, transactionId: 'TH-ORD-1' },
  ]
  assert.deepEqual(
    filterOwnershipHistoryBeforeOrder({
      ownershipHistory: afterPrimaryVerify,
      orderId: 'TH-ORD-1',
      buyerId: 'buyer-a',
      sellerId: null,
      currentOwnerId: 'buyer-a',
    }),
    []
  )

  // 2. When Collector A later sells to Collector B (TH-ORD-2) and Pos 2 was stamped at PAYMENT_VERIFIED,
  //    settling TH-ORD-2 restores only Pos 1 so Seller=A gets sale proceeds and nextCollectorPosition stays 2
  const afterSecondaryVerify = [
    { ownerId: 'buyer-a', collectorPosition: 1, transactionId: 'TH-ORD-1' },
    { ownerId: 'buyer-b', collectorPosition: 2, transactionId: 'TH-ORD-2' },
  ]
  assert.deepEqual(
    filterOwnershipHistoryBeforeOrder({
      ownershipHistory: afterSecondaryVerify,
      orderId: 'TH-ORD-2',
      buyerId: 'buyer-b',
      sellerId: 'buyer-a',
      currentOwnerId: 'buyer-b',
    }),
    [{ ownerId: 'buyer-a', collectorPosition: 1, transactionId: 'TH-ORD-1' }]
  )

  // 3. Starting a new sale TH-ORD-3 from Collector B keeps [Pos 1, Pos 2] intact
  assert.equal(
    filterOwnershipHistoryBeforeOrder({
      ownershipHistory: afterSecondaryVerify,
      orderId: 'TH-ORD-3',
      buyerId: 'buyer-c',
      sellerId: 'buyer-b',
      currentOwnerId: 'buyer-b',
    }).length,
    2
  )

  const srv = await startTestServer()
  try {
    const collectorToken = signAccessToken({
      sub: 'user-col-1',
      email: 'collector@toveheritage.org',
      role: 'COLLECTOR',
    })

    const galleriesUnauth = await fetch(`${srv.baseUrl}/api/collector/galleries`)
    assert.equal(galleriesUnauth.status, 401)

    const entitlementUnauth = await fetch(`${srv.baseUrl}/api/collector/entitlement`)
    assert.equal(entitlementUnauth.status, 401)

    const dashboardUnauth = await fetch(`${srv.baseUrl}/api/dashboard`)
    assert.equal(dashboardUnauth.status, 401)

    const syncUnauth = await fetch(`${srv.baseUrl}/api/transactions/tx-1/sync-ownership`, {
      method: 'PATCH',
    })
    assert.equal(syncUnauth.status, 401)

    const syncForbiddenForCollector = await fetch(
      `${srv.baseUrl}/api/transactions/tx-1/sync-ownership`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${collectorToken}` },
      }
    )
    assert.equal(syncForbiddenForCollector.status, 403)
  } finally {
    await srv.close()
  }
})

test('Public artwork redaction hides pricing & Collector Profile strictly strips wallet & enforces whitelist + self password change', async () => {
  const sanitized = omitArtworkPricing({
    id: 'art-1',
    title: 'Veiled Dialogue',
    priceUsdc: '14500.00',
    detailImages: ['/assets/art-lovers-detail-1.jpg', '/assets/art-lovers-detail-2.jpg'],
  })
  assert.equal('priceUsdc' in sanitized, false)
  assert.equal((sanitized as Record<string, unknown>).priceUsdc, undefined)
  assert.deepEqual(sanitized.storyImages, [
    '/assets/art-lovers-detail-1.jpg',
    '/assets/art-lovers-detail-2.jpg',
  ])

  const collectorSafe = serializeCollectorProfile({
    id: 'col-abc123',
    email: 'col@toveheritage.org',
    fullName: 'Lorenzo de Medici',
    profilePhoto: null,
    role: 'COLLECTOR',
    kycStatus: 'VERIFIED',
    kycDocumentUrl: null,
    kycSelfieUrl: null,
    kycRevisionNote: null,
    phoneNumber: '+41 44 500 1800',
    whatsappLink: 'https://wa.me/41445001800',
    country: 'Switzerland',
    stellarPublicKey: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    passwordHash: 'secret-hash',
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  assert.equal('stellarPublicKey' in collectorSafe, false)
  assert.equal('passwordHash' in collectorSafe, false)
  assert.equal(collectorSafe.memberCode, 'COL-AB')
  assert.equal(collectorSafe.tierBadge, 'PATRON')

  const srv = await startTestServer()
  try {
    const collectorToken = signAccessToken({
      sub: 'col-1',
      email: 'col@toveheritage.org',
      role: 'COLLECTOR',
    })

    const colAdminArtworks = await fetch(`${srv.baseUrl}/api/backoffice/artworks`, {
      headers: { Authorization: `Bearer ${collectorToken}` },
    })
    assert.equal(colAdminArtworks.status, 403)

    const unauthCollectorProfile = await fetch(`${srv.baseUrl}/api/collector/profile`)
    assert.equal(unauthCollectorProfile.status, 401)

    // Strict whitelist rejects locked, secret, or removed shipping fields
    for (const forbiddenBody of [
      { stellarPublicKey: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF' },
      { email: 'attacker@evil.com' },
      { kycStatus: 'VERIFIED' },
      { role: 'BACKOFFICE' },
      { defaultShippingAddress: { country: 'ID' } },
    ]) {
      const rejectLocked = await fetch(`${srv.baseUrl}/api/collector/profile`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${collectorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(forbiddenBody),
      })
      assert.equal(rejectLocked.status, 400)
    }

    const unauthChangePwd = await fetch(`${srv.baseUrl}/api/collector/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'old', newPassword: 'NewPassword123!' }),
    })
    assert.equal(unauthChangePwd.status, 401)

    const badShortChangePwd = await fetch(`${srv.baseUrl}/api/collector/change-password`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'oldPassword',
        newPassword: 'short',
        confirmPassword: 'short',
      }),
    })
    assert.equal(badShortChangePwd.status, 400)

    // Profile & Security endpoints (/api/profile & /api/auth/password)
    const validProfilePatch = profileUpdateSchema.safeParse({
      username: 'aria.mahendra_01',
      email: 'aria@toveheritage.org',
      contactLink: 'https://t.me/aria_mahendra',
    })
    assert.equal(validProfilePatch.success, true)

    const validClearContact = profileUpdateSchema.safeParse({ contactLink: '' })
    assert.equal(validClearContact.success, true)

    for (const invalidProfileInput of [
      { username: '@aria.mahendra' },
      { username: 'Aria' },
      { username: 'ab' },
      { email: 'not-an-email' },
      { contactLink: 'https://instagram.com/aria' },
      { contactLink: 'http://wa.me/628111000101' },
      { stellarPublicKey: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF' },
    ]) {
      const parsed = profileUpdateSchema.safeParse(invalidProfileInput)
      assert.equal(parsed.success, false)
    }

    const unauthProfileGet = await fetch(`${srv.baseUrl}/api/profile`)
    assert.equal(unauthProfileGet.status, 401)

    const badProfilePatch = await fetch(`${srv.baseUrl}/api/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ contactLink: 'https://evil.example/chat' }),
    })
    assert.equal(badProfilePatch.status, 400)

    const unauthAuthPassword = await fetch(`${srv.baseUrl}/api/auth/password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'old', newPassword: 'NewPassword123!' }),
    })
    assert.equal(unauthAuthPassword.status, 401)

    const badShortAuthPassword = await fetch(`${srv.baseUrl}/api/auth/password`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'oldPassword',
        newPassword: 'short',
        confirmPassword: 'short',
      }),
    })
    assert.equal(badShortAuthPassword.status, 400)

    // Split-Modal endpoints enforce auth, strict gallery split sum=100, and immediate wallet requirement
    const unauthSearchBuyers = await fetch(`${srv.baseUrl}/api/users/search-buyers?q=marcus`)
    assert.equal(unauthSearchBuyers.status, 401)

    const unauthCodeLookup = await fetch(`${srv.baseUrl}/api/quotations/code/TH-QT-DEMO01`)
    assert.equal(unauthCodeLookup.status, 401)

    const invalidSplitQuote = await fetch(`${srv.baseUrl}/api/quotations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        artworkId: 'art-1',
        buyerEmail: 'buyer@toveheritage.org',
        agreedPrice: 1000,
        currency: 'XLM',
        isGalleryCollab: true,
        galleryName: 'Castelli Partner',
        sellerSplitPct: 60,
        gallerySplitPct: 30,
        settlementMode: 'IMMEDIATE',
      }),
    })
    assert.equal(invalidSplitQuote.status, 400)

    const missingWalletImmediate = await fetch(`${srv.baseUrl}/api/quotations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        artworkId: 'art-1',
        buyerEmail: 'buyer@toveheritage.org',
        agreedPrice: 1000,
        currency: 'XLM',
        isGalleryCollab: true,
        galleryName: 'Castelli Partner',
        sellerSplitPct: 70,
        gallerySplitPct: 30,
        settlementMode: 'IMMEDIATE',
      }),
    })
    assert.equal(missingWalletImmediate.status, 400)

    // Backoffice Stellar Health RBAC & Single-Source-of-Truth Order Reconciliation
    const unauthHealth = await fetch(`${srv.baseUrl}/api/backoffice/stellar-health`)
    assert.equal(unauthHealth.status, 401)

    const forbiddenHealth = await fetch(`${srv.baseUrl}/api/backoffice/stellar-health`, {
      headers: { Authorization: `Bearer ${collectorToken}` },
    })
    assert.equal(forbiddenHealth.status, 403)

    const adminToken = signAccessToken({
      sub: 'admin-1',
      email: 'backoffice@toveheritage.org',
      role: 'BACKOFFICE',
    })
    const adminHealth = await fetch(`${srv.baseUrl}/api/backoffice/stellar-health`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    })
    assert.equal(adminHealth.status, 200)
    const healthJson = (await adminHealth.json()) as {
      data: Record<string, unknown>
    }
    assert.equal('TH_WALLET_SECRET_KEY' in healthJson.data, false)
    assert.equal(typeof healthJson.data.escrowConfigured, 'boolean')
    assert.equal(typeof healthJson.data.escrowPublicKey, 'string')

    // Backoffice Wallet Overview & Hybrid XDR routes enforce strict RBAC and schema validation
    const colWalletOverview = await fetch(`${srv.baseUrl}/api/backoffice/wallet/overview`, {
      headers: { Authorization: `Bearer ${collectorToken}` },
    })
    assert.equal(colWalletOverview.status, 403)

    const colBuildXdr = await fetch(
      `${srv.baseUrl}/api/backoffice/orders/TH-ORD-2026-DEMO/build-settlement-xdr`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${collectorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ signerPublicKey: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF' }),
      }
    )
    assert.equal(colBuildXdr.status, 403)

    const badBuildPayload = await fetch(
      `${srv.baseUrl}/api/backoffice/orders/TH-ORD-2026-DEMO/build-settlement-xdr`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ signerPublicKey: 'NOT_A_STELLAR_KEY' }),
      }
    )
    assert.equal(badBuildPayload.status, 400)

    const badConfirmPayload = await fetch(
      `${srv.baseUrl}/api/backoffice/orders/TH-ORD-2026-DEMO/confirm-settlement`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ txHash: 'short' }),
      }
    )
    assert.equal(badConfirmPayload.status, 400)

    const colArchiveForbidden = await fetch(
      `${srv.baseUrl}/api/backoffice/orders/TH-ORD-2026-DEMO/archive`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${collectorToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    )
    assert.equal(colArchiveForbidden.status, 403)
  } finally {
    await srv.close()
  }
})

test('reconcileOrderFinancials resolves mismatched legacy fees into consistent Smart Contract totals', () => {
  const repaired = reconcileOrderFinancials({
    orderId: 'TH-ORD-2026-6F003E',
    agreedPrice: 9000,
    artistRoyaltyPercent: 0,
    artistRoyaltyAmount: 0,
    collectorRoyaltyPercent: 0,
    collectorRoyaltyAmount: 0,
    platformFeePercent: 10,
    applicableFees: 5,
    totalAmount: 9015,
    quotation: {
      buyerId: 'buyer-2',
      sellerId: 'seller-1',
      artwork: {
        artistId: 'artist-1',
        currentOwnerId: 'buyer-2',
        ownershipHistory: [
          {
            ownerId: 'seller-1',
            collectorPosition: 1,
            transactionId: null,
            baseRoyaltyPercent: 1,
          },
          {
            ownerId: 'buyer-2',
            collectorPosition: 2,
            transactionId: 'TH-ORD-2026-6F003E',
            baseRoyaltyPercent: 1,
          },
        ],
      },
    },
  })

  assert.equal(repaired.artistRoyaltyPercent, 5)
  assert.equal(repaired.artistRoyaltyAmount, 450)
  assert.equal(repaired.platformFeePercent, 10)
  assert.equal(repaired.applicableFees, 900)
  assert.equal(repaired.totalAmount, 10350)
})

test('Strict Quotation RBAC blocks Visitors, non-collector roles, non-owners, and 0-artwork users while allowing owning Collectors & Backoffice', async () => {
  const srv = await startTestServer()
  let cleanupIds: { artistId: string; userIds: string[] } | null = null
  try {
    const expectedForbiddenMsg =
      'Only verified Collectors who own the artwork or Backoffice admins can create quotations'

    // 1. Visitor (unauthenticated) rejected
    const unauthCreate = await fetch(`${srv.baseUrl}/api/quotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ artworkId: 'art-1', buyerEmail: 'b@toveheritage.org', agreedPrice: 500 }),
    })
    assert.equal(unauthCreate.status, 401)

    // 2. Non-collector/non-backoffice roles (USER, MEMBER, VISITOR) get 403 Forbidden with exact guidance message
    for (const fakeRole of ['USER', 'MEMBER', 'VISITOR']) {
      const fakeRoleToken = signAccessToken({
        sub: 'regular-user-1',
        email: `${fakeRole.toLowerCase()}@example.com`,
        role: fakeRole as 'COLLECTOR',
      })

      for (const routePath of [
        '/api/quotations',
        '/api/quotations/collector',
        '/api/quotations/preview-breakdown',
      ]) {
        const res = await fetch(`${srv.baseUrl}${routePath}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${fakeRoleToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            artworkId: 'art-1',
            buyerEmail: 'marcus.vance@toveheritage.org',
            agreedPrice: 500,
          }),
        })
        assert.equal(res.status, 403, `Expected 403 for role ${fakeRole} on ${routePath}`)
        const errJson = (await res.json()) as { error: { message: string } }
        assert.equal(errJson.error.message, expectedForbiddenMsg)
      }

      const buyersRes = await fetch(`${srv.baseUrl}/api/users/search-buyers?q=marcus`, {
        headers: { Authorization: `Bearer ${fakeRoleToken}` },
      })
      assert.equal(buyersRes.status, 403)
      const buyersErr = (await buyersRes.json()) as { error: { message: string } }
      assert.equal(buyersErr.error.message, expectedForbiddenMsg)
    }

    // 3. Create isolated test fixtures: 0-artwork user, owner Collector, Backoffice, owned work, artist-held work
    const nonce = `${Date.now()}-${Math.floor(Math.random() * 10000)}`
    const [zeroOwnerUser, ownerUser, backofficeUser, fixtureArtist] = await Promise.all([
      prisma.user.create({
        data: {
          email: `rbac-zero-${nonce}@toveheritage.test`,
          passwordHash: 'test-hash',
          fullName: 'RBAC Zero Collector',
          role: 'COLLECTOR',
          kycStatus: 'VERIFIED',
        },
        select: { id: true, email: true },
      }),
      prisma.user.create({
        data: {
          email: `rbac-owner-${nonce}@toveheritage.test`,
          passwordHash: 'test-hash',
          fullName: 'RBAC Owner Collector',
          role: 'COLLECTOR',
          kycStatus: 'VERIFIED',
        },
        select: { id: true, email: true },
      }),
      prisma.user.create({
        data: {
          email: `rbac-bo-${nonce}@toveheritage.test`,
          passwordHash: 'test-hash',
          fullName: 'RBAC Backoffice Admin',
          role: 'BACKOFFICE',
          kycStatus: 'VERIFIED',
        },
        select: { id: true, email: true },
      }),
      prisma.artistProfile.create({
        data: {
          name: `RBAC Test Artist ${nonce}`,
          slug: `rbac-artist-${nonce}`,
          discipline: 'Oil on Linen',
          bio: 'Temporary fixture artist created solely for automated RBAC integration testing.',
          portraitUrl: '/uploads/artists/fixture.png',
          curatorName: 'Roteer Hum',
          curatorPhotoUrl: '/uploads/artists/curator-fixture.png',
          curatorQuote: 'Temporary fixture curatorial statement for automated verification.',
        },
        select: { id: true },
      }),
    ])

    const [ownedArtwork, unownedArtwork] = await Promise.all([
      prisma.artwork.create({
        data: {
          artistId: fixtureArtist.id,
          currentOwnerType: 'COLLECTOR',
          currentOwnerId: ownerUser.id,
          title: `Owned RBAC Fixture ${nonce}`,
          medium: 'Oil on Canvas',
          year: 2026,
          dimension: '100 x 80 cm',
          uniqueness: '1 of 1',
          artMovement: 'Contemporary',
          priceUsdc: 1200,
          imageUrl: '/uploads/artworks/owned.png',
          storyText: 'Temporary owned artwork fixture for automated RBAC integration testing.',
          detailImages: ['/uploads/artworks/owned.png'],
        },
        select: { id: true },
      }),
      prisma.artwork.create({
        data: {
          artistId: fixtureArtist.id,
          currentOwnerType: 'ARTIST',
          currentOwnerId: null,
          title: `Artist Held RBAC Fixture ${nonce}`,
          medium: 'Oil on Canvas',
          year: 2026,
          dimension: '100 x 80 cm',
          uniqueness: '1 of 1',
          artMovement: 'Contemporary',
          priceUsdc: 1000,
          imageUrl: '/uploads/artworks/artist-held.png',
          storyText: 'Temporary artist-held artwork fixture for automated RBAC integration testing.',
          detailImages: ['/uploads/artworks/artist-held.png'],
        },
        select: { id: true },
      }),
    ])

    cleanupIds = {
      artistId: fixtureArtist.id,
      userIds: [zeroOwnerUser.id, ownerUser.id, backofficeUser.id],
    }

    const targetOwnedArtworkId = ownedArtwork.id
    const targetOtherArtworkId = unownedArtwork.id

    if (zeroOwnerUser && targetOtherArtworkId) {
      const zeroOwnerToken = signAccessToken({
        sub: zeroOwnerUser.id,
        email: zeroOwnerUser.email,
        role: 'COLLECTOR',
      })

      for (const routePath of ['/api/quotations/preview-breakdown', '/api/quotations']) {
        const payload =
          routePath === '/api/quotations/preview-breakdown'
            ? {
                artworkId: targetOtherArtworkId,
                agreedPrice: 1200,
                currency: 'XLM',
              }
            : {
                artworkId: targetOtherArtworkId,
                buyerEmail: ownerUser.email,
                agreedPrice: 1200,
                currency: 'XLM',
              }
        const res: Response = await fetch(`${srv.baseUrl}${routePath}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${zeroOwnerToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        })
        assert.equal(res.status, 403, `Expected 403 for 0-artwork collector on ${routePath}`)
        const json = (await res.json()) as { error: { message: string } }
        assert.equal(json.error.message, expectedForbiddenMsg)
      }

      const zeroSearchBuyers = await fetch(`${srv.baseUrl}/api/users/search-buyers?q=owner`, {
        headers: { Authorization: `Bearer ${zeroOwnerToken}` },
      })
      assert.equal(zeroSearchBuyers.status, 403)
    }

    if (ownerUser && targetOwnedArtworkId && targetOtherArtworkId) {
      const ownerToken = signAccessToken({
        sub: ownerUser.id,
        email: ownerUser.email,
        role: 'COLLECTOR',
      })

      // Owner Collector CANNOT preview/create Quotation for an artwork they don't own
      for (const routePath of ['/api/quotations/preview-breakdown', '/api/quotations']) {
        const unownedPayload =
          routePath === '/api/quotations/preview-breakdown'
            ? {
                artworkId: targetOtherArtworkId,
                agreedPrice: 1200,
                currency: 'XLM',
              }
            : {
                artworkId: targetOtherArtworkId,
                buyerEmail: zeroOwnerUser.email,
                agreedPrice: 1200,
                currency: 'XLM',
              }
        const unownedRes: Response = await fetch(`${srv.baseUrl}${routePath}`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(unownedPayload),
        })
        assert.equal(unownedRes.status, 403)
        const unownedErr = (await unownedRes.json()) as { error: { message: string } }
        assert.equal(unownedErr.error.message, expectedForbiddenMsg)
      }

      // Owner Collector CAN preview their OWN artwork & search buyers
      const [ownPreviewRes, ownerBuyersRes] = await Promise.all([
        fetch(`${srv.baseUrl}/api/quotations/preview-breakdown`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            artworkId: targetOwnedArtworkId,
            agreedPrice: 1200,
            currency: 'XLM',
          }),
        }),
        fetch(`${srv.baseUrl}/api/users/search-buyers?q=`, {
          headers: { Authorization: `Bearer ${ownerToken}` },
        }),
      ])
      assert.equal(ownPreviewRes.status, 200)
      assert.equal(ownerBuyersRes.status, 200)
    }

    if (backofficeUser && targetOtherArtworkId) {
      const backofficeToken = signAccessToken({
        sub: backofficeUser.id,
        email: backofficeUser.email,
        role: 'BACKOFFICE',
      })
      const boPreviewRes = await fetch(`${srv.baseUrl}/api/quotations/preview-breakdown`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${backofficeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          artworkId: targetOtherArtworkId,
          agreedPrice: 1200,
          currency: 'XLM',
        }),
      })
      assert.equal(boPreviewRes.status, 200)

      // Backoffice preview with shippingFee must exclude shippingFee from Royalty & Platform Fee %
      const boShipPreviewRes = await fetch(`${srv.baseUrl}/api/quotations/preview-breakdown`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${backofficeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          artworkId: targetOtherArtworkId,
          agreedPrice: 1000,
          shippingFee: 85,
          shippingFeeRecipient: 'PLATFORM',
          currency: 'XLM',
        }),
      })
      assert.equal(boShipPreviewRes.status, 200)
      const boShipBody = (await boShipPreviewRes.json()) as {
        success: boolean
        data: {
          artworkPrice: number
          shippingFee: number
          shippingFeeRecipient: string
          platformFee: number
          platformFeePercent: number
          totalPayment: number
        }
      }
      assert.equal(boShipBody.data.artworkPrice, 1000)
      assert.equal(boShipBody.data.shippingFee, 85)
      assert.equal(boShipBody.data.shippingFeeRecipient, 'PLATFORM')
      assert.equal(boShipBody.data.platformFeePercent, 10)
      assert.equal(boShipBody.data.platformFee, 100)
      assert.ok(boShipBody.data.totalPayment >= 1185)
    }
  } finally {
    if (cleanupIds) {
      await prisma.artistProfile.delete({ where: { id: cleanupIds.artistId } }).catch(() => {})
      await prisma.user
        .deleteMany({ where: { id: { in: cleanupIds.userIds } } })
        .catch(() => {})
    }
    await srv.close()
  }
})

test('Public artwork serializer strips custody/shipping internals & Backoffice Provenance endpoints enforce RBAC', async () => {
  const scrubbed = omitArtworkPricing({
    id: 'art-secret-test',
    title: 'Obsidian Nocturne',
    priceUsdc: 5000,
    custodyStatus: 'WITH_COLLECTOR',
    currentLocation: 'Tokyo — Private Vault',
    lastAcquiredAt: new Date().toISOString(),
    shippingFee: 120,
    shippingFeeRecipient: 'PLATFORM',
    status: 'SOLD',
  })
  assert.equal('priceUsdc' in scrubbed, false)
  assert.equal('custodyStatus' in scrubbed, false)
  assert.equal('currentLocation' in scrubbed, false)
  assert.equal('lastAcquiredAt' in scrubbed, false)
  assert.equal('shippingFee' in scrubbed, false)
  assert.equal('shippingFeeRecipient' in scrubbed, false)
  assert.equal(scrubbed.title, 'Obsidian Nocturne')

  const srv = await startTestServer()
  try {
    const collectorToken = signAccessToken({
      sub: 'user-col-1',
      email: 'collector@toveheritage.org',
      role: 'COLLECTOR',
    })
    const backofficeToken = signAccessToken({
      sub: 'user-bo-1',
      email: 'backoffice@toveheritage.org',
      role: 'BACKOFFICE',
    })

    // Collector must receive 403 on Backoffice Provenance & Position endpoints
    const colProvRes = await fetch(`${srv.baseUrl}/api/backoffice/artworks/provenance`, {
      headers: { Authorization: `Bearer ${collectorToken}` },
    })
    assert.equal(colProvRes.status, 403)

    const colPosRes = await fetch(`${srv.baseUrl}/api/backoffice/artworks/art-1/position`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${collectorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ custodyStatus: 'TOVE_VAULT' }),
    })
    assert.equal(colPosRes.status, 403)

    // Invalid custodyStatus must fail strict validation (400)
    const invalidCustodyRes = await fetch(
      `${srv.baseUrl}/api/backoffice/artworks/art-1/position`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${backofficeToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ custodyStatus: 'INVALID_LOCATION_ENUM' }),
      }
    )
    assert.equal(invalidCustodyRes.status, 400)

    // Backoffice CAN read /api/backoffice/artworks/provenance with KPI summary
    const boProvRes = await fetch(`${srv.baseUrl}/api/backoffice/artworks/provenance`, {
      headers: { Authorization: `Bearer ${backofficeToken}` },
    })
    assert.equal(boProvRes.status, 200)
    const boProvBody = (await boProvRes.json()) as {
      success: boolean
      data: {
        summary: { totalArtworks: number; totalOwnershipTransfers: number }
        artworks: Array<{ id: string; custodyStatus: string; transferHistory: unknown[] }>
      }
    }
    assert.equal(boProvBody.success, true)
    assert.ok(Array.isArray(boProvBody.data.artworks))
    assert.equal(typeof boProvBody.data.summary.totalArtworks, 'number')
    assert.equal(typeof boProvBody.data.summary.totalOwnershipTransfers, 'number')
  } finally {
    await srv.close()
  }
})

test('POST /api/uploads/image enforces BACKOFFICE RBAC and serves uploaded images', async () => {
  const srv = await startTestServer()
  let savedLocalPath: string | null = null
  try {
    // 1. Unauthenticated rejected
    const unauthRes = await fetch(`${srv.baseUrl}/api/uploads/image`, {
      method: 'POST',
    })
    assert.equal(unauthRes.status, 401)

    // 2. Collector blocked
    const collectorToken = signAccessToken({
      sub: 'upload-test-collector',
      email: 'collector1@toveheritage.org',
      role: 'COLLECTOR',
    })
    const collectorRes = await fetch(`${srv.baseUrl}/api/uploads/image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${collectorToken}` },
    })
    assert.equal(collectorRes.status, 403)

    // 3. Backoffice allowed: uploads valid 1x1 PNG and can fetch via /uploads/...
    const backofficeToken = signAccessToken({
      sub: 'upload-test-admin',
      email: 'admin@toveheritage.org',
      role: 'BACKOFFICE',
    })
    const tinyPngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=',
      'base64'
    )
    const formData = new FormData()
    formData.append('scope', 'artists')
    formData.append('file', new Blob([tinyPngBytes], { type: 'image/png' }), 'test-pixel.png')

    const uploadRes = await fetch(`${srv.baseUrl}/api/uploads/image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${backofficeToken}` },
      body: formData,
    })
    assert.equal(uploadRes.status, 201)
    const uploadJson = (await uploadRes.json()) as {
      success: boolean
      data: { url: string; storage: 'local' | 'supabase'; path: string; mimeType: string }
    }
    assert.equal(uploadJson.success, true)
    assert.equal(uploadJson.data.mimeType, 'image/png')
    assert.ok(uploadJson.data.url.includes('/uploads/artists/') || uploadJson.data.url.startsWith('http'))

    if (uploadJson.data.storage === 'local') {
      savedLocalPath = path.resolve(getLocalUploadsRoot(), uploadJson.data.path)
      const fetchAssetRes = await fetch(`${srv.baseUrl}${uploadJson.data.url}`)
      assert.equal(fetchAssetRes.status, 200)
    }
  } finally {
    if (savedLocalPath) {
      await fs.unlink(savedLocalPath).catch(() => {})
    }
    await srv.close()
  }
})

test('Backoffice user, collector, overview, provenance & buyer endpoints expose all Collectors without exposing wallet secrets', async () => {
  const srv = await startTestServer()
  try {
    const collectorToken = signAccessToken({
      sub: 'col-check-1',
      email: 'collector1@toveheritage.org',
      role: 'COLLECTOR',
    })
    const backofficeToken = signAccessToken({
      sub: 'bo-check-1',
      email: 'admin@toveheritage.org',
      role: 'BACKOFFICE',
    })

    // Non-backoffice rejected
    for (const pathUrl of ['/api/backoffice/users', '/api/backoffice/collectors', '/api/backoffice/overview']) {
      const denied = await fetch(`${srv.baseUrl}${pathUrl}`, {
        headers: { Authorization: `Bearer ${collectorToken}` },
      })
      assert.equal(denied.status, 403, `Expected 403 on ${pathUrl} for COLLECTOR`)
    }

    const [usersRes, collectorsRes, overviewRes, provenanceRes] = await Promise.all([
      fetch(`${srv.baseUrl}/api/backoffice/users`, {
        headers: { Authorization: `Bearer ${backofficeToken}` },
      }),
      fetch(`${srv.baseUrl}/api/backoffice/collectors`, {
        headers: { Authorization: `Bearer ${backofficeToken}` },
      }),
      fetch(`${srv.baseUrl}/api/backoffice/overview`, {
        headers: { Authorization: `Bearer ${backofficeToken}` },
      }),
      fetch(`${srv.baseUrl}/api/backoffice/artworks/provenance`, {
        headers: { Authorization: `Bearer ${backofficeToken}` },
      }),
    ])

    assert.equal(usersRes.status, 200)
    assert.equal(collectorsRes.status, 200)
    assert.equal(overviewRes.status, 200)
    assert.equal(provenanceRes.status, 200)

    const collectorsBody = (await collectorsRes.json()) as {
      success: boolean
      data: Array<{
        id: string
        email: string
        fullName: string
        role: string
        memberCode?: string | null
        stellarPublicKey?: unknown
        passwordHash?: unknown
        _count?: { ownedArtworks: number }
      }>
    }
    const overviewBody = (await overviewRes.json()) as {
      success: boolean
      data: {
        collectorsCount: number
        artworksCount: number
        collectorOwnedArtworksCount: number
      }
    }

    assert.equal(collectorsBody.success, true)
    assert.ok(collectorsBody.data.length >= 3)
    assert.equal(overviewBody.data.collectorsCount, collectorsBody.data.length)
    assert.ok(overviewBody.data.collectorOwnedArtworksCount >= 3)

    for (const seedEmail of [
      'collector1@toveheritage.org',
      'collector2@toveheritage.org',
      'collector3@toveheritage.org',
    ]) {
      const found = collectorsBody.data.find((c) => c.email === seedEmail)
      assert.ok(found, `Expected seeded collector ${seedEmail} in /api/backoffice/collectors`)
      assert.equal(found.role, 'COLLECTOR')
      assert.equal('stellarPublicKey' in found, false)
      assert.equal('passwordHash' in found, false)
      assert.ok((found._count?.ownedArtworks ?? 0) >= 1, `Expected ownedArtworks >= 1 for ${seedEmail}`)
    }
  } finally {
    await srv.close()
  }
})

test('Permanent 1-to-1 wallet binding blocks disconnect/overwrite & Freighter challenge/verify enforces SEP-53 signatures', async () => {
  const srv = await startTestServer()
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`
  const emailA = `freighter_qa_a_${suffix}@toveheritage.org`
  const emailB = `freighter_qa_b_${suffix}@toveheritage.org`
  const kpA = Keypair.random()
  const kpB = Keypair.random()
  const unboundKp = Keypair.random()

  let userAId = ''
  let userBId = ''

  try {
    const [userA, userB] = await Promise.all([
      prisma.user.create({
        data: {
          email: emailA,
          emailVerified: true,
          username: `fqa_a_${suffix}`,
          fullName: `fqa_a_${suffix}`,
          passwordHash: '$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdu',
          role: 'COLLECTOR',
          kycStatus: 'VERIFIED',
          stellarPublicKey: null,
        },
      }),
      prisma.user.create({
        data: {
          email: emailB,
          emailVerified: true,
          username: `fqa_b_${suffix}`,
          fullName: `fqa_b_${suffix}`,
          passwordHash: '$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdu',
          role: 'COLLECTOR',
          kycStatus: 'VERIFIED',
          stellarPublicKey: null,
        },
      }),
    ])
    userAId = userA.id
    userBId = userB.id

    const tokenA = signAccessToken({ sub: userA.id, email: userA.email, role: 'COLLECTOR' })
    const tokenB = signAccessToken({ sub: userB.id, email: userB.email, role: 'COLLECTOR' })

    // 1. Unbound Freighter key cannot sign in
    const unboundChallengeRes = await fetch(`${srv.baseUrl}/api/auth/freighter/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publicKey: unboundKp.publicKey() }),
    })
    assert.equal(unboundChallengeRes.status, 404)

    // 2. First permanent bind succeeds (lowercase normalized to uppercase)
    const bindARes = await fetch(`${srv.baseUrl}/api/users/me/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ stellarPublicKey: kpA.publicKey().toLowerCase() }),
    })
    assert.equal(bindARes.status, 200)
    const bindABody = (await bindARes.json()) as { data: { stellarPublicKey: string } }
    assert.equal(bindABody.data.stellarPublicKey, kpA.publicKey())

    // 3. Re-binding identical key is idempotent (200)
    const sameBindRes = await fetch(`${srv.baseUrl}/api/users/me/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ stellarPublicKey: kpA.publicKey() }),
    })
    assert.equal(sameBindRes.status, 200)

    // 4. Changing bound wallet to different key fails (409)
    const changeBindRes = await fetch(`${srv.baseUrl}/api/users/me/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ stellarPublicKey: kpB.publicKey() }),
    })
    assert.equal(changeBindRes.status, 409)

    // 5. Disconnecting bound wallet via null or "" fails with 403 Forbidden
    for (const badVal of [null, '']) {
      const disconnectRes = await fetch(`${srv.baseUrl}/api/users/me/profile`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ stellarPublicKey: badVal }),
      })
      assert.equal(disconnectRes.status, 403)
    }

    // 6. Binding Account A's wallet onto Account B fails with 409 Conflict (1-to-1)
    const stealRes = await fetch(`${srv.baseUrl}/api/users/me/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ stellarPublicKey: kpA.publicKey() }),
    })
    assert.equal(stealRes.status, 409)

    // 7. Freighter challenge + wrong signature fails (401) and burns nonce
    const ch1Res = await fetch(`${srv.baseUrl}/api/auth/freighter/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publicKey: kpA.publicKey() }),
    })
    assert.equal(ch1Res.status, 200)
    const ch1 = (await ch1Res.json()) as { data: { nonce: string; message: string } }
    const wrongSig = Buffer.from(kpB.sign(buildSep53MessageDigest(ch1.data.message))).toString('base64')
    const badVerifyRes = await fetch(`${srv.baseUrl}/api/auth/freighter/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        publicKey: kpA.publicKey(),
        nonce: ch1.data.nonce,
        signature: wrongSig,
      }),
    })
    assert.equal(badVerifyRes.status, 401)

    // 8. Valid SEP-53 Freighter signature returns JWT + user and burns nonce against replay
    const ch2Res = await fetch(`${srv.baseUrl}/api/auth/freighter/challenge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publicKey: kpA.publicKey() }),
    })
    assert.equal(ch2Res.status, 200)
    const ch2 = (await ch2Res.json()) as { data: { nonce: string; message: string } }
    const validSig = Buffer.from(kpA.sign(buildSep53MessageDigest(ch2.data.message))).toString('base64')
    const goodVerifyRes = await fetch(`${srv.baseUrl}/api/auth/freighter/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        publicKey: kpA.publicKey(),
        nonce: ch2.data.nonce,
        signature: validSig,
      }),
    })
    assert.equal(goodVerifyRes.status, 200)
    const goodBody = (await goodVerifyRes.json()) as {
      data: { token: string; user: { id: string; stellarPublicKey: string; passwordHash?: unknown } }
    }
    assert.ok(goodBody.data.token.length > 20)
    assert.equal(goodBody.data.user.id, userAId)
    assert.equal(goodBody.data.user.stellarPublicKey, kpA.publicKey())
    assert.equal('passwordHash' in goodBody.data.user, false)

    // Replay same nonce must fail (401)
    const replayRes = await fetch(`${srv.baseUrl}/api/auth/freighter/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        publicKey: kpA.publicKey(),
        nonce: ch2.data.nonce,
        signature: validSig,
      }),
    })
    assert.equal(replayRes.status, 401)
  } finally {
    await prisma.user
      .deleteMany({
        where: { id: { in: [userAId, userBId].filter(Boolean) } },
      })
      .catch(() => {})
    await srv.close()
  }
})
