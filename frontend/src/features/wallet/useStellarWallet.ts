import { useContext } from 'react'
import {
  StellarWalletContext,
  type StellarWalletContextValue,
} from './StellarWalletContextObject'

export function useStellarWallet(): StellarWalletContextValue {
  const ctx = useContext(StellarWalletContext)
  if (!ctx) {
    throw new Error('useStellarWallet must be used within StellarWalletProvider')
  }
  return ctx
}
