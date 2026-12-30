import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock'
import { artistsApi } from '../../services/heritageApi'
import type { ApiArtist, ApiArtwork } from '../../types/api'
import { resolveMediaUrl } from '../../utils/media'
import { MultiImageUploadField, SingleImageUploadField } from './ImageUploadField'

interface ArtistFormPayload {
  name: string
  slug: string
  discipline: string
  bio: string
  artistStatement: string
  portraitUrl: string
  bannerUrl: string
  contactInfo: string
  whatsappLink: string
  contactNumber: string
  curatorName: string
  curatorPhotoUrl: string
  curatorQuote: string
}

interface ArtworkFormPayload {
  artistId: string
  title: string
  medium: string
  year: string
  dimension: string
  uniqueness: string
  artMovement: string
  priceUsdc: string
  imageUrl: string
  storyImages: string[]
  storyText: string
  certificateId: string
  contractAddress: string
  tokenId: string
  issuer: string
}

interface PlatformContentTabProps {
  artists: ApiArtist[]
  artworks: ApiArtwork[]
  defaultThWalletPublicKey: string
  onSaveArtist: (editingId: string | null, payload: ArtistFormPayload) => Promise<void>
  onDeleteArtist: (id: string) => Promise<void>
  onSaveArtwork: (editingId: string | null, payload: ArtworkFormPayload) => Promise<void>
  onDeleteArtwork: (id: string) => Promise<void>
}

export default function PlatformContentTab({
  artists,
  artworks,
  defaultThWalletPublicKey,
  onSaveArtist,
  onDeleteArtist,
  onSaveArtwork,
  onDeleteArtwork,
}: PlatformContentTabProps) {
  const [contentSubTab, setContentSubTab] = useState<'artists' | 'artworks'>('artists')
  const [query, setQuery] = useState('')

  // Artist modal state
  const [showArtistForm, setShowArtistForm] = useState(false)
  const [editingArtistId, setEditingArtistId] = useState<string | null>(null)
  const [artistFormError, setArtistFormError] = useState<string | null>(null)
  const [savingArtist, setSavingArtist] = useState(false)
  const [artistForm, setArtistForm] = useState<ArtistFormPayload>({
    name: '',
    slug: '',
    discipline: 'Contemporary Figuration & Oil',
    bio: '',
    artistStatement: '',
    portraitUrl: '',
    bannerUrl: '',
    contactInfo: '',
    whatsappLink: '',
    contactNumber: '',
    curatorName: 'Roteer Hum',
    curatorPhotoUrl: '',
    curatorQuote: '',
  })

  // Artwork modal & searchable Artist combobox state
  const [showArtworkForm, setShowArtworkForm] = useState(false)
  const [editingArtworkId, setEditingArtworkId] = useState<string | null>(null)
  const [artworkFormError, setArtworkFormError] = useState<string | null>(null)
  const [savingArtwork, setSavingArtwork] = useState(false)
  const [artworkForm, setArtworkForm] = useState<ArtworkFormPayload>({
    artistId: '',
    title: '',
    medium: 'Oil on Canvas',
    year: '2026',
    dimension: '150 x 110 cm',
    uniqueness: 'Unique Physical Canvas (1 of 1)',
    artMovement: 'Contemporary Editorial',
    priceUsdc: '15000',
    imageUrl: '',
    storyImages: [],
    storyText: '',
    certificateId: '',
    contractAddress: '',
    tokenId: '#8001',
    issuer: 'Tove Heritage',
  })

  const [artistDropdownOpen, setArtistDropdownOpen] = useState(false)
  const [artistSearchQuery, setArtistSearchQuery] = useState('')
  const [remoteArtistSearch, setRemoteArtistSearch] = useState<{
    query: string
    results: ApiArtist[]
  }>({ query: '', results: [] })
  const comboboxRef = useRef<HTMLDivElement | null>(null)

  useBodyScrollLock(showArtistForm || showArtworkForm)

  // Close open modals cleanly on Escape
  useEffect(() => {
    if (!showArtistForm && !showArtworkForm) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (artistDropdownOpen) {
          setArtistDropdownOpen(false)
          return
        }
        setShowArtistForm(false)
        setShowArtworkForm(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showArtistForm, showArtworkForm, artistDropdownOpen])

  // Close artist combobox menu when clicking outside
  useEffect(() => {
    if (!artistDropdownOpen) return
    const handleClickOutside = (e: MouseEvent) => {
      if (comboboxRef.current && !comboboxRef.current.contains(e.target as Node)) {
        setArtistDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [artistDropdownOpen])

  const trimmedArtistSearch = artistSearchQuery.trim()
  const searchingArtists =
    showArtworkForm &&
    Boolean(trimmedArtistSearch) &&
    remoteArtistSearch.query !== trimmedArtistSearch

  const artistSearchResults = useMemo(() => {
    if (!trimmedArtistSearch) return artists
    if (remoteArtistSearch.query === trimmedArtistSearch) {
      return remoteArtistSearch.results
    }
    const lower = trimmedArtistSearch.toLowerCase()
    return artists.filter(
      (a) =>
        a.name.toLowerCase().includes(lower) ||
        (a.discipline || '').toLowerCase().includes(lower)
    )
  }, [trimmedArtistSearch, remoteArtistSearch, artists])

  // Query live artist search endpoint when typing in Artwork modal's searchable selector
  useEffect(() => {
    if (!showArtworkForm || !trimmedArtistSearch) return

    let cancelled = false
    const timer = window.setTimeout(() => {
      artistsApi
        .list(trimmedArtistSearch)
        .then((rows) => {
          if (!cancelled) {
            setRemoteArtistSearch({ query: trimmedArtistSearch, results: rows })
          }
        })
        .catch(() => {
          if (!cancelled) {
            const lower = trimmedArtistSearch.toLowerCase()
            setRemoteArtistSearch({
              query: trimmedArtistSearch,
              results: artists.filter(
                (a) =>
                  a.name.toLowerCase().includes(lower) ||
                  (a.discipline || '').toLowerCase().includes(lower)
              ),
            })
          }
        })
    }, 160)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [trimmedArtistSearch, artists, showArtworkForm])

  const normalizedQuery = query.trim().toLowerCase()

  const filteredArtists = useMemo(() => {
    if (!normalizedQuery) return artists
    return artists.filter(
      (a) =>
        a.name.toLowerCase().includes(normalizedQuery) ||
        (a.discipline || '').toLowerCase().includes(normalizedQuery)
    )
  }, [artists, normalizedQuery])

  const filteredArtworks = useMemo(() => {
    if (!normalizedQuery) return artworks
    return artworks.filter(
      (w) =>
        w.title.toLowerCase().includes(normalizedQuery) ||
        (w.artist?.name || '').toLowerCase().includes(normalizedQuery) ||
        w.currentOwnerType.toLowerCase().includes(normalizedQuery)
    )
  }, [artworks, normalizedQuery])

  const selectedArtistForArtwork = useMemo(() => {
    return (
      artists.find((a) => a.id === artworkForm.artistId) ||
      artistSearchResults.find((a) => a.id === artworkForm.artistId) ||
      null
    )
  }, [artists, artistSearchResults, artworkForm.artistId])

  const handleOpenNewArtist = () => {
    setEditingArtistId(null)
    setArtistFormError(null)
    setArtistForm({
      name: '',
      slug: '',
      discipline: 'Contemporary Figuration & Oil',
      bio: '',
      artistStatement: '',
      portraitUrl: '',
      bannerUrl: '',
      contactInfo: '',
      whatsappLink: '',
      contactNumber: '',
      curatorName: 'Roteer Hum',
      curatorPhotoUrl: '',
      curatorQuote: '',
    })
    setShowArtistForm(true)
  }

  const handleEditArtist = (artist: ApiArtist) => {
    setEditingArtistId(artist.id)
    setArtistFormError(null)
    setArtistForm({
      name: artist.name,
      slug: artist.slug,
      discipline: artist.discipline || '',
      bio: artist.bio,
      artistStatement: artist.artistStatement || '',
      portraitUrl: artist.portraitUrl || '',
      bannerUrl: artist.bannerUrl || '',
      contactInfo: artist.contactInfo || '',
      whatsappLink: artist.whatsappLink || '',
      contactNumber: artist.contactNumber || '',
      curatorName: artist.curatorName,
      curatorPhotoUrl: artist.curatorPhotoUrl || '',
      curatorQuote: artist.curatorQuote,
    })
    setShowArtistForm(true)
  }

  const handleSubmitArtist = async (e: FormEvent) => {
    e.preventDefault()
    if (!artistForm.portraitUrl.trim()) {
      setArtistFormError('Please upload the Artist Profile Portrait image before saving.')
      return
    }
    if (!artistForm.curatorPhotoUrl.trim()) {
      setArtistFormError('Please upload the Curator Portrait image before saving.')
      return
    }
    setArtistFormError(null)
    setSavingArtist(true)
    try {
      await onSaveArtist(editingArtistId, artistForm)
      setShowArtistForm(false)
    } finally {
      setSavingArtist(false)
    }
  }

  const handleOpenNewArtwork = () => {
    setEditingArtworkId(null)
    setArtworkFormError(null)
    setArtistSearchQuery('')
    setArtistDropdownOpen(false)
    setArtworkForm({
      artistId: artists[0]?.id || '',
      title: '',
      medium: 'Oil on Canvas',
      year: '2026',
      dimension: '150 x 110 cm',
      uniqueness: 'Unique Physical Canvas (1 of 1)',
      artMovement: 'Contemporary Editorial',
      priceUsdc: '15000',
      imageUrl: '',
      storyImages: [],
      storyText: '',
      certificateId: `#COA-TH-2026-${Math.floor(100 + Math.random() * 899)}`,
      contractAddress: defaultThWalletPublicKey || '',
      tokenId: `#${Math.floor(8000 + Math.random() * 999)}`,
      issuer: 'Tove Heritage',
    })
    setShowArtworkForm(true)
  }

  const handleEditArtwork = (work: ApiArtwork) => {
    const existingStoryImages =
      Array.isArray(work.storyImages) && work.storyImages.length > 0
        ? work.storyImages
        : Array.isArray(work.detailImages) && work.detailImages.length > 0
          ? work.detailImages
          : []
    setEditingArtworkId(work.id)
    setArtworkFormError(null)
    setArtistSearchQuery('')
    setArtistDropdownOpen(false)
    setArtworkForm({
      artistId: work.artistId,
      title: work.title,
      medium: work.medium,
      year: String(work.year),
      dimension: work.dimension,
      uniqueness: work.uniqueness,
      artMovement: work.artMovement,
      priceUsdc: work.priceUsdc !== undefined ? String(work.priceUsdc) : '0',
      imageUrl: work.imageUrl || '',
      storyImages: existingStoryImages,
      storyText: work.storyText,
      certificateId: work.certificate?.certificateId || '#COA-TH-2026-NEW',
      contractAddress: work.certificate?.contractAddress || defaultThWalletPublicKey || '',
      tokenId: work.certificate?.tokenId || '#8001',
      issuer: work.certificate?.issuer || 'Tove Heritage',
    })
    setShowArtworkForm(true)
  }

  const handleSubmitArtwork = async (e: FormEvent) => {
    e.preventDefault()
    if (!artworkForm.artistId.trim()) {
      setArtworkFormError('Please select a registered Artist from the searchable selector.')
      return
    }
    if (!artworkForm.imageUrl.trim()) {
      setArtworkFormError('Please upload the Main Artwork Image before saving.')
      return
    }
    setArtworkFormError(null)
    setSavingArtwork(true)
    try {
      await onSaveArtwork(editingArtworkId, artworkForm)
      setShowArtworkForm(false)
    } finally {
      setSavingArtwork(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Unified Subtab & Search Bar */}
      <div className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setContentSubTab('artists')}
            className={`px-4 py-2 rounded-full text-xs border transition-colors cursor-pointer ${
              contentSubTab === 'artists'
                ? 'bg-white text-black border-white font-medium'
                : 'border-[#1F1F1F] bg-black text-[#888888] hover:text-white'
            }`}
          >
            Non-Platform Artists ({artists.length})
          </button>
          <button
            type="button"
            onClick={() => setContentSubTab('artworks')}
            className={`px-4 py-2 rounded-full text-xs border transition-colors cursor-pointer ${
              contentSubTab === 'artworks'
                ? 'bg-white text-black border-white font-medium'
                : 'border-[#1F1F1F] bg-black text-[#888888] hover:text-white'
            }`}
          >
            Cataloged Artworks ({artworks.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#737373] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${contentSubTab}...`}
              aria-label={`Search ${contentSubTab}`}
              className="w-full bg-black border border-[#1F1F1F] rounded-lg pl-9 pr-8 py-2 text-xs text-white placeholder:text-[#666666] focus:outline-none focus:border-white"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear content search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#737373] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {contentSubTab === 'artists' ? (
            <button
              type="button"
              onClick={handleOpenNewArtist}
              className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-2 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Artist Profile</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleOpenNewArtwork}
              className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-2 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>List New Artwork</span>
            </button>
          )}
        </div>
      </div>

      {/* Add / Edit Artist Modal */}
      {showArtistForm &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingArtistId ? 'Edit Non-Platform Artist' : 'Register Non-Platform Artist'}
            className="th-modal-backdrop fixed inset-0 z-50 overflow-hidden overscroll-none bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
            onClick={() => setShowArtistForm(false)}
          >
            <form
              onSubmit={(e) => void handleSubmitArtist(e)}
              onClick={(e) => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-3xl max-h-[90dvh] bg-[#121212] border border-[#242424] rounded-2xl overflow-hidden shadow-2xl"
            >
              <div className="shrink-0 flex items-center justify-between gap-4 px-6 py-4 border-b border-[#181818]">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
                    Non-Platform Artist Monograph
                  </p>
                  <h3 className="text-base font-serif text-white mt-0.5">
                    {editingArtistId ? 'Edit Artist Profile' : 'Register New Artist'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowArtistForm(false)}
                  aria-label="Close artist form"
                  className="p-2 rounded-full border border-[#222222] text-[#888888] hover:text-white hover:border-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5 space-y-5"
              >

            {artistFormError && (
              <div className="border border-[#78350F] bg-[#1A1005] rounded-xl p-3 text-xs text-[#F59E0B]">
                {artistFormError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Artist Name *
                </label>
                <input
                  required
                  placeholder="e.g. Rei Romero"
                  value={artistForm.name}
                  onChange={(e) => setArtistForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  URL Slug
                </label>
                <input
                  placeholder="auto-generated if blank"
                  value={artistForm.slug}
                  onChange={(e) => setArtistForm((f) => ({ ...f, slug: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Discipline
                </label>
                <input
                  placeholder="Contemporary Figuration & Oil"
                  value={artistForm.discipline}
                  onChange={(e) => setArtistForm((f) => ({ ...f, discipline: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Studio Inquiry Link (WhatsApp / Telegram)
                </label>
                <input
                  placeholder="https://wa.me/..."
                  value={artistForm.whatsappLink}
                  onChange={(e) => setArtistForm((f) => ({ ...f, whatsappLink: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Contact Phone
                </label>
                <input
                  placeholder="+62 812..."
                  value={artistForm.contactNumber}
                  onChange={(e) => setArtistForm((f) => ({ ...f, contactNumber: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <SingleImageUploadField
                label="Artist Profile Portrait"
                scope="artists"
                variant="portrait"
                required
                helperText="Portrait file"
                value={artistForm.portraitUrl}
                onChange={(url) => setArtistForm((f) => ({ ...f, portraitUrl: url }))}
              />
              <SingleImageUploadField
                label="Showcase Editorial Banner"
                scope="artists"
                variant="artwork"
                helperText="Optional widescreen visual"
                value={artistForm.bannerUrl}
                onChange={(url) => setArtistForm((f) => ({ ...f, bannerUrl: url }))}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Biography * (min 10 chars)
                </label>
                <textarea
                  required
                  minLength={10}
                  rows={3}
                  placeholder="Artist background, exhibitions, and practice..."
                  value={artistForm.bio}
                  onChange={(e) => setArtistForm((f) => ({ ...f, bio: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg p-3 text-white resize-none focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Artist Statement
                </label>
                <textarea
                  rows={3}
                  placeholder="Editorial artist statement..."
                  value={artistForm.artistStatement}
                  onChange={(e) =>
                    setArtistForm((f) => ({ ...f, artistStatement: e.target.value }))
                  }
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg p-3 text-white resize-none focus:outline-none focus:border-white"
                />
              </div>
            </div>

            <div className="border-t border-[#181818] pt-4 space-y-4">
              <p className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
                Curatorial Endorsement
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs items-start">
                <div className="space-y-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                      Curator Name *
                    </label>
                    <input
                      required
                      minLength={2}
                      placeholder="Roteer Hum"
                      value={artistForm.curatorName}
                      onChange={(e) => setArtistForm((f) => ({ ...f, curatorName: e.target.value }))}
                      className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                      Curator Quote * (min 10 chars)
                    </label>
                    <textarea
                      required
                      minLength={10}
                      rows={3}
                      placeholder="Curatorial note endorsing this artist..."
                      value={artistForm.curatorQuote}
                      onChange={(e) =>
                        setArtistForm((f) => ({ ...f, curatorQuote: e.target.value }))
                      }
                      className="w-full bg-black border border-[#1F1F1F] rounded-lg p-3 text-white resize-none focus:outline-none focus:border-white"
                    />
                  </div>
                </div>
                <SingleImageUploadField
                  label="Curator Portrait"
                  scope="artists"
                  variant="portrait"
                  required
                  helperText="Headshot file"
                  value={artistForm.curatorPhotoUrl}
                  onChange={(url) => setArtistForm((f) => ({ ...f, curatorPhotoUrl: url }))}
                />
              </div>
            </div>

              </div>

              <div className="shrink-0 flex items-center justify-end gap-3 px-6 py-4 border-t border-[#181818] bg-[#0A0A0A]">
                <button
                  type="button"
                  onClick={() => setShowArtistForm(false)}
                  className="rounded-full border border-[#2A2A2A] px-5 py-2.5 text-xs text-[#CCCCCC] hover:border-white hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingArtist}
                  className="rounded-full bg-white text-black px-6 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer disabled:opacity-50"
                >
                  {savingArtist ? 'Saving...' : 'Save Artist Profile'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Add / Edit Artwork Modal */}
      {showArtworkForm &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingArtworkId ? 'Edit Artwork Record' : 'Catalog New Artwork'}
            className="th-modal-backdrop fixed inset-0 z-50 overflow-hidden overscroll-none bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
            onClick={() => setShowArtworkForm(false)}
          >
            <form
              onSubmit={(e) => void handleSubmitArtwork(e)}
              onClick={(e) => e.stopPropagation()}
              className="relative flex flex-col w-full max-w-3xl max-h-[90dvh] bg-[#121212] border border-[#242424] rounded-2xl overflow-hidden shadow-2xl"
            >
              <div className="shrink-0 flex items-center justify-between gap-4 px-6 py-4 border-b border-[#181818]">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-[#737373]">
                    Editorial Catalog Entry
                  </p>
                  <h3 className="text-base font-serif text-white mt-0.5">
                    {editingArtworkId ? 'Edit Artwork Record' : 'Catalog New Artwork'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowArtworkForm(false)}
                  aria-label="Close artwork form"
                  className="p-2 rounded-full border border-[#222222] text-[#888888] hover:text-white hover:border-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                data-lenis-prevent
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 py-5 space-y-5"
              >

            {artworkFormError && (
              <div className="border border-[#78350F] bg-[#1A1005] rounded-xl p-3 text-xs text-[#F59E0B]">
                {artworkFormError}
              </div>
            )}

            {/* Searchable Artist Combobox */}
            <div ref={comboboxRef} className="relative space-y-1.5">
              <label className="block text-[10px] uppercase tracking-[0.16em] text-[#888888]">
                Artist *
              </label>
              <button
                type="button"
                onClick={() => setArtistDropdownOpen((open) => !open)}
                className="w-full bg-black border border-[#222222] hover:border-[#444444] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                {selectedArtistForArtwork ? (
                  <span className="flex items-center gap-3 min-w-0">
                    <img
                      src={resolveMediaUrl(selectedArtistForArtwork.portraitUrl)}
                      alt={selectedArtistForArtwork.name}
                      className="w-8 h-8 rounded-full object-cover grayscale border border-[#2A2A2A] shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs text-white font-medium truncate">
                        {selectedArtistForArtwork.name}
                      </span>
                      <span className="block text-[10px] text-[#737373] truncate">
                        {selectedArtistForArtwork.discipline || 'Non-Platform Artist'}
                      </span>
                    </span>
                  </span>
                ) : (
                  <span className="text-xs text-[#737373]">
                    {artists.length === 0
                      ? 'No artists registered yet — create an Artist Profile first'
                      : 'Search & select an Artist...'}
                  </span>
                )}
                <ChevronDown className="w-4 h-4 text-[#737373] shrink-0" />
              </button>

              {artistDropdownOpen && (
                <div className="absolute left-0 right-0 z-30 mt-1.5 rounded-xl border border-[#2A2A2A] bg-[#0B0B0B] shadow-2xl overflow-hidden">
                  <div className="p-2.5 border-b border-[#1A1A1A] flex items-center gap-2 bg-black">
                    <Search className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                    <input
                      type="text"
                      autoFocus
                      value={artistSearchQuery}
                      onChange={(e) => setArtistSearchQuery(e.target.value)}
                      placeholder="Type artist name or discipline..."
                      className="w-full bg-transparent text-xs text-white placeholder:text-[#666666] focus:outline-none"
                    />
                    {artistSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setArtistSearchQuery('')}
                        className="text-[#737373] hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="max-h-56 overflow-y-auto divide-y divide-[#141414]">
                    {searchingArtists ? (
                      <div className="px-4 py-4 text-xs text-[#737373]">Searching artists...</div>
                    ) : artistSearchResults.length === 0 ? (
                      <div className="px-4 py-4 text-xs text-[#737373]">
                        No artists match "{artistSearchQuery}".
                      </div>
                    ) : (
                      artistSearchResults.map((a) => {
                        const isSelected = a.id === artworkForm.artistId
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => {
                              setArtworkForm((f) => ({ ...f, artistId: a.id }))
                              setArtistDropdownOpen(false)
                            }}
                            className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                              isSelected ? 'bg-[#171717]' : 'hover:bg-[#121212]'
                            }`}
                          >
                            <span className="flex items-center gap-3 min-w-0">
                              <img
                                src={resolveMediaUrl(a.portraitUrl)}
                                alt={a.name}
                                className="w-8 h-8 rounded-full object-cover grayscale border border-[#2A2A2A] shrink-0"
                              />
                              <span className="min-w-0">
                                <span className="block text-xs text-white truncate">{a.name}</span>
                                <span className="block text-[10px] text-[#737373] truncate">
                                  {a.discipline || 'Contemporary Studio'}
                                </span>
                              </span>
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                          </button>
                        )
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Artwork Title *
                </label>
                <input
                  required
                  placeholder="Artwork Title"
                  value={artworkForm.title}
                  onChange={(e) => setArtworkForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Medium *
                </label>
                <input
                  required
                  placeholder="Oil on Canvas"
                  value={artworkForm.medium}
                  onChange={(e) => setArtworkForm((f) => ({ ...f, medium: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Year *
                </label>
                <input
                  required
                  type="number"
                  placeholder="2026"
                  value={artworkForm.year}
                  onChange={(e) => setArtworkForm((f) => ({ ...f, year: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Dimensions *
                </label>
                <input
                  required
                  placeholder="150 x 110 cm"
                  value={artworkForm.dimension}
                  onChange={(e) => setArtworkForm((f) => ({ ...f, dimension: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Edition / Uniqueness *
                </label>
                <input
                  required
                  placeholder="Unique Physical Canvas (1 of 1)"
                  value={artworkForm.uniqueness}
                  onChange={(e) => setArtworkForm((f) => ({ ...f, uniqueness: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                  Internal Value (Private)
                </label>
                <input
                  required
                  type="number"
                  min="0"
                  placeholder="15000"
                  value={artworkForm.priceUsdc}
                  onChange={(e) => setArtworkForm((f) => ({ ...f, priceUsdc: e.target.value }))}
                  className="w-full bg-black border border-[#1F1F1F] rounded-lg px-3 py-2.5 text-white focus:outline-none focus:border-white"
                />
              </div>
            </div>

            <SingleImageUploadField
              label="Main Artwork Image"
              scope="artworks"
              variant="artwork"
              required
              helperText="Gallery matted primary artwork photo"
              value={artworkForm.imageUrl}
              onChange={(url) => setArtworkForm((f) => ({ ...f, imageUrl: url }))}
            />

            <MultiImageUploadField
              label="Story Pictures Carousel"
              scope="story"
              values={artworkForm.storyImages}
              onChange={(urls) => setArtworkForm((f) => ({ ...f, storyImages: urls }))}
            />

            <div className="text-xs">
              <label className="block text-[10px] uppercase tracking-[0.14em] text-[#737373] mb-1.5">
                Editorial Story Text * (min 10 chars)
              </label>
              <textarea
                required
                minLength={10}
                rows={3}
                placeholder="Narrative context, provenance note, and studio background..."
                value={artworkForm.storyText}
                onChange={(e) => setArtworkForm((f) => ({ ...f, storyText: e.target.value }))}
                className="w-full bg-black border border-[#1F1F1F] rounded-lg p-3 text-white resize-none focus:outline-none focus:border-white"
              />
            </div>

              </div>

              <div className="shrink-0 flex items-center justify-end gap-3 px-6 py-4 border-t border-[#181818] bg-[#0A0A0A]">
                <button
                  type="button"
                  onClick={() => setShowArtworkForm(false)}
                  className="rounded-full border border-[#2A2A2A] px-5 py-2.5 text-xs text-[#CCCCCC] hover:border-white hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingArtwork}
                  className="rounded-full bg-white text-black px-6 py-2.5 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer disabled:opacity-50"
                >
                  {savingArtwork ? 'Saving...' : 'Save Artwork Entry'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {contentSubTab === 'artists' ? (
        filteredArtists.length === 0 ? (
          <div className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-10 text-center space-y-3">
            <p className="font-serif text-lg text-white">No non-platform artists cataloged yet</p>
            <p className="text-xs text-[#737373] max-w-md mx-auto">
              Register an artist profile with their portrait image, biography, and curatorial endorsement before cataloging artworks.
            </p>
            <button
              type="button"
              onClick={handleOpenNewArtist}
              className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-2 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add First Artist Profile</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredArtists.map((artist) => (
              <div
                key={artist.id}
                className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 space-y-4"
              >
                <div className="flex items-center gap-3.5">
                  <img
                    src={resolveMediaUrl(artist.portraitUrl)}
                    alt={artist.name}
                    className="w-12 h-14 object-cover grayscale border border-[#1F1F1F] shrink-0"
                  />
                  <div className="min-w-0">
                    <h3 className="text-sm font-medium text-white truncate">{artist.name}</h3>
                    <p className="text-[11px] text-[#737373] truncate">{artist.discipline}</p>
                    <p className="text-[10px] font-mono text-[#737373] mt-0.5 truncate">
                      Curator: {artist.curatorName}
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 pt-3 border-t border-[#181818]">
                  <button
                    type="button"
                    onClick={() => handleEditArtist(artist)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#2A2A2A] px-3.5 py-1.5 text-[11px] text-white hover:border-white cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteArtist(artist.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-red-900/60 px-3.5 py-1.5 text-[11px] text-red-300 hover:border-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : filteredArtworks.length === 0 ? (
        <div className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-10 text-center space-y-3">
          <p className="font-serif text-lg text-white">No artworks cataloged yet</p>
          <p className="text-xs text-[#737373] max-w-md mx-auto">
            List a new artwork under a registered Artist using file upload for both the primary work and Story carousel pictures.
          </p>
          <button
            type="button"
            onClick={handleOpenNewArtwork}
            className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-2 text-xs font-medium hover:bg-[#E2E2E2] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>List First Artwork</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredArtworks.map((work) => (
            <div
              key={work.id}
              className="border border-[#1F1F1F] bg-[#0A0A0A] rounded-xl p-6 space-y-4"
            >
              <div className="flex items-center gap-3.5">
                <div className="th-art-mat bg-white p-1 w-16 h-14 shrink-0 flex items-center justify-center">
                  <img
                    src={resolveMediaUrl(work.imageUrl)}
                    alt={work.title}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-medium text-white truncate">{work.title}</h3>
                  <p className="text-[11px] text-[#888888] truncate">
                    {work.artist?.name} · {work.currentOwnerType}
                  </p>
                  <p className="text-[10px] font-mono text-[#737373] mt-0.5">
                    ASK {work.askStatus} · {work.isLockedForTransaction ? 'LOCKED' : 'UNLOCKED'}
                  </p>
                </div>
              </div>
              <div className="flex gap-2 pt-3 border-t border-[#181818]">
                <button
                  type="button"
                  onClick={() => handleEditArtwork(work)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#2A2A2A] px-3.5 py-1.5 text-[11px] text-white hover:border-white cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteArtwork(work.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-red-900/60 px-3.5 py-1.5 text-[11px] text-red-300 hover:border-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
