import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Asset,
  Horizon,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-sdk'
import {
  WatchWalletChanges,
  getAddress,
  getNetwork,
  getNetworkDetails,
  isAllowed,
  isConnected,
  requestAccess,
  signTransaction,
} from '@stellar/freighter-api'
import { useAuth } from '../../context/useAuth'
import { clearPrivateCache } from '../../services/galleryCache'
import { transactionsApi, usersApi } from '../../services/heritageApi'
import type { ApiPublicStellarConfig, ApiUser } from '../../types/api'
import {
  StellarWalletContext,
  type EscrowAccountCheckResult,
  type EscrowPaymentParams,
  type PrefetchedCheckoutMeta,
  type SignAndSubmitXdrParams,
  type TrustlineParams,
} from './StellarWalletContextObject'
import {
  STELLAR_EXPERT_TESTNET_ASSET_BASE,
  STELLAR_EXPERT_TESTNET_TX_BASE,
  STELLAR_HORIZON_TESTNET_URL,
  STELLAR_TESTNET_PASSPHRASE,
  TESTNET_PASSPHRASE_LITERAL,
  isStellarTestnet,
  resolveExactNetworkPassphrase,
} from './stellarConfig'
import {
  formatStellarAmount,
  truncateStellarMemoText,
} from './stellarAsset'

const ENV_NETWORK =
  import.meta.env.VITE_STELLAR_NETWORK === 'PUBLIC' ? 'PUBLIC' : 'TESTNET'

const DEFAULT_STELLAR_CONFIG: ApiPublicStellarConfig = {
  network: ENV_NETWORK,
  networkPassphrase:
    ENV_NETWORK === 'PUBLIC'
      ? Networks.PUBLIC
      : STELLAR_TESTNET_PASSPHRASE,
  horizonUrl:
    ENV_NETWORK === 'PUBLIC'
      ? 'https://horizon.stellar.org'
      : STELLAR_HORIZON_TESTNET_URL,
  thWalletPublicKey: (import.meta.env.VITE_TH_WALLET_PUBLIC_KEY || '').trim(),
  explorerTxBaseUrl:
    ENV_NETWORK === 'PUBLIC'
      ? 'https://stellar.expert/explorer/public/tx'
      : STELLAR_EXPERT_TESTNET_TX_BASE,
  explorerAssetBaseUrl:
    ENV_NETWORK === 'PUBLIC'
      ? 'https://stellar.expert/explorer/public/asset'
      : STELLAR_EXPERT_TESTNET_ASSET_BASE,
}

const PREFETCH_FEE_TTL_MS = 30_000
const MIN_PRIORITY_FEE_STROOPS = 1500
const DEFAULT_PRIORITY_FEE_STROOPS = 2000
const MAX_PRIORITY_FEE_STROOPS = 50_000

const horizonServerPool = new Map<string, Horizon.Server>()
function getHorizonClient(horizonUrl: string): Horizon.Server {
  let server = horizonServerPool.get(horizonUrl)
  if (!server) {
    server = new Horizon.Server(horizonUrl)
    horizonServerPool.set(horizonUrl, server)
  }
  return server
}

async function readFreighterNetwork(): Promise<{
  network: string | null
  networkPassphrase: string | null
}> {
  try {
    const details = await getNetworkDetails()
    if (!details.error && (details.network || details.networkPassphrase)) {
      return {
        network: details.network || null,
        networkPassphrase: details.networkPassphrase || null,
      }
    }
  } catch {
    // Fallback to getNetwork below
  }

  const basic = await getNetwork()
  return {
    network: basic.network || null,
    networkPassphrase: basic.networkPassphrase || null,
  }
}

const DISCONNECT_STORAGE_KEY = 'tove_heritage_freighter_disconnected'

function extractFreighterError(err: unknown): string | null {
  if (!err) return null
  if (typeof err === 'string') return err
  if (typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message
  }
  return String(err)
}

interface HorizonErrorPayload {
  title?: string
  detail?: string
  extras?: {
    result_codes?: {
      transaction?: string
      operations?: string[]
    }
  }
}

function formatHorizonSubmitError(err: unknown, fallback: string): string {
  const anyErr = err as {
    message?: string
    response?: {
      status?: number
      data?: HorizonErrorPayload
    }
    data?: HorizonErrorPayload
  }

  const status = anyErr?.response?.status
  const resData = anyErr?.response?.data ?? anyErr?.data
  const resultCodes = resData?.extras?.result_codes
  const txCode = resultCodes?.transaction
  const opCodes = Array.isArray(resultCodes?.operations) ? resultCodes.operations : []

  const codeParts = [
    txCode ? `tx: ${txCode}` : null,
    opCodes.length > 0 ? `ops: ${opCodes.join(', ')}` : null,
  ].filter(Boolean)
  const codeBadge = codeParts.length > 0 ? `[${codeParts.join(' | ')}]` : ''

  if (status === 404 && !codeBadge) {
    return 'Wallet account is not active or unfunded on Stellar Testnet (Horizon 404). Fund via Testnet Friendbot first.'
  }
  if (opCodes.includes('op_no_destination') || opCodes.includes('op_no_issuer')) {
    return `Escrow Wallet (TH_WALLET_PUBLIC_KEY) is not funded or active on Stellar Testnet ${codeBadge}. Activate the Escrow Wallet via Testnet Friendbot before Authorizing Trustline or Paying.`
  }
  if (txCode === 'tx_bad_seq') {
    return `Transaction sequence number expired (tx_bad_seq) ${codeBadge}. Account state refreshed automatically—please click the button again to submit with the latest sequence.`
  }
  if (txCode === 'tx_too_late') {
    return `Signature window expired (tx_too_late) ${codeBadge}. Please retry and approve the Freighter popup within 180 seconds.`
  }
  if (txCode === 'tx_bad_auth') {
    return `Transaction authorization failed (tx_bad_auth) ${codeBadge}. Ensure Freighter is on Testnet with passphrase '${TESTNET_PASSPHRASE_LITERAL}' and the active account matches.`
  }
  if (opCodes.includes('op_underfunded') || txCode === 'tx_insufficient_balance') {
    return `Insufficient Testnet XLM balance in Freighter wallet for payment amount + minimum balance reserve + network fee ${codeBadge}.`
  }
  if (opCodes.includes('op_low_reserve')) {
    return `Insufficient Testnet XLM balance for the new trustline reserve (~0.5 XLM extra reserve required per trustline) ${codeBadge}.`
  }
  if (opCodes.includes('op_no_trust')) {
    return `Digital Certificate trustline is not authorized on the destination wallet yet ${codeBadge}.`
  }
  if (opCodes.includes('op_malformed')) {
    return `Invalid Stellar operation parameters (op_malformed) ${codeBadge}. Check amount format (max 7 decimals, no commas) and destination address.`
  }
  if (txCode === 'tx_insufficient_fee' || txCode === 'tx_bad_fee') {
    return `Insufficient network fee ${codeBadge}. Please retry submission.`
  }
  if (codeBadge) {
    const detail = resData?.detail || resData?.title
    return detail
      ? `Horizon rejected transaction ${codeBadge}: ${detail}`
      : `Horizon rejected transaction ${codeBadge}.`
  }

  return anyErr?.message || fallback
}

interface AccountAndFeeCache {
  address: string | null
  horizonUrl: string
  account: Horizon.AccountResponse | null
  accountAt: number
  feeP90Stroops: number
  feeAt: number
}

export function StellarWalletProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, setUser } = useAuth()

  const [stellarConfig, setStellarConfig] = useState<ApiPublicStellarConfig>(
    DEFAULT_STELLAR_CONFIG
  )
  const [isFreighterInstalled, setIsFreighterInstalled] = useState(false)
  const [connected, setConnected] = useState(false)
  const [address, setAddress] = useState<string | null>(null)
  const [network, setNetwork] = useState<string | null>(null)
  const [networkPassphrase, setNetworkPassphrase] = useState<string | null>(null)
  const [xlmBalance, setXlmBalance] = useState<string | null>(null)
  const [accountNeedsFunding, setAccountNeedsFunding] = useState(false)
  const [balanceLoading, setBalanceLoading] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [walletError, setWalletError] = useState<string | null>(null)
  const [prefetchedFeeStroops, setPrefetchedFeeStroops] = useState<number>(
    DEFAULT_PRIORITY_FEE_STROOPS
  )

  const prefetchRef = useRef<AccountAndFeeCache>({
    address: null,
    horizonUrl: STELLAR_HORIZON_TESTNET_URL,
    account: null,
    accountAt: 0,
    feeP90Stroops: DEFAULT_PRIORITY_FEE_STROOPS,
    feeAt: 0,
  })
  const inflightPrefetchRef = useRef<Promise<PrefetchedCheckoutMeta> | null>(null)

  const horizonUrl =
    (import.meta.env.VITE_STELLAR_HORIZON_URL || '').trim() ||
    stellarConfig.horizonUrl ||
    STELLAR_HORIZON_TESTNET_URL
  const activePassphrase = resolveExactNetworkPassphrase(
    stellarConfig.network || ENV_NETWORK,
    (import.meta.env.VITE_STELLAR_NETWORK_PASSPHRASE || '').trim() ||
      stellarConfig.networkPassphrase
  )
  const isWrongNetwork = Boolean(
    connected && !isStellarTestnet(network, networkPassphrase, activePassphrase)
  )

  const resolvePriorityFee = useCallback(async (server: Horizon.Server): Promise<number> => {
    const cache = prefetchRef.current
    if (
      cache.horizonUrl === horizonUrl &&
      cache.feeAt > 0 &&
      Date.now() - cache.feeAt < PREFETCH_FEE_TTL_MS
    ) {
      return cache.feeP90Stroops
    }

    try {
      const stats = await server.feeStats()
      const rawP90 = Number(stats?.fee_charged?.p90 ?? DEFAULT_PRIORITY_FEE_STROOPS)
      const clamped = Math.max(
        MIN_PRIORITY_FEE_STROOPS,
        Math.min(
          Number.isFinite(rawP90) ? Math.ceil(rawP90) : DEFAULT_PRIORITY_FEE_STROOPS,
          MAX_PRIORITY_FEE_STROOPS
        )
      )
      prefetchRef.current.feeP90Stroops = clamped
      prefetchRef.current.feeAt = Date.now()
      prefetchRef.current.horizonUrl = horizonUrl
      setPrefetchedFeeStroops(clamped)
      return clamped
    } catch {
      return DEFAULT_PRIORITY_FEE_STROOPS
    }
  }, [horizonUrl])

  const prefetchCheckoutParams = useCallback(
    async (overrideAddress?: string | null): Promise<PrefetchedCheckoutMeta> => {
      const targetAddress = overrideAddress ?? address
      if (inflightPrefetchRef.current) {
        return inflightPrefetchRef.current
      }

      const server = getHorizonClient(horizonUrl)
      const req = (async (): Promise<PrefetchedCheckoutMeta> => {
        const feePromise = resolvePriorityFee(server)
        const validKey = targetAddress && /^G[A-Z2-7]{55}$/.test(targetAddress)
        const accountPromise = validKey
          ? server.loadAccount(targetAddress).catch((err: unknown) => {
              const status = (err as { response?: { status?: number } })?.response?.status
              if (status === 404) {
                setXlmBalance('0.0000000')
                setAccountNeedsFunding(true)
              }
              return null
            })
          : Promise.resolve(null)

        const [account, feeP90Stroops] = await Promise.all([accountPromise, feePromise])

        if (account && validKey) {
          prefetchRef.current = {
            address: targetAddress,
            horizonUrl,
            account,
            accountAt: Date.now(),
            feeP90Stroops,
            feeAt: Date.now(),
          }
          const nativeLine = account.balances.find((line) => line.asset_type === 'native')
          setXlmBalance(nativeLine ? nativeLine.balance : '0.0000000')
          setAccountNeedsFunding(false)
        }

        return {
          accountLoaded: Boolean(account),
          feeP90Stroops,
        }
      })().finally(() => {
        inflightPrefetchRef.current = null
      })

      inflightPrefetchRef.current = req
      return req
    },
    [address, horizonUrl, resolvePriorityFee]
  )

  const refreshBalance = useCallback(
    async (overrideAddress?: string | null) => {
      const targetAddress = overrideAddress ?? address
      if (!targetAddress || !/^G[A-Z2-7]{55}$/.test(targetAddress)) {
        setXlmBalance(null)
        setAccountNeedsFunding(false)
        return
      }

      setBalanceLoading(true)
      try {
        await prefetchCheckoutParams(targetAddress)
      } finally {
        setBalanceLoading(false)
      }
    },
    [address, prefetchCheckoutParams]
  )

  const bindPermanentWallet = useCallback(
    async (rawPublicKey: string): Promise<ApiUser> => {
      if (!isAuthenticated || !user) {
        throw new Error('Authentication required before permanently binding a wallet.')
      }
      if (user.role === 'BACKOFFICE') {
        throw new Error('Backoffice accounts use the shared platform Treasury escrow.')
      }

      const cleanKey = rawPublicKey.trim().toUpperCase()
      if (!/^G[A-Z2-7]{55}$/.test(cleanKey)) {
        throw new Error('Invalid Stellar public key detected from Freighter.')
      }

      if (user.stellarPublicKey) {
        if (user.stellarPublicKey === cleanKey) {
          return user
        }
        throw new Error(
          'Your account already has a permanently bound Stellar wallet and it cannot be changed.'
        )
      }

      const updatedUser = await usersApi.updateProfile({
        stellarPublicKey: cleanKey,
      })
      clearPrivateCache()
      setUser(updatedUser)
      try {
        localStorage.removeItem(DISCONNECT_STORAGE_KEY)
      } catch {
        // Ignore storage restrictions
      }
      return updatedUser
    },
    [isAuthenticated, setUser, user]
  )

  useEffect(() => {
    let active = true
    transactionsApi
      .getStellarConfig()
      .then((cfg) => {
        if (!active || !cfg) return
        setStellarConfig(cfg)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const boundWalletAddress =
    user && user.role !== 'BACKOFFICE' ? user.stellarPublicKey || null : null
  const isBackofficeUser = user?.role === 'BACKOFFICE'

  useEffect(() => {
    let active = true
    let watcher: WatchWalletChanges | null = null

    const bootstrap = async () => {
      try {
        const connRes = await isConnected()
        if (!active) return
        const installed = Boolean(connRes.isConnected && !connRes.error)
        setIsFreighterInstalled(installed)
        if (!installed) return

        // Only allow temporary local disconnect suppression for Backoffice local escrow signer
        const manuallyDisconnected =
          isBackofficeUser && localStorage.getItem(DISCONNECT_STORAGE_KEY) === 'true'
        if (manuallyDisconnected) return
        if (!isBackofficeUser) {
          try {
            localStorage.removeItem(DISCONNECT_STORAGE_KEY)
          } catch {
            // Ignore storage errors
          }
        }

        const allowedRes = await isAllowed()
        if (!active || !allowedRes.isAllowed) return

        const [addrRes, netRes] = await Promise.all([getAddress(), readFreighterNetwork()])
        if (!active) return

        if (addrRes.address) {
          setAddress(addrRes.address.trim().toUpperCase())
          setNetwork(netRes.network)
          setNetworkPassphrase(netRes.networkPassphrase)
          setConnected(true)
        }

        watcher = new WatchWalletChanges(3000)
        watcher.watch(({ address: nextAddr, network: nextNet, networkPassphrase: nextPass }) => {
          if (!active) return
          if (isBackofficeUser && localStorage.getItem(DISCONNECT_STORAGE_KEY) === 'true') return
          if (nextAddr) {
            setAddress(nextAddr.trim().toUpperCase())
            setNetwork(nextNet || null)
            setNetworkPassphrase(nextPass || null)
            setConnected(true)
          }
        })
      } catch {
        // Browser environment without Freighter extension
      }
    }

    void bootstrap()

    return () => {
      active = false
      watcher?.stop()
    }
  }, [isBackofficeUser])

  useEffect(() => {
    if (!connected || !address || isWrongNetwork) {
      return
    }
    void prefetchCheckoutParams(boundWalletAddress || address)
  }, [connected, address, isWrongNetwork, boundWalletAddress, prefetchCheckoutParams])

  const connectWallet = useCallback(async (): Promise<string | null> => {
    setConnecting(true)
    setWalletError(null)
    try {
      const conn = await isConnected()
      if (!conn.isConnected || conn.error) {
        const msg =
          extractFreighterError(conn.error) ||
          'Freighter Wallet browser extension not detected. Please install Freighter and refresh.'
        setIsFreighterInstalled(false)
        setWalletError(msg)
        throw new Error(msg)
      }

      setIsFreighterInstalled(true)
      localStorage.removeItem(DISCONNECT_STORAGE_KEY)

      const accessRes = await requestAccess()
      const accessErr = extractFreighterError(accessRes.error)
      if (accessErr || !accessRes.address) {
        const msg = accessErr || 'Freighter wallet access was declined.'
        setWalletError(msg)
        throw new Error(msg)
      }

      const netRes = await readFreighterNetwork()
      const activeAddr = accessRes.address.trim().toUpperCase()
      const activeNet = netRes.network
      const activePass = netRes.networkPassphrase

      setAddress(activeAddr)
      setNetwork(activeNet)
      setNetworkPassphrase(activePass)
      setConnected(true)

      if (isStellarTestnet(activeNet, activePass, activePassphrase)) {
        await prefetchCheckoutParams(activeAddr)
      }

      return activeAddr
    } finally {
      setConnecting(false)
    }
  }, [activePassphrase, prefetchCheckoutParams])

  const disconnectWallet = useCallback(async () => {
    // Collector bound wallets are immutable and cannot be disconnected or unlinked.
    if (!isBackofficeUser) {
      if (boundWalletAddress) {
        setWalletError('A bound Stellar wallet is permanent and cannot be disconnected.')
      }
      return
    }

    localStorage.setItem(DISCONNECT_STORAGE_KEY, 'true')
    prefetchRef.current.account = null
    prefetchRef.current.accountAt = 0
    setConnected(false)
    setAddress(null)
    setNetwork(null)
    setNetworkPassphrase(null)
    setXlmBalance(null)
    setAccountNeedsFunding(false)
    setWalletError(null)
    clearPrivateCache()
  }, [boundWalletAddress, isBackofficeUser])

  // Authoritative permanently bound address for Collectors; live Freighter address for Backoffice
  const linkedAddress = isBackofficeUser ? address : boundWalletAddress
  const freighterMismatch = Boolean(
    boundWalletAddress &&
      connected &&
      address &&
      boundWalletAddress.toUpperCase() !== address.toUpperCase()
  )

  const invalidateAccountCache = useCallback(() => {
    prefetchRef.current.account = null
    prefetchRef.current.accountAt = 0
  }, [])

  const checkAccountActiveOnHorizon = useCallback(
    async (publicKey: string): Promise<EscrowAccountCheckResult> => {
      const trimmed = publicKey.trim()
      if (!/^G[A-Z2-7]{55}$/.test(trimmed)) {
        return {
          checkedAddress: trimmed,
          active: false,
          status: 400,
          xlmBalance: null,
        }
      }
      try {
        const account = await getHorizonClient(horizonUrl).loadAccount(trimmed)
        const nativeLine = account.balances.find((line) => line.asset_type === 'native')
        return {
          checkedAddress: trimmed,
          active: true,
          status: 200,
          xlmBalance: nativeLine ? nativeLine.balance : '0.0000000',
        }
      } catch (err) {
        const status = (err as { response?: { status?: number } })?.response?.status ?? null
        return {
          checkedAddress: trimmed,
          active: false,
          status,
          xlmBalance: null,
        }
      }
    },
    [horizonUrl]
  )

  const fundAccountWithFriendbot = useCallback(
    async (publicKey: string) => {
      const trimmed = publicKey.trim()
      if (!/^G[A-Z2-7]{55}$/.test(trimmed)) {
        throw new Error('Invalid Stellar public key for Friendbot.')
      }
      if ((stellarConfig.network || ENV_NETWORK).toUpperCase() === 'PUBLIC') {
        throw new Error('Friendbot is only available on the Stellar Testnet network.')
      }
      const res = await fetch(
        `https://friendbot.stellar.org?addr=${encodeURIComponent(trimmed)}`
      )
      if (!res.ok) {
        throw new Error('Friendbot request failed. Wait a few seconds and retry.')
      }
      if (trimmed === address) {
        invalidateAccountCache()
        await refreshBalance(trimmed)
      }
    },
    [address, invalidateAccountCache, refreshBalance, stellarConfig.network]
  )

  const fundWithFriendbot = useCallback(async () => {
    if (!address) throw new Error('Please connect your Freighter wallet first.')
    await fundAccountWithFriendbot(address)
  }, [address, fundAccountWithFriendbot])

  const ensureReadyForTestnetSigning = useCallback(async (): Promise<string> => {
    if (!connected || !address) {
      const addr = await connectWallet()
      if (!addr) throw new Error('Freighter wallet connection is required.')
    }

    const netRes = await readFreighterNetwork()
    const currentNet = netRes.network || network
    const currentPass = netRes.networkPassphrase || networkPassphrase
    setNetwork(currentNet)
    setNetworkPassphrase(currentPass)

    if (!isStellarTestnet(currentNet, currentPass, activePassphrase)) {
      throw new Error(
        `Ensure Freighter is on Testnet with passphrase '${TESTNET_PASSPHRASE_LITERAL}' (detected: ${currentNet || currentPass || 'Unknown'}).`
      )
    }

    const addrRes = await getAddress()
    const signerAddress = (addrRes.address || address || '').trim().toUpperCase()
    if (!signerAddress) {
      throw new Error('Unable to read active Stellar public key from Freighter.')
    }
    if (
      boundWalletAddress &&
      signerAddress !== boundWalletAddress.trim().toUpperCase()
    ) {
      const shortBound = `${boundWalletAddress.slice(0, 6)}...${boundWalletAddress.slice(-4)}`
      throw new Error(
        `Please switch your Freighter extension back to your permanently bound wallet (${shortBound}) before signing.`
      )
    }
    return signerAddress
  }, [activePassphrase, address, boundWalletAddress, connectWallet, connected, network, networkPassphrase])

  /**
   * Always fetches a fresh Horizon AccountResponse (never uses cached sequence number)
   * and verifies destination/issuer TH_WALLET_PUBLIC_KEY is active on Horizon Testnet in parallel.
   */
  const loadFreshSigningContext = useCallback(
    async (signerAddress: string, targetCheckAddress?: string) => {
      const server = getHorizonClient(horizonUrl)
      invalidateAccountCache()

      const [account, feeStroops, targetStatus] = await Promise.all([
        server.loadAccount(signerAddress).catch((err: unknown) => {
          const status = (err as { response?: { status?: number } })?.response?.status
          if (status === 404) {
            setXlmBalance('0.0000000')
            setAccountNeedsFunding(true)
            throw new Error(
              `Freighter wallet (${signerAddress.slice(0, 6)}...${signerAddress.slice(-4)}) is not active or funded on Horizon Testnet (404). Fund Testnet XLM via Friendbot first.`
            )
          }
          throw err
        }),
        resolvePriorityFee(server),
        targetCheckAddress ? checkAccountActiveOnHorizon(targetCheckAddress) : Promise.resolve(null),
      ])

      const nativeLine = account.balances.find((line) => line.asset_type === 'native')
      setXlmBalance(nativeLine ? nativeLine.balance : '0.0000000')
      setAccountNeedsFunding(false)

      if (targetStatus && !targetStatus.active && targetStatus.status === 404) {
        const shortDest = `${targetStatus.checkedAddress.slice(0, 6)}...${targetStatus.checkedAddress.slice(-4)}`
        throw new Error(
          `Escrow wallet (${shortDest}) is not funded or active on Horizon Testnet (404). Activate the Escrow wallet via Testnet Friendbot before Authorizing Trustline or Paying.`
        )
      }

      return { server, account, feeStroops }
    },
    [checkAccountActiveOnHorizon, horizonUrl, invalidateAccountCache, resolvePriorityFee]
  )

  const hasCertificateTrustline = useCallback(
    async ({ assetCode, issuerPublicKey }: TrustlineParams): Promise<boolean> => {
      const targetKey = boundWalletAddress || address
      if (!targetKey || !/^G[A-Z2-7]{55}$/.test(issuerPublicKey)) return false
      try {
        const account = await getHorizonClient(horizonUrl).loadAccount(targetKey)
        return account.balances.some((line) => {
          if (
            line.asset_type !== 'credit_alphanum4' &&
            line.asset_type !== 'credit_alphanum12'
          ) {
            return false
          }
          return (
            line.asset_code === assetCode &&
            line.asset_issuer === issuerPublicKey
          )
        })
      } catch {
        return false
      }
    },
    [address, boundWalletAddress, horizonUrl]
  )

  const authorizeCertificateTrustline = useCallback(
    async ({ assetCode, issuerPublicKey, onStageChange }: TrustlineParams) => {
      const signerAddress = await ensureReadyForTestnetSigning()
      if (!/^G[A-Z2-7]{55}$/.test(issuerPublicKey)) {
        throw new Error(
          'TH_WALLET_PUBLIC_KEY (Digital Certificate issuer) is not configured in backend.'
        )
      }

      try {
        const { server, account, feeStroops } = await loadFreshSigningContext(
          signerAddress,
          issuerPublicKey
        )

        const alreadyAuthorized = account.balances.some(
          (line) =>
            (line.asset_type === 'credit_alphanum4' ||
              line.asset_type === 'credit_alphanum12') &&
            line.asset_code === assetCode &&
            line.asset_issuer === issuerPublicKey
        )
        if (alreadyAuthorized) {
          return { alreadyAuthorized: true, txHash: null }
        }

        const asset = new Asset(assetCode, issuerPublicKey)
        const tx = new TransactionBuilder(account, {
          fee: String(feeStroops),
          networkPassphrase: activePassphrase,
        })
          .addOperation(
            Operation.changeTrust({
              asset,
            })
          )
          .addMemo(Memo.text(truncateStellarMemoText(assetCode, 28)))
          .setTimeout(180)
          .build()

        onStageChange?.('SIGNING_FREIGHTER')
        const signed = await signTransaction(tx.toXDR(), {
          networkPassphrase: activePassphrase,
          address: signerAddress,
        })

        const signErr = extractFreighterError(signed.error)
        if (signErr || !signed.signedTxXdr) {
          throw new Error(signErr || 'Freighter signature cancelled.')
        }

        onStageChange?.('SUBMITTING_STELLAR')
        const parsedSigned = TransactionBuilder.fromXDR(
          signed.signedTxXdr,
          activePassphrase
        )
        const submitted = await server.submitTransaction(parsedSigned)

        invalidateAccountCache()
        await refreshBalance(signerAddress).catch(() => {})

        return { alreadyAuthorized: false, txHash: submitted.hash }
      } catch (err) {
        invalidateAccountCache()
        void refreshBalance(signerAddress).catch(() => {})
        throw new Error(
          formatHorizonSubmitError(
            err,
            'Failed to submit Trustline transaction to Stellar Testnet.'
          )
        )
      }
    },
    [
      activePassphrase,
      ensureReadyForTestnetSigning,
      invalidateAccountCache,
      loadFreshSigningContext,
      refreshBalance,
    ]
  )

  const sendEscrowPayment = useCallback(
    async ({
      destination,
      amount,
      memoText,
      payoutOperations,
      coaProof,
      onStageChange,
    }: EscrowPaymentParams): Promise<string> => {
      const signerAddress = await ensureReadyForTestnetSigning()
      const opsToSubmit =
        payoutOperations && payoutOperations.length > 0
          ? payoutOperations
          : [{ destination, amount: Number(amount), roleLabel: 'Escrow' }]

      for (const op of opsToSubmit) {
        if (!/^G[A-Z2-7]{55}$/.test(op.destination)) {
          throw new Error(
            `Invalid destination Stellar address for ${op.roleLabel || 'recipient'}.`
          )
        }
      }

      const safeMemo = truncateStellarMemoText(memoText, 28)

      try {
        const primaryCheckTarget = opsToSubmit[0]?.destination || destination
        const { server, account, feeStroops } = await loadFreshSigningContext(
          signerAddress,
          primaryCheckTarget
        )

        const txBuilder = new TransactionBuilder(account, {
          fee: String(feeStroops),
          networkPassphrase: activePassphrase,
        })

        for (const op of opsToSubmit) {
          txBuilder.addOperation(
            Operation.payment({
              destination: op.destination,
              asset: Asset.native(),
              amount: formatStellarAmount(op.amount),
            })
          )
        }

        if (coaProof?.assetCode && coaProof?.certificateId) {
          txBuilder.addOperation(
            Operation.manageData({
              name: `TH_COA_${coaProof.assetCode}`.slice(0, 64),
              value: coaProof.certificateId.slice(0, 64),
            })
          )
        }

        const tx = txBuilder
          .addMemo(Memo.text(safeMemo))
          .setTimeout(180)
          .build()

        onStageChange?.('SIGNING_FREIGHTER')
        const signed = await signTransaction(tx.toXDR(), {
          networkPassphrase: activePassphrase,
          address: signerAddress,
        })

        const signErr = extractFreighterError(signed.error)
        if (signErr || !signed.signedTxXdr) {
          throw new Error(signErr || 'Freighter payment signature cancelled.')
        }

        onStageChange?.('SUBMITTING_STELLAR')
        const parsedSigned = TransactionBuilder.fromXDR(
          signed.signedTxXdr,
          activePassphrase
        )
        const submitted = await server.submitTransaction(parsedSigned)

        invalidateAccountCache()
        void refreshBalance(signerAddress).catch(() => {})

        return submitted.hash
      } catch (err) {
        invalidateAccountCache()
        void refreshBalance(signerAddress).catch(() => {})
        throw new Error(
          formatHorizonSubmitError(
            err,
            'Failed to submit automatic settlement transaction to Stellar Testnet.'
          )
        )
      }
    },
    [
      activePassphrase,
      ensureReadyForTestnetSigning,
      invalidateAccountCache,
      loadFreshSigningContext,
      refreshBalance,
    ]
  )

  const signAndSubmitXdr = useCallback(
    async ({
      unsignedXdr,
      networkPassphrase: requestedPassphrase,
      requiredSignerAddress,
      onStageChange,
    }: SignAndSubmitXdrParams): Promise<string> => {
      const signerAddress = await ensureReadyForTestnetSigning()
      const expectedSigner = requiredSignerAddress?.trim()
      if (expectedSigner && signerAddress !== expectedSigner) {
        throw new Error(
          `Active Freighter wallet (${signerAddress.slice(0, 6)}...${signerAddress.slice(-4)}) does not match Escrow account (${expectedSigner.slice(0, 6)}...${expectedSigner.slice(-4)}). Switch your Freighter account to Escrow first.`
        )
      }

      const effectivePassphrase = resolveExactNetworkPassphrase(
        stellarConfig.network || ENV_NETWORK,
        requestedPassphrase || activePassphrase
      )

      try {
        onStageChange?.('SIGNING_FREIGHTER')
        const signed = await signTransaction(unsignedXdr, {
          networkPassphrase: effectivePassphrase,
          address: signerAddress,
        })

        const signErr = extractFreighterError(signed.error)
        if (signErr || !signed.signedTxXdr) {
          throw new Error(
            signErr || 'Freighter settlement transaction signature cancelled.'
          )
        }

        onStageChange?.('SUBMITTING_STELLAR')
        const server = getHorizonClient(horizonUrl)
        const parsedSigned = TransactionBuilder.fromXDR(
          signed.signedTxXdr,
          effectivePassphrase
        )
        const submitted = await server.submitTransaction(parsedSigned)

        invalidateAccountCache()
        void refreshBalance(signerAddress).catch(() => {})

        return submitted.hash
      } catch (err) {
        invalidateAccountCache()
        void refreshBalance(signerAddress).catch(() => {})
        throw new Error(
          formatHorizonSubmitError(
            err,
            'Failed to submit settlement transaction to Stellar Testnet.'
          )
        )
      }
    },
    [
      activePassphrase,
      ensureReadyForTestnetSigning,
      horizonUrl,
      invalidateAccountCache,
      refreshBalance,
      stellarConfig.network,
    ]
  )

  return (
    <StellarWalletContext.Provider
      value={{
        isFreighterInstalled,
        connected,
        address,
        linkedAddress,
        freighterMismatch,
        network,
        networkPassphrase,
        isWrongNetwork,
        xlmBalance,
        accountNeedsFunding,
        balanceLoading,
        connecting,
        walletError,
        stellarConfig,
        prefetchedFeeStroops,
        clearWalletError: () => setWalletError(null),
        connectWallet,
        bindPermanentWallet,
        disconnectWallet,
        refreshBalance,
        prefetchCheckoutParams,
        checkAccountActiveOnHorizon,
        fundAccountWithFriendbot,
        fundWithFriendbot,
        hasCertificateTrustline,
        authorizeCertificateTrustline,
        sendEscrowPayment,
        signAndSubmitXdr,
      }}
    >
      {children}
    </StellarWalletContext.Provider>
  )
}
