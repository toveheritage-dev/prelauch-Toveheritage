import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, Eye, Search, X } from 'lucide-react'
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock'
import type { ApiUser, KycStatus, UserRole } from '../../types/api'
import { formatShortDate } from '../../utils/media'

interface UsersManagementTabProps {
  users: ApiUser[]
  onVerifyKyc: (userId: string) => Promise<void>
  onSubmitRevisionOrReject: (
    userId: string,
    mode: 'REQUIRES_REVISION' | 'REJECTED',
    note: string
  ) => Promise<void>
}

function kycPillClass(status: KycStatus): string {
  switch (status) {
    case 'VERIFIED':
      return 'border-[#10B981]/50 bg-[#10B981]/10 text-[#10B981]'
    case 'UNDER_REVIEW':
      return 'border-[#F59E0B]/50 bg-[#1A1005] text-[#F59E0B]'
    case 'REQUIRES_REVISION':
      return 'border-[#F59E0B]/60 bg-[#1A1005] text-[#F59E0B]'
    case 'REJECTED':
      return 'border-red-900/70 bg-red-950/30 text-red-300'
    default:
      return 'border-[#2A2A2A] text-[#737373]'
  }
}

export default function UsersManagementTab({
  users,
  onVerifyKyc,
  onSubmitRevisionOrReject,
}: UsersManagementTabProps) {
  const [kycFilter, setKycFilter] = useState<'ALL' | KycStatus>('ALL')
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL')
  const [userSearch, setUserSearch] = useState('')
  const [selectedUserDetail, setSelectedUserDetail] = useState<ApiUser | null>(null)
  const [revisionModalTarget, setRevisionModalTarget] = useState<{
    user: ApiUser
    mode: 'REQUIRES_REVISION' | 'REJECTED'
  } | null>(null)
  const [revisionNote, setRevisionNote] = useState('')

  useBodyScrollLock(Boolean(selectedUserDetail || revisionModalTarget))

  useEffect(() => {
    if (!selectedUserDetail && !revisionModalTarget) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (revisionModalTarget) setRevisionModalTarget(null)
        else setSelectedUserDetail(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedUserDetail, revisionModalTarget])

  const filteredUsers = useMemo(() => {
    const queryText = userSearch.trim().toLowerCase()
    return users.filter((u) => {
      if (kycFilter !== 'ALL' && u.kycStatus !== kycFilter) return false
      if (roleFilter !== 'ALL' && u.role !== roleFilter) return false
      if (!queryText) return true
      return (
        u.fullName.toLowerCase().includes(queryText) ||
        u.email.toLowerCase().includes(queryText) ||
        (u.memberCode || '').toLowerCase().includes(queryText) ||
        (u.phoneNumber || '').toLowerCase().includes(queryText) ||
        u.role.toLowerCase().includes(queryText) ||
        u.kycStatus.toLowerCase().includes(queryText) ||
        (u.country || '').toLowerCase().includes(queryText)
      )
    })
  }, [users, kycFilter, roleFilter, userSearch])

  const handleRevisionSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!revisionModalTarget) return
    await onSubmitRevisionOrReject(
      revisionModalTarget.user.id,
      revisionModalTarget.mode,
      revisionNote.trim()
    )
    setRevisionModalTarget(null)
    setRevisionNote('')
  }

  return (
    <div className="space-y-6">
      {/* Search & Filter Toolbar */}
      <div className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-xl">
            <Search className="w-3.5 h-3.5 text-[#737373] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search users by Full Name, Email, Role, or Country..."
              aria-label="Search registered users"
              className="w-full bg-black border border-[#1F1F1F] rounded-lg pl-9 pr-9 py-2.5 text-xs text-white placeholder:text-[#666666] focus:outline-none focus:border-white"
            />
            {userSearch && (
              <button
                type="button"
                onClick={() => setUserSearch('')}
                aria-label="Clear user search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#737373] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] uppercase tracking-[0.16em] text-[#737373] mr-1">
              Role:
            </span>
            {(['ALL', 'COLLECTOR', 'BACKOFFICE'] as const).map((rVal) => (
              <button
                key={rVal}
                type="button"
                onClick={() => setRoleFilter(rVal)}
                className={`px-3 py-1.5 rounded-full text-[10px] uppercase tracking-[0.12em] border transition-colors cursor-pointer ${
                  roleFilter === rVal
                    ? 'bg-white text-black border-white font-medium'
                    : 'border-[#1F1F1F] bg-black text-[#888888] hover:text-white'
                }`}
              >
                {rVal}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#181818]">
          <div className="flex flex-wrap gap-2">
            {(
              [
                'ALL',
                'NOT_SUBMITTED',
                'UNDER_REVIEW',
                'VERIFIED',
                'REQUIRES_REVISION',
                'REJECTED',
              ] as const
            ).map((filterVal) => (
              <button
                key={filterVal}
                type="button"
                onClick={() => setKycFilter(filterVal)}
                className={`px-3 py-1 rounded-full text-[10px] border transition-colors cursor-pointer ${
                  kycFilter === filterVal
                    ? 'bg-white text-black border-white font-medium'
                    : 'border-[#1F1F1F] bg-black text-[#888888] hover:text-white'
                }`}
              >
                {filterVal}
              </button>
            ))}
          </div>

          <span className="text-[11px] font-mono tabular-nums text-[#737373]">
            {filteredUsers.length} / {users.length} users
          </span>
        </div>
      </div>

      {/* Desktop Registered Users Directory Table */}
      <div className="hidden xl:block border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl overflow-hidden">
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[920px] text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1F1F1F] bg-black text-[10px] uppercase tracking-[0.16em] text-[#737373]">
                <th className="py-4 px-6 font-normal">Collector / User</th>
                <th className="py-4 px-4 font-normal">Email &amp; Contact</th>
                <th className="py-4 px-4 font-normal">Member Code</th>
                <th className="py-4 px-4 font-normal">Owned Artworks</th>
                <th className="py-4 px-4 font-normal">KYC Status</th>
                <th className="py-4 px-4 font-normal">Registered</th>
                <th className="py-4 px-6 font-normal text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#181818] text-xs">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-6 text-center text-xs text-[#737373]">
                    No registered users match your current search or filter criteria.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-[#101010] transition-colors">
                    <td className="py-4 px-6 align-top">
                      <div className="font-medium text-white">{u.fullName}</div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#737373] mt-0.5">
                        <span>{u.country || 'Country Unset'}</span>
                        <span className="px-2 py-0.2 rounded-full border border-[#262626] bg-black text-[9px] font-mono uppercase text-[#CCCCCC]">
                          {u.role}
                        </span>
                      </div>
                      {u.kycRevisionNote && (
                        <div className="mt-1.5 text-[10px] text-[#F59E0B] border border-[#78350F] bg-[#1A1005] rounded px-2 py-1 max-w-xs">
                          {u.kycRevisionNote}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-4 align-top font-mono text-[11px] text-[#CCCCCC]">
                      <div>{u.email}</div>
                      {u.phoneNumber && (
                        <div className="text-[10px] text-[#888888] mt-0.5">
                          {u.phoneNumber}
                        </div>
                      )}
                    </td>
                    <td className="py-4 px-4 align-top font-mono text-[11px] text-[#CCCCCC]">
                      {u.memberCode || '—'}
                    </td>
                    <td className="py-4 px-4 align-top font-mono tabular-nums text-xs text-white">
                      {u._count?.ownedArtworks ?? 0}
                    </td>
                    <td className="py-4 px-4 align-top">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-mono uppercase ${kycPillClass(
                          u.kycStatus
                        )}`}
                      >
                        {u.kycStatus}
                      </span>
                    </td>
                    <td className="py-4 px-4 align-top font-mono tabular-nums text-[11px] text-[#888888] whitespace-nowrap">
                      {formatShortDate(u.createdAt)}
                    </td>
                    <td className="py-4 px-6 align-top text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedUserDetail(u)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#2A2A2A] px-3 py-1 text-[10px] text-[#CCCCCC] hover:text-white hover:border-white cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Profile</span>
                        </button>
                        {u.role === 'COLLECTOR' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void onVerifyKyc(u.id)}
                              className="inline-flex items-center gap-1 rounded-full bg-white text-black px-3 py-1 text-[10px] font-medium hover:bg-[#E2E2E2] cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Verify</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRevisionModalTarget({
                                  user: u,
                                  mode: 'REQUIRES_REVISION',
                                })
                                setRevisionNote(u.kycRevisionNote || '')
                              }}
                              className="rounded-full border border-[#78350F] bg-[#1A1005] px-3 py-1 text-[10px] text-[#F59E0B] hover:border-[#F59E0B] cursor-pointer"
                            >
                              Revision
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRevisionModalTarget({ user: u, mode: 'REJECTED' })
                                setRevisionNote(u.kycRevisionNote || '')
                              }}
                              className="rounded-full border border-red-900/70 px-3 py-1 text-[10px] text-red-300 hover:border-red-500 cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile & Tablet User Cards */}
      <div className="xl:hidden grid grid-cols-1 lg:grid-cols-2 gap-4">
        {filteredUsers.length === 0 ? (
          <div className="lg:col-span-2 border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-8 text-center text-xs text-[#737373]">
            No registered users match your current search or filter criteria.
          </div>
        ) : (
          filteredUsers.map((u) => (
            <div
              key={u.id}
              className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-medium text-white truncate">{u.fullName}</h3>
                    <span className="px-2 py-0.5 rounded-full border border-[#262626] text-[9px] font-mono uppercase text-[#CCCCCC]">
                      {u.role}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-[#888888] truncate mt-0.5">{u.email}</p>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full border text-[10px] font-mono uppercase shrink-0 ${kycPillClass(
                    u.kycStatus
                  )}`}
                >
                  {u.kycStatus}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] bg-black border border-[#1F1F1F] p-3.5 rounded-lg">
                <div>
                  <span className="text-[9px] uppercase tracking-[0.14em] text-[#737373] block">
                    Member Code
                  </span>
                  <span className="font-mono text-[#CCCCCC]">{u.memberCode || '—'}</span>
                </div>
                <div>
                  <span className="text-[9px] uppercase tracking-[0.14em] text-[#737373] block">
                    Owned Artworks
                  </span>
                  <span className="font-mono tabular-nums text-white">
                    {u._count?.ownedArtworks ?? 0}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] uppercase tracking-[0.14em] text-[#737373] block">
                    Country &amp; Phone
                  </span>
                  <span className="text-[#CCCCCC] block truncate">
                    {u.country || 'Unset'}
                  </span>
                  {u.phoneNumber && (
                    <span className="font-mono text-[10px] text-[#888888] block truncate">
                      {u.phoneNumber}
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-[9px] uppercase tracking-[0.14em] text-[#737373] block">
                    Registered
                  </span>
                  <span className="font-mono tabular-nums text-[#CCCCCC]">
                    {formatShortDate(u.createdAt)}
                  </span>
                </div>
              </div>

              {u.kycRevisionNote && (
                <div className="border border-[#78350F] bg-[#1A1005] rounded-lg p-3 text-[11px] text-[#F59E0B]">
                  {u.kycRevisionNote}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-3 border-t border-[#181818]">
                <button
                  type="button"
                  onClick={() => setSelectedUserDetail(u)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#2A2A2A] px-3.5 py-1.5 text-[11px] text-[#CCCCCC] hover:text-white cursor-pointer"
                >
                  <Eye className="w-3 h-3" />
                  <span>Profile</span>
                </button>
                {u.role === 'COLLECTOR' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void onVerifyKyc(u.id)}
                      className="inline-flex items-center gap-1 rounded-full bg-white text-black px-3.5 py-1.5 text-[11px] font-medium hover:bg-[#E2E2E2] cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      <span>Verify</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRevisionModalTarget({
                          user: u,
                          mode: 'REQUIRES_REVISION',
                        })
                        setRevisionNote(u.kycRevisionNote || '')
                      }}
                      className="rounded-full border border-[#78350F] bg-[#1A1005] px-3.5 py-1.5 text-[11px] text-[#F59E0B] cursor-pointer"
                    >
                      Revision
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRevisionModalTarget({ user: u, mode: 'REJECTED' })
                        setRevisionNote(u.kycRevisionNote || '')
                      }}
                      className="rounded-full border border-red-900/70 px-3.5 py-1.5 text-[11px] text-red-300 cursor-pointer"
                    >
                      Reject
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Collector Profile Inspection Modal (Privacy: No Wallet Exposed Here) */}
      {selectedUserDetail &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Collector Profile Detail"
            className="th-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6 overflow-hidden overscroll-none"
            onClick={() => setSelectedUserDetail(null)}
          >
            <div
              className="relative flex flex-col w-full max-w-xl max-h-[90dvh] border border-[#242424] bg-[#121212] rounded-2xl overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-start justify-between gap-3 px-6 py-4 border-b border-[#181818]">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
                    COLLECTOR PROFILE DETAIL
                  </p>
                  <h4 className="text-lg font-light text-white mt-1">
                    {selectedUserDetail.fullName}
                  </h4>
                  <p className="text-xs font-mono text-[#888888]">
                    {selectedUserDetail.email} · {selectedUserDetail.role}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedUserDetail(null)}
                  className="text-[#737373] hover:text-white cursor-pointer p-1"
                  aria-label="Close collector profile detail modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5"
              >
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <dt className="text-[10px] uppercase text-[#737373]">Member Code</dt>
                    <dd className="text-white font-mono mt-0.5">
                      {selectedUserDetail.memberCode || 'Not assigned'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-[#737373]">Owned Artworks</dt>
                    <dd className="text-white font-mono tabular-nums mt-0.5">
                      {selectedUserDetail._count?.ownedArtworks ?? 0}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-[#737373]">Status KYC</dt>
                    <dd className="text-white mt-0.5">{selectedUserDetail.kycStatus}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-[#737373]">Country</dt>
                    <dd className="text-white mt-0.5">
                      {selectedUserDetail.country || 'Not provided'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-[#737373]">Phone</dt>
                    <dd className="text-white font-mono mt-0.5">
                      {selectedUserDetail.phoneNumber || 'Not provided'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] uppercase text-[#737373]">WhatsApp / Telegram</dt>
                    <dd className="text-white font-mono mt-0.5 break-all">
                      {selectedUserDetail.whatsappLink || 'Not provided'}
                    </dd>
                  </div>
                  {selectedUserDetail.kycDocumentUrl && (
                    <div className="sm:col-span-2">
                      <dt className="text-[10px] uppercase text-[#737373]">KYC Document</dt>
                      <dd className="text-[#A3A3A3] font-mono break-all mt-0.5">
                        {selectedUserDetail.kycDocumentUrl}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              <div className="shrink-0 flex justify-end px-6 py-4 border-t border-[#181818] bg-[#0A0A0A]">
                <button
                  type="button"
                  onClick={() => setSelectedUserDetail(null)}
                  className="rounded-full bg-white text-black px-5 py-2 text-xs font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Revision / Reject Reason Modal */}
      {revisionModalTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${revisionModalTarget.mode} KYC Review`}
            className="th-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-6 overflow-hidden overscroll-none"
            onClick={() => setRevisionModalTarget(null)}
          >
            <form
              onSubmit={(e) => void handleRevisionSubmit(e)}
              onClick={(e) => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-xl max-h-[90dvh] border border-[#242424] bg-[#121212] rounded-2xl overflow-hidden shadow-2xl"
            >
              <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-[#181818]">
                <h4 className="text-sm font-medium text-white">
                  {revisionModalTarget.mode} — {revisionModalTarget.user.fullName}
                </h4>
                <button
                  type="button"
                  onClick={() => setRevisionModalTarget(null)}
                  className="text-xs text-[#888888] hover:text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5"
              >
                <textarea
                  required
                  minLength={4}
                  rows={4}
                  placeholder="Enter exact compliance reason or revision instructions shown to Collector..."
                  value={revisionNote}
                  onChange={(e) => setRevisionNote(e.target.value)}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg p-3 text-xs text-white focus:outline-none focus:border-white"
                />
              </div>
              <div className="shrink-0 flex items-center justify-end gap-2.5 px-6 py-4 border-t border-[#181818] bg-[#0A0A0A]">
                <button
                  type="button"
                  onClick={() => setRevisionModalTarget(null)}
                  className="rounded-full border border-[#2A2A2A] px-4 py-2 text-xs text-[#CCCCCC] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-white text-black px-5 py-2 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer"
                >
                  Save {revisionModalTarget.mode}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </div>
  )
}
