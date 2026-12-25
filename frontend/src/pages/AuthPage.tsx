import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import ladyJaneImg from '../assets/art-lady-jane-grey.jpg'
import ToveMonogram from '../components/ToveMonogram'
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
    phoneNumber: '',
  })
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [forgotOpen, setForgotOpen] = useState(false)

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
          phoneNumber: form.phoneNumber.trim() || undefined,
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
        navigate('/dashboard', { replace: true })
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed')
    } finally {
      setSubmitting(false)
    }
  }

  const fillSeedAccount = (email: string, password: string) => {
    setForm((f) => ({
      ...f,
      email,
      password,
    }))
    setErrorMsg(null)
  }

  return (
    <div className="min-h-screen bg-black text-white grid grid-cols-1 lg:grid-cols-2">
      {/* Left: Atmospheric Painting + Translucent TH Monogram Watermark */}
      <div className="relative hidden lg:flex items-center justify-center overflow-hidden bg-black">
        <img
          src={ladyJaneImg}
          alt="Classical archival painting"
          loading="eager"
          decoding="async"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-75"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-black/25 via-black/40 to-black" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/70" />

        <div className="relative z-10 flex items-center justify-center">
          <ToveMonogram
            className="w-56 h-64 text-white/45 drop-shadow-2xl"
            color="currentColor"
          />
        </div>
      </div>

      {/* Right: Auth Form */}
      <div className="relative flex flex-col justify-center items-center px-6 sm:px-12 py-12 bg-black">
        <Link
          to="/"
          className="absolute top-7 left-6 sm:left-10 inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.18em] text-[#888888] hover:text-white transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Home</span>
        </Link>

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
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                      FIRST NAME
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="First"
                      value={form.firstName}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, firstName: e.target.value }))
                      }
                      className="w-full bg-[#141414] border border-[#222222] rounded-lg px-4 py-3 text-xs sm:text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                      LAST NAME
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Last"
                      value={form.lastName}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, lastName: e.target.value }))
                      }
                      className="w-full bg-[#141414] border border-[#222222] rounded-lg px-4 py-3 text-xs sm:text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white transition-colors"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                      COUNTRY
                    </label>
                    <input
                      type="text"
                      placeholder="Switzerland"
                      value={form.country}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, country: e.target.value }))
                      }
                      className="w-full bg-[#141414] border border-[#222222] rounded-lg px-4 py-3 text-xs sm:text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[10px] uppercase tracking-[0.12em] text-[#888888]">
                      WHATSAPP / PHONE
                    </label>
                    <input
                      type="text"
                      placeholder="+41 44 580 1290"
                      value={form.phoneNumber}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, phoneNumber: e.target.value }))
                      }
                      className="w-full bg-[#141414] border border-[#222222] rounded-lg px-4 py-3 text-xs sm:text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white transition-colors"
                    />
                  </div>
                </div>

                <p className="text-[11px] font-light text-[#737373] border border-[#1E1E1E] bg-[#070707] px-3.5 py-2.5">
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
                placeholder="collector@toveheritage.org"
                value={form.email}
                onChange={(e) =>
                  setForm((f) => ({ ...f, email: e.target.value }))
                }
                className="w-full bg-[#141414] border border-[#222222] rounded-lg px-4 py-3 text-xs sm:text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white transition-colors"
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
              <input
                type="password"
                required
                minLength={8}
                placeholder="Min. 8 characters"
                value={form.password}
                onChange={(e) =>
                  setForm((f) => ({ ...f, password: e.target.value }))
                }
                className="w-full bg-[#141414] border border-[#222222] rounded-lg px-4 py-3 text-xs sm:text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white transition-colors"
              />
            </div>

            {!isSignup && forgotOpen && (
              <div className="border border-[#222222] bg-[#0A0A0A] p-3.5 text-[11px] text-[#A3A3A3] leading-relaxed space-y-1.5">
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
                <input
                  type="password"
                  required
                  placeholder="Confirm Password"
                  value={form.confirmPassword}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, confirmPassword: e.target.value }))
                  }
                  className="w-full bg-[#141414] border border-[#222222] rounded-lg px-4 py-3 text-xs sm:text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white transition-colors"
                />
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

          {!isSignup && (
            <div className="mt-8 pt-6 border-t border-[#181818] text-center">
              <p className="text-[10px] uppercase tracking-[0.18em] text-[#525252] mb-2.5">
                Seeded Account Presets
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 text-[11px] text-[#888888]">
                <button
                  type="button"
                  onClick={() => fillSeedAccount('collector1@toveheritage.com', 'Collector1#2026')}
                  className="hover:text-white underline underline-offset-4 cursor-pointer"
                >
                  Collector 1 (Aria · TH-C001)
                </button>
                <span className="text-[#333333]">·</span>
                <button
                  type="button"
                  onClick={() => fillSeedAccount('collector2@toveheritage.com', 'Collector2#2026')}
                  className="hover:text-white underline underline-offset-4 cursor-pointer"
                >
                  Collector 2 (Nadia · TH-C002)
                </button>
                <span className="text-[#333333]">·</span>
                <button
                  type="button"
                  onClick={() => fillSeedAccount('collector3@toveheritage.com', 'Collector3#2026')}
                  className="hover:text-white underline underline-offset-4 cursor-pointer"
                >
                  Collector 3 (Damar · TH-C003)
                </button>
                <span className="text-[#333333]">·</span>
                <button
                  type="button"
                  onClick={() => fillSeedAccount('admin@toveheritage.com', 'ToveAdmin#2026')}
                  className="hover:text-white underline underline-offset-4 cursor-pointer"
                >
                  Backoffice Admin
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
