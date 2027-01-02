import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { AuthContext } from './useAuth'
import {
  clearAuthToken,
  getAuthToken,
  onUnauthorized,
  setAuthToken,
} from '../services/api'
import { clearPrivateCache } from '../services/galleryCache'
import { authApi, usersApi } from '../services/heritageApi'
import type { ApiUser } from '../types/api'

const CACHED_USER_KEY = 'th_cached_user_v1'

function readCachedUser(): ApiUser | null {
  if (typeof window === 'undefined' || !getAuthToken()) return null
  try {
    const raw = window.localStorage.getItem(CACHED_USER_KEY)
    if (!raw) return null
    return JSON.parse(raw) as ApiUser
  } catch {
    return null
  }
}

function writeCachedUser(user: ApiUser | null) {
  if (typeof window === 'undefined') return
  try {
    if (user) {
      window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user))
    } else {
      window.localStorage.removeItem(CACHED_USER_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<ApiUser | null>(() => readCachedUser())
  const [loading, setLoading] = useState<boolean>(() =>
    Boolean(getAuthToken() && !readCachedUser())
  )
  const [walletConnected, setWalletConnected] = useState<boolean>(() =>
    Boolean(readCachedUser()?.stellarPublicKey)
  )

  const applyUser = useCallback((nextUser: ApiUser | null) => {
    setUserState(nextUser)
    writeCachedUser(nextUser)
    setWalletConnected(Boolean(nextUser?.stellarPublicKey))
  }, [])

  const refreshUser = useCallback(async (): Promise<ApiUser | null> => {
    const token = getAuthToken()
    if (!token) {
      applyUser(null)
      setLoading(false)
      return null
    }

    try {
      const me = await authApi.getMe()
      applyUser(me)
      return me
    } catch {
      clearAuthToken()
      clearPrivateCache()
      applyUser(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [applyUser])

  useEffect(() => {
    const token = getAuthToken()
    if (!token) return
    let active = true

    authApi
      .getMe()
      .then((me) => {
        if (!active) return
        applyUser(me)
      })
      .catch(() => {
        if (!active) return
        clearAuthToken()
        clearPrivateCache()
        applyUser(null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [applyUser])

  useEffect(() => {
    return onUnauthorized(() => {
      clearPrivateCache()
      applyUser(null)
    })
  }, [applyUser])

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await authApi.login({ email, password })
      if (res.token && res.user) {
        setAuthToken(res.token)
        clearPrivateCache()
        applyUser(res.user)
        setLoading(false)
      }
      return res
    },
    [applyUser]
  )

  const loginWithFreighter = useCallback(
    (payload: { user: ApiUser; token: string }) => {
      try {
        window.localStorage.removeItem('tove_heritage_freighter_disconnected')
      } catch {
        // Ignore storage errors
      }
      setAuthToken(payload.token)
      clearPrivateCache()
      applyUser(payload.user)
      setLoading(false)
    },
    [applyUser]
  )

  const register = useCallback(
    async (payload: {
      username: string
      email: string
      password: string
      country?: string
      phoneNumber?: string
      whatsappLink?: string
    }) => {
      return authApi.register({ ...payload, role: 'COLLECTOR' })
    },
    []
  )

  const verifyEmail = useCallback(
    async (email: string, code: string) => {
      const res = await authApi.verifyEmail({ email, code })
      setAuthToken(res.token)
      clearPrivateCache()
      applyUser(res.user)
      setLoading(false)
      return res.user
    },
    [applyUser]
  )

  const logout = useCallback(() => {
    clearAuthToken()
    clearPrivateCache()
    applyUser(null)
    setLoading(false)
  }, [applyUser])

  const connectFreighterWallet = useCallback(
    async (customPublicKey?: string) => {
      if (!user) {
        if (customPublicKey) setWalletConnected(true)
        return
      }

      if (user.stellarPublicKey && !customPublicKey) {
        setWalletConnected(true)
        return
      }

      if (!customPublicKey) {
        throw new Error('Freighter public key is required to bind to your profile.')
      }

      const updated = await usersApi.updateProfile({ stellarPublicKey: customPublicKey })
      applyUser(updated)
    },
    [user, applyUser]
  )

  const disconnectFreighterWallet = useCallback(() => {
    // Once a wallet is bound to a Collector account, it is permanent and cannot be disconnected.
    if (user?.stellarPublicKey) {
      setWalletConnected(true)
      return
    }
    setWalletConnected(false)
  }, [user?.stellarPublicKey])

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user),
        loading,
        walletConnected,
        login,
        loginWithFreighter,
        register,
        verifyEmail,
        logout,
        refreshUser,
        setUser: applyUser,
        connectFreighterWallet,
        disconnectFreighterWallet,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
