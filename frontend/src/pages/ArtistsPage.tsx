import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchArtistsCached,
  getCachedArtists,
  prefetchArtist,
} from '../services/galleryCache'
import type { ApiArtist } from '../types/api'
import { resolveMediaUrl } from '../utils/media'
import { gsap, useGSAP } from '../utils/motion'
import EditorialLink from '../components/EditorialLink'

export default function ArtistsPage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [artists, setArtists] = useState<ApiArtist[]>(() => getCachedArtists())
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetchArtistsCached()
      .then((data) => {
        if (!active) return
        setArtists(data)
        setErrorMsg(null)
      })
      .catch((err) => {
        if (!active) return
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load artists')
      })

    return () => {
      active = false
    }
  }, [])

  useGSAP(
    () => {
      if (artists.length === 0) return
      const mm = gsap.matchMedia()

      mm.add('(min-width: 1024px) and (prefers-reduced-motion: no-preference)', () => {
        const panels = gsap.utils.toArray<HTMLElement>('.artist-pinned-panel')
        panels.forEach((panel, index) => {
          const isLast = index === panels.length - 1
          const bg = panel.querySelector('.panel-bg')
          const title = panel.querySelector('.panel-title')
          const cta = panel.querySelector('.panel-cta')

          if (!isLast) {
            gsap.to(panel, {
              ease: 'none',
              scrollTrigger: {
                trigger: panel,
                start: 'top top',
                end: '+=100%',
                pin: true,
                pinSpacing: false,
                anticipatePin: 1,
              },
            })
          }

          if (bg) {
            gsap.fromTo(
              bg,
              { scale: 1.06, yPercent: -3 },
              {
                scale: 1,
                yPercent: 3,
                ease: 'none',
                scrollTrigger: {
                  trigger: panel,
                  start: 'top bottom',
                  end: 'bottom top',
                  scrub: 1,
                },
              }
            )
          }

          if (title) {
            gsap.fromTo(
              title,
              { y: 24 },
              {
                y: -18,
                ease: 'none',
                scrollTrigger: {
                  trigger: panel,
                  start: 'top bottom',
                  end: 'bottom top',
                  scrub: 1,
                },
              }
            )
          }

          if (cta) {
            gsap.fromTo(
              cta,
              { y: 16 },
              {
                y: -8,
                ease: 'none',
                scrollTrigger: {
                  trigger: panel,
                  start: 'top bottom',
                  end: 'center center',
                  scrub: 1,
                },
              }
            )
          }
        })
      })

      return () => {
        mm.revert()
      }
    },
    { scope: containerRef, dependencies: [artists.length] }
  )

  return (
    <div ref={containerRef} className="bg-[#0B0B0B] text-white min-h-screen">
      {/* Section 1: INTRODUCE OUR ARTIST — 1 Screen Full (min-h-[100dvh]) */}
      <section className="min-h-[100dvh] flex flex-col justify-center pt-24 sm:pt-28 pb-16 px-6 md:px-12 max-w-[1280px] mx-auto">
        <h1 className="text-sm sm:text-base md:text-[18px] font-light tracking-[0.14em] uppercase text-[#E5E5E5] text-center mb-12 md:mb-16">
          INTRODUCE OUR ARTIST
        </h1>

        {errorMsg && artists.length === 0 ? (
          <div className="max-w-lg mx-auto border border-[#242424] bg-[#121212] p-8 text-center">
            <p className="text-xs text-red-300">{errorMsg}</p>
          </div>
        ) : artists.length === 0 ? (
          <div className="max-w-lg mx-auto border border-[#242424] bg-[#121212] p-10 text-center space-y-2">
            <p className="text-[11px] uppercase tracking-[0.22em] text-[#737373]">
              Curatorial Archive
            </p>
            <p className="font-serif text-xl text-white">
              No artists have been published yet.
            </p>
            <p className="text-xs text-[#737373]">
              Once curated by Tove Heritage Backoffice, artists and their monographs will appear here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7 md:gap-8 max-w-[900px] mx-auto justify-items-center">
            {artists.map((artist) => (
              <Link
                key={artist.id}
                to={`/artists/${artist.slug}`}
                onMouseEnter={() => prefetchArtist(artist.slug)}
                onFocus={() => prefetchArtist(artist.slug)}
                className="group th-art-mat block bg-white p-4 sm:p-5 w-full max-w-[260px] sm:max-w-[268px] aspect-[3/4.2] overflow-hidden shadow-2xl"
                aria-label={`Explore ${artist.name}`}
              >
                <div className="th-photo-scrim relative w-full h-full overflow-hidden bg-[#121212]">
                  <img
                    src={resolveMediaUrl(artist.portraitUrl)}
                    alt={artist.name}
                    loading="eager"
                    decoding="async"
                    fetchPriority="high"
                    className="w-full h-full object-cover grayscale transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                  />
                  <div className="th-photo-keep absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-4 opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                    <p className="text-xs tracking-[0.18em] uppercase text-white font-light">
                      {artist.name}
                    </p>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Full-Bleed Artist Artwork Banners matching Canva 6.png - 8.png */}
      {artists.length > 0 && (
        <section className="w-full relative">
          {artists.map((artist, idx) => (
            <div
              key={artist.id}
              id={artist.slug}
              style={{ zIndex: idx + 1 }}
              className="th-photo-scrim artist-pinned-panel relative w-full min-h-[100dvh] flex items-center overflow-hidden group bg-[#0B0B0B]"
            >
              <img
                src={resolveMediaUrl(artist.bannerUrl || artist.portraitUrl)}
                alt={`${artist.name} featured artwork`}
                loading="eager"
                decoding="async"
                className="panel-bg absolute inset-0 w-full h-full object-cover transition-transform duration-1000 ease-out group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-black/25 group-hover:bg-black/15 transition-colors duration-700" />

              <div className="relative z-10 w-full max-w-[1440px] mx-auto px-8 sm:px-16 md:px-[21%] flex flex-col items-start gap-4 sm:gap-5">
                <Link
                  to={`/artists/${artist.slug}`}
                  onMouseEnter={() => prefetchArtist(artist.slug)}
                  onFocus={() => prefetchArtist(artist.slug)}
                  className="th-photo-keep panel-title inline-block text-3xl sm:text-4xl md:text-[44px] font-light tracking-[0.06em] uppercase text-white drop-shadow-md hover:opacity-85 transition-opacity duration-500"
                >
                  {artist.name}
                </Link>

                <div className="th-photo-keep panel-cta">
                  <EditorialLink
                    to={`/artists/${artist.slug}`}
                    onMouseEnter={() => prefetchArtist(artist.slug)}
                    onFocus={() => prefetchArtist(artist.slug)}
                  >
                    EXPLORE THE ART
                  </EditorialLink>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
