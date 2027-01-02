import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, ChevronLeft, Eye, EyeOff, Wallet } from 'lucide-react'
import {
  getNetworkDetails,
  isConnected,
  requestAccess,
  signMessage,
} from '@stellar/freighter-api'
import ladyJaneImg from '../assets/art-lady-jane-grey.jpg'
import ToveMonogram from '../components/ToveMonogram'
import ThemeToggleSwitch from '../components/ThemeToggleSwitch'
import { useAuth } from '../context/useAuth'
import { ApiError } from '../services/api'
import { authApi } from '../services/heritageApi'
import type { ApiUser } from '../types/api'

interface AuthPageProps {
  mode?: 'login' | 'signup'
}

const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/

function extractFreighterError(err: unknown): string | null {
  if (!err) return null
  if (typeof err === 'string') return err
  if (
    typeof err === 'object' &&
    'message' in err &&
    typeof (err as { message?: unknown }).message === 'string'
  ) {
    return (err as { message: string }).message
  }
  return String(err)
}

function normalizeFreighterSignature(raw: unknown): string | null {
  if (!raw) return null
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return trimmed || null
  }
  let bytes: Uint8Array | null = null
  if (raw instanceof Uint8Array) {
    bytes = raw
  } else if (
    typeof raw === 'object' &&
    'data' in raw &&
    Array.isArray((raw as { data?: unknown }).data)
  ) {
    bytes = Uint8Array.from((raw as { data: number[] }).data)
  }
  if (!bytes || bytes.length === 0) return null
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i])
  }
  return window.btoa(binary)
}

export default function AuthPage({ mode = 'login' }: AuthPageProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const { login, loginWithFreighter, register, verifyEmail } = useAuth()
  const isSignup = mode === 'signup'

  const [form, setForm] = useState({
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
  })
  const [usernameCheckResult, setUsernameCheckResult] = useState<{
    checkedValue: string
    available: boolean
  } | null>(null)
  const [usernameError, setUsernameError] = useState<string | null>(null)
  const usernameSeqRef = useRef(0)

  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [freighterStage, setFreighterStage] = useState<
    null | 'connecting' | 'signing' | 'verifying'
  >(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [forgotOpen, setForgotOpen] = useState(false)
  const freighterBusy = freighterStage !== null

  // Step 2: Email OTP Verification State (Registration or unverified Login)
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [otpBusy, setOtpBusy] = useState(false)
  const [otpError, setOtpError] = useState<string | null>(null)
  const [resendCooldown, setResendCooldown] = useState(0)

  const cleanUsername = form.username.trim().replace(/^@+/, '').toLowerCase()

  const usernameStatus: 'idle' | 'checking' | 'available' | 'taken' =
    !isSignup ||
    Boolean(verificationEmail) ||
    !cleanUsername ||
    !USERNAME_PATTERN.test(cleanUsername)
      ? 'idle'
      : usernameCheckResult?.checkedValue === cleanUsername
        ? usernameCheckResult.available
          ? 'available'
          : 'taken'
        : 'checking'

  // Debounced live username uniqueness check on Signup
  useEffect(() => {
    if (!isSignup || verificationEmail) return
    if (!cleanUsername || !USERNAME_PATTERN.test(cleanUsername)) {
      usernameSeqRef.current += 1
      return
    }

    const seq = ++usernameSeqRef.current

    const timer = window.setTimeout(() => {
      void authApi
        .checkUsername(cleanUsername)
        .then((res) => {
          if (seq !== usernameSeqRef.current) return
          setUsernameCheckResult({
            checkedValue: cleanUsername,
            available: res.available,
          })
        })
        .catch(() => {
          if (seq !== usernameSeqRef.current) return
          setUsernameCheckResult({
            checkedValue: cleanUsername,
            available: true,
          })
        })
    }, 400)

    return () => {
      window.clearTimeout(timer)
    }
  }, [cleanUsername, isSignup, verificationEmail])

  useEffect(() => {
    if (resendCooldown <= 0) return
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendCooldown])

  const navigateAfterAuth = (authenticatedUser: ApiUser) => {
    const fromPath = (location.state as { from?: { pathname?: string } } | null)?.from
      ?.pathname

    const isSafeRedirect =
      Boolean(fromPath) &&
      fromPath !== '/login' &&
      fromPath !== '/signup' &&
      !fromPath!.startsWith('/onboarding') &&
      fromPath !== '/kyc' &&
      !fromPath!.startsWith('/backoffice')

    if (authenticatedUser.role === 'BACKOFFICE') {
      navigate(
        fromPath && fromPath.startsWith('/quotations/') ? fromPath : '/backoffice',
        { replace: true }
      )
    } else if (isSafeRedirect && fromPath) {
      navigate(fromPath, { replace: true })
    } else {
      navigate('/myvault/galleries', { replace: true })
    }
  }

  const handleBack = () => {
    if (verificationEmail) {
      setVerificationEmail(null)
      setOtpCode('')
      setOtpError(null)
      return
    }
    const historyState =
      typeof window !== 'undefined'
        ? (window.history.state as { idx?: number } | null)
        : null
    const canGoBack =
      typeof historyState?.idx === 'number'
        ? historyState.idx > 0
        : typeof window !== 'undefined' && window.history.length > 1

    if (canGoBack) {
      navigate(-1)
    } else {
      navigate('/', { replace: true })
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setUsernameError(null)

    if (isSignup) {
      if (!USERNAME_PATTERN.test(cleanUsername)) {
        setUsernameError(
          'Use 3–30 characters (letters, numbers, dots, underscores, or hyphens, no spaces).'
        )
        return
      }
      if (usernameStatus === 'taken') {
        setUsernameError('This username is already taken.')
        return
      }
      if (form.password !== form.confirmPassword) {
        setErrorMsg('Password and Confirm Password do not match')
        return
      }
    }

    setSubmitting(true)
    try {
      if (isSignup) {
        const res = await register({
          username: cleanUsername,
          email: form.email.trim().toLowerCase(),
          password: form.password,
        })
        if (res.requiresVerification && res.email) {
          setVerificationEmail(res.email)
          setOtpCode('')
          setOtpError(null)
          setResendCooldown(60)
          return
        }
        if (res.user) {
          navigateAfterAuth(res.user)
        }
        return
      }

      const authRes = await login(form.email.trim().toLowerCase(), form.password)
      if (authRes.requiresVerification && authRes.email) {
        setVerificationEmail(authRes.email)
        setOtpCode('')
        setOtpError(null)
        setResendCooldown(60)
        return
      }
      if (authRes.user) {
        navigateAfterAuth(authRes.user)
      }
    } catch (err) {
      if (
        isSignup &&
        err instanceof ApiError &&
        (err.status === 409 || err.code === 'USERNAME_IN_USE') &&
        err.message.toLowerCase().includes('username')
      ) {
        setUsernameCheckResult({
          checkedValue: cleanUsername,
          available: false,
        })
        setUsernameError('This username is already taken.')
        return
      }
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setSubmitting(false)
    }
  }

  const handleVerifyOtpSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!verificationEmail || otpBusy) return
    setOtpError(null)

    const cleanedCode = otpCode.replace(/\D/g, '').slice(0, 6)
    if (cleanedCode.length !== 6) {
      setOtpError('Enter the 6-digit verification code sent to your email.')
      return
    }

    setOtpBusy(true)
    try {
      const verifiedUser = await verifyEmail(verificationEmail, cleanedCode)
      navigateAfterAuth(verifiedUser)
    } catch (err) {
      setOtpError(
        err instanceof Error ? err.message : 'Invalid or expired verification code.'
      )
    } finally {
      setOtpBusy(false)
    }
  }

  const handleResendCode = async () => {
    if (!verificationEmail || otpBusy || resendCooldown > 0) return
    setOtpError(null)
    setOtpBusy(true)
    try {
      const res = await authApi.resendVerificationCode({ email: verificationEmail })
      setResendCooldown(res.cooldownSeconds || 60)
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Unable to resend code.')
    } finally {
      setOtpBusy(false)
    }
  }

  const handleFreighterSignIn = async () => {
    if (submitting || freighterBusy || isSignup) return
    setErrorMsg(null)
    setFreighterStage('connecting')
    try {
      const conn = await isConnected()
      if (!conn.isConnected || conn.error) {
        throw new Error(
          extractFreighterError(conn.error) ||
            'Freighter Wallet browser extension not detected. Please install or unlock Freighter and try again.'
        )
      }

      const accessRes = await requestAccess()
      const accessErr = extractFreighterError(accessRes.error)
      if (accessErr || !accessRes.address) {
        throw new Error(accessErr || 'Freighter wallet access was declined.')
      }

      const publicKey = accessRes.address.trim().toUpperCase()
      setFreighterStage('signing')

      const challenge = await authApi.freighterChallenge({ publicKey })
      const netDetails = await getNetworkDetails().catch(() => null)
      const networkPassphrase =
        netDetails && !netDetails.error ? netDetails.networkPassphrase || undefined : undefined

      const signed = await signMessage(challenge.message, {
        address: publicKey,
        ...(networkPassphrase ? { networkPassphrase } : {}),
      })

      const signErr = extractFreighterError(signed.error)
      if (signErr) {
        throw new Error(signErr)
      }

      if (signed.signerAddress && signed.signerAddress.trim().toUpperCase() !== publicKey) {
        throw new Error(
          'Freighter signed the login challenge with a different wallet than selected.'
        )
      }

      const signature = normalizeFreighterSignature(signed.signedMessage)
      if (!signature) {
        throw new Error('Freighter signature request was cancelled.')
      }

      setFreighterStage('verifying')
      const authRes = await authApi.freighterVerify({
        publicKey,
        nonce: challenge.nonce,
        signature,
      })
      loginWithFreighter(authRes)
      navigateAfterAuth(authRes.user)
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to sign in with Freighter.'
      )
    } finally {
      setFreighterStage(null)
    }
  }

  const inputBaseClass =
    'w-full bg-[#121212] border border-[#242424] rounded-lg px-4 py-3 text-xs sm:text-sm text-white caret-white placeholder-[#737373] selection:bg-[#333333] selection:text-white focus:outline-none focus:border-white focus:bg-[#161616] transition-colors'

  return (
    <div className="relative min-h-screen bg-[#0B0B0B] text-white grid grid-cols-1 lg:grid-cols-2">
      {/* Top-Left Floating Back Navigation (Desktop over artwork panel & Mobile) */}
      <button
        type="button"
        onClick={handleBack}
        aria-label="Go back"
        className="fixed lg:absolute top-5 left-5 sm:top-7 sm:left-8 z-30 inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-[#CCCCCC] hover:text-white transition-colors cursor-pointer bg-[#121212]/90 border border-[#242424] lg:border-0 lg:bg-transparent backdrop-blur-sm lg:backdrop-blur-none px-3 py-1.5 rounded-full lg:p-0 lg:text-white drop-shadow"
      >
        <ChevronLeft className="w-4 h-4 stroke-[1.75]" />
        <span>BACK</span>
      </button>

      {/* Top-Right Theme Toggle */}
      <div className="fixed lg:absolute top-5 right-5 sm:top-7 sm:right-8 z-30">
        <ThemeToggleSwitch />
      </div>

      {/* Left: Atmospheric Painting + Translucent TH Monogram Watermark */}
      <div className="th-photo-scrim relative hidden lg:flex items-center justify-center overflow-hidden bg-[#0B0B0B]">
        <img
          src={ladyJaneImg}
          alt="Classical archival painting"
          loading="eager"
          decoding="async"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-75"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-black/25 via-black/40 to-[#0B0B0B]" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/70" />

        <div className="relative z-10 flex items-center justify-center">
          <ToveMonogram
            className="th-photo-keep w-56 h-64 text-white/45 drop-shadow-2xl"
            color="currentColor"
          />
        </div>
      </div>

      {/* Right: Auth Form OR Email OTP Verification Step */}
      <div className="relative flex flex-col justify-center items-center px-6 sm:px-12 pt-20 pb-12 lg:py-12 bg-[#0B0B0B]">
        <div className="w-full max-w-[400px]">
          <div className="lg:hidden flex justify-center mb-6">
            <ToveMonogram className="w-9 h-11 text-white/80" color="currentColor" />
          </div>

          {verificationEmail ? (
            <div className="border border-white/[0.12] rounded-2xl p-6 sm:p-7 bg-[#0B0B0B] space-y-6">
              <div className="text-center space-y-2">
                <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#737373]">
                  EMAIL VERIFICATION
                </p>
                <h1 className="text-2xl font-light tracking-wide text-white">
                  Verify Your Email
                </h1>
                <p className="text-xs font-light text-[#8A8A8A] leading-relaxed">
                  Enter the 6-digit verification code sent to{' '}
                  <span className="font-mono text-white break-all">{verificationEmail}</span>
                </p>
              </div>

              {otpError && (
                <div
                  role="alert"
                  className="inline-flex w-full items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/[0.08] px-3.5 py-2.5 text-xs text-red-400"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{otpError}</span>
                </div>
              )}

              <form onSubmit={(e) => void handleVerifyOtpSubmit(e)} className="space-y-5">
                <div className="space-y-1.5">
                  <label
                    htmlFor="signup-otp-input"
                    className="block text-[10px] uppercase tracking-[0.14em] text-[#888888] text-center"
                  >
                    6-DIGIT CODE
                  </label>
                  <input
                    id="signup-otp-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    required
                    autoFocus
                    value={otpCode}
                    onChange={(e) => {
                      setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      if (otpError) setOtpError(null)
                    }}
                    placeholder="000000"
                    className="w-full bg-[#121212] border border-[#242424] rounded-lg px-4 py-3.5 text-center font-mono text-lg tracking-[0.4em] text-white caret-white placeholder-[#555555] focus:outline-none focus:border-white transition-colors"
                  />
                </div>

                <button
                  type="submit"
                  disabled={otpBusy || otpCode.length !== 6}
                  className="w-full bg-white text-black rounded-lg py-3 text-xs sm:text-sm font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {otpBusy ? 'Verifying...' : 'Verify & Continue'}
                </button>
              </form>

              <div className="flex items-center justify-between text-xs text-[#8A8A8A] pt-1">
                <button
                  type="button"
                  disabled={otpBusy}
                  onClick={() => {
                    setVerificationEmail(null)
                    setOtpCode('')
                    setOtpError(null)
                  }}
                  className="hover:text-white underline underline-offset-4 cursor-pointer disabled:opacity-40"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={otpBusy || resendCooldown > 0}
                  onClick={() => void handleResendCode()}
                  className="hover:text-white underline underline-offset-4 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend Code'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="text-center mb-8">
                <h1 className="text-2xl sm:text-[28px] font-light tracking-wide text-white">
                  {isSignup ? 'Create Account' : 'Login Account'}
                </h1>
                <p className="text-xs sm:text-[13px] font-light text-[#737373] mt-1.5">
                  {isSignup
                    ? 'Create your Collector account to verify your email and enter MY VAULT.'
                    : 'Login to access your Tove Heritage workspace.'}
                </p>
              </div>

              {errorMsg && (
                <div className="mb-5 border border-red-800/70 bg-red-950/40 px-4 py-3 text-xs text-red-300">
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {isSignup && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="signup-username-input"
                      className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]"
                    >
                      USERNAME
                    </label>
                    <input
                      id="signup-username-input"
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="collector_handle"
                      value={form.username}
                      onChange={(e) => {
                        const next = e.target.value.replace(/^@+/, '').toLowerCase()
                        setForm((f) => ({ ...f, username: next }))
                        if (usernameError) setUsernameError(null)
                        if (errorMsg) setErrorMsg(null)
                      }}
                      className={inputBaseClass}
                    />
                    {usernameError ? (
                      <p
                        role="alert"
                        className="mt-2 inline-flex items-center gap-1.5 text-[11.5px] text-red-400/90"
                      >
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{usernameError}</span>
                      </p>
                    ) : usernameStatus === 'taken' ? (
                      <p
                        role="alert"
                        className="mt-2 inline-flex items-center gap-1.5 text-[11.5px] text-red-400/90"
                      >
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>This username is already taken.</span>
                      </p>
                    ) : usernameStatus === 'available' ? (
                      <p className="mt-2 text-[11px] text-emerald-400/80">
                        Username available
                      </p>
                    ) : usernameStatus === 'checking' ? (
                      <p className="mt-2 text-[11px] text-[#737373]">
                        Checking availability...
                      </p>
                    ) : null}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                    EMAIL
                  </label>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="collector@toveheritage.org"
                    value={form.email}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, email: e.target.value }))
                    }
                    className={inputBaseClass}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                      PASSWORD
                    </label>
                    {!isSignup && (
                      <button
                        type="button"
                        onClick={() => setForgotOpen((v) => !v)}
                        className="text-[11px] text-[#888888] hover:text-white underline underline-offset-4 cursor-pointer"
                      >
                        Forgot Password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete={isSignup ? 'new-password' : 'current-password'}
                      placeholder="Min. 8 characters"
                      value={form.password}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, password: e.target.value }))
                      }
                      className={`${inputBaseClass} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#A3A3A3] hover:text-white transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4 stroke-[1.75]" />
                      ) : (
                        <Eye className="w-4 h-4 stroke-[1.75]" />
                      )}
                    </button>
                  </div>
                </div>

                {!isSignup && forgotOpen && (
                  <div className="border border-[#242424] bg-[#121212] p-3.5 text-[11px] text-[#A3A3A3] leading-relaxed space-y-1.5">
                    <p className="text-white font-medium uppercase tracking-[0.12em] text-[10px]">
                      SELF-SERVICE PASSWORD POLICY
                    </p>
                    <p>
                      To protect Collector accounts, Backoffice administrators cannot reset your
                      password. Once logged in, change your password anytime via{' '}
                      <span className="text-white">My Vault → My Account → Change password</span>.
                      If completely locked out, contact{' '}
                      <span className="font-mono text-white">concierge@toveheritage.org</span> for
                      identity verification.
                    </p>
                  </div>
                )}

                {isSignup && (
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                      CONFIRM PASSWORD
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        placeholder="Confirm Password"
                        value={form.confirmPassword}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, confirmPassword: e.target.value }))
                        }
                        className={`${inputBaseClass} pr-11`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={
                          showConfirmPassword
                            ? 'Hide confirm password'
                            : 'Show confirm password'
                        }
                        aria-pressed={showConfirmPassword}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#A3A3A3] hover:text-white transition-colors cursor-pointer"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4 stroke-[1.75]" />
                        ) : (
                          <Eye className="w-4 h-4 stroke-[1.75]" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    submitting ||
                    freighterBusy ||
                    (isSignup &&
                      (usernameStatus === 'checking' || usernameStatus === 'taken'))
                  }
                  className="w-full bg-white text-black rounded-lg py-3 text-xs sm:text-sm font-medium hover:bg-[#E5E5E5] transition-colors mt-2 cursor-pointer disabled:opacity-50"
                >
                  {submitting
                    ? isSignup
                      ? 'Sending Verification Code...'
                      : 'Authenticating...'
                    : isSignup
                      ? 'Register & Verify Email'
                      : 'Login'}
                </button>
              </form>

              {!isSignup && (
                <>
                  <div className="my-5 flex items-center gap-3">
                    <span className="flex-1 border-t border-[#242424]" />
                    <span className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                      or
                    </span>
                    <span className="flex-1 border-t border-[#242424]" />
                  </div>

                  <button
                    type="button"
                    disabled={submitting || freighterBusy}
                    onClick={() => void handleFreighterSignIn()}
                    className="w-full flex items-center justify-center gap-2.5 border border-[#333333] hover:border-white bg-transparent text-white rounded-full py-3 px-5 text-xs sm:text-sm font-normal tracking-[0.01em] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Wallet className="w-4 h-4 stroke-[1.6]" />
                    <span>
                      {freighterStage === 'connecting'
                        ? 'Connecting Freighter...'
                        : freighterStage === 'signing'
                          ? 'Waiting for signature...'
                          : freighterStage === 'verifying'
                            ? 'Signing in...'
                            : 'Sign in with Freighter'}
                    </span>
                  </button>
                </>
              )}

              <p className="text-center text-xs text-[#737373] mt-6">
                {isSignup ? 'Already have an account? ' : "Don't have an account? "}
                <Link
                  to={isSignup ? '/login' : '/signup'}
                  className="text-white hover:underline underline-offset-4"
                >
                  {isSignup ? 'Login' : 'Sign up'}
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
