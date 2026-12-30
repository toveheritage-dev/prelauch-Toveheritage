import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle, Home, Info, Mail, Palette, ShieldCheck, User } from 'lucide-react'
import toveLogo from '../assets/tove-logo.png'
import { useAuth } from '../context/useAuth'
import { useStellarWallet } from '../features/wallet/useStellarWallet'
import { prefetchGalleryCore } from '../services/galleryCache'
import { slowScrollToElementId } from '../utils/publicEditorialScroll'
import MobileDynamicIsland, { type DynamicIslandNavItem } from './MobileDynamicIsland'
import ThemeToggleSwitch from './ThemeToggleSwitch'
import '../styles/publicEditorial.css'

interface NavbarProps {
  isContactOpen?: boolean
  onOpenContact?: (triggerEl?: HTMLElement | null) => void
}

export default function Navbar({ isContactOpen = false, onOpenContact }: NavbarProps) {
  const location = useLocation()
  const { user, isAuthenticated } = useAuth()
  const { isWrongNetwork, walletError } = useStellarWallet()
  const contactBtnRef = useRef<HTMLButtonElement | null>(null)
  const [isScrolledDown, setIsScrolledDown] = useState(false)

  useEffect(() => {
    const syncScroll = () => {
      if (document.body.classList.contains('modal-open')) return
      setIsScrolledDown(window.scrollY > 10)
    }

    syncScroll()
    window.addEventListener('scroll', syncScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', syncScroll)
    }
  }, [location.pathname])

  const isBeranda = location.pathname === '/home'
  const isInformation = location.pathname === '/' || location.pathname === '/information'
  const isArtists =
    location.pathname.startsWith('/artists') ||
    location.pathname.startsWith('/artworks')

  const handleLogoClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (isBeranda) {
      e.preventDefault()
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    window.scrollTo(0, 0)
  }

  const accountTarget = !isAuthenticated
    ? '/login'
    : user?.role === 'BACKOFFICE'
      ? '/backoffice'
      : user?.kycStatus === 'VERIFIED'
        ? '/myvault/galleries'
        : '/onboarding/kyc'

  const accountLabel = !isAuthenticated
    ? 'LOGIN / SIGNUP'
    : user?.role === 'BACKOFFICE'
      ? 'ADMIN'
      : user?.kycStatus === 'VERIFIED'
        ? 'MY VAULT'
        : 'COMPLETE KYC'

  const accountTitle = !isAuthenticated
    ? 'Login / Sign Up'
    : user?.role === 'BACKOFFICE'
      ? 'Open Backoffice Admin'
      : user?.kycStatus === 'VERIFIED'
        ? 'Open My Vault'
        : 'Complete Profile & KYC'

  const isNavActive = (itemPath: string) => {
    if (itemPath === '/artists') {
      return isArtists
    }
    return location.pathname.startsWith(itemPath)
  }

  const accountMobileLabel = !isAuthenticated
    ? 'Login/Signup'
    : user?.role === 'BACKOFFICE'
      ? 'Admin'
      : user?.kycStatus === 'VERIFIED'
        ? 'My Vault'
        : 'Complete KYC'

  const publicMobileItems: DynamicIslandNavItem[] = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      to: '/home',
      active: !isContactOpen && isBeranda,
      onPrefetch: prefetchGalleryCore,
    },
    {
      id: 'information',
      label: 'Information',
      icon: Info,
      to: '/',
      active: !isContactOpen && isInformation,
    },
    {
      id: 'artist',
      label: 'The Artists',
      icon: Palette,
      to: '/artists',
      active: !isContactOpen && isArtists,
      onPrefetch: prefetchGalleryCore,
    },
    {
      id: 'contact',
      label: 'Contact',
      icon: Mail,
      active: isContactOpen || isNavActive('/contact'),
      onClick: () => onOpenContact?.(null),
    },
    {
      id: 'account',
      label: accountMobileLabel,
      icon: user?.role === 'BACKOFFICE' ? ShieldCheck : User,
      to: accountTarget,
      active: false,
    },
  ]

  const desktopLinkClass =
    'text-[12px] lg:text-[13px] font-normal tracking-[0.1em] uppercase text-white no-underline hover:opacity-70 transition-opacity focus-visible:outline focus-visible:outline-1 focus-visible:outline-white focus-visible:outline-offset-4 whitespace-nowrap'

  return (
    <>
      <header
        className={`th-pub-scope th-pub-header transition-all duration-300 ease-out ${
          isScrolledDown ? 'th-pub-header--scrolled' : 'th-pub-header--at-top'
        }`}
      >
        {/* Compact Mobile Top Bar (< md) */}
        <div className="flex md:hidden items-center justify-between h-[58px] px-5">
          <Link
            to="/home"
            onClick={handleLogoClick}
            onMouseEnter={prefetchGalleryCore}
            aria-current={isBeranda ? 'page' : undefined}
            aria-label="Tove Heritage Home"
            className="block shrink-0 hover:opacity-80 transition-opacity"
          >
            <img
              src={toveLogo}
              alt="Tove Heritage logo"
              loading="eager"
              decoding="async"
              className="th-logo-adaptive w-8 h-8 object-contain block transition-[filter] duration-200"
            />
          </Link>

          <Link
            to={accountTarget}
            title={accountTitle}
            className="text-[11px] font-normal tracking-[0.1em] uppercase text-white no-underline hover:opacity-70 transition-opacity whitespace-nowrap"
          >
            {accountLabel}
          </Link>
        </div>

        {/* Slim & Constrained Desktop Navbar (>= md) */}
        <div className="hidden md:flex max-w-7xl mx-auto w-full px-6 lg:px-10 h-[76px] items-center justify-between gap-4">
          <div className="flex items-center gap-6 lg:gap-8 min-w-0">
            <Link
              to="/home"
              onClick={handleLogoClick}
              onMouseEnter={prefetchGalleryCore}
              aria-current={isBeranda ? 'page' : undefined}
              aria-label="Tove Heritage Home"
              className="block shrink-0 hover:opacity-80 transition-opacity focus-visible:outline focus-visible:outline-1 focus-visible:outline-white focus-visible:outline-offset-4"
            >
              <img
                src={toveLogo}
                alt="Tove Heritage logo"
                loading="eager"
                decoding="async"
                className="th-logo-adaptive w-9 h-9 lg:w-[40px] lg:h-[40px] object-contain block transition-[filter] duration-200"
              />
            </Link>

            <Link
              to={accountTarget}
              title={accountTitle}
              className={desktopLinkClass}
            >
              {accountLabel}
            </Link>
          </div>

          <nav
            aria-label="Main"
            className="flex items-center gap-7 lg:gap-9 shrink-0"
          >
            <Link
              to="/artists"
              onMouseEnter={prefetchGalleryCore}
              onFocus={prefetchGalleryCore}
              aria-current={!isContactOpen && isArtists ? 'page' : undefined}
              className={desktopLinkClass}
            >
              The Artists
            </Link>

            <Link
              to="/"
              onClick={(e) => {
                if (isInformation) {
                  e.preventDefault()
                  slowScrollToElementId('information')
                }
              }}
              aria-current={!isContactOpen && isInformation ? 'page' : undefined}
              className={desktopLinkClass}
            >
              Information
            </Link>

            <button
              ref={contactBtnRef}
              type="button"
              onClick={(e) => onOpenContact?.(e.currentTarget)}
              className={`${desktopLinkClass} bg-transparent border-0 p-0 cursor-pointer`}
            >
              Contact
            </button>

            <ThemeToggleSwitch />
          </nav>
        </div>

        {(isWrongNetwork || walletError) && (
          <div className="bg-[#0B0B0B]/95 border-y border-amber-700/60 px-5 sm:px-6 md:px-10 py-2 text-[11px] text-amber-200 flex items-center justify-center gap-2 text-center">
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
        hidden={isContactOpen}
        layoutId="public-island-active-pill"
        ariaLabel="Tove Heritage public mobile navigation"
      />
    </>
  )
}
