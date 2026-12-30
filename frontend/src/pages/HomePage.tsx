import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import monaUnboxing from '../assets/mona-unboxing.jpg'
import monaAdministration from '../assets/mona-administration.jpg'
import castelliWarhol from '../assets/castelli-warhol.jpg'
import {
  fetchArtistsCached,
  getCachedArtists,
  prefetchArtist,
} from '../services/galleryCache'
import type { ApiArtist } from '../types/api'
import { resolveMediaUrl } from '../utils/media'
import { gsap, ScrollTrigger, useGSAP } from '../utils/motion'
import EditorialLink from '../components/EditorialLink'

export default function HomePage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [artists, setArtists] = useState<ApiArtist[]>(() => getCachedArtists())

  useEffect(() => {
    let active = true
    fetchArtistsCached()
      .then((artistsList) => {
        if (active) setArtists(artistsList)
      })
      .catch(() => {
        // Keep editorial home clean even if backend is temporarily unreachable
      })
    return () => {
      active = false
    }
  }, [])

  useGSAP(
    () => {
      const mm = gsap.matchMedia()

      mm.add('(min-width: 1024px) and (prefers-reduced-motion: no-preference)', () => {
        // Foto 1 (Hero): visible immediately on frame 0; leaves/re-enters smoothly from bottom on scroll
        const photo1El = '.home-photo-1'
        ScrollTrigger.create({
          trigger: photo1El,
          start: 'top bottom',
          end: 'bottom -20px',
          onLeave: () => {
            gsap.set(photo1El, { y: 80 })
          },
          onEnterBack: () => {
            gsap.fromTo(
              photo1El,
              { y: 80 },
              {
                y: 0,
                duration: 0.75,
                ease: 'power3.out',
                overwrite: 'auto',
              }
            )
          },
        })

        // Foto 2 (Ecosystem): slides cleanly from right on scroll without hiding behind opacity: 0
        gsap.fromTo(
          '.home-photo-2',
          { x: 96 },
          {
            x: 0,
            duration: 0.85,
            ease: 'power3.out',
            scrollTrigger: {
              trigger: '.home-photo-2',
              start: 'top 80%',
              toggleActions: 'play none none reverse',
            },
          }
        )

        // Foto 3 (Our Inspiration): slides cleanly from left on scroll without hiding behind opacity: 0
        gsap.fromTo(
          '.home-photo-3',
          { x: -96 },
          {
            x: 0,
            duration: 0.85,
            ease: 'power3.out',
            scrollTrigger: {
              trigger: '.home-photo-3',
              start: 'top 80%',
              toggleActions: 'play none none reverse',
            },
          }
        )

        gsap.utils.toArray<HTMLElement>('.home-parallax-img').forEach((img) => {
          gsap.fromTo(
            img,
            { yPercent: -4 },
            {
              yPercent: 4,
              ease: 'none',
              scrollTrigger: {
                trigger: img,
                start: 'top bottom',
                end: 'bottom top',
                scrub: 1,
              },
            }
          )
        })
      })

      mm.add('(max-width: 1023px) and (prefers-reduced-motion: no-preference)', () => {
        const photo1El = '.home-photo-1'
        ScrollTrigger.create({
          trigger: photo1El,
          start: 'top bottom',
          end: 'bottom -20px',
          onLeave: () => {
            gsap.set(photo1El, { y: 48 })
          },
          onEnterBack: () => {
            gsap.fromTo(
              photo1El,
              { y: 48 },
              {
                y: 0,
                duration: 0.65,
                ease: 'power3.out',
                overwrite: 'auto',
              }
            )
          },
        })

        gsap.fromTo(
          '.home-photo-2',
          { x: 48 },
          {
            x: 0,
            duration: 0.75,
            ease: 'power3.out',
            scrollTrigger: {
              trigger: '.home-photo-2',
              start: 'top 85%',
              toggleActions: 'play none none reverse',
            },
          }
        )

        gsap.fromTo(
          '.home-photo-3',
          { x: -48 },
          {
            x: 0,
            duration: 0.75,
            ease: 'power3.out',
            scrollTrigger: {
              trigger: '.home-photo-3',
              start: 'top 85%',
              toggleActions: 'play none none reverse',
            },
          }
        )
      })

      return () => {
        mm.revert()
      }
    },
    { scope: containerRef }
  )

  useGSAP(
    () => {
      if (artists.length === 0) return
      const mm = gsap.matchMedia()

      mm.add('(min-width: 1024px) and (prefers-reduced-motion: no-preference)', () => {
        const panels = gsap.utils.toArray<HTMLElement>('.home-showcase-panel')
        panels.forEach((panel, index) => {
          const isLast = index === panels.length - 1
          const bg = panel.querySelector('.showcase-bg')
          const title = panel.querySelector('.showcase-title')
          const cta = panel.querySelector('.showcase-cta')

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
    { scope: containerRef, dependencies: [artists.length], revertOnUpdate: true }
  )

  const featuredArtist = artists[0] ?? null
  const heroTarget = featuredArtist ? `/artists/${featuredArtist.slug}` : '/artists'

  return (
    <div ref={containerRef} className="bg-[#0B0B0B] text-white min-h-screen">
      {/* Section 1: Hero — WELCOME / .BECOME THE FIRST COLLECTOR */}
      <section className="pt-20 sm:pt-40 md:pt-60 px-6 md:px-14 max-w-[1200px] mx-auto overflow-x-clip">
        <div className="max-w-[900px] mx-auto">
          <h1 className="text-3xl sm:text-4xl md:text-[42px] font-light tracking-[0.06em] uppercase text-white leading-tight">
            WELCOME
          </h1>
          <p className="mt-2 sm:ml-28 md:ml-52 text-sm sm:text-lg md:text-[21px] font-light tracking-[0.06em] uppercase text-[#EAEAEA]">
            .BECOME THE FIRST COLLECTOR
          </p>

          <div className="home-photo-1 mt-10 md:mt-12 sm:ml-28 md:ml-52 max-w-[530px]">
            <Link
              to={heroTarget}
              onMouseEnter={() => {
                if (featuredArtist) prefetchArtist(featuredArtist.slug)
              }}
              className="block group overflow-hidden"
            >
              <img
                src={monaUnboxing}
                alt="Archival unpacking of a masterwork portrait"
                loading="eager"
                decoding="async"
                fetchPriority="high"
                onLoad={() => ScrollTrigger.refresh()}
                className="home-parallax-img w-full h-auto object-cover grayscale transition-transform duration-700 ease-out group-hover:scale-[1.04]"
              />
            </Link>
          </div>
        </div>
      </section>

      {/* Section 2: Evolving Art Ecosystem */}
      <section className="mt-28 sm:mt-36 md:mt-44 px-6 md:px-14 max-w-[1260px] mx-auto overflow-x-clip">
        <div className="md:ml-[18%]">
          <p className="text-base sm:text-lg md:text-[21px] font-light tracking-[0.02em] text-[#EAEAEA] mb-8 md:mb-10">
            Be among the first to become part of an evolving art ecosystem.
          </p>
        </div>

        <div className="home-photo-2 ml-auto w-full md:w-[72%] lg:w-[68%] overflow-hidden">
          <Link to="/" className="block group">
            <img
              src={monaAdministration}
              alt="Historical gallery officials receiving a recovered masterwork"
              loading="eager"
              decoding="async"
              onLoad={() => ScrollTrigger.refresh()}
              className="home-parallax-img w-full h-auto object-cover grayscale transition-transform duration-700 ease-out group-hover:scale-[1.03]"
            />
          </Link>
        </div>
      </section>

      {/* Section 3: OUR INSPIRATION. */}
      <section className="mt-32 sm:mt-40 md:mt-52 pb-28 md:pb-36 px-6 md:px-14 max-w-[1060px] mx-auto text-center overflow-x-clip">
        <h2 className="text-xl sm:text-2xl md:text-[26px] font-light tracking-[0.08em] uppercase text-white mb-10 md:mb-12">
          OUR INSPIRATION.
        </h2>

        <div className="home-photo-3 max-w-[940px] mx-auto overflow-hidden">
          <img
            src={castelliWarhol}
            alt="Leo Castelli with Andy Warhol"
            loading="eager"
            decoding="async"
            onLoad={() => ScrollTrigger.refresh()}
            className="home-parallax-img w-full h-auto object-cover grayscale"
          />
        </div>

        <div>
          <p className="mt-4 text-[11px] sm:text-xs font-light text-[#B5B5B5]">
            Leo Castelli with Andy Warhol. Photo: Sotheby&apos;s.
          </p>

          <blockquote className="mt-10 md:mt-12 max-w-[820px] mx-auto text-sm sm:text-base md:text-[18px] leading-[1.75] font-light text-[#EAEAEA]">
            “Leo Castelli reminds us that sustaining an artist’s career requires more than
            recognition. It takes a forward-thinking gallery system and an interconnected art
            ecosystem where everyone supports one another.”
          </blockquote>

          <p className="mt-8 text-sm sm:text-base md:text-[17px] font-light text-[#EAEAEA]">
            Zufar Romeo – The Initiator
          </p>
        </div>
      </section>

      {/* Section 4: Full-Bleed Pinned Artist Showcase Curtain (Canva 6.png - 8.png) */}
      {artists.length > 0 && (
        <section className="w-full relative">
          {artists.map((artist, idx) => (
            <div
              key={artist.id}
              style={{ zIndex: idx + 1 }}
              className="th-photo-scrim home-showcase-panel relative w-full min-h-[75vh] sm:min-h-[85vh] lg:h-screen flex items-center overflow-hidden group bg-[#0B0B0B]"
            >
              <img
                src={resolveMediaUrl(artist.bannerUrl || artist.portraitUrl)}
                alt={`${artist.name} featured artwork`}
                loading="eager"
                decoding="async"
                className="showcase-bg absolute inset-0 w-full h-full object-cover transition-transform duration-1000 ease-out group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-black/30 group-hover:bg-black/20 transition-colors duration-700" />

              <div className="relative z-10 w-full max-w-[1440px] mx-auto px-8 sm:px-16 md:px-[21%]">
                <Link
                  to={`/artists/${artist.slug}`}
                  onMouseEnter={() => prefetchArtist(artist.slug)}
                  onFocus={() => prefetchArtist(artist.slug)}
                  className="th-photo-keep showcase-title inline-block text-3xl sm:text-4xl md:text-[46px] font-light tracking-[0.06em] uppercase text-white drop-shadow-md hover:opacity-85 transition-opacity duration-500"
                >
                  {artist.name}
                </Link>
              </div>

              <div className="th-photo-keep showcase-cta absolute bottom-24 md:bottom-14 left-1/2 -translate-x-1/2 z-10">
                <EditorialLink
                  to={`/artists/${artist.slug}`}
                  onMouseEnter={() => prefetchArtist(artist.slug)}
                  onFocus={() => prefetchArtist(artist.slug)}
                >
                  EXPLORE THE ART
                </EditorialLink>
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
