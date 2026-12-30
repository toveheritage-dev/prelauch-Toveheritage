import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../context/useAuth'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import { authApi, profileApi } from '../services/heritageApi'
import type { ApiUser } from '../types/api'

const USERNAME_PATTERN = /^[a-z0-9._]{3,30}$/

interface ProfileSnapshot {
  username: string
  email: string
  contactLink: string
}

interface ProfileSecurityViewProps {
  /** Extra left offset class for the fixed bottom Save Bar when rendered next to a desktop sidebar (e.g. "left-0 lg:left-72"). */
  saveBarLeftOffsetClassName?: string
  /** Callback fired after profile fields save cleanly. */
  onSaved?: (user: ApiUser) => void
}

function normalizeUsername(raw: string | null | undefined, emailFallback?: string): string {
  const candidate = (raw || emailFallback?.split('@')[0] || 'collector')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
  return candidate
}

function deriveSnapshot(user: ApiUser | null): ProfileSnapshot {
  return {
    username: normalizeUsername(user?.username, user?.email),
    email: (user?.email || '').trim().toLowerCase(),
    contactLink: (user?.contactLink ?? user?.whatsappLink ?? '').trim(),
  }
}

function getTwoLetterInitials(username: string): string {
  const cleaned = username.trim().replace(/^@+/, '')
  const segments = cleaned
    .split(/[._-]+/)
    .map((part) => part.replace(/[^a-zA-Z0-9]/g, ''))
    .filter(Boolean)

  if (segments.length >= 2) {
    return `${segments[0][0]}${segments[1][0]}`.toUpperCase()
  }

  const flat = cleaned.replace(/[^a-zA-Z0-9]/g, '')
  if (flat.length >= 2) {
    return flat.slice(0, 2).toUpperCase()
  }
  if (flat.length === 1) {
    return `${flat}${flat}`.toUpperCase()
  }
  return 'TH'
}

function truncateMiddleAddress(address: string, head = 6, tail = 4): string {
  if (address.length <= head + tail + 3) return address
  return `${address.slice(0, head)}...${address.slice(-tail)}`
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function isValidContactLink(value: string): boolean {
  if (value === '') return true
  if (/\s/.test(value)) return false
  try {
    const parsed = new URL(value)
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'wa.me' || parsed.hostname === 't.me') &&
      parsed.pathname.replace(/\//g, '').length > 0
    )
  } catch {
    return false
  }
}

const MONO_FONT_FAMILY =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace'
const SANS_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Inter", "Helvetica Neue", Arial, sans-serif'

export default function ProfileSecurityView({
  saveBarLeftOffsetClassName = 'left-0',
  onSaved,
}: ProfileSecurityViewProps) {
  const { user, setUser } = useAuth()
  const {
    connected: walletConnected,
    address: freighterAddress,
    connecting: walletConnecting,
    walletError,
    connectWallet,
    disconnectWallet,
  } = useStellarWallet()

  const walletKeyRef = useRef<string | null>(user?.stellarPublicKey ?? null)
  useEffect(() => {
    walletKeyRef.current = user?.stellarPublicKey ?? null
  }, [user?.stellarPublicKey])

  const initialSnap = useMemo(() => deriveSnapshot(user), [user])
  const [baseline, setBaseline] = useState<ProfileSnapshot>(initialSnap)
  const [username, setUsername] = useState<string>(initialSnap.username)
  const [email, setEmail] = useState<string>(initialSnap.email)
  const [contactLink, setContactLink] = useState<string>(initialSnap.contactLink)

  const dirtyRef = useRef(false)

  // Track changes against saved baseline
  const trimmedUsername = username.trim()
  const trimmedEmail = email.trim().toLowerCase()
  const trimmedContact = contactLink.trim()

  const usernameChanged = trimmedUsername !== baseline.username
  const emailChanged = trimmedEmail !== baseline.email
  const contactChanged = trimmedContact !== baseline.contactLink
  const hasUnsavedChanges = usernameChanged || emailChanged || contactChanged

  useEffect(() => {
    dirtyRef.current = hasUnsavedChanges
  }, [hasUnsavedChanges])

  // Fetch canonical profile state once on mount / user switch
  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    let active = true
    void profileApi
      .get()
      .then((fresh) => {
        if (!active) return
        setUser({
          ...fresh,
          stellarPublicKey: walletKeyRef.current,
        })
        const nextSnap = deriveSnapshot(fresh)
        setBaseline(nextSnap)
        if (!dirtyRef.current) {
          setUsername(nextSnap.username)
          setEmail(nextSnap.email)
          setContactLink(nextSnap.contactLink)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [userId, setUser])

  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [profileError, setProfileError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<{
    username?: string
    email?: string
    contactLink?: string
  }>({})
  const savedHideTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (savedHideTimerRef.current !== null) {
        window.clearTimeout(savedHideTimerRef.current)
      }
    }
  }, [])

  const resetSavedNoticeOnEdit = () => {
    if (savedHideTimerRef.current !== null) {
      window.clearTimeout(savedHideTimerRef.current)
      savedHideTimerRef.current = null
    }
    if (saveState === 'saved') {
      setSaveState('idle')
    }
  }

  // Local wallet action error feedback
  const [localWalletError, setLocalWalletError] = useState<string | null>(null)
  const isWalletSessionConnected = Boolean(walletConnected && freighterAddress)

  const handleWalletConnect = async () => {
    setLocalWalletError(null)
    try {
      await connectWallet()
    } catch (err) {
      setLocalWalletError(
        err instanceof Error
          ? err.message
          : 'Unable to connect Freighter Wallet.'
      )
    }
  }

  const handleWalletDisconnect = () => {
    setLocalWalletError(null)
    try {
      disconnectWallet()
    } catch {
      // Disconnecting without extension installed should never surface an error
    }
  }

  // Change password progressive disclosure (never triggers bottom Save Bar)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null)

  const validateProfileFields = (): {
    valid: boolean
    errors: { username?: string; email?: string; contactLink?: string }
  } => {
    const errors: { username?: string; email?: string; contactLink?: string } = {}
    if (!USERNAME_PATTERN.test(trimmedUsername)) {
      errors.username =
        'Use 3–30 lowercase letters, numbers, dots, or underscores.'
    }
    if (!isValidEmail(trimmedEmail)) {
      errors.email = 'Enter a valid email address.'
    }
    if (!isValidContactLink(trimmedContact)) {
      errors.contactLink =
        'Enter a valid https://wa.me/ or https://t.me/ link, or leave blank.'
    }
    return {
      valid: Object.keys(errors).length === 0,
      errors,
    }
  }

  const handleSaveProfileChanges = async () => {
    if (!hasUnsavedChanges || saveState === 'saving') return
    setProfileError(null)

    const validation = validateProfileFields()
    setFieldErrors(validation.errors)
    if (!validation.valid) return

    const payload: {
      username?: string
      email?: string
      contactLink?: string
    } = {}
    if (usernameChanged) payload.username = trimmedUsername
    if (emailChanged) payload.email = trimmedEmail
    if (contactChanged) payload.contactLink = trimmedContact

    setSaveState('saving')
    try {
      const updated = await profileApi.update(payload)
      const nextSnap = deriveSnapshot(updated)
      setBaseline(nextSnap)
      setUsername(nextSnap.username)
      setEmail(nextSnap.email)
      setContactLink(nextSnap.contactLink)
      setFieldErrors({})

      const mergedUser: ApiUser = {
        ...updated,
        stellarPublicKey: user?.stellarPublicKey ?? null,
      }
      setUser(mergedUser)
      onSaved?.(mergedUser)

      setSaveState('saved')
      if (savedHideTimerRef.current !== null) {
        window.clearTimeout(savedHideTimerRef.current)
      }
      savedHideTimerRef.current = window.setTimeout(() => {
        setSaveState('idle')
        savedHideTimerRef.current = null
      }, 900)
    } catch (err) {
      setSaveState('idle')
      setProfileError(
        err instanceof Error ? err.message : 'Unable to save profile changes.'
      )
    }
  }

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setPasswordError(null)
    setPasswordNotice(null)

    if (!currentPassword) {
      setPasswordError('Current password is required.')
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.')
      return
    }

    setPasswordBusy(true)
    try {
      await authApi.changePassword({
        currentPassword,
        newPassword,
        confirmPassword,
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordNotice('Password updated.')
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : 'Failed to update password.'
      )
    } finally {
      setPasswordBusy(false)
    }
  }

  const displayedUsername = trimmedUsername || baseline.username
  const initials = getTwoLetterInitials(displayedUsername)
  const saveBarVisible = hasUnsavedChanges || saveState === 'saving' || saveState === 'saved'

  return (
    <div
      style={{ fontFamily: SANS_FONT_FAMILY }}
      className="w-full max-w-[640px] mx-auto px-[24px] pb-[140px] text-[15px] leading-[1.5] text-[#f2f2f2]"
    >
      {/* 1. Identity */}
      <section aria-label="Identity" className="py-[36px]">
        <div className="flex flex-wrap items-center gap-[20px]">
          <div
            aria-hidden="true"
            style={{
              background: 'radial-gradient(circle at 35% 30%, #3a3a3a, #121212)',
              fontFamily: MONO_FONT_FAMILY,
            }}
            className="th-photo-scrim th-photo-keep w-[72px] h-[72px] rounded-full shrink-0 border border-[#2c2c2c] flex items-center justify-center text-[18px] tracking-[0.06em] text-[#f2f2f2] select-none"
          >
            {initials}
          </div>
          <h2 className="text-[22px] font-normal tracking-[-0.01em] text-[#f2f2f2] break-all">
            {displayedUsername}
          </h2>
        </div>
      </section>

      {/* 2. Wallet */}
      <section aria-labelledby="profile-wallet-heading" className="py-[36px]">
        <h3
          id="profile-wallet-heading"
          style={{ fontFamily: MONO_FONT_FAMILY }}
          className="text-[11px] uppercase tracking-[0.2em] text-[#8a8a8a] mb-5"
        >
          WALLET
        </h3>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          {isWalletSessionConnected && freighterAddress ? (
            <>
              <div className="flex items-center gap-3 min-w-0">
                <span
                  aria-hidden="true"
                  style={{ boxShadow: '0 0 10px rgba(255,255,255,.4)' }}
                  className="w-[6px] h-[6px] rounded-full bg-[#f2f2f2] shrink-0"
                />
                <span
                  style={{ fontFamily: MONO_FONT_FAMILY }}
                  className="text-[14px] text-[#f2f2f2] min-w-0 break-all"
                  title={freighterAddress}
                >
                  <span className="hidden sm:inline">{freighterAddress}</span>
                  <span className="sm:hidden">
                    {truncateMiddleAddress(freighterAddress, 6, 4)}
                  </span>
                </span>
              </div>

              <button
                type="button"
                onClick={handleWalletDisconnect}
                className="rounded-full border border-[#2c2c2c] text-[#f2f2f2] text-[14px] px-[20px] py-[10px] hover:border-[#f2f2f2] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-2 transition-colors th-profile-transition cursor-pointer shrink-0"
              >
                Disconnect
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="w-[6px] h-[6px] rounded-full bg-[#4f4f4f] shrink-0"
                />
                <span className="text-[15px] text-[#8a8a8a]">No wallet connected</span>
              </div>

              <button
                type="button"
                onClick={() => void handleWalletConnect()}
                disabled={walletConnecting}
                className="rounded-full border border-[#2c2c2c] text-[#f2f2f2] text-[14px] px-[20px] py-[10px] hover:border-[#f2f2f2] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-2 transition-colors th-profile-transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                {walletConnecting ? 'Connecting...' : 'Connect Stellar Wallet'}
              </button>
            </>
          )}
        </div>

        {(localWalletError || walletError) && (
          <p role="alert" className="mt-3 text-[13px] text-red-400">
            {localWalletError || walletError}
          </p>
        )}
      </section>

      {/* 3. Account */}
      <section aria-labelledby="profile-account-heading" className="py-[36px]">
        <h3
          id="profile-account-heading"
          style={{ fontFamily: MONO_FONT_FAMILY }}
          className="text-[11px] uppercase tracking-[0.2em] text-[#8a8a8a] mb-6"
        >
          ACCOUNT
        </h3>

        <div className="space-y-[28px]">
          <div>
            <label
              htmlFor="profile-username-input"
              className="block text-[12px] text-[#8a8a8a] mb-1"
            >
              Username
            </label>
            <input
              id="profile-username-input"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => {
                const next = e.target.value.replace(/^@+/, '').toLowerCase()
                setUsername(next)
                resetSavedNoticeOnEdit()
                if (fieldErrors.username) {
                  setFieldErrors((prev) => ({ ...prev, username: undefined }))
                }
                if (profileError) setProfileError(null)
              }}
              placeholder="aria.mahendra"
              className="w-full bg-transparent border-0 border-b border-[#2c2c2c] rounded-none pt-[8px] pb-[10px] text-[15px] text-[#f2f2f2] placeholder:text-[#4f4f4f] focus:outline-none focus:border-[#f2f2f2] transition-[border-color] duration-250 th-profile-input th-profile-transition"
            />
            {fieldErrors.username && (
              <p role="alert" className="mt-2 text-[12px] text-red-400">
                {fieldErrors.username}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="profile-email-input"
              className="block text-[12px] text-[#8a8a8a] mb-1"
            >
              Email
            </label>
            <input
              id="profile-email-input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                resetSavedNoticeOnEdit()
                if (fieldErrors.email) {
                  setFieldErrors((prev) => ({ ...prev, email: undefined }))
                }
                if (profileError) setProfileError(null)
              }}
              placeholder="collector@toveheritage.org"
              className="w-full bg-transparent border-0 border-b border-[#2c2c2c] rounded-none pt-[8px] pb-[10px] text-[15px] text-[#f2f2f2] placeholder:text-[#4f4f4f] focus:outline-none focus:border-[#f2f2f2] transition-[border-color] duration-250 th-profile-input th-profile-transition"
            />
            {fieldErrors.email && (
              <p role="alert" className="mt-2 text-[12px] text-red-400">
                {fieldErrors.email}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 4. Contact Link */}
      <section aria-labelledby="profile-contact-heading" className="py-[36px]">
        <h3
          id="profile-contact-heading"
          style={{ fontFamily: MONO_FONT_FAMILY }}
          className="text-[11px] uppercase tracking-[0.2em] text-[#8a8a8a] mb-6"
        >
          CONTACT LINK
        </h3>

        <div>
          <label
            htmlFor="profile-contact-link-input"
            className="block text-[12px] text-[#8a8a8a] mb-1"
          >
            Link other collectors can use to reach you
          </label>
          <input
            id="profile-contact-link-input"
            type="url"
            value={contactLink}
            onChange={(e) => {
              setContactLink(e.target.value)
              resetSavedNoticeOnEdit()
              if (fieldErrors.contactLink) {
                setFieldErrors((prev) => ({ ...prev, contactLink: undefined }))
              }
              if (profileError) setProfileError(null)
            }}
            placeholder="WhatsApp or Telegram link"
            className="w-full bg-transparent border-0 border-b border-[#2c2c2c] rounded-none pt-[8px] pb-[10px] text-[15px] text-[#f2f2f2] placeholder:text-[#4f4f4f] focus:outline-none focus:border-[#f2f2f2] transition-[border-color] duration-250 th-profile-input th-profile-transition"
          />
          {fieldErrors.contactLink && (
            <p role="alert" className="mt-2 text-[12px] text-red-400">
              {fieldErrors.contactLink}
            </p>
          )}
        </div>

        {profileError && (
          <p role="alert" className="mt-4 text-[13px] text-red-400">
            {profileError}
          </p>
        )}
      </section>

      {/* 5. Change Password (Progressive Disclosure) */}
      <section aria-label="Change password" className="py-[36px]">
        <button
          type="button"
          aria-expanded={passwordOpen}
          aria-controls="profile-change-password-panel"
          onClick={() => {
            setPasswordOpen((prev) => !prev)
            setPasswordError(null)
            setPasswordNotice(null)
          }}
          className="w-full flex items-center justify-between border-b border-[#2c2c2c] pb-3 text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-4 cursor-pointer group"
        >
          <span className="text-[15px] text-[#f2f2f2]">Change password</span>
          <span
            aria-hidden="true"
            style={{ fontFamily: MONO_FONT_FAMILY }}
            className="text-[18px] text-[#8a8a8a] group-hover:text-[#f2f2f2] transition-colors th-profile-transition"
          >
            {passwordOpen ? '−' : '+'}
          </span>
        </button>

        {passwordOpen && (
          <form
            id="profile-change-password-panel"
            onSubmit={handlePasswordSubmit}
            className="pt-[28px] space-y-[24px]"
          >
            <div>
              <label
                htmlFor="profile-current-password"
                className="block text-[12px] text-[#8a8a8a] mb-1"
              >
                Current password
              </label>
              <input
                id="profile-current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value)
                  if (passwordError) setPasswordError(null)
                  if (passwordNotice) setPasswordNotice(null)
                }}
                className="w-full bg-transparent border-0 border-b border-[#2c2c2c] rounded-none pt-[8px] pb-[10px] text-[15px] text-[#f2f2f2] placeholder:text-[#4f4f4f] focus:outline-none focus:border-[#f2f2f2] transition-[border-color] duration-250 th-profile-input th-profile-transition"
              />
            </div>

            <div>
              <label
                htmlFor="profile-new-password"
                className="block text-[12px] text-[#8a8a8a] mb-1"
              >
                New password
              </label>
              <input
                id="profile-new-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value)
                  if (passwordError) setPasswordError(null)
                  if (passwordNotice) setPasswordNotice(null)
                }}
                className="w-full bg-transparent border-0 border-b border-[#2c2c2c] rounded-none pt-[8px] pb-[10px] text-[15px] text-[#f2f2f2] placeholder:text-[#4f4f4f] focus:outline-none focus:border-[#f2f2f2] transition-[border-color] duration-250 th-profile-input th-profile-transition"
              />
            </div>

            <div>
              <label
                htmlFor="profile-confirm-password"
                className="block text-[12px] text-[#8a8a8a] mb-1"
              >
                Confirm new password
              </label>
              <input
                id="profile-confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value)
                  if (passwordError) setPasswordError(null)
                  if (passwordNotice) setPasswordNotice(null)
                }}
                className="w-full bg-transparent border-0 border-b border-[#2c2c2c] rounded-none pt-[8px] pb-[10px] text-[15px] text-[#f2f2f2] placeholder:text-[#4f4f4f] focus:outline-none focus:border-[#f2f2f2] transition-[border-color] duration-250 th-profile-input th-profile-transition"
              />
              <p className="mt-2 text-[12px] text-[#4f4f4f]">
                Minimum 8 characters.
              </p>
            </div>

            {passwordError && (
              <p role="alert" className="text-[13px] text-red-400">
                {passwordError}
              </p>
            )}

            {passwordNotice && (
              <p role="status" className="text-[13px] text-[#f2f2f2]">
                {passwordNotice}
              </p>
            )}

            <div className="pt-1">
              <button
                type="submit"
                disabled={passwordBusy}
                className="rounded-full bg-[#f2f2f2] text-[#050505] text-[13px] font-medium px-[20px] py-[10px] hover:bg-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-2 transition-colors th-profile-transition cursor-pointer disabled:opacity-50"
              >
                {passwordBusy ? 'Updating...' : 'Update password'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 6. Fixed Unsaved Changes Save Bar */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            aria-hidden={!saveBarVisible}
            style={{
              backgroundColor: 'var(--bg-glass)',
              backdropFilter: 'blur(10px)',
              paddingBottom: 'max(14px, env(safe-area-inset-bottom))',
            }}
            className={`fixed bottom-0 right-0 ${saveBarLeftOffsetClassName} z-[55] border-t border-[#242424] transition-transform duration-[350ms] ease-[cubic-bezier(0.22,1,0.36,1)] th-save-bar ${
              saveBarVisible
                ? 'translate-y-0 pointer-events-auto'
                : 'translate-y-full pointer-events-none'
            }`}
          >
            <div className="max-w-[640px] mx-auto px-[24px] pt-[14px] flex items-center justify-between gap-4">
              <span
                style={{ fontFamily: MONO_FONT_FAMILY }}
                className="text-[11px] uppercase tracking-[0.2em] text-[#8a8a8a]"
              >
                {saveState === 'saved' ? 'SAVED' : 'UNSAVED CHANGES'}
              </span>

              <button
                type="button"
                disabled={saveState !== 'idle' || !hasUnsavedChanges}
                tabIndex={saveBarVisible ? 0 : -1}
                onClick={() => void handleSaveProfileChanges()}
                className="rounded-full bg-[#f2f2f2] text-[#050505] text-[13px] font-medium px-[20px] py-[10px] hover:bg-white focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-2 transition-colors th-profile-transition cursor-pointer disabled:opacity-50"
              >
                {saveState === 'saving'
                  ? 'Saving...'
                  : saveState === 'saved'
                    ? 'Saved'
                    : 'Save changes'}
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
