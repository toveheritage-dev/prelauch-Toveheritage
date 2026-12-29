import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle, Home, Info, Mail, Palette, ShieldCheck, User } from 'lucide-react'
import { useAuth } from '../context/useAuth'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import { prefetchGalleryCore } from '../services/galleryCache'
import MobileDynamicIsland, { type DynamicIslandNavItem } from './MobileDynamicIsland'

const NAV_ITEMS = [
  { label: 'ARTIST', path: '/artists' },
  { label: 'INFORMATION', path: '/information' },
  { label: 'CONTACT', path: '/contact' },
]

export default function Navbar() {
  const location = useLocation()
  const { user, isAuthenticated } = useAuth()
  const { isWrongNetwork, walletError } = useStellarWallet()
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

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

  const profileShortLabel = !isAuthenticated
    ? 'Profile'
    : user?.role === 'BACKOFFICE'
      ? 'Admin'
      : user?.kycStatus === 'VERIFIED'
        ? 'Vault'
        : 'Profile'

  const publicMobileItems: DynamicIslandNavItem[] = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      to: '/',
      active: isHome,
    },
    {
      id: 'artist',
      label: 'Artist',
      icon: Palette,
      to: '/artists',
      active: isNavActive('/artists'),
      onPrefetch: prefetchGalleryCore,
    },
    {
      id: 'information',
      label: 'Information',
      icon: Info,
      to: '/information',
      active: isNavActive('/information'),
    },
    {
      id: 'contact',
      label: 'Contact',
      icon: Mail,
      to: '/contact',
      active: isNavActive('/contact'),
    },
    {
      id: 'account',
      label: profileShortLabel,
      icon: user?.role === 'BACKOFFICE' ? ShieldCheck : User,
      to: accountTarget,
      active: false,
    },
  ]

  return (
    <>
      <header
        className={`fixed top-0 inset-x-0 z-50 transition-colors duration-300 ${
          scrolled
            ? 'md:bg-black/92 md:backdrop-blur-md md:border-b md:border-[#161616]'
            : 'md:bg-gradient-to-b md:from-black/90 md:via-black/55 md:to-transparent'
        }`}
      >
        <div className="hidden md:flex max-w-[1440px] mx-auto px-5 sm:px-6 md:px-14 h-20 md:h-24 items-center justify-between gap-4">
          {/* Left: Clean Circular Account Avatar (Desktop md+) */}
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
          <nav className="flex items-center justify-between w-[54%] max-w-[680px]">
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

          {/* Right: Desktop negative space */}
          <div className="w-9 shrink-0" aria-hidden="true" />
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

      {/* Mobile Dynamic Island Bottom Menu (< md) */}
      <MobileDynamicIsland
        items={publicMobileItems}
        layoutId="public-island-active-pill"
        ariaLabel="Tove Heritage public mobile navigation"
      />
    </>
  )
}
