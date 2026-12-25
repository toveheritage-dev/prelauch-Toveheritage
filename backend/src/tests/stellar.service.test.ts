import assert from 'node:assert/strict'
import test from 'node:test'
import { Keypair } from '@stellar/stellar-sdk'
import {
  createHorizonServer,
  deriveCertificateAssetCode,
  extractSafeHorizonError,
  formatQuotationShortCode,
  generateQuotationShortCode,
  getBackofficeStellarHealth,
  truncateMemoBytes,
  validateEscrowKeyConfiguration,
  verifyBackofficeSettlementTxOnHorizon,
  verifyIncomingPaymentOnHorizon,
  type HorizonVerifyClient,
} from '../services/stellar.service'
import { AppError } from '../utils/AppError'

function createMockHorizonClient(options: {
  successful?: boolean
  memoType?: string
  memo?: string
  sourceAccount?: string
  ops?: Array<Record<string, unknown>>
}): HorizonVerifyClient {
  return {
    transactions: () => ({
      transaction: () => ({
        call: async () => ({
          successful: options.successful ?? true,
          memo_type: options.memoType ?? 'text',
          memo: options.memo,
          source_account: options.sourceAccount ?? Keypair.random().publicKey(),
          ledger_attr: 421055,
        }),
      }),
    }),
    operations: () => ({
      forTransaction: () => ({
        call: async () => ({
          records: options.ops ?? [],
        }),
      }),
    }),
  }
}

test('deriveCertificateAssetCode generates valid <=12-char alphanumeric Stellar Asset codes deterministically', () => {
  const codeA = deriveCertificateAssetCode('cm49x9abc0001u7x9q2w1z8k2')
  const codeB = deriveCertificateAssetCode('cm49x9abc0001u7x9q2w1z8k2')
  const codeC = deriveCertificateAssetCode('cm49x9abc0002u7x9q2w1z9m9')

  assert.equal(codeA, codeB)
  assert.notEqual(codeA, codeC)
  assert.ok(codeA.startsWith('THC'))
  assert.ok(codeA.length >= 4 && codeA.length <= 12)
  assert.match(codeA, /^[A-Z0-9]+$/)
})

test('generateQuotationShortCode & formatQuotationShortCode fit inside Stellar 28-byte text memo limit', () => {
  const generated = generateQuotationShortCode()
  assert.match(generated, /^TH-Q-[A-F0-9]{6}$/)
  assert.ok(Buffer.byteLength(generated, 'utf8') <= 28)

  const fallback = formatQuotationShortCode('cm4abc1234567890xyz', null)
  assert.ok(fallback.startsWith('TH-'))
  assert.ok(Buffer.byteLength(fallback, 'utf8') <= 28)
})

test('verifyIncomingPaymentOnHorizon accepts matching native XLM payment with valid memo', async () => {
  const buyer = Keypair.random().publicKey()
  const thWallet = Keypair.random().publicKey()
  const txHash = 'a'.repeat(64)

  const client = createMockHorizonClient({
    successful: true,
    memoType: 'text',
    memo: 'TH-Q-91A4B2',
    sourceAccount: buyer,
    ops: [
      {
        type: 'payment',
        asset_type: 'native',
        from: buyer,
        to: thWallet,
        amount: '150.0000000',
      },
    ],
  })

  const result = await verifyIncomingPaymentOnHorizon({
    txHash,
    expectedDestination: thWallet,
    expectedAmount: 150,
    expectedMemoOptions: ['TH-Q-91A4B2'],
    horizonClient: client,
  })

  assert.equal(result.txHash, txHash)
  assert.equal(result.buyerWallet, buyer)
  assert.equal(result.paidAmount, 150)
  assert.equal(result.ledger, 421055)
})

test('verifyIncomingPaymentOnHorizon verifies multi-op atomic split payouts across Seller, Artist, Collector, and Platform', async () => {
  const buyer = Keypair.random().publicKey()
  const seller = Keypair.random().publicKey()
  const artist = Keypair.random().publicKey()
  const collector1 = Keypair.random().publicKey()
  const thWallet = Keypair.random().publicKey()
  const txHash = 'c'.repeat(64)

  const multiClient = createMockHorizonClient({
    successful: true,
    memoType: 'text',
    memo: 'THQ-2026-MULTI',
    sourceAccount: buyer,
    ops: [
      { type: 'payment', asset_type: 'native', from: buyer, to: seller, amount: '1000.0000000' },
      { type: 'payment', asset_type: 'native', from: buyer, to: artist, amount: '50.0000000' },
      { type: 'payment', asset_type: 'native', from: buyer, to: collector1, amount: '10.0000000' },
      { type: 'payment', asset_type: 'native', from: buyer, to: thWallet, amount: '100.0000000' },
    ],
  })

  const expectedOperations = [
    { destination: seller, amount: 1000 },
    { destination: artist, amount: 50 },
    { destination: collector1, amount: 10 },
    { destination: thWallet, amount: 100 },
  ]

  const res = await verifyIncomingPaymentOnHorizon({
    txHash,
    expectedDestination: thWallet,
    expectedAmount: 1160,
    expectedOperations,
    expectedMemoOptions: ['THQ-2026-MULTI'],
    horizonClient: multiClient,
  })
  assert.equal(res.paidAmount, 1160)

  const underpaidArtistClient = createMockHorizonClient({
    successful: true,
    memoType: 'text',
    memo: 'THQ-2026-MULTI',
    sourceAccount: buyer,
    ops: [
      { type: 'payment', asset_type: 'native', from: buyer, to: seller, amount: '1000.0000000' },
      { type: 'payment', asset_type: 'native', from: buyer, to: artist, amount: '10.0000000' },
      { type: 'payment', asset_type: 'native', from: buyer, to: collector1, amount: '10.0000000' },
      { type: 'payment', asset_type: 'native', from: buyer, to: thWallet, amount: '100.0000000' },
    ],
  })

  await assert.rejects(
    () =>
      verifyIncomingPaymentOnHorizon({
        txHash,
        expectedDestination: thWallet,
        expectedAmount: 1160,
        expectedOperations,
        expectedMemoOptions: ['THQ-2026-MULTI'],
        horizonClient: underpaidArtistClient,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_PAYMENT_DETAILS'
  )
})

test('verifyIncomingPaymentOnHorizon rejects failed transactions, wrong destination, underpayment, and memo mismatch', async () => {
  const buyer = Keypair.random().publicKey()
  const thWallet = Keypair.random().publicKey()
  const attackerWallet = Keypair.random().publicKey()
  const txHash = 'b'.repeat(64)

  await assert.rejects(
    () =>
      verifyIncomingPaymentOnHorizon({
        txHash,
        expectedDestination: thWallet,
        expectedAmount: 100,
        expectedMemoOptions: ['TH-Q-1'],
        horizonClient: createMockHorizonClient({
          successful: false,
          memo: 'TH-Q-1',
        }),
      }),
    (err: unknown) => err instanceof AppError && err.code === 'STELLAR_TX_FAILED'
  )

  await assert.rejects(
    () =>
      verifyIncomingPaymentOnHorizon({
        txHash,
        expectedDestination: thWallet,
        expectedAmount: 100,
        expectedMemoOptions: ['TH-Q-EXPECTED'],
        horizonClient: createMockHorizonClient({
          successful: true,
          memo: 'TH-Q-WRONG',
        }),
      }),
    (err: unknown) => err instanceof AppError && err.code === 'MEMO_MISMATCH'
  )

  await assert.rejects(
    () =>
      verifyIncomingPaymentOnHorizon({
        txHash,
        expectedDestination: thWallet,
        expectedAmount: 100,
        expectedMemoOptions: ['TH-Q-1'],
        horizonClient: createMockHorizonClient({
          successful: true,
          memo: 'TH-Q-1',
          ops: [
            {
              type: 'payment',
              asset_type: 'native',
              from: buyer,
              to: attackerWallet,
              amount: '100.0000000',
            },
          ],
        }),
      }),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_PAYMENT_DETAILS'
  )

  await assert.rejects(
    () =>
      verifyIncomingPaymentOnHorizon({
        txHash,
        expectedDestination: thWallet,
        expectedAmount: 100,
        expectedMemoOptions: ['TH-Q-1'],
        horizonClient: createMockHorizonClient({
          successful: true,
          memo: 'TH-Q-1',
          ops: [
            {
              type: 'payment',
              asset_type: 'native',
              from: buyer,
              to: thWallet,
              amount: '95.0000000',
            },
          ],
        }),
      }),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_PAYMENT_DETAILS'
  )
})

test('createHorizonServer returns a warm singleton instance and verifyIncomingPaymentOnHorizon retries transient 404 replication lag cleanly', async () => {
  const s1 = createHorizonServer()
  const s2 = createHorizonServer()
  assert.strictEqual(s1, s2)

  const buyer = Keypair.random().publicKey()
  const thWallet = Keypair.random().publicKey()
  const txHash = 'c'.repeat(64)
  let attempts = 0

  const delayedClient: HorizonVerifyClient = {
    transactions: () => ({
      transaction: () => ({
        call: async () => {
          attempts += 1
          if (attempts < 3) {
            const notFoundErr = new Error('Not found') as Error & {
              response?: { status?: number }
            }
            notFoundErr.response = { status: 404 }
            throw notFoundErr
          }
          return {
            successful: true,
            memo_type: 'text',
            memo: 'TH-Q-RETRY',
            source_account: buyer,
            ledger_attr: 555001,
          }
        },
      }),
    }),
    operations: () => ({
      forTransaction: () => ({
        call: async () => ({
          records: [
            {
              type: 'payment',
              asset_type: 'native',
              from: buyer,
              to: thWallet,
              amount: '120.0000000',
            },
          ],
        }),
      }),
    }),
  }

  const res = await verifyIncomingPaymentOnHorizon({
    txHash,
    expectedDestination: thWallet,
    expectedAmount: 120,
    expectedMemoOptions: ['TH-Q-RETRY'],
    horizonClient: delayedClient,
  })

  assert.equal(attempts, 3)
  assert.equal(res.ledger, 555001)
  assert.equal(res.paidAmount, 120)
})

test('truncateMemoBytes limits UTF-8 memos to 28 bytes and extractSafeHorizonError surfaces Horizon result_codes', () => {
  const asciiLong = 'THQ-2026-VERY-LONG-QUOTATION-CODE-12345'
  const truncatedAscii = truncateMemoBytes(asciiLong, 28)
  assert.ok(Buffer.byteLength(truncatedAscii, 'utf8') <= 28)

  const multiByte = 'Artwork🎨'.repeat(10)
  const truncatedMulti = truncateMemoBytes(multiByte, 28)
  assert.ok(Buffer.byteLength(truncatedMulti, 'utf8') <= 28)

  const opNoIssuerErr = extractSafeHorizonError(
    {
      response: {
        status: 400,
        data: {
          extras: {
            result_codes: { transaction: 'tx_failed', operations: ['op_no_issuer'] },
          },
        },
      },
    },
    'fallback'
  )
  assert.equal(opNoIssuerErr.code, 'DESTINATION_NOT_FUNDED')
  assert.match(opNoIssuerErr.message, /op_no_issuer/)

  const badSeqErr = extractSafeHorizonError(
    {
      response: {
        status: 400,
        data: { extras: { result_codes: { transaction: 'tx_bad_seq' } } },
      },
    },
    'fallback'
  )
  assert.equal(badSeqErr.code, 'STELLAR_BAD_SEQ')
  assert.match(badSeqErr.message, /tx_bad_seq/)

  const badAuthErr = extractSafeHorizonError(
    {
      response: {
        status: 400,
        data: { extras: { result_codes: { transaction: 'tx_bad_auth' } } },
      },
    },
    'fallback'
  )
  assert.equal(badAuthErr.code, 'STELLAR_BAD_AUTH')
  assert.match(badAuthErr.message, /tx_bad_auth/)
})

test('validateEscrowKeyConfiguration & getBackofficeStellarHealth enforce trimmed keypair matching without leaking secrets', async () => {
  const kpA = Keypair.random()
  const kpB = Keypair.random()

  const emptyRes = validateEscrowKeyConfiguration({
    publicKey: kpA.publicKey(),
    secretKey: '   ',
  })
  assert.equal(emptyRes.escrowConfigured, false)
  assert.equal(emptyRes.issue, 'TH_WALLET_SECRET_KEY is not configured')

  const badPrefix = validateEscrowKeyConfiguration({
    publicKey: kpA.publicKey(),
    secretKey: 'GNOTASECRETSEED123',
  })
  assert.equal(badPrefix.escrowConfigured, false)
  assert.equal(badPrefix.issue, 'Secret key format must start with Stellar S...')

  const mismatch = validateEscrowKeyConfiguration({
    publicKey: kpA.publicKey(),
    secretKey: `  ${kpB.secret()}  `,
  })
  assert.equal(mismatch.escrowConfigured, false)
  assert.equal(mismatch.issue, 'Secret key does not match TH_WALLET_PUBLIC_KEY')

  const valid = validateEscrowKeyConfiguration({
    publicKey: kpA.publicKey(),
    secretKey: `  ${kpA.secret()}  `,
  })
  assert.equal(valid.escrowConfigured, true)
  assert.equal(valid.escrowPublicKey, kpA.publicKey())

  const health = await getBackofficeStellarHealth()
  assert.equal(typeof health.escrowConfigured, 'boolean')
  assert.equal(typeof health.escrowPublicKey, 'string')
  assert.equal('TH_WALLET_SECRET_KEY' in health, false)
})

test('verifyBackofficeSettlementTxOnHorizon enforces Escrow signer public key & memo matching', async () => {
  const escrowPub = Keypair.random().publicKey()
  const wrongPub = Keypair.random().publicKey()
  const txHash = 'e'.repeat(64)

  const okClient = createMockHorizonClient({
    successful: true,
    memoType: 'text',
    memo: 'TH-QT-SETTLE1',
    sourceAccount: escrowPub,
    ops: [{ type: 'manage_data', name: 'TH_COA_THC123' }],
  })

  const verified = await verifyBackofficeSettlementTxOnHorizon({
    txHash,
    expectedSignerPublicKey: escrowPub,
    expectedMemoOptions: ['TH-QT-SETTLE1'],
    horizonClient: okClient,
  })
  assert.equal(verified.txHash, txHash)
  assert.equal(verified.sourceAccount, escrowPub)

  const wrongSignerClient = createMockHorizonClient({
    successful: true,
    memoType: 'text',
    memo: 'TH-QT-SETTLE1',
    sourceAccount: wrongPub,
    ops: [],
  })

  await assert.rejects(
    () =>
      verifyBackofficeSettlementTxOnHorizon({
        txHash,
        expectedSignerPublicKey: escrowPub,
        expectedMemoOptions: ['TH-QT-SETTLE1'],
        horizonClient: wrongSignerClient,
      }),
    (err: unknown) =>
      err instanceof AppError &&
      err.code === 'SIGNER_WALLET_MISMATCH' &&
      err.statusCode === 400
  )
})
