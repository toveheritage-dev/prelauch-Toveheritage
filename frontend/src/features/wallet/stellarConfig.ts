import { Networks } from '@stellar/stellar-sdk'

export const TESTNET_PASSPHRASE_LITERAL = 'Test SDF Network ; September 2015'

export const STELLAR_TESTNET_PASSPHRASE =
  (import.meta.env.VITE_STELLAR_NETWORK_PASSPHRASE || '').trim() ||
  Networks.TESTNET ||
  TESTNET_PASSPHRASE_LITERAL

export const STELLAR_HORIZON_TESTNET_URL =
  (import.meta.env.VITE_STELLAR_HORIZON_URL || '').trim() ||
  'https://horizon-testnet.stellar.org'

export function resolveExactNetworkPassphrase(
  network?: 'TESTNET' | 'PUBLIC' | string | null,
  configuredPassphrase?: string | null
): string {
  const normalizedNet = (network || 'TESTNET').toUpperCase()
  if (normalizedNet === 'PUBLIC') {
    const trimmed = configuredPassphrase?.trim()
    return trimmed && trimmed !== TESTNET_PASSPHRASE_LITERAL ? trimmed : Networks.PUBLIC
  }
  return TESTNET_PASSPHRASE_LITERAL
}

export const STELLAR_SOROBAN_RPC_TESTNET_URL = 'https://soroban-testnet.stellar.org'
export const STELLAR_EXPERT_TESTNET_TX_BASE = 'https://stellar.expert/explorer/testnet/tx'
export const STELLAR_EXPERT_TESTNET_ASSET_BASE = 'https://stellar.expert/explorer/testnet/asset'
export const STELLAR_EXPERT_TESTNET_ACCOUNT_BASE = 'https://stellar.expert/explorer/testnet/account'

export function buildStellarExpertAccountUrl(
  publicKey?: string | null,
  baseUrl = STELLAR_EXPERT_TESTNET_ACCOUNT_BASE
): string | null {
  if (!publicKey) return null
  const trimmed = publicKey.trim()
  if (!/^G[A-Z2-7]{55}$/.test(trimmed)) return null
  return `${baseUrl.replace(/\/+$/, '')}/${trimmed}`
}

export function buildStellarExpertTxUrl(
  txHash?: string | null,
  baseUrl = STELLAR_EXPERT_TESTNET_TX_BASE
): string | null {
  if (!txHash) return null
  const trimmed = txHash.trim()
  if (!/^[a-fA-F0-9]{64}$/.test(trimmed)) return null
  return `${baseUrl.replace(/\/+$/, '')}/${trimmed}`
}

export function buildStellarExpertAssetUrl(
  assetCode?: string | null,
  issuerPublicKey?: string | null,
  baseUrl = STELLAR_EXPERT_TESTNET_ASSET_BASE
): string | null {
  if (!assetCode || !issuerPublicKey) return null
  if (!/^G[A-Z2-7]{55}$/.test(issuerPublicKey)) return null
  return `${baseUrl.replace(/\/+$/, '')}/${encodeURIComponent(`${assetCode}-${issuerPublicKey}`)}`
}

export function isStellarTestnet(
  network?: string | null,
  networkPassphrase?: string | null,
  expectedPassphrase = STELLAR_TESTNET_PASSPHRASE
): boolean {
  const normalizedPass = networkPassphrase?.trim()
  const normalizedNet = network?.trim().toUpperCase()

  if (normalizedPass && normalizedNet) {
    return normalizedPass === expectedPassphrase && normalizedNet === 'TESTNET'
  }
  if (normalizedPass) {
    return normalizedPass === expectedPassphrase
  }
  if (normalizedNet) {
    return normalizedNet === 'TESTNET'
  }
  return false
}
