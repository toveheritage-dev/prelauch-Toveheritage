import type { ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/useAuth'
import type { UserRole } from '../types/api'

interface ProtectedRouteProps {
  children: ReactNode
  allowedRoles?: UserRole[]
  requireApprovedKyc?: boolean
}

export default function ProtectedRoute({
  children,
  allowedRoles,
  requireApprovedKyc = false,
}: ProtectedRouteProps) {
  const location = useLocation()
  const { user, loading } = useAuth()

  // Synchronous user cache prevents any loading screen on returning visits;
  // only wait silently if a raw JWT exists without cached user snapshot yet.
  if (loading && !user) {
    return null
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const fallbackRoute =
      user.role === 'BACKOFFICE' ? '/backoffice' : '/myvault/galleries'
    const fallbackLabel =
      user.role === 'BACKOFFICE'
        ? 'Go to Backoffice Admin'
        : 'Go to Dashboard'

    return (
      <div className="min-h-screen bg-[#0B0B0B] text-white flex items-center justify-center px-6">
        <div className="max-w-md w-full border border-[#242424] bg-[#121212] p-8 text-center space-y-5">
          <p className="text-[10px] uppercase tracking-[0.22em] text-[#737373]">
            403 · ACCESS RESTRICTED
          </p>
          <h1 className="text-2xl font-light tracking-wide text-white">
            Insufficient Role Permissions
          </h1>
          <p className="text-xs leading-relaxed text-[#9A9A9A]">
            Your account role (<span className="text-white">{user.role}</span>) does not
            have access to this route. Required role:{' '}
            <span className="text-white">{allowedRoles.join(' / ')}</span>.
          </p>
          <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              to={fallbackRoute}
              className="bg-white text-black px-6 py-2.5 text-xs font-medium hover:bg-[#E5E5E5] transition-colors"
            >
              {fallbackLabel}
            </Link>
            <Link
              to="/"
              className="border border-[#333333] px-6 py-2.5 text-xs text-white hover:border-white transition-colors"
            >
              Public Gallery
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (requireApprovedKyc && user.kycStatus !== 'VERIFIED') {
    return (
      <Navigate
        to="/onboarding/kyc"
        state={{ kycRequired: true, from: location }}
        replace
      />
    )
  }

  return <>{children}</>
}
