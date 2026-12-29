import { useEffect, useMemo, useRef, useState } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { ChevronLeft, Search } from 'lucide-react'
import {
  fetchArtistCached,
  fetchArtworksCached,
  getCachedArtist,
  getCachedArtworks,
  prefetchArtwork,
} from '../services/galleryCache'
import type { ApiArtist, ApiArtwork } from '../types/api'
import { resolveMediaUrl } from '../utils/media'
import { gsap, useGSAP } from '../utils/motion'
import EditorialLink from '../components/EditorialLink'

export default function ArtistDetailPage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const containerRef = useRef<HTMLDivElement>(null)

  const [fetchedArtist, setFetchedArtist] = useState<ApiArtist | null>(null)
  const [searchedArtworks, setSearchedArtworks] = useState<{
    artistId: string
    query: string
    items: ApiArtwork[]
  } | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const artist = useMemo(() => {
    if (fetchedArtist && (fetchedArtist.slug === slug || fetchedArtist.id === slug)) {
      return fetchedArtist
    }
    return getCachedArtist(slug)
  }, [fetchedArtist, slug])

  useEffect(() => {
    if (!slug) return
    let active = true

    fetchArtistCached(slug)
      .then((data) => {
        if (!active) return
        setFetchedArtist(data)
        setErrorMsg(null)
      })
      .catch((err) => {
        if (!active) return
        if (!getCachedArtist(slug)) {
          setErrorMsg(err instanceof Error ? err.message : 'Artist profile not found')
        }
      })

    return () => {
      active = false
    }
  }, [slug])

  useEffect(() => {
    if (!artist) return
    const trimmed = searchQuery.trim()
    if (!trimmed) return
    let active = true

    fetchArtworksCached({
      artistId: artist.id,
      search: trimmed,
    })
      .then((rows) => {
        if (active) {
          setSearchedArtworks({ artistId: artist.id, query: trimmed, items: rows })
        }
      })
      .catch(() => {
        // Keep local filtered catalog silently if network hiccups
      })

    return () => {
      active = false
    }
  }, [artist, searchQuery])

  const artworks = useMemo(() => {
    if (!artist) return []
    const trimmed = searchQuery.trim()
    if (
      trimmed &&
      searchedArtworks &&
      searchedArtworks.artistId === artist.id &&
      searchedArtworks.query === trimmed
    ) {
      return searchedArtworks.items
    }

    const baseWorks = artist.artworks || getCachedArtworks(artist.id)
    if (!trimmed) return baseWorks

    const q = trimmed.toLowerCase()
    return baseWorks.filter(
      (w) =>
        w.title.toLowerCase().includes(q) || w.medium.toLowerCase().includes(q)
    )
  }, [artist, searchQuery, searchedArtworks])

  useGSAP(
    () => {
      if (!artist) return
      const mm = gsap.matchMedia()

      mm.add('(min-width: 1024px) and (prefers-reduced-motion: no-preference)', () => {
        gsap.utils.toArray<HTMLElement>('.catalog-parallax-frame').forEach((frame) => {
          gsap.fromTo(
            frame,
            { y: 18 },
            {
              y: -18,
              ease: 'none',
              scrollTrigger: {
                trigger: frame,
                start: 'top bottom',
                end: 'bottom top',
                scrub: 1,
              },
            }
          )
        })
      })

      return () => {
        mm.revert()
      }
    },
    { scope: containerRef, dependencies: [artist?.id, artworks.length] }
  )

  if (errorMsg && !artist) {
    return (
      <div className="bg-black text-white min-h-screen pt-32 px-6 text-center">
        <p className="text-sm text-red-300">{errorMsg}</p>
        <button
          type="button"
          onClick={() => navigate('/artists')}
          className="mt-6 border border-[#333333] px-6 py-2 text-xs uppercase tracking-widest text-white hover:border-white cursor-pointer"
        >
          Back to Artists
        </button>
      </div>
    )
  }

  return (
    <div ref={containerRef} className="bg-black text-white min-h-screen pt-16 md:pt-28 pb-32 md:pb-28">
      <div className="max-w-[1260px] mx-auto px-6 md:px-12">
        <button
          type="button"
          onClick={() => navigate('/artists')}
          className="inline-flex items-center justify-center w-8 h-8 -ml-2 text-[#A3A3A3] hover:text-white transition-colors cursor-pointer"
          aria-label="Back to Artists"
        >
          <ChevronLeft className="w-5 h-5 stroke-[1.5]" />
        </button>

        {artist && (
          <>
            {/* Section 1: Artist Portrait & Biography (Canva 9.png) */}
            <section className="mt-8 md:mt-14 grid grid-cols-1 md:grid-cols-12 gap-10 md:gap-16 items-center">
              <div className="md:col-span-5">
                <div className="bg-white p-5 sm:p-6 md:p-7 aspect-[3/4.2] max-w-[380px] mx-auto w-full shadow-2xl group overflow-hidden">
                  <div className="w-full h-full overflow-hidden">
                    <img
                      src={resolveMediaUrl(artist.portraitUrl)}
                      alt={artist.name}
                      loading="eager"
                      decoding="async"
                      fetchPriority="high"
                      className="w-full h-full object-cover grayscale transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                    />
                  </div>
                </div>
              </div>

              <div className="md:col-span-7 md:pl-4">
                <h1 className="text-3xl sm:text-4xl md:text-[44px] font-light tracking-[0.06em] uppercase text-white text-center mb-8 md:mb-12">
                  {artist.name}
                </h1>
                <p className="text-sm sm:text-base md:text-[16px] leading-[1.85] font-light text-[#D4D4D4]">
                  {artist.bio}
                </p>
                {artist.artistStatement && (
                  <blockquote className="mt-6 border-l border-[#333333] pl-4 text-xs sm:text-sm italic font-light text-[#A3A3A3] leading-relaxed">
                    “{artist.artistStatement}”
                  </blockquote>
                )}
                {artist.contactInfo && (
                  <p className="mt-5 text-[11px] uppercase tracking-[0.16em] text-[#737373]">
                    {artist.contactInfo}
                  </p>
                )}
              </div>
            </section>

            {/* Section 2: OUR CURATOR (Canva 10.png) */}
            <section className="mt-28 md:mt-40">
              <h2 className="text-xl sm:text-2xl md:text-[26px] font-light tracking-[0.08em] uppercase text-white mb-8 md:mb-10">
                OUR CURATOR
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-8 md:gap-12 items-start">
                <div className="md:col-span-4 overflow-hidden">
                  <img
                    src={resolveMediaUrl(artist.curatorPhotoUrl)}
                    alt={artist.curatorName}
                    loading="eager"
                    decoding="async"
                    className="w-full max-w-[360px] aspect-[4/5] object-cover grayscale"
                  />
                </div>

                <div className="md:col-span-8 md:pt-2">
                  <blockquote className="text-base sm:text-lg md:text-[20px] leading-[1.7] font-light text-[#E5E5E5]">
                    “{artist.curatorQuote}”
                  </blockquote>
                  <p className="mt-6 text-base md:text-[18px] font-light text-[#E5E5E5]">
                    - {artist.curatorName}
                  </p>
                </div>
              </div>
            </section>

            {/* Section 3: Zig-Zag Artworks Catalog with Parallax & Instant Hover Prefetch (Canva 11.png) */}
            <section className="mt-28 md:mt-40">
              <div className="mb-14 md:mb-16 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="relative w-full max-w-[260px]">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search...."
                    className="w-full bg-black border border-[#222222] rounded-md pl-3.5 pr-9 py-2 text-xs text-white placeholder-[#737373] focus:outline-none focus:border-white transition-colors"
                  />
                  <Search className="w-3.5 h-3.5 text-[#A3A3A3] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>

                <span className="text-[11px] uppercase tracking-[0.16em] text-[#737373]">
                  {artworks.length} {artworks.length === 1 ? 'WORK' : 'WORKS'} CATALOGED
                </span>
              </div>

              {artworks.length === 0 ? (
                <div className="py-20 text-center border border-[#222222] rounded-lg">
                  <p className="text-sm font-light text-[#888888]">
                    {searchQuery.trim()
                      ? `No artworks matched “${searchQuery}”.`
                      : 'No cataloged works for this artist yet.'}
                  </p>
                  {searchQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="mt-4 text-xs uppercase tracking-widest text-white underline underline-offset-4 cursor-pointer"
                    >
                      Reset Filter
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-24 md:space-y-32">
                  {artworks.map((work, idx) => {
                    const isReversed = idx % 2 === 1
                    return (
                      <div
                        key={work.id}
                        className="grid grid-cols-1 md:grid-cols-12 gap-8 md:gap-14 items-center"
                      >
                        <div
                          className={`catalog-parallax-frame md:col-span-6 ${
                            isReversed ? 'md:order-2' : 'md:order-1'
                          }`}
                        >
                          <Link
                            to={`/artworks/${work.id}`}
                            onMouseEnter={() => prefetchArtwork(work.id)}
                            onFocus={() => prefetchArtwork(work.id)}
                            className="block bg-white p-5 sm:p-7 md:p-8 group shadow-2xl"
                          >
                            <div className="overflow-hidden bg-[#111111]">
                              <img
                                src={resolveMediaUrl(work.imageUrl)}
                                alt={work.title}
                                loading="eager"
                                decoding="async"
                                className="w-full aspect-[4/3] object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                              />
                            </div>
                          </Link>
                        </div>

                        <div
                          className={`md:col-span-6 flex flex-col justify-center ${
                            isReversed
                              ? 'md:order-1 md:items-end md:text-right'
                              : 'md:order-2 md:items-start md:text-left'
                          }`}
                        >
                          <h3 className="text-base sm:text-lg md:text-[19px] font-semibold tracking-[0.04em] uppercase text-white">
                            {work.title}
                          </h3>
                          <p className="text-xs sm:text-sm font-light tracking-[0.04em] uppercase text-[#CCCCCC] mt-3">
                            {work.medium}
                          </p>
                          <p className="text-xs sm:text-sm font-light tracking-[0.04em] uppercase text-[#CCCCCC] mt-2">
                            {work.dimension}
                          </p>
                          <div
                            className={`mt-4 flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-[0.12em] ${
                              isReversed ? 'md:justify-end' : 'md:justify-start'
                            }`}
                          >
                            <span className="border border-[#262626] px-2.5 py-0.5 text-[#A3A3A3]">
                              {work.ownerSummary?.displayName ||
                                (work.currentOwnerType === 'COLLECTOR'
                                  ? 'Verified Collector Custody'
                                  : `${artist.name} Studio`)}
                            </span>
                            <span
                              className={`border px-2.5 py-0.5 ${
                                work.isLockedForTransaction
                                  ? 'border-amber-700/70 text-amber-300'
                                  : work.askStatus === 'ACTIVE'
                                    ? 'border-emerald-800/70 text-emerald-300'
                                    : 'border-[#333333] text-[#737373]'
                              }`}
                            >
                              {work.isLockedForTransaction
                                ? 'In Settlement'
                                : `Acquisition Inquiry · ${work.askStatus}`}
                            </span>
                          </div>
                          <div className="mt-8">
                            <EditorialLink
                              to={`/artworks/${work.id}`}
                              onMouseEnter={() => prefetchArtwork(work.id)}
                              onFocus={() => prefetchArtwork(work.id)}
                            >
                              EXPLORE ART
                            </EditorialLink>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  )
}
