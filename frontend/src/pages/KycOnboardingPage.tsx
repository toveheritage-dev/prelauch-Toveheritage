import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  AlertTriangle,
  ChevronLeft,
  Upload,
  CheckCircle2,
  Clock,
  ShieldCheck,
  XCircle,
  FileCheck,
} from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import StellarNetworkAlert from '../features/wallet/StellarNetworkAlert'
import { usersApi } from '../services/heritageApi'
import WalletConnectButton from '../components/WalletConnectButton'
import type { KycStatus } from '../types/api'

function getStatusBadgeStyle(status: KycStatus): string {
  switch (status) {
    case 'VERIFIED':
      return 'border-emerald-700/70 bg-emerald-950/60 text-emerald-300'
    case 'UNDER_REVIEW':
      return 'border-amber-700/70 bg-amber-950/50 text-amber-300'
    case 'REQUIRES_REVISION':
      return 'border-orange-700/70 bg-orange-950/50 text-orange-300'
    case 'REJECTED':
      return 'border-red-800/70 bg-red-950/50 text-red-300'
    default:
      return 'border-[#333333] bg-[#111111] text-[#A3A3A3]'
  }
}

export default function KycOnboardingPage() {
  const location = useLocation()
  const { user, setUser, logout } = useAuth()
  const {
    connected: walletConnected,
    address: freighterAddress,
    xlmBalance,
    isWrongNetwork,
    connecting: walletConnecting,
    connectWallet,
    disconnectWallet,
  } = useStellarWallet()

  const kycGateRedirect = Boolean(
    (location.state as { kycRequired?: boolean } | null)?.kycRequired
  )

  const [form, setForm] = useState({
    fullName: user?.fullName || '',
    profilePhoto: user?.profilePhoto || '',
    country: user?.country || 'Indonesia',
    phoneNumber: user?.phoneNumber || '',
    whatsappLink: user?.whatsappLink || '',
    stellarPublicKey: user?.stellarPublicKey || '',
    kycDocumentUrl:
      user?.kycDocumentUrl || 'https://storage.toveheritage.org/kyc/passport_scan.pdf',
    kycSelfieUrl:
      user?.kycSelfieUrl || 'https://storage.toveheritage.org/kyc/liveness_selfie.jpg',
  })

  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [submittedNotice, setSubmittedNotice] = useState(false)

  const handleFileChange = (
    field: 'kycDocumentUrl' | 'kycSelfieUrl',
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0]
    if (file) {
      setForm((prev) => ({
        ...prev,
        [field]: `https://storage.toveheritage.org/kyc/${encodeURIComponent(file.name)}`,
      }))
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setErrorMsg(null)

    try {
      const updatedUser = await usersApi.submitKyc({
        fullName: form.fullName.trim() || undefined,
        profilePhoto: form.profilePhoto.trim() || undefined,
        country: form.country.trim() || undefined,
        phoneNumber: form.phoneNumber.trim() || undefined,
        whatsappLink: form.whatsappLink.trim() || undefined,
        stellarPublicKey: form.stellarPublicKey.trim() || undefined,
        kycDocumentUrl: form.kycDocumentUrl.trim(),
        kycSelfieUrl: form.kycSelfieUrl.trim() || undefined,
      })
      setUser(updatedUser)
      setSubmittedNotice(true)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit KYC dossier')
    } finally {
      setSubmitting(false)
    }
  }

  const status: KycStatus = user?.kycStatus || 'NOT_SUBMITTED'

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white">
      <header className="border-b border-[#242424] bg-[#0B0B0B] sticky top-0 z-40">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-6 md:px-12 py-3.5 md:py-0 md:h-20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-4">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.16em] text-[#888888] hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Gallery</span>
            </Link>
            <span className="text-[#262626] hidden sm:inline">|</span>
            <span className="text-[11px] uppercase tracking-[0.2em] text-white">
              TOVE HERITAGE · ONBOARDING
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 border text-[10px] uppercase tracking-[0.14em] whitespace-nowrap ${getStatusBadgeStyle(
                status
              )}`}
            >
              {status === 'VERIFIED' ? (
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              ) : status === 'REJECTED' ? (
                <XCircle className="w-3.5 h-3.5 shrink-0" />
              ) : status === 'REQUIRES_REVISION' ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Clock className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>KYC Status: {status}</span>
            </span>

            <WalletConnectButton
              connected={walletConnected}
              address={freighterAddress || user?.stellarPublicKey}
              balanceXlm={xlmBalance}
              isWrongNetwork={isWrongNetwork}
              connecting={walletConnecting}
              onConnect={() => {
                void connectWallet()
                  .then((addr) => {
                    if (addr) {
                      setForm((prev) => ({ ...prev, stellarPublicKey: addr }))
                    }
                  })
                  .catch(() => {})
              }}
              onDisconnect={disconnectWallet}
            />
          </div>
        </div>
      </header>

      <div className="max-w-[1280px] mx-auto px-6 md:px-12 pt-6">
        <StellarNetworkAlert />
      </div>

      <main className="max-w-[1280px] mx-auto px-6 md:px-12 py-12 md:py-16 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        <aside className="lg:col-span-4 space-y-6">
          <div>
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#737373]">
              COLLECTOR IDENTITY VERIFICATION
            </p>
            <h1 className="text-2xl sm:text-3xl font-light tracking-[0.04em] uppercase text-white mt-2">
              Complete Profile &amp; KYC
            </h1>
            <p className="text-xs leading-[1.8] font-light text-[#9A9A9A] mt-3">
              Verified identity unlocks full Collector custody inside My Vault, SEP-41 Digital
              Certificate settlement, and secondary market Quotation issuance.
            </p>
          </div>

          {kycGateRedirect && status !== 'VERIFIED' && (
            <div className="border border-amber-700/60 bg-amber-950/30 p-4 text-xs text-amber-200 leading-relaxed">
              My Vault requires <strong className="font-medium">VERIFIED</strong> KYC
              status. Complete or revise your compliance dossier below.
            </div>
          )}

          {(status === 'REQUIRES_REVISION' || status === 'REJECTED') && user?.kycRevisionNote && (
            <div
              className={`border p-4 text-xs leading-relaxed ${
                status === 'REQUIRES_REVISION'
                  ? 'border-orange-700/70 bg-orange-950/35 text-orange-200'
                  : 'border-red-800/70 bg-red-950/35 text-red-200'
              }`}
            >
              <p className="text-[10px] uppercase tracking-[0.16em] font-medium mb-1.5">
                {status === 'REQUIRES_REVISION' ? 'REVISION REQUESTED BY BACKOFFICE' : 'VERIFICATION DECLINED'}
              </p>
              <p>{user.kycRevisionNote}</p>
            </div>
          )}

          <div className="border border-[#242424] bg-[#121212] p-6 space-y-5">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
              VERIFICATION FLOW (5 STATES)
            </p>
            {[
              {
                step: '01',
                title: 'Collector Account Registered',
                desc: `Authenticated as ${user?.email}`,
                done: true,
              },
              {
                step: '02',
                title: 'Profile, Contact & Document Upload',
                desc: 'Legal name, WhatsApp/contact channel, Stellar key, ID & liveness.',
                done: status !== 'NOT_SUBMITTED',
              },
              {
                step: '03',
                title: 'Backoffice Compliance Review',
                desc:
                  status === 'REQUIRES_REVISION'
                    ? 'Action required — update & re-submit document scan.'
                    : 'Status VERIFIED unlocks My Vault.',
                done: status === 'VERIFIED',
              },
            ].map((item) => (
              <div key={item.step} className="flex items-start gap-3.5">
                <span
                  className={`w-6 h-6 text-[10px] font-mono flex items-center justify-center border shrink-0 mt-0.5 ${
                    item.done
                      ? 'bg-white text-black border-white'
                      : 'border-[#333333] text-[#737373]'
                  }`}
                >
                  {item.step}
                </span>
                <div>
                  <p className="text-xs font-medium text-white">{item.title}</p>
                  <p className="text-[11px] text-[#737373] mt-0.5 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="border border-[#242424] bg-[#121212] p-5 space-y-3 text-xs">
            <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
              QUICK NAVIGATION
            </p>
            {status === 'VERIFIED' && (
              <Link
                to={user?.role === 'BACKOFFICE' ? '/backoffice' : '/myvault/galleries'}
                className="block text-white hover:underline underline-offset-4"
              >
                → Open My Vault
              </Link>
            )}
            <Link
              to="/artists"
              className="block text-[#9A9A9A] hover:text-white underline underline-offset-4"
            >
              → Browse Curated Artists
            </Link>
            <button
              type="button"
              onClick={logout}
              className="block text-[#737373] hover:text-white underline underline-offset-4 cursor-pointer"
            >
              Log out
            </button>
          </div>
        </aside>

        <section className="lg:col-span-8 border border-[#242424] bg-[#121212] p-6 sm:p-10">
          {errorMsg && (
            <div className="mb-6 border border-red-800/70 bg-red-950/40 p-4 text-xs text-red-300">
              {errorMsg}
            </div>
          )}

          {submittedNotice && (
            <div className="mb-8 border border-[#242424] bg-[#0B0B0B] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-white shrink-0 mt-0.5 stroke-[1.5]" />
                <div>
                  <p className="text-xs font-medium text-white">
                    Collector Dossier Submitted to Tove Heritage
                  </p>
                  <p className="text-[11px] text-[#888888] mt-1">
                    Current KYC status is <span className="text-white">{status}</span>.
                    Once verified by Backoffice, My Vault unlocks automatically.
                  </p>
                </div>
              </div>
              {status === 'VERIFIED' && (
                <Link
                  to="/dashboard"
                  className="bg-white text-black px-5 py-2 text-xs font-medium whitespace-nowrap hover:bg-[#E5E5E5] transition-colors text-center"
                >
                  Open My Vault
                </Link>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-8">
            <div>
              <h2 className="text-xs uppercase tracking-[0.18em] text-[#888888] pb-3 border-b border-[#222222]">
                01 · COLLECTOR IDENTITY &amp; CONTACT PROFILE
              </h2>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    FULL LEGAL NAME
                  </label>
                  <input
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                    className="w-full bg-[#0B0B0B] border border-[#242424] px-4 py-3 text-xs sm:text-sm text-white focus:outline-none focus:border-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    COUNTRY / JURISDICTION
                  </label>
                  <input
                    type="text"
                    required
                    value={form.country}
                    onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))}
                    className="w-full bg-[#0B0B0B] border border-[#242424] px-4 py-3 text-xs sm:text-sm text-white focus:outline-none focus:border-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    PHONE NUMBER
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="+62 812..."
                    value={form.phoneNumber}
                    onChange={(e) => setForm((f) => ({ ...f, phoneNumber: e.target.value }))}
                    className="w-full bg-[#0B0B0B] border border-[#242424] px-4 py-3 text-xs sm:text-sm text-white focus:outline-none focus:border-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    WHATSAPP / TELEGRAM LINK (FOR ASK ROUTING)
                  </label>
                  <input
                    type="text"
                    placeholder="https://wa.me/62812..."
                    value={form.whatsappLink}
                    onChange={(e) => setForm((f) => ({ ...f, whatsappLink: e.target.value }))}
                    className="w-full bg-[#0B0B0B] border border-[#242424] px-4 py-3 text-xs sm:text-sm text-white focus:outline-none focus:border-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    PROFILE PHOTO URL (OPTIONAL)
                  </label>
                  <input
                    type="text"
                    placeholder="/assets/curator-roteer-hum.jpg"
                    value={form.profilePhoto}
                    onChange={(e) => setForm((f) => ({ ...f, profilePhoto: e.target.value }))}
                    className="w-full bg-[#0B0B0B] border border-[#242424] px-4 py-3 text-xs text-white focus:outline-none focus:border-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.14em] text-[#888888]">
                    STELLAR PUBLIC KEY (56-CHAR G...)
                  </label>
                  <input
                    type="text"
                    value={form.stellarPublicKey}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, stellarPublicKey: e.target.value }))
                    }
                    placeholder="Optional — or click Connect Wallet"
                    className="w-full bg-[#0B0B0B] border border-[#242424] px-4 py-3 text-xs font-mono text-[#CCCCCC] focus:outline-none focus:border-white"
                  />
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-xs uppercase tracking-[0.18em] text-[#888888] pb-3 border-b border-[#242424]">
                02 · KYC DOCUMENT UPLOAD
              </h2>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
                <label className="border border-dashed border-[#323232] hover:border-white bg-[#0B0B0B] p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
                  <Upload className="w-5 h-5 text-[#A3A3A3] stroke-[1.5]" />
                  <span className="text-xs font-medium text-white mt-3">
                    Government ID Scan
                  </span>
                  <span className="text-[11px] text-[#737373] mt-1">
                    PDF, JPG, or PNG
                  </span>
                  {form.kycDocumentUrl && (
                    <span className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#242424] bg-[#121212] text-[11px] text-[#CCCCCC] max-w-full truncate">
                      <FileCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{form.kycDocumentUrl}</span>
                    </span>
                  )}
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={(e) => handleFileChange('kycDocumentUrl', e)}
                    className="hidden"
                  />
                </label>

                <label className="border border-dashed border-[#323232] hover:border-white bg-[#0B0B0B] p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
                  <Upload className="w-5 h-5 text-[#A3A3A3] stroke-[1.5]" />
                  <span className="text-xs font-medium text-white mt-3">
                    Selfie &amp; Liveness Verification
                  </span>
                  <span className="text-[11px] text-[#737373] mt-1">
                    Portrait holding ID document
                  </span>
                  {form.kycSelfieUrl && (
                    <span className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#222222] bg-[#0B0B0B] text-[11px] text-[#CCCCCC] max-w-full truncate">
                      <FileCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{form.kycSelfieUrl}</span>
                    </span>
                  )}
                  <input
                    type="file"
                    accept=".jpg,.jpeg,.png"
                    onChange={(e) => handleFileChange('kycSelfieUrl', e)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[#222222]">
              <p className="text-[11px] text-[#737373]">
                Submitting sets KYC status to{' '}
                <span className="text-[#CCCCCC]">UNDER_REVIEW</span> for Backoffice verification.
              </p>

              <button
                type="submit"
                disabled={submitting}
                className="bg-white text-black px-8 py-3.5 text-xs sm:text-sm font-medium hover:bg-[#E5E5E5] transition-colors cursor-pointer disabled:opacity-50"
              >
                {submitting
                  ? 'Submitting...'
                  : status === 'REQUIRES_REVISION'
                    ? 'Resubmit Revised Dossier'
                    : 'Submit Profile & KYC'}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  )
}
