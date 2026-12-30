import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import castelliWarhol from '../assets/castelli-warhol.jpg'
import monaUnboxing from '../assets/mona-unboxing.jpg'
import monaAdministration from '../assets/mona-administration.jpg'
import InteractiveHeroOrb from '../components/InteractiveHeroOrb'
import {
  observeSlowRevealElements,
  slowScrollToElementId,
} from '../utils/publicEditorialScroll'
import '../styles/publicEditorial.css'

export default function InformationPage() {
  const location = useLocation()
  const introRef = useRef<HTMLElement | null>(null)
  const quoteRef = useRef<HTMLElement | null>(null)
  const ctaRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    return observeSlowRevealElements([
      introRef.current,
      quoteRef.current,
      ctaRef.current,
    ])
  }, [])

  useEffect(() => {
    const hashId = location.hash.replace(/^#/, '')
    if (!hashId) return
    const timer = window.setTimeout(() => {
      slowScrollToElementId(hashId)
    }, 60)
    return () => window.clearTimeout(timer)
  }, [location.hash])

  return (
    <div className="th-pub-scope bg-[#0B0B0B] text-white min-h-screen pb-24 md:pb-0">
      {/* 1. Hero Full-Width with Interactive Monochrome Orb */}
      <section
        className="th-pub-hero min-h-[100dvh] w-full flex items-center justify-center"
        aria-label="Tove Heritage editorial hero"
      >
        <InteractiveHeroOrb />
      </section>

      {/* 2. Intro (#information) — 1 screen = 1 section */}
      <section
        id="information"
        ref={introRef}
        className="th-pub-rv min-h-[85dvh] md:min-h-[100dvh] flex flex-col justify-center px-[clamp(24px,7vw,96px)] py-[clamp(64px,8vw,120px)]"
      >
        <h2 className="font-normal text-[clamp(28px,3.3vw,44px)] leading-[1.2] tracking-[0.01em] text-white max-w-[900px] m-0 mb-[28px]">
          INTRODUCED AS OUR FIRST STEP INTO THE MARKET.
        </h2>
        <p className="font-light text-[clamp(16px,1.4vw,20px)] leading-[1.7] text-[#A0A0A0] max-w-[760px] m-0">
          We are starting with a curated selection of artists and artworks, while
          continuously developing new features and expanding the platform toward our broader
          vision for the art ecosystem.
        </p>
      </section>

      {/* 3. Framed Quote Feature — 1 screen = 1 section */}
      <section
        ref={quoteRef}
        className="th-pub-rv min-h-[85dvh] md:min-h-[100dvh] flex flex-col justify-center px-[clamp(16px,4vw,48px)] py-[clamp(64px,8vw,120px)]"
      >
        <div className="th-photo-scrim relative w-full min-[901px]:w-[min(908px,70%)] mx-auto bg-[#121212] p-[15px] border border-[#242424]">
          <div className="th-photo-scrim th-pub-quote-media relative aspect-[879/494] overflow-hidden bg-[#161616]">
            <img
              src={castelliWarhol}
              alt="Leo Castelli with Andy Warhol"
              loading="eager"
              decoding="async"
              className="w-full h-full object-cover grayscale block"
            />
            <p className="th-photo-keep absolute left-0 right-0 bottom-[7%] z-[2] text-center px-[6%] text-[clamp(14px,1.45vw,19px)] leading-[1.6] tracking-[0.08em] font-normal text-white m-0">
              “Leo Castelli reminds us that sustaining an artist’s career requires more than
              recognition. It takes a forward-thinking gallery system and an interconnected art
              ecosystem where everyone supports one another.”
            </p>
          </div>
        </div>
        <p className="text-center text-[13px] tracking-[0.02em] text-[#A0A0A0] m-0 mt-[28px]">
          Leo Castelli with Andy Warhol. Photo: Sotheby’s.
        </p>
      </section>

      {/* 4. CTA Section (#contact) — Asymmetric 2-Photo Grid */}
      <section
        id="contact"
        ref={ctaRef}
        className="th-pub-rv min-h-[85dvh] md:min-h-[100dvh] flex flex-col justify-center py-[clamp(64px,8vw,120px)]"
      >
        <p className="font-light text-[clamp(17px,1.55vw,22px)] text-white m-0 mb-[clamp(40px,4.5vw,60px)] pl-[clamp(24px,6.5vw,84px)] pr-6">
          Be among the first to become part of an evolving art ecosystem.
        </p>

        <div className="th-pub-pair w-full">
          <div className="th-pub-pair-item th-photo-scrim">
            <img
              src={monaUnboxing}
              alt="Archival unpacking of a curated artwork"
              loading="eager"
              decoding="async"
              className="w-full h-full object-cover grayscale block"
            />
          </div>
          <div className="th-pub-pair-item th-photo-scrim">
            <img
              src={monaAdministration}
              alt="Curatorial gallery team welcoming an exhibition artwork"
              loading="eager"
              decoding="async"
              className="w-full h-full object-cover grayscale block"
            />
          </div>
        </div>
      </section>
    </div>
  )
}
