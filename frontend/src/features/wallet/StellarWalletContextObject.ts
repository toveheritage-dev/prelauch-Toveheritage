import { createContext } from 'react'
import type { ApiPublicStellarConfig, ApiUser } from '../../types/api'

export type StellarTxStage = 'SIGNING_FREIGHTER' | 'SUBMITTING_STELLAR'

export interface EscrowPaymentParams {
  destination: string
  amount: number | string
  memoText: string
  payoutOperations?: Array<{
    destination: string
    amount: number
    roleLabel?: string
  }>
  coaProof?: {
    assetCode: string
    certificateId: string
  }
  onStageChange?: (stage: StellarTxStage) => void
}

export interface TrustlineParams {
  assetCode: string
  issuerPublicKey: string
  onStageChange?: (stage: StellarTxStage) => void
}

export interface PrefetchedCheckoutMeta {
  accountLoaded: boolean
  feeP90Stroops: number
}

export interface EscrowAccountCheckResult {
  checkedAddress: string
  active: boolean
  status: number | null
  xlmBalance: string | null
}

export interface SignAndSubmitXdrParams {
  unsignedXdr: string
  networkPassphrase?: string
  requiredSignerAddress?: string
  onStageChange?: (stage: StellarTxStage) => void
}

export interface StellarWalletContextValue {
  isFreighterInstalled: boolean
  connected: boolean
  address: string | null
  linkedAddress: string | null
  freighterMismatch: boolean
  network: string | null
  networkPassphrase: string | null
  isWrongNetwork: boolean
  xlmBalance: string | null
  accountNeedsFunding: boolean
  balanceLoading: boolean
  connecting: boolean
  walletError: string | null
  stellarConfig: ApiPublicStellarConfig
  prefetchedFeeStroops: number
  clearWalletError: () => void
  connectWallet: () => Promise<string | null>
  bindPermanentWallet: (publicKey: string) => Promise<ApiUser>
  disconnectWallet: () => Promise<void>
  refreshBalance: (overrideAddress?: string | null) => Promise<void>
  prefetchCheckoutParams: (overrideAddress?: string | null) => Promise<PrefetchedCheckoutMeta>
  checkAccountActiveOnHorizon: (publicKey: string) => Promise<EscrowAccountCheckResult>
  fundAccountWithFriendbot: (publicKey: string) => Promise<void>
  fundWithFriendbot: () => Promise<void>
  hasCertificateTrustline: (params: TrustlineParams) => Promise<boolean>
  authorizeCertificateTrustline: (
    params: TrustlineParams
  ) => Promise<{ alreadyAuthorized: boolean; txHash: string | null }>
  sendEscrowPayment: (params: EscrowPaymentParams) => Promise<string>
  signAndSubmitXdr: (params: SignAndSubmitXdrParams) => Promise<string>
}

export const StellarWalletContext = createContext<StellarWalletContextValue | null>(
  null
)
