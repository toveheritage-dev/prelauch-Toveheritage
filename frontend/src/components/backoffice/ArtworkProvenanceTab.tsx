import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowRight,
  ExternalLink,
  History,
  MapPin,
  PencilLine,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import type {
  ApiBackofficeArtworkProvenanceItem,
  ApiBackofficeArtworksProvenanceResponse,
  ArtworkOwnerType,
  CustodyStatus,
} from '../../types/api'
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock'
import { formatShortDate, formatUsdc, resolveMediaUrl } from '../../utils/media'

interface ArtworkProvenanceTabProps {
  data: ApiBackofficeArtworksProvenanceResponse | null
  explorerTxBaseUrl: string
  onUpdatePosition: (
    artworkId: string,
    payload: { custodyStatus: CustodyStatus; currentLocation?: string }
  ) => Promise<void>
}

type OwnerTypeFilter = 'ALL' | ArtworkOwnerType
type CustodyFilter = 'ALL' | CustodyStatus

const CUSTODY_LABELS: Record<CustodyStatus, string> = {
  WITH_ARTIST: 'With Artist',
  TOVE_VAULT: 'Tove Vault',
  WITH_COLLECTOR: 'With Collector',
  ON_EXHIBITION: 'On Exhibition',
}

const CUSTODY_BADGE_CLASSES: Record<CustodyStatus, string> = {
  WITH_ARTIST: 'border-[#333333] bg-[#141414] text-[#D4D4D4]',
  TOVE_VAULT: 'border-[#78350F]/70 bg-[#1A1005] text-[#F59E0B]',
  WITH_COLLECTOR: 'border-emerald-800/60 bg-emerald-950/35 text-[#10B981]',
  ON_EXHIBITION: 'border-[#444444] bg-[#181818] text-white',
}

export default function ArtworkProvenanceTab({
  data,
  explorerTxBaseUrl,
  onUpdatePosition,
}: ArtworkProvenanceTabProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [ownerFilter, setOwnerFilter] = useState<OwnerTypeFilter>('ALL')
  const [custodyFilter, setCustodyFilter] = useState<CustodyFilter>('ALL')

  const [selectedArtworkId, setSelectedArtworkId] = useState<string | null>(null)
  const [editingArtworkId, setEditingArtworkId] = useState<string | null>(null)
  const [editCustodyStatus, setEditCustodyStatus] = useState<CustodyStatus>('WITH_ARTIST')
  const [editLocation, setEditLocation] = useState('')
  const [savingPosition, setSavingPosition] = useState(false)

  const summary = data?.summary ?? {
    totalArtworks: 0,
    acquiredByCollectors: 0,
    heldByArtistOrVault: 0,
    totalOwnershipTransfers: 0,
  }

  const allArtworks = useMemo(() => data?.artworks ?? [], [data?.artworks])

  const filteredArtworks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return allArtworks.filter((art) => {
      if (ownerFilter !== 'ALL' && art.currentOwnerType !== ownerFilter) return false
      if (custodyFilter !== 'ALL' && art.custodyStatus !== custodyFilter) return false
      if (!q) return true
      return (
        art.title.toLowerCase().includes(q) ||
        art.artist.name.toLowerCase().includes(q) ||
        art.currentOwnerName.toLowerCase().includes(q) ||
        art.currentLocation.toLowerCase().includes(q)
      )
    })
  }, [allArtworks, searchQuery, ownerFilter, custodyFilter])

  const selectedArtwork: ApiBackofficeArtworkProvenanceItem | null = useMemo(
    () => allArtworks.find((a) => a.id === selectedArtworkId) ?? null,
    [allArtworks, selectedArtworkId]
  )

  const editingArtwork: ApiBackofficeArtworkProvenanceItem | null = useMemo(
    () => allArtworks.find((a) => a.id === editingArtworkId) ?? null,
    [allArtworks, editingArtworkId]
  )

  useBodyScrollLock(Boolean(selectedArtwork || editingArtwork))

  useEffect(() => {
    if (!selectedArtworkId && !editingArtworkId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingArtworkId) {
          setEditingArtworkId(null)
        } else {
          setSelectedArtworkId(null)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedArtworkId, editingArtworkId])

  const openEditPosition = (item: ApiBackofficeArtworkProvenanceItem) => {
    setEditingArtworkId(item.id)
    setEditCustodyStatus(item.custodyStatus)
    setEditLocation(item.currentLocation || '')
  }

  const handleSavePosition = async (e: FormEvent) => {
    e.preventDefault()
    if (!editingArtwork || savingPosition) return
    setSavingPosition(true)
    try {
      await onUpdatePosition(editingArtwork.id, {
        custodyStatus: editCustodyStatus,
        currentLocation: editLocation.trim() || undefined,
      })
      setEditingArtworkId(null)
    } finally {
      setSavingPosition(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0A0A0A] border border-[#1F1F1F] rounded-xl p-5">
          <p className="text-[10px] uppercase tracking-[0.16em] text-[#737373]">
            Total Artworks
          </p>
          <p className="text-2xl font-mono tabular-nums text-white mt-2">
            {summary.totalArtworks}
          </p>
        </div>
        <div className="bg-[#0A0A0A] border border-[#1F1F1F] rounded-xl p-5">
          <p className="text-[10px] uppercase tracking-[0.16em] text-[#737373]">
            Acquired by Collectors
          </p>
          <p className="text-2xl font-mono tabular-nums text-[#10B981] mt-2">
            {summary.acquiredByCollectors}
          </p>
        </div>
        <div className="bg-[#0A0A0A] border border-[#1F1F1F] rounded-xl p-5">
          <p className="text-[10px] uppercase tracking-[0.16em] text-[#737373]">
            Held by Artist / Vault
          </p>
          <p className="text-2xl font-mono tabular-nums text-white mt-2">
            {summary.heldByArtistOrVault}
          </p>
        </div>
        <div className="bg-[#0A0A0A] border border-[#1F1F1F] rounded-xl p-5">
          <p className="text-[10px] uppercase tracking-[0.16em] text-[#737373]">
            Total Ownership Transfers
          </p>
          <p className="text-2xl font-mono tabular-nums text-white mt-2">
            {summary.totalOwnershipTransfers}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-[#0A0A0A] border border-[#1F1F1F] rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 min-w-0 max-w-md">
          <Search className="w-4 h-4 text-[#666666] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search artwork, artist, owner, or physical location..."
            className="w-full bg-black border border-[#1F1F1F] rounded-lg pl-10 pr-4 py-2 text-xs text-white focus:outline-none focus:border-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center bg-black border border-[#1F1F1F] rounded-lg p-1 text-[11px]">
            {(
              [
                { id: 'ALL', label: 'All Owners' },
                { id: 'ARTIST', label: 'Artist' },
                { id: 'COLLECTOR', label: 'Collector' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setOwnerFilter(opt.id)}
                className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                  ownerFilter === opt.id
                    ? 'bg-white text-black font-medium'
                    : 'text-[#888888] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter custody status"
            value={custodyFilter}
            onChange={(e) => setCustodyFilter(e.target.value as CustodyFilter)}
            className="bg-black border border-[#1F1F1F] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-white"
          >
            <option value="ALL">All Custody Statuses</option>
            <option value="WITH_ARTIST">With Artist</option>
            <option value="TOVE_VAULT">Tove Vault</option>
            <option value="WITH_COLLECTOR">With Collector</option>
            <option value="ON_EXHIBITION">On Exhibition</option>
          </select>
        </div>
      </div>

      {/* Artwork Position & Provenance Table */}
      <div className="bg-[#0A0A0A] border border-[#1F1F1F] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[880px]">
            <thead>
              <tr className="border-b border-[#1F1F1F] text-[10px] uppercase tracking-[0.16em] text-[#737373] bg-[#060606]">
                <th className="py-3.5 px-5 font-normal">Artwork</th>
                <th className="py-3.5 px-4 font-normal">Current Owner &amp; Position</th>
                <th className="py-3.5 px-4 font-normal">Physical Position / Custody</th>
                <th className="py-3.5 px-4 font-normal">Acquired Date</th>
                <th className="py-3.5 px-4 font-normal">Certificate</th>
                <th className="py-3.5 px-5 font-normal text-right">Transfers</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#181818] text-xs">
              {filteredArtworks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-5 text-center text-[#737373]">
                    No artworks match the current provenance filter criteria.
                  </td>
                </tr>
              ) : (
                filteredArtworks.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => setSelectedArtworkId(item.id)}
                    className="hover:bg-[#111111] transition-colors cursor-pointer"
                  >
                    {/* Artwork Thumbnail (gallery-matted white frame) + Title + Artist */}
                    <td className="py-4 px-5">
                      <div className="flex items-center gap-3.5">
                        <div className="th-art-mat w-12 h-14 bg-white p-1 border border-[#242424] shrink-0 overflow-hidden">
                          <img
                            src={resolveMediaUrl(item.imageUrl)}
                            alt={item.title}
                            loading="eager"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-white font-medium truncate max-w-[200px]">
                            {item.title}
                          </p>
                          <p className="text-[11px] text-[#888888] truncate max-w-[200px]">
                            {item.artist.name}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Current Owner & Sequence */}
                    <td className="py-4 px-4">
                      <p className="text-white">{item.currentOwnerName}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#141414] border border-[#262626] text-[10px] font-mono text-[#CCCCCC]">
                          {item.collectorSequenceLabel}
                        </span>
                        {item.currentOwnerEmail && (
                          <span className="text-[10px] text-[#666666] truncate max-w-[140px]">
                            {item.currentOwnerEmail}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Physical Position / Custody + Update Quick Trigger */}
                    <td className="py-4 px-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-mono uppercase tracking-wider ${CUSTODY_BADGE_CLASSES[item.custodyStatus]}`}
                          >
                            {CUSTODY_LABELS[item.custodyStatus]}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              openEditPosition(item)
                            }}
                            className="inline-flex items-center gap-1 text-[10px] text-[#A3A3A3] hover:text-white underline underline-offset-4 cursor-pointer"
                          >
                            <PencilLine className="w-3 h-3" />
                            <span>Update Position</span>
                          </button>
                        </div>
                        <p className="text-[11px] text-[#888888] flex items-center gap-1.5 max-w-[220px] truncate">
                          <MapPin className="w-3 h-3 text-[#666666] shrink-0" />
                          <span className="truncate">{item.currentLocation}</span>
                        </p>
                      </div>
                    </td>

                    {/* Acquired Date */}
                    <td className="py-4 px-4 font-mono tabular-nums text-[#CCCCCC]">
                      {item.lastAcquiredAt
                        ? formatShortDate(item.lastAcquiredAt)
                        : 'Studio Holding'}
                    </td>

                    {/* Certificate + Stellar Link */}
                    <td className="py-4 px-4">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono uppercase border ${
                            item.certificateStatus === 'VERIFIED' ||
                            item.certificateStatus === 'ISSUED'
                              ? 'border-emerald-800/60 bg-emerald-950/35 text-[#10B981]'
                              : 'border-[#262626] bg-[#141414] text-[#888888]'
                          }`}
                        >
                          <ShieldCheck className="w-3 h-3" />
                          <span>{item.certificateStatus}</span>
                        </span>
                        {item.latestCertificateTxHash && (
                          <a
                            href={`${explorerTxBaseUrl}${item.latestCertificateTxHash}`}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-[10px] font-mono text-[#A3A3A3] hover:text-white underline underline-offset-4"
                          >
                            <span>Tx</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </td>

                    {/* Transfer Count */}
                    <td className="py-4 px-5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <span className="font-mono tabular-nums text-white text-sm">
                          {item.transferCount}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider text-[#737373] inline-flex items-center gap-1">
                          <History className="w-3 h-3" />
                          <span>Timeline</span>
                        </span>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Quick Edit Position Modal */}
      {editingArtwork &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Update Physical Position & Custody"
            className="th-modal-backdrop fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden overscroll-none"
            onClick={() => !savingPosition && setEditingArtworkId(null)}
          >
            <div
              className="relative flex flex-col w-full max-w-md max-h-[90dvh] bg-[#121212] border border-[#242424] rounded-2xl overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[#1A1A1A] px-6 py-4">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    Update Physical Position &amp; Custody
                  </p>
                  <h3 className="text-base font-medium text-white mt-1">
                    {editingArtwork.title}
                  </h3>
                  <p className="text-xs text-[#888888] mt-0.5">
                    Current Owner: {editingArtwork.currentOwnerName} (
                    {editingArtwork.collectorSequenceLabel})
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingPosition}
                  onClick={() => setEditingArtworkId(null)}
                  className="p-1.5 text-[#737373] hover:text-white cursor-pointer"
                  aria-label="Close update position modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form
                onSubmit={handleSavePosition}
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5 space-y-4"
              >
                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.16em] text-[#888888]">
                    Custody Status
                  </label>
                  <select
                    value={editCustodyStatus}
                    onChange={(e) => setEditCustodyStatus(e.target.value as CustodyStatus)}
                    className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-white"
                  >
                    <option value="WITH_ARTIST">WITH_ARTIST · Artist Studio</option>
                    <option value="TOVE_VAULT">TOVE_VAULT · Tove Heritage Gallery Vault</option>
                    <option value="WITH_COLLECTOR">WITH_COLLECTOR · Collector Custody</option>
                    <option value="ON_EXHIBITION">ON_EXHIBITION · Museum / Exhibition Loan</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] uppercase tracking-[0.16em] text-[#888888]">
                    Current Physical Location
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    placeholder="e.g. Jakarta, Indonesia — Collector Custody"
                    className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-white"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={savingPosition}
                    onClick={() => setEditingArtworkId(null)}
                    className="rounded-full border border-[#262626] px-4 py-2 text-xs text-[#A3A3A3] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingPosition}
                    className="rounded-full bg-white text-black px-5 py-2 text-xs font-medium hover:bg-[#E5E5E5] cursor-pointer disabled:opacity-50"
                  >
                    {savingPosition ? 'Saving...' : 'Save Position'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Slide-Over Provenance Timeline Drawer */}
      {selectedArtwork &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Artwork Provenance Chain"
            className="th-modal-backdrop fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-end overflow-hidden overscroll-none"
            onClick={() => setSelectedArtworkId(null)}
          >
            <aside
              className="relative flex flex-col w-full max-w-lg h-[100dvh] bg-[#121212] border-l border-[#242424] overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-start justify-between gap-4 border-b border-[#1A1A1A] px-6 py-4">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                    Artwork Provenance Chain (Backoffice)
                  </p>
                  <h2 className="text-lg font-medium text-white mt-1">
                    {selectedArtwork.title}
                  </h2>
                  <p className="text-xs text-[#888888]">
                    {selectedArtwork.artist.name} · {selectedArtwork.year}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedArtworkId(null)}
                  className="p-1.5 text-[#737373] hover:text-white cursor-pointer"
                  aria-label="Close provenance drawer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5 space-y-6"
              >

            {/* Framed Work Overview Card */}
            <div className="bg-[#0B0B0B] border border-[#242424] rounded-xl p-4 flex items-start gap-4">
              <div className="th-art-mat w-20 h-24 bg-white p-1.5 border border-[#242424] shrink-0 overflow-hidden">
                <img
                  src={resolveMediaUrl(selectedArtwork.imageUrl)}
                  alt={selectedArtwork.title}
                  loading="eager"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 min-w-0 space-y-2 text-xs">
                <div>
                  <span className="text-[10px] uppercase tracking-[0.14em] text-[#737373] block">
                    Current Holder
                  </span>
                  <span className="text-white font-medium">
                    {selectedArtwork.currentOwnerName}
                  </span>{' '}
                  <span className="text-[10px] font-mono text-[#10B981]">
                    ({selectedArtwork.collectorSequenceLabel})
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-[0.14em] text-[#737373] block">
                    Physical Custody
                  </span>
                  <span className="text-[#CCCCCC]">{selectedArtwork.currentLocation}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditPosition(selectedArtwork)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#2A2A2A] px-3 py-1 text-[10px] uppercase tracking-wider text-white hover:border-white cursor-pointer"
                  >
                    <PencilLine className="w-3 h-3" />
                    <span>Update Position</span>
                  </button>
                  {selectedArtwork.latestCertificateTxHash && (
                    <a
                      href={`${explorerTxBaseUrl}${selectedArtwork.latestCertificateTxHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-[#10B981] underline underline-offset-4 hover:text-white"
                    >
                      <span>Current COA Tx</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            </div>

            {/* Vertical Ownership Timeline */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                  Ownership Transfer Timeline
                </p>
                <span className="text-[11px] font-mono text-[#A3A3A3]">
                  {selectedArtwork.transferCount}{' '}
                  {selectedArtwork.transferCount === 1 ? 'Transfer' : 'Transfers'}
                </span>
              </div>

              {selectedArtwork.transferHistory.length === 0 ? (
                <div className="border border-[#1F1F1F] bg-black rounded-xl p-5 text-xs text-[#888888] leading-relaxed">
                  Held continuously by <strong className="text-white">{selectedArtwork.artist.name}</strong>{' '}
                  (Original Artist Studio). Provenance chain nodes will populate automatically upon first verified collector acquisition.
                </div>
              ) : (
                <div className="relative border-l border-[#262626] ml-2.5 pl-6 space-y-5 py-1">
                  {/* Origin Node */}
                  <div className="relative">
                    <span className="absolute -left-[30px] top-1 w-2.5 h-2.5 rounded-full bg-white border border-black" />
                    <p className="text-[10px] font-mono uppercase text-[#737373]">
                      Origin · Artist Studio
                    </p>
                    <p className="text-xs text-white mt-0.5">
                      {selectedArtwork.artist.name} (Original Artist)
                    </p>
                  </div>

                  {/* Chronological Collector Transfers */}
                  {selectedArtwork.transferHistory.map((node) => (
                    <div
                      key={node.id}
                      className="relative bg-black border border-[#1F1F1F] rounded-xl p-4 space-y-2.5"
                    >
                      <span className="absolute -left-[30px] top-5 w-2.5 h-2.5 rounded-full bg-[#10B981] border border-black" />

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#141414] border border-[#262626] text-[10px] font-mono text-[#10B981]">
                          {node.collectorSequence}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-[#888888]">
                          {formatShortDate(node.transferredAt)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-white font-medium">
                        <span>{node.fromOwnerName}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                        <span>{node.toOwnerName}</span>
                      </div>
                      <p className="text-[11px] text-[#737373]">{node.toOwnerEmail}</p>

                      <div className="pt-2 border-t border-[#181818] grid grid-cols-2 gap-2 text-[11px] font-mono">
                        <div>
                          <span className="block text-[9px] font-sans uppercase text-[#666666]">
                            Order ID
                          </span>
                          <span className="text-[#CCCCCC]">
                            {node.orderId || 'Recorded'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[9px] font-sans uppercase text-[#666666]">
                            Agreed Price (Private)
                          </span>
                          <span className="text-white">
                            {node.agreedPrice !== null
                              ? `${formatUsdc(node.agreedPrice)} ${node.currency}`
                              : 'On Record'}
                          </span>
                        </div>
                      </div>

                      {node.certificateTxHash && (
                        <a
                          href={`${explorerTxBaseUrl}${node.certificateTxHash}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#10B981] underline underline-offset-4 hover:text-white pt-1"
                        >
                          <span>Verify Tx on Stellar Explorer</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            </div>
          </aside>
        </div>,
        document.body
      )}
    </div>
  )
}
