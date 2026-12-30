import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2 } from 'lucide-react'
import darkPortrait from '../assets/artist-dark-pattinson.jpg'
import { useAuth } from '../context/useAuth'

export default function ContactPage() {
  const { user, isAuthenticated } = useAuth()
  const [formState, setFormState] = useState({
    name: user?.fullName || '',
    email: user?.email || '',
    inquiryType: 'Collector Acquisition',
    message: '',
  })
  const [sent, setSent] = useState(false)

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    setSent(true)
  }

  const portalPath = !isAuthenticated
    ? '/login'
    : user?.role === 'BACKOFFICE'
      ? '/backoffice'
      : user?.kycStatus === 'VERIFIED'
        ? '/myvault/galleries'
        : '/onboarding/kyc'

  const portalLabel = !isAuthenticated
    ? 'SIGN-UP / LOGIN'
    : user?.role === 'BACKOFFICE'
      ? 'OPEN BACKOFFICE'
      : user?.kycStatus === 'VERIFIED'
        ? 'MY VAULT'
        : 'COMPLETE KYC'

  return (
    <div className="bg-[#0B0B0B] text-white min-h-screen pt-16 md:pt-40 pb-28">
      <div className="max-w-[1160px] mx-auto px-6 md:px-12 grid grid-cols-1 lg:grid-cols-12 gap-14 lg:gap-20 items-start">
        <div className="lg:col-span-5 space-y-8">
          <div>
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#737373]">
              CURATORIAL CONCIERGE
            </p>
            <h1 className="text-3xl sm:text-4xl font-light tracking-[0.06em] uppercase text-white mt-3">
              CONTACT
            </h1>
            <p className="text-xs sm:text-sm leading-[1.85] font-light text-[#B5B5B5] mt-5">
              Connect with Ship’s Cabin Gallery &amp; Tove Heritage stewards for private viewings,
              primary collector onboarding, or physical custody inquiries.
            </p>
          </div>

          <div className="th-photo-scrim relative max-w-[300px] overflow-hidden group">
            <img
              src={darkPortrait}
              alt="Tove Heritage Collector Access"
              loading="eager"
              decoding="async"
              fetchPriority="high"
              className="w-full aspect-square object-cover grayscale brightness-90"
            />
            <div className="th-photo-keep absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-black/90 via-black/45 to-transparent">
              <Link
                to={portalPath}
                className="inline-block text-sm sm:text-base font-light tracking-[0.12em] uppercase text-white underline underline-offset-4 hover:opacity-80 transition-opacity"
              >
                {portalLabel}
              </Link>
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-[#242424] text-xs font-light text-[#A3A3A3]">
            <div className="flex justify-between">
              <span className="text-[#666666] uppercase tracking-wider">Email</span>
              <span>concierge@toveheritage.org</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#666666] uppercase tracking-wider">Custody</span>
              <span>Ship’s Cabin Gallery · Global Vault</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#666666] uppercase tracking-wider">Network</span>
              <span>Stellar SEP-41 Registry</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 border border-[#242424] bg-[#121212] rounded-2xl p-6 sm:p-10">
          {!sent ? (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                <h2 className="text-lg sm:text-xl font-light tracking-wide text-white">
                  Private Gallery Inquiry
                </h2>
                <p className="text-xs text-[#737373] mt-1">
                  All correspondence is handled directly by our curatorial desk.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    FULL NAME
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Lorenzo de Medici"
                    value={formState.name}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, name: e.target.value }))
                    }
                    className="w-full bg-[#121212] border border-[#222222] rounded-lg px-4 py-3 text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    EMAIL
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="collector@toveheritage.org"
                    value={formState.email}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, email: e.target.value }))
                    }
                    className="w-full bg-[#121212] border border-[#222222] rounded-lg px-4 py-3 text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                  SUBJECT
                </label>
                <select
                  value={formState.inquiryType}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, inquiryType: e.target.value }))
                  }
                  className="w-full bg-[#121212] border border-[#222222] rounded-lg px-4 py-3 text-sm text-white focus:outline-none focus:border-white"
                >
                  <option>Collector Acquisition</option>
                  <option>Artist Representation</option>
                  <option>Certificate &amp; Stellar Provenance</option>
                  <option>Pre-MVP Salon Archive</option>
                </select>
              </div>

              <div className="space-y-2">
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                  MESSAGE
                </label>
                <textarea
                  rows={4}
                  required
                  placeholder="Share the artwork title or patronage inquiry..."
                  value={formState.message}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, message: e.target.value }))
                  }
                  className="w-full bg-[#121212] border border-[#222222] rounded-lg px-4 py-3 text-sm text-white placeholder-[#525252] focus:outline-none focus:border-white resize-none"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-white text-black rounded-lg py-3.5 text-sm font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer"
              >
                Send Inquiry
              </button>
            </form>
          ) : (
            <div className="py-16 text-center space-y-4">
              <CheckCircle2 className="w-10 h-10 text-white mx-auto stroke-[1.5]" />
              <h3 className="text-xl font-light text-white">Inquiry Received</h3>
              <p className="text-xs text-[#9A9A9A] max-w-sm mx-auto leading-relaxed">
                Thank you. Our curatorial concierge will respond to your inquiry shortly.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSent(false)
                  setFormState({
                    name: '',
                    email: '',
                    inquiryType: 'Collector Acquisition',
                    message: '',
                  })
                }}
                className="mt-2 px-6 py-2 rounded-full border border-[#333333] text-xs uppercase tracking-widest text-white hover:bg-[#141414] cursor-pointer"
              >
                Send Another Message
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
