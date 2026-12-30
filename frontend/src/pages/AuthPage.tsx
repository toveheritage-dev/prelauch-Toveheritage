import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft, Eye, EyeOff } from 'lucide-react'
import ladyJaneImg from '../assets/art-lady-jane-grey.jpg'
import ToveMonogram from '../components/ToveMonogram'
import ThemeToggleSwitch from '../components/ThemeToggleSwitch'
import { useAuth } from '../context/useAuth'

interface AuthPageProps {
  mode?: 'login' | 'signup'
}

export default function AuthPage({ mode = 'login' }: AuthPageProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const { login, register } = useAuth()
  const isSignup = mode === 'signup'

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: '',
    country: '',
  })
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [forgotOpen, setForgotOpen] = useState(false)

  const handleBack = () => {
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

    if (isSignup && form.password !== form.confirmPassword) {
      setErrorMsg('Password and Confirm Password do not match')
      return
    }

    setSubmitting(true)
    try {
      if (isSignup) {
        const fullName = `${form.firstName} ${form.lastName}`.trim()
        await register({
          email: form.email,
          password: form.password,
          fullName,
          country: form.country.trim() || undefined,
        })
        navigate('/onboarding/kyc')
        return
      }

      const authenticatedUser = await login(form.email, form.password)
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
      } else if (authenticatedUser.kycStatus !== 'VERIFIED') {
        navigate('/onboarding/kyc', { replace: true })
      } else if (isSafeRedirect && fromPath) {
        navigate(fromPath, { replace: true })
      } else {
        navigate('/myvault/galleries', { replace: true })
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setSubmitting(false)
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

      {/* Right: Auth Form */}
      <div className="relative flex flex-col justify-center items-center px-6 sm:px-12 pt-20 pb-12 lg:py-12 bg-[#0B0B0B]">
        <div className="w-full max-w-[400px]">
          <div className="lg:hidden flex justify-center mb-6">
            <ToveMonogram className="w-9 h-11 text-white/80" color="currentColor" />
          </div>
          <div className="text-center mb-8">
            <h1 className="text-2xl sm:text-[28px] font-light tracking-wide text-white">
              {isSignup ? 'Create Account' : 'Login Account'}
            </h1>
            <p className="text-xs sm:text-[13px] font-light text-[#737373] mt-1.5">
              {isSignup
                ? 'Register to complete your profile & KYC verification.'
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
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                      FIRST NAME
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="given-name"
                      placeholder="First"
                      value={form.firstName}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, firstName: e.target.value }))
                      }
                      className={inputBaseClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                      LAST NAME
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="family-name"
                      placeholder="Last"
                      value={form.lastName}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, lastName: e.target.value }))
                      }
                      className={inputBaseClass}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                    COUNTRY
                  </label>
                  <input
                    type="text"
                    autoComplete="country-name"
                    placeholder="Switzerland"
                    value={form.country}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, country: e.target.value }))
                    }
                    className={inputBaseClass}
                  />
                </div>

                <p className="text-[11px] font-light text-[#737373] border border-[#242424] bg-[#121212] px-3.5 py-2.5">
                  Collector Registration · Independent artists are curated and onboarded directly via Tove Heritage Backoffice.
                </p>
              </>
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
                  <span className="text-white">My Vault → Profile → Reset / Change Password</span>.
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
              disabled={submitting}
              className="w-full bg-white text-black rounded-lg py-3 text-xs sm:text-sm font-medium hover:bg-[#E5E5E5] transition-colors mt-2 cursor-pointer disabled:opacity-50"
            >
              {submitting
                ? 'Authenticating...'
                : isSignup
                  ? 'Register & Continue to KYC'
                  : 'Login'}
            </button>
          </form>

          <p className="text-center text-xs text-[#737373] mt-6">
            {isSignup ? 'Already have an account? ' : "Don't have an account? "}
            <Link
              to={isSignup ? '/login' : '/signup'}
              className="text-white hover:underline underline-offset-4"
            >
              {isSignup ? 'Login' : 'Sign up'}
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
