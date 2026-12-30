import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import ProfileSecurityView from '../components/ProfileSecurityView'

const MONO_FONT_FAMILY =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace'

export default function VaultProfilePage() {
  return (
    <div
      style={{ '--profile-autofill-bg': 'var(--bg-primary)' } as CSSProperties}
      className="min-h-screen bg-[#0B0B0B] text-[#f2f2f2]"
    >
      <header className="w-full max-w-[640px] mx-auto px-[24px] pt-[28px] pb-2 flex items-center justify-between gap-4">
        <Link
          to="/"
          style={{ fontFamily: MONO_FONT_FAMILY }}
          className="text-[11px] uppercase tracking-[0.2em] text-[#8a8a8a] hover:text-[#f2f2f2] transition-colors"
        >
          ← Home
        </Link>

        <span
          style={{ fontFamily: MONO_FONT_FAMILY }}
          className="text-[11px] uppercase tracking-[0.2em] text-[#8a8a8a]"
        >
          PROFILE &amp; SECURITY
        </span>
      </header>

      <main>
        <ProfileSecurityView />
      </main>
    </div>
  )
}
