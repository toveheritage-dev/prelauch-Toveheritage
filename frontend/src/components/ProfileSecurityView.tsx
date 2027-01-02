import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Check, Loader2, X } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useTheme } from '../context/useTheme'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import { ApiError } from '../services/api'
import { accountApi, authApi, profileApi } from '../services/heritageApi'
import type { ApiUser } from '../types/api'
import ConfirmPermanentBindModal from './ConfirmPermanentBindModal'

const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/

interface ProfileSnapshot {
  username: string
  contactLink: string
}

interface ProfileSecurityViewProps {
  /** Kept for compatibility with layout wrappers; inline Save Changes button replaces the old fixed bottom bar. */
  saveBarLeftOffsetClassName?: string
  /** Callback fired after profile fields save cleanly. */
  onSaved?: (user: ApiUser) => void
}

function normalizeUsername(raw: string | null | undefined, emailFallback?: string): string {
  return (raw || emailFallback?.split('@')[0] || 'collector')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
}

function deriveSnapshot(user: ApiUser | null): ProfileSnapshot {
  return {
    username: normalizeUsername(user?.username, user?.email),
    contactLink: (user?.contactLink ?? user?.whatsappLink ?? '').trim(),
  }
}

/** Derive 2-character circular avatar initials cleanly from username only. */
function getUsernameInitials(username?: string | null, email?: string | null): string {
  const candidate = (username || email?.split('@')[0] || '')
    .trim()
    .replace(/^@+/, '')
  const flat = candidate.replace(/[^a-zA-Z0-9]/g, '')
  if (flat.length >= 2) return flat.slice(0, 2).toUpperCase()
  if (flat.length === 1) return `${flat}${flat}`.toUpperCase()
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
  const { theme } = useTheme()
  const isLight = theme === 'light'
  const {
    linkedAddress,
    connecting: walletConnecting,
    walletError,
    connectWallet,
    bindPermanentWallet,
  } = useStellarWallet()

  const walletKeyRef = useRef<string | null>(user?.stellarPublicKey ?? null)
  useEffect(() => {
    walletKeyRef.current = user?.stellarPublicKey ?? null
  }, [user?.stellarPublicKey])

  const initialSnap = useMemo(() => deriveSnapshot(user), [user])
  const [baseline, setBaseline] = useState<ProfileSnapshot>(initialSnap)
  const [username, setUsername] = useState<string>(initialSnap.username)
  const [contactLink, setContactLink] = useState<string>(initialSnap.contactLink)

  const dirtyRef = useRef(false)

  const trimmedUsername = username.trim()
  const trimmedContact = contactLink.trim()
  const displayedEmail = (user?.email || '').trim().toLowerCase()
  const isEmailVerified = Boolean(user?.emailVerified)

  const isUsernameValidFormat = USERNAME_PATTERN.test(trimmedUsername)
  const usernameChanged = trimmedUsername !== baseline.username
  const contactChanged = trimmedContact !== baseline.contactLink
  const hasUnsavedChanges = usernameChanged || contactChanged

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
    contactLink?: string
  }>({})
  const [usernameCheckResult, setUsernameCheckResult] = useState<{
    checkedValue: string
    available: boolean
  } | null>(null)
  const usernameCheckSeqRef = useRef(0)
  const savedHideTimerRef = useRef<number | null>(null)

  const usernameStatus: 'idle' | 'checking' | 'available' | 'taken' = useMemo(() => {
    if (!usernameChanged || !USERNAME_PATTERN.test(trimmedUsername)) {
      return 'idle'
    }
    if (usernameCheckResult?.checkedValue === trimmedUsername) {
      return usernameCheckResult.available ? 'available' : 'taken'
    }
    return 'checking'
  }, [usernameChanged, trimmedUsername, usernameCheckResult])

  useEffect(() => {
    return () => {
      if (savedHideTimerRef.current !== null) {
        window.clearTimeout(savedHideTimerRef.current)
      }
    }
  }, [])

  // Debounced case-insensitive uniqueness check when username changes
  useEffect(() => {
    if (!usernameChanged || !USERNAME_PATTERN.test(trimmedUsername)) {
      usernameCheckSeqRef.current += 1
      return
    }

    const seq = ++usernameCheckSeqRef.current

    const timer = window.setTimeout(() => {
      void authApi
        .checkUsername(trimmedUsername)
        .then((res) => {
          if (seq !== usernameCheckSeqRef.current) return
          setUsernameCheckResult({
            checkedValue: trimmedUsername,
            available: res.available,
          })
        })
        .catch(() => {
          if (seq !== usernameCheckSeqRef.current) return
          setUsernameCheckResult({
            checkedValue: trimmedUsername,
            available: true,
          })
        })
    }, 400)

    return () => {
      window.clearTimeout(timer)
    }
  }, [trimmedUsername, usernameChanged])

  const resetSavedNoticeOnEdit = () => {
    if (savedHideTimerRef.current !== null) {
      window.clearTimeout(savedHideTimerRef.current)
      savedHideTimerRef.current = null
    }
    if (saveState === 'saved') {
      setSaveState('idle')
    }
  }

  // Permanent 1-to-1 Wallet Binding state
  const [localWalletError, setLocalWalletError] = useState<string | null>(null)
  const [pendingBindAddress, setPendingBindAddress] = useState<string | null>(null)
  const [bindConfirmOpen, setBindConfirmOpen] = useState(false)
  const [bindBusy, setBindBusy] = useState(false)
  const [bindModalError, setBindModalError] = useState<string | null>(null)
  const boundWalletAddress = linkedAddress

  const handleWalletConnectClick = async () => {
    setLocalWalletError(null)
    setBindModalError(null)
    try {
      const detectedAddr = await connectWallet()
      if (!detectedAddr) {
        throw new Error('Freighter did not return a public key.')
      }
      setPendingBindAddress(detectedAddr)
      setBindConfirmOpen(true)
    } catch (err) {
      setLocalWalletError(
        err instanceof Error
          ? err.message
          : 'Unable to connect Freighter Wallet.'
      )
    }
  }

  const handleConfirmPermanentBind = async () => {
    if (!pendingBindAddress || bindBusy) return
    setBindModalError(null)
    setBindBusy(true)
    try {
      const updatedUser = await bindPermanentWallet(pendingBindAddress)
      walletKeyRef.current = updatedUser.stellarPublicKey ?? pendingBindAddress
      setBindConfirmOpen(false)
      setPendingBindAddress(null)
    } catch (err) {
      setBindModalError(
        err instanceof Error ? err.message : 'Unable to bind Stellar wallet.'
      )
    } finally {
      setBindBusy(false)
    }
  }

  // 2-step Change Email OTP modal state
  const [changeEmailOpen, setChangeEmailOpen] = useState(false)
  const [changeEmailStep, setChangeEmailStep] = useState<'enter' | 'verify'>('enter')
  const [newEmailInput, setNewEmailInput] = useState('')
  const [emailOtpCode, setEmailOtpCode] = useState('')
  const [emailModalBusy, setEmailModalBusy] = useState(false)
  const [emailModalError, setEmailModalError] = useState<string | null>(null)
  const [emailResendCooldown, setEmailResendCooldown] = useState(0)
  const [emailUpdatedNotice, setEmailUpdatedNotice] = useState<string | null>(null)

  useBodyScrollLock(changeEmailOpen)

  useEffect(() => {
    if (emailResendCooldown <= 0) return
    const timer = window.setInterval(() => {
      setEmailResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [emailResendCooldown])

  useEffect(() => {
    if (!changeEmailOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !emailModalBusy) {
        setChangeEmailOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [changeEmailOpen, emailModalBusy])

  const openChangeEmailModal = () => {
    setChangeEmailStep('enter')
    setNewEmailInput('')
    setEmailOtpCode('')
    setEmailModalError(null)
    setEmailUpdatedNotice(null)
    setEmailResendCooldown(0)
    setChangeEmailOpen(true)
  }

  const handleSendEmailChangeOtp = async (e?: FormEvent) => {
    e?.preventDefault()
    if (emailModalBusy) return
    setEmailModalError(null)

    const cleaned = newEmailInput.trim().toLowerCase()
    if (!isValidEmail(cleaned)) {
      setEmailModalError('Enter a valid email address.')
      return
    }
    if (cleaned === displayedEmail) {
      setEmailModalError('Enter a new email address different from your current email.')
      return
    }

    setEmailModalBusy(true)
    try {
      const res = await accountApi.requestEmailChange({ newEmail: cleaned })
      setNewEmailInput(res.newEmail || cleaned)
      setChangeEmailStep('verify')
      setEmailOtpCode('')
      setEmailResendCooldown(res.cooldownSeconds || 60)
    } catch (err) {
      setEmailModalError(
        err instanceof Error ? err.message : 'Unable to send verification code.'
      )
    } finally {
      setEmailModalBusy(false)
    }
  }

  const handleVerifyEmailChange = async (e: FormEvent) => {
    e.preventDefault()
    if (emailModalBusy) return
    setEmailModalError(null)

    const cleanedCode = emailOtpCode.replace(/\D/g, '').slice(0, 6)
    if (cleanedCode.length !== 6) {
      setEmailModalError('Enter the 6-digit verification code sent to your new email.')
      return
    }

    setEmailModalBusy(true)
    try {
      const updated = await accountApi.verifyEmailChange({
        newEmail: newEmailInput.trim().toLowerCase(),
        code: cleanedCode,
      })
      const mergedUser: ApiUser = {
        ...updated,
        emailVerified: true,
        stellarPublicKey: user?.stellarPublicKey ?? null,
      }
      setUser(mergedUser)
      onSaved?.(mergedUser)
      setChangeEmailOpen(false)
      setEmailUpdatedNotice('Email updated and verified.')
      window.setTimeout(() => setEmailUpdatedNotice(null), 3500)
    } catch (err) {
      setEmailModalError(
        err instanceof Error ? err.message : 'Verification code invalid or expired.'
      )
    } finally {
      setEmailModalBusy(false)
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
    errors: { username?: string; contactLink?: string }
  } => {
    const errors: { username?: string; contactLink?: string } = {}
    if (!USERNAME_PATTERN.test(trimmedUsername)) {
      errors.username =
        'Use 3–30 lowercase letters, numbers, dots, underscores, or hyphens.'
    } else if (usernameChanged && usernameStatus === 'taken') {
      errors.username = 'This username is already taken.'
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
    if (usernameStatus === 'taken' || usernameStatus === 'checking') return
    setProfileError(null)

    const validation = validateProfileFields()
    setFieldErrors(validation.errors)
    if (!validation.valid) return

    const payload: {
      username?: string
      contactLink?: string
    } = {}
    if (usernameChanged) payload.username = trimmedUsername
    if (contactChanged) payload.contactLink = trimmedContact

    setSaveState('saving')
    try {
      const updated = await profileApi.update(payload)
      const nextSnap = deriveSnapshot(updated)
      setBaseline(nextSnap)
      setUsername(nextSnap.username)
      setContactLink(nextSnap.contactLink)
      setFieldErrors({})
      setUsernameCheckResult(null)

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
      if (err instanceof ApiError && (err.status === 409 || err.code === 'USERNAME_IN_USE')) {
        setUsernameCheckResult({
          checkedValue: trimmedUsername,
          available: false,
        })
        setFieldErrors((prev) => ({
          ...prev,
          username: 'This username is already taken.',
        }))
        return
      }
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
  const initials = getUsernameInitials(displayedUsername, displayedEmail)

  // Pill button styling for initial Connect Stellar Wallet & Modal Cancel actions
  const OUTLINE_ACTION_BUTTON_CLASS = isLight
    ? 'rounded-full bg-transparent border border-[#0B0B0B]/20 hover:border-[#0B0B0B]/50 hover:text-[#0B0B0B] text-[#0B0B0B]/85 px-5 py-2 text-[12.5px] font-normal transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-45'
    : 'rounded-full bg-transparent border border-white/[0.16] hover:border-white/40 hover:text-white text-white/85 px-5 py-2 text-[12.5px] font-normal transition-colors cursor-pointer shrink-0 whitespace-nowrap disabled:opacity-45'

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
      {/* 1. Identity — Username-Only Initials Avatar (No Photo Upload, No Full Name) */}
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
          {boundWalletAddress ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"
              />
              <span
                style={{ color: 'var(--mv-fg-key, rgba(255, 255, 255, 0.8))' }}
                className="font-mono text-[12.5px] truncate"
                title={boundWalletAddress}
              >
                {truncateMiddleAddress(boundWalletAddress, 6, 4)}
              </span>
            </div>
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
                onClick={() => void handleWalletConnectClick()}
                disabled={walletConnecting}
                className={OUTLINE_ACTION_BUTTON_CLASS}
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

      {/* 3. Account (Underline-Only Username + Verified Email Row with Change Email Modal) */}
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
            <div
              className={`flex items-center gap-3 border-b pb-2.5 transition-[border-color] duration-200 ${
                isLight
                  ? 'border-[#0B0B0B]/15 focus-within:border-[#0B0B0B]/50'
                  : 'border-white/[0.12] focus-within:border-white/50'
              }`}
            >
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
                placeholder="collector0"
                style={{ color: 'var(--mv-fg, #ffffff)' }}
                className="flex-1 min-w-0 bg-transparent border-0 rounded-none p-0 text-[14px] leading-[21px] outline-none placeholder:text-[color:var(--mv-fg-sub,rgba(255,255,255,0.32))] th-profile-input th-profile-transition"
              />

              {usernameChanged &&
                (!isUsernameValidFormat ||
                usernameStatus === 'taken' ||
                Boolean(fieldErrors.username) ? (
                  <span
                    role="status"
                    title={
                      !isUsernameValidFormat
                        ? 'Username must be 3–30 lowercase letters, numbers, dots, underscores, or hyphens'
                        : 'This username is already taken'
                    }
                    aria-label={
                      !isUsernameValidFormat
                        ? 'Invalid username'
                        : 'This username is already taken'
                    }
                    className="inline-flex items-center shrink-0"
                  >
                    <X
                      strokeWidth={1.5}
                      className={`w-4 h-4 ${
                        isLight ? 'text-red-600' : 'text-red-400'
                      }`}
                    />
                  </span>
                ) : usernameStatus === 'checking' ? (
                  <span
                    role="status"
                    title="Checking username availability..."
                    aria-label="Checking username availability"
                    className="inline-flex items-center shrink-0"
                  >
                    <Loader2
                      strokeWidth={1.5}
                      className={`w-3.5 h-3.5 animate-spin ${
                        isLight ? 'text-[#0B0B0B]/40' : 'text-white/40'
                      }`}
                    />
                  </span>
                ) : usernameStatus === 'available' ? (
                  <span
                    role="status"
                    title="Username available"
                    aria-label="Username available"
                    className="inline-flex items-center shrink-0"
                  >
                    <Check
                      strokeWidth={1.5}
                      className={`w-4 h-4 ${
                        isLight ? 'text-emerald-600' : 'text-emerald-400'
                      }`}
                    />
                  </span>
                ) : null)}
            </div>
          </div>

          <div>
            <span
              style={{ color: 'var(--mv-fg-muted, rgba(255, 255, 255, 0.45))' }}
              className="block text-[11.5px] mb-2"
            >
              Email
            </span>
            <div
              className={`flex items-center gap-2 min-w-0 border-b pb-2.5 ${
                isLight ? 'border-[#0B0B0B]/15' : 'border-white/[0.12]'
              }`}
            >
              <span
                style={{ color: 'var(--mv-fg, #ffffff)' }}
                className="text-[14px] break-all"
              >
                {displayedEmail}
              </span>
              {isEmailVerified && (
                <span
                  title="Email Verified"
                  aria-label="Verified email"
                  className="inline-flex items-center shrink-0"
                >
                  <Check
                    strokeWidth={1.5}
                    className={`w-4 h-4 ${
                      isLight ? 'text-emerald-600' : 'text-emerald-400'
                    }`}
                  />
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={openChangeEmailModal}
              className={`mt-2 inline-block bg-transparent border-0 p-0 rounded-none text-[12px] font-normal underline underline-offset-4 cursor-pointer transition-colors focus:outline-none ${
                isLight
                  ? 'text-[#0B0B0B]/50 hover:text-[#0B0B0B] decoration-[#0B0B0B]/30 hover:decoration-[#0B0B0B]'
                  : 'text-white/40 hover:text-white decoration-white/25 hover:decoration-white'
              }`}
            >
              Change Email
            </button>

            {emailUpdatedNotice && (
              <p
                role="status"
                className={`mt-2 text-[11.5px] ${
                  isLight ? 'text-emerald-700' : 'text-emerald-400/90'
                }`}
              >
                {emailUpdatedNotice}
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
            disabled={
              !hasUnsavedChanges ||
              saveState === 'saving' ||
              (usernameChanged &&
                (!isUsernameValidFormat ||
                  usernameStatus === 'checking' ||
                  usernameStatus === 'taken'))
            }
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

      {/* 2-Step Change Email OTP Verification Modal */}
      {changeEmailOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="change-email-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget && !emailModalBusy) {
                setChangeEmailOpen(false)
              }
            }}
            className="th-modal-backdrop fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              data-lenis-prevent
              className={`rounded-[16px] border p-6 w-full max-w-[420px] shadow-2xl space-y-5 max-h-[90dvh] overflow-y-auto overscroll-contain ${
                isLight
                  ? 'bg-[#F8F8F6] border-[#0B0B0B]/15 text-[#0B0B0B]'
                  : 'bg-[#0B0B0B] border-white/[0.12] text-white'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p
                    className={`text-[10px] font-mono uppercase tracking-[0.18em] ${
                      isLight ? 'text-[#0B0B0B]/45' : 'text-white/45'
                    }`}
                  >
                    ACCOUNT EMAIL VERIFICATION
                  </p>
                  <h3
                    id="change-email-modal-title"
                    className="text-lg font-light mt-1 tracking-wide"
                  >
                    {changeEmailStep === 'enter'
                      ? 'Change Email Address'
                      : 'Verify New Email'}
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={emailModalBusy}
                  onClick={() => setChangeEmailOpen(false)}
                  aria-label="Close Change Email modal"
                  className={`rounded-lg p-1.5 transition-colors cursor-pointer disabled:opacity-40 ${
                    isLight
                      ? 'text-[#0B0B0B]/55 hover:text-[#0B0B0B]'
                      : 'text-white/55 hover:text-white'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {changeEmailStep === 'enter' ? (
                <form onSubmit={(e) => void handleSendEmailChangeOtp(e)} className="space-y-5">
                  <div
                    className={`rounded-[10px] border px-3.5 py-2.5 text-xs ${
                      isLight
                        ? 'border-[#0B0B0B]/12 text-[#0B0B0B]/65'
                        : 'border-white/[0.10] text-white/60'
                    }`}
                  >
                    <span className="block text-[10px] uppercase tracking-[0.14em] opacity-70 mb-0.5">
                      CURRENT EMAIL
                    </span>
                    <span className="font-mono break-all">{displayedEmail}</span>
                  </div>

                  <div>
                    <label
                      htmlFor="change-email-new-input"
                      className={`block text-[11px] uppercase tracking-[0.14em] mb-2 ${
                        isLight ? 'text-[#0B0B0B]/55' : 'text-white/55'
                      }`}
                    >
                      New Email Address
                    </label>
                    <input
                      id="change-email-new-input"
                      type="email"
                      required
                      autoFocus
                      value={newEmailInput}
                      onChange={(e) => {
                        setNewEmailInput(e.target.value)
                        if (emailModalError) setEmailModalError(null)
                      }}
                      placeholder="collector.new@toveheritage.org"
                      className={`w-full bg-transparent border-0 border-b rounded-none px-0 pb-2.5 text-[14px] outline-none transition-colors ${
                        isLight
                          ? 'border-[#0B0B0B]/20 text-[#0B0B0B] placeholder:text-[#0B0B0B]/35 focus:border-[#0B0B0B]'
                          : 'border-white/[0.16] text-white placeholder:text-white/35 focus:border-white'
                      }`}
                    />
                  </div>

                  {emailModalError && (
                    <p
                      role="alert"
                      className={`inline-flex items-center gap-1.5 text-[11.5px] ${
                        isLight ? 'text-red-600' : 'text-red-400/90'
                      }`}
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{emailModalError}</span>
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      disabled={emailModalBusy}
                      onClick={() => setChangeEmailOpen(false)}
                      className={OUTLINE_ACTION_BUTTON_CLASS}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={emailModalBusy}
                      className="th-mv-btn-solid rounded-full px-5 py-2 text-[12.5px] font-medium hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    >
                      {emailModalBusy ? 'Sending Code...' : 'Send Verification Code'}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={(e) => void handleVerifyEmailChange(e)} className="space-y-5">
                  <p
                    className={`text-xs leading-relaxed ${
                      isLight ? 'text-[#0B0B0B]/65' : 'text-white/65'
                    }`}
                  >
                    Enter the 6-digit code sent to{' '}
                    <span
                      className={`font-mono ${
                        isLight ? 'text-[#0B0B0B]' : 'text-white'
                      }`}
                    >
                      {newEmailInput.trim().toLowerCase()}
                    </span>
                  </p>

                  <div>
                    <label
                      htmlFor="change-email-otp-input"
                      className={`block text-[10px] uppercase tracking-[0.14em] mb-2 ${
                        isLight ? 'text-[#0B0B0B]/55' : 'text-white/55'
                      }`}
                    >
                      6-Digit Verification Code
                    </label>
                    <input
                      id="change-email-otp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      autoFocus
                      value={emailOtpCode}
                      onChange={(e) => {
                        setEmailOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                        if (emailModalError) setEmailModalError(null)
                      }}
                      placeholder="000000"
                      className={`w-full rounded-[10px] border px-4 py-3 text-center font-mono text-lg tracking-[0.4em] bg-transparent outline-none transition-colors ${
                        isLight
                          ? 'border-[#0B0B0B]/20 text-[#0B0B0B] placeholder:text-[#0B0B0B]/25 focus:border-[#0B0B0B]'
                          : 'border-white/[0.16] text-white placeholder:text-white/25 focus:border-white'
                      }`}
                    />
                  </div>

                  {emailModalError && (
                    <p
                      role="alert"
                      className={`inline-flex items-center gap-1.5 text-[11.5px] ${
                        isLight ? 'text-red-600' : 'text-red-400/90'
                      }`}
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{emailModalError}</span>
                    </p>
                  )}

                  <div className="flex items-center justify-between text-xs pt-1">
                    <button
                      type="button"
                      disabled={emailModalBusy}
                      onClick={() => {
                        setChangeEmailStep('enter')
                        setEmailOtpCode('')
                        setEmailModalError(null)
                      }}
                      className={`underline underline-offset-4 cursor-pointer disabled:opacity-40 ${
                        isLight
                          ? 'text-[#0B0B0B]/60 hover:text-[#0B0B0B]'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={emailModalBusy || emailResendCooldown > 0}
                      onClick={() => void handleSendEmailChangeOtp()}
                      className={`underline underline-offset-4 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isLight
                          ? 'text-[#0B0B0B]/70 hover:text-[#0B0B0B]'
                          : 'text-white/70 hover:text-white'
                      }`}
                    >
                      {emailResendCooldown > 0
                        ? `Resend in ${emailResendCooldown}s`
                        : 'Resend Code'}
                    </button>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      disabled={emailModalBusy}
                      onClick={() => setChangeEmailOpen(false)}
                      className={OUTLINE_ACTION_BUTTON_CLASS}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={emailModalBusy || emailOtpCode.length !== 6}
                      className="th-mv-btn-solid rounded-full px-5 py-2 text-[12.5px] font-medium hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    >
                      {emailModalBusy ? 'Verifying...' : 'Verify & Update Email'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>,
          document.body
        )}
      <ConfirmPermanentBindModal
        isOpen={bindConfirmOpen}
        pendingAddress={pendingBindAddress}
        busy={bindBusy}
        error={bindModalError}
        onCancel={() => {
          if (bindBusy) return
          setBindConfirmOpen(false)
          setPendingBindAddress(null)
          setBindModalError(null)
        }}
        onConfirm={handleConfirmPermanentBind}
      />
    </div>
  )
}
