import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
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
  /** Kept for compatibility with layout wrappers; inline Save Changes button replaces the old fixed bottom bar. */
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

function getCollectorInitials(
  fullName?: string | null,
  username?: string | null,
  email?: string | null
): string {
  const candidates = [fullName, username, email?.split('@')[0]]
  for (const raw of candidates) {
    const cleaned = (raw || '').trim().replace(/^@+/, '')
    if (!cleaned) continue
    const segments = cleaned
      .split(/[._\s-]+/)
      .map((part) => part.replace(/[^a-zA-Z0-9]/g, ''))
      .filter(Boolean)

    if (segments.length >= 2) {
      return `${segments[0][0]}${segments[1][0]}`.toUpperCase()
    }
  }

  for (const raw of candidates) {
    const flat = (raw || '').trim().replace(/[^a-zA-Z0-9]/g, '')
    if (flat.length >= 2) return flat.slice(0, 2).toUpperCase()
    if (flat.length === 1) return `${flat}${flat}`.toUpperCase()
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

const UNDERLINE_INPUT_CLASS =
  'w-full bg-transparent border-0 border-b rounded-none px-0 pb-2.5 text-[14px] outline-none transition-[border-color] duration-200 [border-bottom-color:var(--mv-border-btn,rgba(255,255,255,0.12))] focus:[border-bottom-color:var(--mv-fg-artist,rgba(255,255,255,0.5))] placeholder:text-[color:var(--mv-fg-sub,rgba(255,255,255,0.32))] th-profile-input th-profile-transition'

export default function ProfileSecurityView({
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

  // Change password progressive disclosure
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
      }, 2400)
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
  const initials = getCollectorInitials(user?.fullName, displayedUsername, email)

  return (
    <div
      style={
        {
          '--profile-autofill-bg': 'var(--mv-bg, #0b0b0b)',
          color: 'var(--mv-fg, #ffffff)',
        } as CSSProperties
      }
      className="w-full max-w-[540px] mx-auto py-10 md:py-14 px-4 space-y-12"
    >
      {/* 1. Identity — Initials Avatar Only (No Photo Upload) */}
      <section aria-label="Identity">
        <div className="flex items-center gap-5">
          <div
            aria-hidden="true"
            style={{
              background: 'radial-gradient(circle at 30% 25%, #323232 0%, #161616 100%)',
              borderColor: 'var(--mv-line, rgba(255, 255, 255, 0.08))',
            }}
            className="th-photo-scrim th-photo-keep w-16 h-16 rounded-full shrink-0 flex items-center justify-center border text-white/90 text-[18px] font-normal tracking-[0.04em] select-none"
          >
            {initials}
          </div>
          <h2
            style={{ color: 'var(--mv-fg, #ffffff)' }}
            className="text-[17px] font-normal tracking-[0.01em] break-all min-w-0"
          >
            {displayedUsername}
          </h2>
        </div>
      </section>

      {/* 2. Wallet */}
      <section aria-labelledby="profile-wallet-heading">
        <h3
          id="profile-wallet-heading"
          style={{ color: 'var(--mv-fg-micro, rgba(255, 255, 255, 0.4))' }}
          className="text-[10px] uppercase tracking-[0.14em] mb-5"
        >
          WALLET
        </h3>

        <div className="flex flex-wrap items-center justify-between gap-4">
          {isWalletSessionConnected && freighterAddress ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-emerald-400/90 shrink-0"
                />
                <span
                  style={{ color: 'var(--mv-fg-key, rgba(255, 255, 255, 0.8))' }}
                  className="font-mono text-[12.5px] truncate"
                  title={freighterAddress}
                >
                  {truncateMiddleAddress(freighterAddress, 6, 4)}
                </span>
              </div>

              <button
                type="button"
                onClick={handleWalletDisconnect}
                className="th-mv-btn-outline rounded-full bg-transparent border border-white/[0.15] hover:border-white/40 px-5 py-2.5 text-[12px] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                Disconnect
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: 'var(--mv-fg-sub, rgba(255, 255, 255, 0.35))' }}
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                />
                <span
                  style={{ color: 'var(--mv-fg-artist, rgba(255, 255, 255, 0.5))' }}
                  className="text-[12.5px]"
                >
                  No wallet connected
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleWalletConnect()}
                disabled={walletConnecting}
                className="th-mv-btn-outline rounded-full bg-transparent border border-white/[0.15] hover:border-white/40 px-5 py-2.5 text-[12px] transition-colors cursor-pointer disabled:opacity-45 shrink-0 whitespace-nowrap"
              >
                {walletConnecting ? 'Connecting...' : 'Connect Stellar Wallet'}
              </button>
            </>
          )}
        </div>

        {(localWalletError || walletError) && (
          <p role="alert" className="mt-3 text-[12px] text-red-400">
            {localWalletError || walletError}
          </p>
        )}
      </section>

      {/* 3. Account (Underline-Only Inputs) */}
      <section aria-labelledby="profile-account-heading">
        <h3
          id="profile-account-heading"
          style={{ color: 'var(--mv-fg-micro, rgba(255, 255, 255, 0.4))' }}
          className="text-[10px] uppercase tracking-[0.14em] mb-6"
        >
          ACCOUNT
        </h3>

        <div className="space-y-7">
          <div>
            <label
              htmlFor="profile-username-input"
              style={{ color: 'var(--mv-fg-muted, rgba(255, 255, 255, 0.45))' }}
              className="block text-[11.5px] mb-2"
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
              style={{ color: 'var(--mv-fg, #ffffff)' }}
              className={UNDERLINE_INPUT_CLASS}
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
              style={{ color: 'var(--mv-fg-muted, rgba(255, 255, 255, 0.45))' }}
              className="block text-[11.5px] mb-2"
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
              style={{ color: 'var(--mv-fg, #ffffff)' }}
              className={UNDERLINE_INPUT_CLASS}
            />
            {fieldErrors.email && (
              <p role="alert" className="mt-2 text-[12px] text-red-400">
                {fieldErrors.email}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 4. Contact Link (Underline-Only Input) + Minimalist Save Changes */}
      <section aria-labelledby="profile-contact-heading">
        <h3
          id="profile-contact-heading"
          style={{ color: 'var(--mv-fg-micro, rgba(255, 255, 255, 0.4))' }}
          className="text-[10px] uppercase tracking-[0.14em] mb-6"
        >
          CONTACT LINK
        </h3>

        <div>
          <label
            htmlFor="profile-contact-link-input"
            style={{ color: 'var(--mv-fg-muted, rgba(255, 255, 255, 0.45))' }}
            className="block text-[11.5px] mb-2"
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
            placeholder="https://wa.me/628..."
            style={{ color: 'var(--mv-fg, #ffffff)' }}
            className={UNDERLINE_INPUT_CLASS}
          />
          {fieldErrors.contactLink && (
            <p role="alert" className="mt-2 text-[12px] text-red-400">
              {fieldErrors.contactLink}
            </p>
          )}
        </div>

        {profileError && (
          <p role="alert" className="mt-4 text-[12px] text-red-400">
            {profileError}
          </p>
        )}

        <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
          <span
            role="status"
            aria-live="polite"
            style={{ color: 'var(--mv-fg-artist, rgba(255, 255, 255, 0.5))' }}
            className="text-[11.5px] tracking-[0.02em] min-h-[18px]"
          >
            {saveState === 'saved' ? 'Changes saved.' : ''}
          </span>

          <button
            type="button"
            disabled={!hasUnsavedChanges || saveState === 'saving'}
            onClick={() => void handleSaveProfileChanges()}
            style={{ borderColor: 'var(--mv-border-btn, rgba(255, 255, 255, 0.2))' }}
            className="th-mv-btn-solid rounded-full border px-6 py-2 text-[12px] font-medium disabled:opacity-35 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap"
          >
            {saveState === 'saving' ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </section>

      {/* 5. Change Password (Minimal Collapsed Underline Disclosure) */}
      <section aria-label="Change password" className="pt-2">
        <button
          type="button"
          aria-expanded={passwordOpen}
          aria-controls="profile-change-password-panel"
          onClick={() => {
            setPasswordOpen((prev) => !prev)
            setPasswordError(null)
            setPasswordNotice(null)
          }}
          style={{
            borderBottomColor: 'var(--mv-border-btn, rgba(255, 255, 255, 0.12))',
            color: 'var(--mv-fg, #ffffff)',
          }}
          className="w-full flex items-center justify-between border-0 border-b pb-3 text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 cursor-pointer group"
        >
          <span className="text-[14px] font-normal">Change password</span>
          <span
            aria-hidden="true"
            style={{ color: 'var(--mv-fg-muted, rgba(255, 255, 255, 0.45))' }}
            className="font-mono text-[16px] transition-colors th-profile-transition"
          >
            {passwordOpen ? '−' : '+'}
          </span>
        </button>

        {passwordOpen && (
          <form
            id="profile-change-password-panel"
            onSubmit={handlePasswordSubmit}
            className="pt-7 space-y-6"
          >
            <div>
              <label
                htmlFor="profile-current-password"
                style={{ color: 'var(--mv-fg-muted, rgba(255, 255, 255, 0.45))' }}
                className="block text-[11.5px] mb-2"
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
                style={{ color: 'var(--mv-fg, #ffffff)' }}
                className={UNDERLINE_INPUT_CLASS}
              />
            </div>

            <div>
              <label
                htmlFor="profile-new-password"
                style={{ color: 'var(--mv-fg-muted, rgba(255, 255, 255, 0.45))' }}
                className="block text-[11.5px] mb-2"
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
                style={{ color: 'var(--mv-fg, #ffffff)' }}
                className={UNDERLINE_INPUT_CLASS}
              />
            </div>

            <div>
              <label
                htmlFor="profile-confirm-password"
                style={{ color: 'var(--mv-fg-muted, rgba(255, 255, 255, 0.45))' }}
                className="block text-[11.5px] mb-2"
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
                style={{ color: 'var(--mv-fg, #ffffff)' }}
                className={UNDERLINE_INPUT_CLASS}
              />
              <p
                style={{ color: 'var(--mv-fg-sub, rgba(255, 255, 255, 0.35))' }}
                className="mt-2 text-[11.5px]"
              >
                Minimum 8 characters.
              </p>
            </div>

            {passwordError && (
              <p role="alert" className="text-[12px] text-red-400">
                {passwordError}
              </p>
            )}

            {passwordNotice && (
              <p
                role="status"
                style={{ color: 'var(--mv-fg, #ffffff)' }}
                className="text-[12px]"
              >
                {passwordNotice}
              </p>
            )}

            <div className="pt-1 flex justify-end">
              <button
                type="submit"
                disabled={passwordBusy}
                style={{ borderColor: 'var(--mv-border-btn, rgba(255, 255, 255, 0.2))' }}
                className="th-mv-btn-solid rounded-full border px-6 py-2 text-[12px] font-medium disabled:opacity-35 transition-all cursor-pointer whitespace-nowrap"
              >
                {passwordBusy ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
