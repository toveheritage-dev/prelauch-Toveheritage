import { useEffect } from 'react'
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
} from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { AuthProvider } from './context/AuthContext'
import { StellarWalletProvider } from './features/wallet/StellarWalletProvider'
import { prefetchGalleryCore } from './services/galleryCache'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import ProtectedRoute from './components/ProtectedRoute'
import SmoothScrollManager from './components/SmoothScrollManager'
import HomePage from './pages/HomePage'
import ArtistsPage from './pages/ArtistsPage'
import ArtistDetailPage from './pages/ArtistDetailPage'
import ArtworkDetailPage from './pages/ArtworkDetailPage'
import InformationPage from './pages/InformationPage'
import ContactPage from './pages/ContactPage'
import AuthPage from './pages/AuthPage'
import KycOnboardingPage from './pages/KycOnboardingPage'
import DashboardPage from './pages/DashboardPage'
import BackofficePage from './pages/BackofficePage'
import QuotationLinkPage from './pages/QuotationLinkPage'

function AppShell() {
  const location = useLocation()

  useEffect(() => {
    prefetchGalleryCore()
  }, [])

  const isStandaloneShell =
    location.pathname === '/login' ||
    location.pathname === '/signup' ||
    location.pathname.startsWith('/onboarding') ||
    location.pathname === '/kyc' ||
    location.pathname.startsWith('/dashboard') ||
    location.pathname.startsWith('/vault') ||
    location.pathname.startsWith('/backoffice') ||
    location.pathname.startsWith('/quotations')

  const showPublicNavbar = !isStandaloneShell
  const showPublicFooter =
    location.pathname === '/' ||
    location.pathname === '/artists' ||
    location.pathname === '/information' ||
    location.pathname === '/contact'

  return (
    <div className="min-h-screen bg-black text-white flex flex-col">
      <SmoothScrollManager />
      {showPublicNavbar && <Navbar />}

      <main className="flex-1">
        <Routes>
          <Route path="/" element={<HomePage />} />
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

          <Route
            path="/dashboard"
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
            path="/vault"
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

      {showPublicFooter && <Footer />}
    </div>
  )
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <StellarWalletProvider>
          <BrowserRouter>
            <AppShell />
          </BrowserRouter>
        </StellarWalletProvider>
      </AuthProvider>
    </MotionConfig>
  )
}
