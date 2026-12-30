import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AlertTriangle, ChevronLeft } from 'lucide-react'
import QuotationFlowModal from '../components/QuotationFlowModal'
import { useAuth } from '../context/useAuth'
import { invalidateAndRefetchOwnershipCaches } from '../services/galleryCache'
import { quotationsApi } from '../services/heritageApi'
import type { ApiQuotation } from '../types/api'

export default function QuotationLinkPage() {
  const { code } = useParams<{ code: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()

  const [quotation, setQuotation] = useState<ApiQuotation | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [loadedCode, setLoadedCode] = useState<string>('')

  useEffect(() => {
    if (!code) return
    let active = true
    quotationsApi
      .getByCode(code)
      .then((res) => {
        if (active) {
          setQuotation(res)
          setErrorMsg(null)
          setLoadedCode(code)
        }
      })
      .catch((err) => {
        if (active) {
          setQuotation(null)
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Quotation link is invalid or inaccessible for your account.'
          )
          setLoadedCode(code)
        }
      })

    return () => {
      active = false
    }
  }, [code])

  const fallbackPath = user?.role === 'BACKOFFICE' ? '/backoffice' : '/myvault/galleries'

  if (!code) {
    return null
  }

  if (loadedCode === code && errorMsg) {
    return (
      <div className="min-h-screen bg-[#0B0B0B] text-white flex items-center justify-center px-6">
        <div className="max-w-md w-full border border-[#242424] bg-[#121212] rounded-2xl p-8 space-y-5 text-center">
          <AlertTriangle className="w-8 h-8 text-[#F59E0B] mx-auto stroke-[1.5]" />
          <div className="space-y-1.5">
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#737373]">
              PRIVATE QUOTATION · {code.toUpperCase()}
            </p>
            <h1 className="text-xl font-light text-white">Unable to Open Quotation</h1>
            <p className="text-xs text-[#9E9E9E] leading-relaxed">{errorMsg}</p>
          </div>
          <Link
            to={fallbackPath}
            className="inline-flex items-center gap-2 rounded-full bg-white text-black px-6 py-2.5 text-xs font-medium hover:bg-[#E5E5E5] transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Return to Vault</span>
          </Link>
        </div>
      </div>
    )
  }

  if (!quotation) {
    return <div className="min-h-screen bg-[#0B0B0B]" />
  }

  return (
    <div className="min-h-screen bg-[#0B0B0B] text-white">
      <QuotationFlowModal
        isOpen
        onClose={() => navigate(fallbackPath, { replace: true })}
        initialQuotation={quotation}
        onQuotationUpdated={(updated) => {
          setQuotation(updated)
        }}
        onPaymentVerified={async (_tx, updatedQuotation) => {
          setQuotation(updatedQuotation)
          if (user?.id) {
            await invalidateAndRefetchOwnershipCaches({
              userId: user.id,
              artworkId: updatedQuotation.artworkId,
              artistSlug: updatedQuotation.artwork.artist?.slug,
            }).catch(() => {})
          }
        }}
      />
    </div>
  )
}
