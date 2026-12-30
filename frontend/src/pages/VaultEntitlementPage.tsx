import { Link, useNavigate } from 'react-router-dom'
import EntitlementView from '../components/EntitlementView'

const MONO_FONT =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace'

export default function VaultEntitlementPage() {
  const navigate = useNavigate()

  return (
    <div
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
      className="min-h-screen bg-[#0B0B0B] text-[#f2f2f2]"
    >
      <header className="w-full max-w-[1040px] mx-auto px-4 sm:px-6 pt-7 pb-4 flex items-center justify-between gap-4">
        <Link
          to="/myvault/galleries"
          style={{ fontFamily: MONO_FONT }}
          className="text-[11px] uppercase tracking-[0.2em] text-[#8a8a8a] hover:text-[#f2f2f2] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-4 transition-colors"
        >
          ← Back to My Vault
        </Link>

        <Link
          to="/myvault/wallet?filter=ROYALTY_RECEIPTS"
          style={{ fontFamily: MONO_FONT }}
          className="text-[11px] uppercase tracking-[0.2em] text-[#8a8a8a] hover:text-[#f2f2f2] focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#f2f2f2] focus-visible:outline-offset-4 transition-colors"
        >
          Wallet →
        </Link>
      </header>

      <main>
        <EntitlementView
          onViewWalletRoyalties={() =>
            navigate('/myvault/wallet?filter=ROYALTY_RECEIPTS')
          }
        />
      </main>
    </div>
  )
}
