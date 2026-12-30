import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AlertTriangle, Info, Mail, Palette, ShieldCheck, User } from 'lucide-react'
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
  const lastScrollYRef = useRef(0)
  const [headerScrollState, setHeaderScrollState] = useState<{
    transparent: boolean
    path: string
  }>({ transparent: false, path: location.pathname })

  const isHeaderTransparent =
    headerScrollState.transparent && headerScrollState.path === location.pathname

  useEffect(() => {
    const initialY = Math.max(window.scrollY || 0, 0)
    lastScrollYRef.current = initialY

    const handleScroll = () => {
      if (document.body.classList.contains('modal-open')) return
      const currentY = Math.max(window.scrollY || 0, 0)
      const delta = currentY - lastScrollYRef.current

      if (currentY <= 10) {
        setHeaderScrollState((prev) =>
          prev.transparent || prev.path !== location.pathname
            ? { transparent: false, path: location.pathname }
            : prev
        )
        lastScrollYRef.current = currentY
        return
      }

      if (Math.abs(delta) <= 6) {
        return
      }

      if (delta > 6) {
        setHeaderScrollState((prev) =>
          prev.transparent && prev.path === location.pathname
            ? prev
            : { transparent: true, path: location.pathname }
        )
      } else if (delta < -6) {
        setHeaderScrollState((prev) =>
          !prev.transparent && prev.path === location.pathname
            ? prev
            : { transparent: false, path: location.pathname }
        )
      }

      lastScrollYRef.current = currentY
    }

    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', handleScroll)
    }
  }, [location.pathname])

  const isInformation = location.pathname === '/' || location.pathname === '/information'
  const isArtists =
    location.pathname.startsWith('/artists') ||
    location.pathname.startsWith('/artworks')
  const isContactRoute = location.pathname.startsWith('/contact')

  const handleLogoClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (isInformation) {
      e.preventDefault()
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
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

  const accountMobileLabel = !isAuthenticated
    ? 'Login/Signup'
    : user?.role === 'BACKOFFICE'
      ? 'Admin'
      : user?.kycStatus === 'VERIFIED'
        ? 'My Vault'
        : 'Complete KYC'

  const publicMobileItems: DynamicIslandNavItem[] = [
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
      active: isContactOpen || isContactRoute,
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

  const desktopLinkBase =
    'text-[12px] lg:text-[13px] font-normal tracking-[0.1em] uppercase text-white no-underline border-0 bg-transparent rounded-none ring-0 p-0 transition-opacity duration-200 whitespace-nowrap outline-none focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-current focus-visible:outline-offset-4'

  const logoLinkClass =
    'block shrink-0 border-0 bg-transparent rounded-none ring-0 p-0 hover:opacity-80 transition-opacity outline-none focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-current focus-visible:outline-offset-4'

  return (
    <>
      <header
        className={`th-pub-scope th-pub-header ${
          isHeaderTransparent ? 'th-pub-header--scrolled' : 'th-pub-header--at-top'
        }`}
      >
        {/* Compact Mobile Top Bar (< md) */}
        <div className="flex md:hidden items-center justify-between h-[58px] px-5">
          <Link
            to="/"
            onClick={handleLogoClick}
            aria-label="Tove Heritage Information"
            className={logoLinkClass}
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
            className="text-[11px] font-normal tracking-[0.1em] uppercase text-white no-underline border-0 bg-transparent rounded-none opacity-85 hover:opacity-100 transition-opacity whitespace-nowrap outline-none focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-current focus-visible:outline-offset-4"
          >
            {accountLabel}
          </Link>
        </div>

        {/* Slim & Constrained Desktop Navbar (>= md) */}
        <div className="hidden md:flex max-w-7xl mx-auto w-full px-6 lg:px-10 h-[76px] items-center justify-between gap-4">
          <div className="flex items-center gap-6 lg:gap-8 min-w-0">
            <Link
              to="/"
              onClick={handleLogoClick}
              aria-label="Tove Heritage Information"
              className={logoLinkClass}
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
              className={`${desktopLinkBase} opacity-80 hover:opacity-100`}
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
              className={`${desktopLinkBase} ${
                !isContactOpen && isArtists
                  ? 'opacity-100'
                  : 'opacity-70 hover:opacity-100'
              }`}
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
              className={`${desktopLinkBase} ${
                !isContactOpen && isInformation
                  ? 'opacity-100'
                  : 'opacity-70 hover:opacity-100'
              }`}
            >
              Information
            </Link>

            <button
              ref={contactBtnRef}
              type="button"
              onClick={(e) => onOpenContact?.(e.currentTarget)}
              className={`${desktopLinkBase} cursor-pointer ${
                isContactOpen || isContactRoute
                  ? 'opacity-100'
                  : 'opacity-70 hover:opacity-100'
              }`}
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
