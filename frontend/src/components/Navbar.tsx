import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle, ChevronRight, Menu, X } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { prefetchGalleryCore } from '../services/galleryCache'
import WalletConnectButton from './WalletConnectButton'

const NAV_ITEMS = [
  { label: 'ARTIST', path: '/artists' },
  { label: 'INFORMATION', path: '/information' },
  { label: 'CONTACT', path: '/contact' },
]

export default function Navbar() {
  const location = useLocation()
  const { user, isAuthenticated } = useAuth()
  const {
    connected: freighterConnected,
    address: freighterAddress,
    xlmBalance,
    isWrongNetwork,
    connecting: freighterConnecting,
    walletError,
    connectWallet,
    disconnectWallet,
  } = useStellarWallet()
  const [scrolled, setScrolled] = useState(false)
  const [mobileMenuState, setMobileMenuState] = useState<{ open: boolean; path: string }>({
    open: false,
    path: location.pathname,
  })

  const mobileMenuOpen = mobileMenuState.open && mobileMenuState.path === location.pathname

  useBodyScrollLock(mobileMenuOpen)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!mobileMenuOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuState({ open: false, path: location.pathname })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mobileMenuOpen, location.pathname])

  const isHome = location.pathname === '/'

  const accountTarget = !isAuthenticated
    ? '/login'
    : user?.role === 'BACKOFFICE'
      ? '/backoffice'
      : user?.kycStatus === 'VERIFIED'
        ? '/dashboard'
        : '/onboarding/kyc'

  const accountTitle = !isAuthenticated
    ? 'Login / Sign Up'
    : user?.role === 'BACKOFFICE'
      ? 'Open Backoffice Admin'
      : user?.kycStatus === 'VERIFIED'
        ? 'Open My Vault'
        : 'Complete Profile & KYC'

  const isNavActive = (itemPath: string) => {
    if (itemPath === '/artists') {
      return (
        location.pathname.startsWith('/artists') ||
        location.pathname.startsWith('/artworks')
      )
    }
    return location.pathname.startsWith(itemPath)
  }

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-50 transition-colors duration-300 ${
          scrolled
            ? 'bg-black/92 backdrop-blur-md border-b border-[#161616]'
            : 'bg-gradient-to-b from-black/90 via-black/55 to-transparent'
        }`}
      >
        <div className="max-w-[1440px] mx-auto px-5 sm:px-6 md:px-14 h-20 md:h-24 flex items-center justify-between gap-4">
          {/* Left: Clean Circular Account Avatar */}
          <div className="flex items-center shrink-0">
            <Link
              to={accountTarget}
              title={accountTitle}
              className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 hover:bg-[#EAEAEA] transition-transform duration-200 shrink-0"
              aria-label={accountTitle}
            >
              <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current">
                <circle cx="12" cy="8.5" r="3.6" />
                <path d="M5.2 20.2C6.4 16.9 9 15.2 12 15.2C15 15.2 17.6 16.9 18.8 20.2H5.2Z" />
              </svg>
            </Link>
          </div>

          {/* Center: Clean Editorial 3-Link Menu (ARTIST · INFORMATION · CONTACT) */}
          <nav className="hidden md:flex items-center justify-between w-[54%] max-w-[680px]">
            {NAV_ITEMS.map((item) => {
              const active = isNavActive(item.path)
              const linkColor = isHome
                ? 'text-[#E5E5E5] hover:text-white'
                : active
                  ? 'text-white'
                  : 'text-[#848484] hover:text-[#E5E5E5]'

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onMouseEnter={() => {
                    if (item.path === '/artists') prefetchGalleryCore()
                  }}
                  onFocus={() => {
                    if (item.path === '/artists') prefetchGalleryCore()
                  }}
                  className={`text-[13px] font-light tracking-[0.16em] uppercase transition-colors duration-200 ${linkColor}`}
                >
                  {item.label}
                </Link>
              )
            })}
          </nav>

          {/* Right: Desktop negative space OR Mobile Hamburger Drawer Trigger */}
          <div className="hidden md:block w-9 shrink-0" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setMobileMenuState({ open: true, path: location.pathname })}
            aria-label="Open mobile navigation menu"
            aria-expanded={mobileMenuOpen}
            className="md:hidden w-10 h-10 rounded-full border border-[#262626] bg-black/80 text-white flex items-center justify-center hover:border-white transition-colors cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4 stroke-[1.5]" />
          </button>
        </div>

        {(isWrongNetwork || walletError) && (
          <div className="bg-[#0A0A0A]/95 border-y border-amber-700/60 px-5 sm:px-6 md:px-14 py-2 text-[11px] text-amber-200 flex items-center justify-center gap-2 text-center">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              {isWrongNetwork
                ? 'Freighter is currently on Mainnet — please switch network to Stellar Testnet in your Freighter extension.'
                : walletError}
            </span>
          </div>
        )}
      </header>

      {/* Mobile Hamburger Slide-Over Drawer */}
      {mobileMenuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mobile Gallery Navigation"
            className="md:hidden fixed inset-0 z-50 overflow-hidden overscroll-none bg-black/80 backdrop-blur-sm flex justify-end"
            onClick={() => setMobileMenuState({ open: false, path: location.pathname })}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-[300px] max-w-[85vw] h-[100dvh] bg-[#060606] border-l border-[#1F1F1F] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="shrink-0 flex items-center justify-between px-6 py-5 border-b border-[#181818]">
                <span className="text-[11px] uppercase tracking-[0.22em] text-[#A3A3A3]">
                  TOVE HERITAGE
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuState({ open: false, path: location.pathname })}
                  aria-label="Close mobile navigation menu"
                  className="w-9 h-9 rounded-full border border-[#262626] flex items-center justify-center text-[#A3A3A3] hover:text-white hover:border-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-4"
              >
                <nav aria-label="Mobile Gallery Navigation Links" className="divide-y divide-[#161616]">
                  {[
                    { label: 'HOME', path: '/', active: isHome },
                    ...NAV_ITEMS.map((item) => ({
                      label: item.label,
                      path: item.path,
                      active: isNavActive(item.path),
                    })),
                  ].map((item) => (
                    <Link
                      key={item.path}
                      to={item.path}
                      onClick={() => setMobileMenuState({ open: false, path: location.pathname })}
                      className={`py-4 flex items-center justify-between text-xs tracking-[0.2em] uppercase transition-colors ${
                        item.active
                          ? 'text-white font-medium'
                          : 'text-[#8C8C8C] hover:text-white font-light'
                      }`}
                    >
                      <span>{item.label}</span>
                      <ChevronRight className="w-4 h-4 text-[#555555]" />
                    </Link>
                  ))}
                </nav>
              </div>

              <div className="shrink-0 px-6 py-5 border-t border-[#181818] space-y-4">
                <div className="space-y-2">
                  <span className="block text-[9px] uppercase tracking-[0.18em] text-[#737373]">
                    STELLAR FREIGHTER WALLET
                  </span>
                  <WalletConnectButton
                    compact
                    connected={freighterConnected}
                    address={freighterAddress}
                    balanceXlm={xlmBalance}
                    isWrongNetwork={isWrongNetwork}
                    connecting={freighterConnecting}
                    onConnect={() => {
                      void connectWallet().catch(() => {})
                    }}
                    onDisconnect={disconnectWallet}
                  />
                </div>

                <Link
                  to={accountTarget}
                  onClick={() => setMobileMenuState({ open: false, path: location.pathname })}
                  className="w-full bg-white text-black py-3 px-4 text-[11px] font-medium uppercase tracking-[0.14em] flex items-center justify-between hover:bg-[#E5E5E5] transition-colors rounded-full"
                >
                  <span>{accountTitle}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
