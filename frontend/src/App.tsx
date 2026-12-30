import { useEffect, useState } from 'react'
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
  useSearchParams,
} from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { AuthProvider } from './context/AuthContext'
import { ThemeProvider } from './context/ThemeContext'
import { StellarWalletProvider } from './features/wallet/StellarWalletProvider'
import { prefetchGalleryCore } from './services/galleryCache'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import ContactModal from './components/ContactModal'
import ProtectedRoute from './components/ProtectedRoute'
import SmoothScrollManager from './components/SmoothScrollManager'
import ArtistsPage from './pages/ArtistsPage'
import ArtistDetailPage from './pages/ArtistDetailPage'
import ArtworkDetailPage from './pages/ArtworkDetailPage'
import HomePage from './pages/HomePage'
import InformationPage from './pages/InformationPage'
import ContactPage from './pages/ContactPage'
import AuthPage from './pages/AuthPage'
import KycOnboardingPage from './pages/KycOnboardingPage'
import DashboardPage from './pages/DashboardPage'
import VaultProfilePage from './pages/VaultProfilePage'
import VaultEntitlementPage from './pages/VaultEntitlementPage'
import BackofficePage from './pages/BackofficePage'
import QuotationLinkPage from './pages/QuotationLinkPage'

function DashboardRedirect() {
  const [searchParams] = useSearchParams()
  const rawTab = (searchParams.get('tab') || '').toLowerCase()
  const tabSegment =
    rawTab === 'profile' || rawTab === 'account'
      ? 'account'
      : rawTab === 'wallet' || rawTab === 'entitlement' || rawTab === 'quotation'
        ? rawTab
        : 'galleries'

  const nextParams = new URLSearchParams(searchParams)
  nextParams.delete('tab')
  const qs = nextParams.toString()
  return <Navigate to={`/myvault/${tabSegment}${qs ? `?${qs}` : ''}`} replace />
}

function AppShell() {
  const location = useLocation()
  const [contactModalOpen, setContactModalOpen] = useState(false)
  const [contactTriggerEl, setContactTriggerEl] = useState<HTMLElement | null>(null)

  useEffect(() => {
    prefetchGalleryCore()
  }, [])

  const isStandaloneShell =
    location.pathname === '/login' ||
    location.pathname === '/signup' ||
    location.pathname.startsWith('/onboarding') ||
    location.pathname === '/kyc' ||
    location.pathname.startsWith('/dashboard') ||
    location.pathname.startsWith('/myvault') ||
    location.pathname.startsWith('/vault') ||
    location.pathname.startsWith('/backoffice') ||
    location.pathname.startsWith('/quotations')

  const isArtistPage =
    location.pathname === '/artists' ||
    location.pathname.startsWith('/artists/')
  const showPublicNavbar = !isStandaloneShell
  const showPublicFooter =
    location.pathname === '/' ||
    location.pathname === '/home' ||
    isArtistPage ||
    location.pathname === '/information' ||
    location.pathname === '/contact'

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white flex flex-col">
      <SmoothScrollManager />
      {showPublicNavbar && (
        <Navbar
          isContactOpen={contactModalOpen}
          onOpenContact={(triggerEl) => {
            setContactTriggerEl(triggerEl || null)
            setContactModalOpen(true)
          }}
        />
      )}

      <main className="flex-1">
        <Routes>
          <Route path="/" element={<InformationPage />} />
          <Route path="/home" element={<HomePage />} />
          <Route path="/artists" element={<ArtistsPage />} />
          <Route path="/artists/:slug" element={<ArtistDetailPage />} />
          <Route path="/artworks/:id" element={<ArtworkDetailPage />} />
          <Route path="/information" element={<InformationPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/login" element={<AuthPage key="login" mode="login" />} />
          <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />

          <Route
            path="/onboarding/kyc"
            element={
              <ProtectedRoute>
                <KycOnboardingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/kyc"
            element={
              <ProtectedRoute>
                <KycOnboardingPage />
              </ProtectedRoute>
            }
          />

          <Route path="/dashboard" element={<DashboardRedirect />} />
          <Route path="/vault" element={<Navigate to="/myvault/galleries" replace />} />
          <Route path="/myvault" element={<Navigate to="/myvault/galleries" replace />} />
          <Route
            path="/myvault/account"
            element={
              <ProtectedRoute
                allowedRoles={['COLLECTOR']}
                requireApprovedKyc
              >
                <DashboardPage defaultTab="profile" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/myvault/profile"
            element={
              <ProtectedRoute
                allowedRoles={['COLLECTOR']}
                requireApprovedKyc
              >
                <DashboardPage defaultTab="profile" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/myvault/galleries"
            element={
              <ProtectedRoute
                allowedRoles={['COLLECTOR']}
                requireApprovedKyc
              >
                <DashboardPage defaultTab="galleries" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/myvault/wallet"
            element={
              <ProtectedRoute
                allowedRoles={['COLLECTOR']}
                requireApprovedKyc
              >
                <DashboardPage defaultTab="wallet" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/myvault/entitlement"
            element={
              <ProtectedRoute
                allowedRoles={['COLLECTOR']}
                requireApprovedKyc
              >
                <DashboardPage defaultTab="entitlement" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/myvault/quotation"
            element={
              <ProtectedRoute
                allowedRoles={['COLLECTOR']}
                requireApprovedKyc
              >
                <DashboardPage defaultTab="quotation" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/vault/profile"
            element={
              <ProtectedRoute>
                <VaultProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/vault/entitlement"
            element={
              <ProtectedRoute>
                <VaultEntitlementPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/backoffice"
            element={
              <ProtectedRoute allowedRoles={['BACKOFFICE']}>
                <BackofficePage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/quotations/:code"
            element={
              <ProtectedRoute>
                <QuotationLinkPage />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {showPublicFooter && <Footer fullScreen={isArtistPage} />}
      {showPublicNavbar && (
        <ContactModal
          isOpen={contactModalOpen}
          returnFocusTo={contactTriggerEl}
          onClose={() => setContactModalOpen(false)}
        />
      )}
    </div>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <AuthProvider>
          <StellarWalletProvider>
            <BrowserRouter>
              <AppShell />
            </BrowserRouter>
          </StellarWalletProvider>
        </AuthProvider>
      </MotionConfig>
    </ThemeProvider>
  )
}
