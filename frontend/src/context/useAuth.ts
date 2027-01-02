import { createContext, useContext } from 'react'
import type { ApiAuthPayload, ApiUser } from '../types/api'

export interface AuthContextValue {
  user: ApiUser | null
  isAuthenticated: boolean
  loading: boolean
  walletConnected: boolean
  login: (email: string, password: string) => Promise<ApiAuthPayload>
  loginWithFreighter: (payload: { user: ApiUser; token: string }) => void
  register: (payload: {
    username: string
    email: string
    password: string
    country?: string
    phoneNumber?: string
    whatsappLink?: string
  }) => Promise<ApiAuthPayload>
  verifyEmail: (email: string, code: string) => Promise<ApiUser>
  logout: () => void
  refreshUser: () => Promise<ApiUser | null>
  setUser: (user: ApiUser | null) => void
  connectFreighterWallet: (customPublicKey?: string) => Promise<void>
  disconnectFreighterWallet: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return ctx
}
