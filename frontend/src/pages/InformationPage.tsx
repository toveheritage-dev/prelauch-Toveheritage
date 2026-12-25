import { useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ChevronDown, ChevronUp, ArrowRight, ArrowDown, ExternalLink, Plus, Minus } from 'lucide-react'
import {
  SYSTEM_HERO,
  ROYALTY_FLOW_STEPS,
  ROYALTY_MECHANICS,
  INFORMATION_RACK_SHELVES,
} from '../constants/system'
import {
  gsap,
  MUSEUM_EASE,
  prefersReducedMotion,
  registerMotionPlugins,
  useGSAP,
} from '../utils/motion'

registerMotionPlugins()

export default function InformationPage() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [openMechanics, setOpenMechanics] = useState<string[]>(['first-collector'])
  const [openShelf, setOpenShelf] = useState<string | null>('liquidity-income')

  useGSAP(
    () => {
      if (prefersReducedMotion()) return

      gsap.from('.info-flow-node', {
        y: 12,
        duration: 0.45,
        stagger: 0.04,
        ease: 'power3.out',
        clearProps: 'transform',
      })

      const revealSections = gsap.utils.toArray<HTMLElement>('.info-reveal-section')
      revealSections.forEach((section) => {
        gsap.from(section, {
          y: 18,
          duration: 0.55,
          ease: 'power3.out',
          clearProps: 'transform',
          scrollTrigger: {
            trigger: section,
            start: 'top 88%',
            once: true,
          },
        })
      })
    },
    { scope: containerRef }
  )

  const toggleMechanic = (id: string) => {
    setOpenMechanics((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const toggleShelf = (id: string) => {
    setOpenShelf((prev) => (prev === id ? null : id))
  }

  return (
    <div ref={containerRef} className="bg-black text-white min-h-screen pt-28 md:pt-36 pb-28">
      <div className="max-w-[1260px] mx-auto px-6 md:px-12">
        {/* Section 1: INTRODUCING OUR SYSTEM & Royalty Flow */}
        <section>
          <h1 className="info-flow-node text-xl sm:text-2xl md:text-[26px] font-light tracking-[0.06em] uppercase text-white">
            {SYSTEM_HERO.title}
          </h1>

          <p className="info-flow-node mt-12 md:mt-16 text-center text-sm sm:text-base md:text-[17px] font-light text-[#E5E5E5]">
            {SYSTEM_HERO.subtitlePrefix}{' '}
            <strong className="font-semibold text-white">
              {SYSTEM_HERO.subtitleHighlightOne}
            </strong>{' '}
            {SYSTEM_HERO.subtitleConnector}{' '}
            <strong className="font-semibold text-white">
              {SYSTEM_HERO.subtitleHighlightTwo}
            </strong>
          </p>

          <div className="mt-12 md:mt-14 flex flex-col lg:flex-row items-center lg:items-start justify-between gap-6 lg:gap-2">
            <div className="info-flow-node flex flex-col items-center shrink-0">
              <div className="w-44 sm:w-48 overflow-hidden">
                <img
                  src={SYSTEM_HERO.artworkImage}
                  alt="Acquired Artwork"
                  loading="eager"
                  decoding="async"
                  fetchPriority="high"
                  className="w-full h-auto object-cover"
                />
              </div>
              <span className="mt-3 text-xs font-light text-[#CCCCCC]">
                {SYSTEM_HERO.artworkCaption}
              </span>
            </div>

            <div className="info-flow-node lg:pt-28 text-[#9A9A9A] shrink-0">
              <ArrowRight className="hidden lg:block w-8 h-4 stroke-[1.25]" />
              <ArrowDown className="lg:hidden w-5 h-5 stroke-[1.25]" />
            </div>

            {ROYALTY_FLOW_STEPS.map((step, index) => (
              <div
                key={step.id}
                className="info-flow-node flex flex-col lg:flex-row items-center lg:items-start gap-5 lg:gap-2"
              >
                <div className="lg:pt-24 text-center max-w-[170px] px-1">
                  <h3 className="text-base md:text-[18px] font-light text-white">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[11px] leading-[1.55] font-light text-[#CCCCCC]">
                    {step.description}
                  </p>
                </div>

                {index < ROYALTY_FLOW_STEPS.length - 1 && (
                  <div className="lg:pt-24 flex flex-col items-center text-[#9A9A9A] shrink-0">
                    {step.transitionLabel ? (
                      <span className="text-[10px] font-light text-[#CCCCCC] mb-1">
                        {step.transitionLabel}
                      </span>
                    ) : (
                      <span className="hidden lg:block text-[10px] mb-1 opacity-0 select-none">
                        .
                      </span>
                    )}
                    <ArrowRight className="hidden lg:block w-8 h-4 stroke-[1.25]" />
                    <ArrowDown className="lg:hidden w-5 h-5 stroke-[1.25]" />
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Section 2: Quote + 3 Collector Royalty Dropdown Cards */}
        <section className="info-reveal-section mt-32 md:mt-44 max-w-[1040px] mx-auto">
          <blockquote className="text-center text-sm sm:text-base md:text-[17px] leading-[1.7] font-light text-[#E5E5E5] max-w-[780px] mx-auto">
            {SYSTEM_HERO.quote}
          </blockquote>

          <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8 items-start">
            {ROYALTY_MECHANICS.map((item) => {
              const isOpen = openMechanics.includes(item.id)
              return (
                <div key={item.id} className="w-full">
                  <button
                    type="button"
                    onClick={() => toggleMechanic(item.id)}
                    className={`w-full bg-[#0A0A0A] border border-[#222222] px-5 py-3 flex items-center justify-between text-xs sm:text-[13px] font-light text-[#E5E5E5] hover:border-[#555555] transition-colors cursor-pointer ${
                      isOpen ? 'rounded-t-lg border-[#3A3A3A]' : 'rounded-lg'
                    }`}
                  >
                    <span className="mx-auto pl-4">{item.title}</span>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#A3A3A3] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#A3A3A3] shrink-0" />
                    )}
                  </button>

                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.4, ease: MUSEUM_EASE }}
                        className="overflow-hidden border border-t-0 border-[#222222] bg-[#0A0A0A] rounded-b-xl"
                      >
                        <div className="px-5 py-6 text-xs leading-[1.7] font-light text-[#CCCCCC]">
                          {item.description}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )
            })}
          </div>
        </section>

        {/* Section 3: Archive Rack ("Bentuk Rak") */}
        <section className="info-reveal-section mt-28 md:mt-40 max-w-[1040px] mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
            <div>
              <p className="text-[10px] uppercase tracking-[0.22em] text-[#737373]">
                TOVE HERITAGE ARCHIVE RACK
              </p>
              <h2 className="text-lg sm:text-xl md:text-[22px] font-light tracking-[0.06em] uppercase text-white mt-2">
                HOW THE ECOSYSTEM WORKS
              </h2>
            </div>
            <p className="text-xs font-light text-[#888888] max-w-sm leading-relaxed">
              Every structural pillar—from liquidity to Stellar certification and pre-MVP archives—stored neatly on each shelf.
            </p>
          </div>

          <div className="border-t border-[#222222]">
            {INFORMATION_RACK_SHELVES.map((shelf) => {
              const expanded = openShelf === shelf.id
              return (
                <div
                  key={shelf.id}
                  className="border-b border-[#222222] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => toggleShelf(shelf.id)}
                    className="w-full py-6 px-2 sm:px-4 flex items-center justify-between gap-4 text-left hover:bg-[#080808] transition-colors cursor-pointer"
                  >
                    <div className="flex items-start sm:items-center gap-4 sm:gap-8 min-w-0">
                      <span className="text-xs font-mono text-[#666666] pt-0.5 sm:pt-0 shrink-0">
                        {shelf.index}
                      </span>
                      <div className="min-w-0">
                        <span className="block text-[9px] uppercase tracking-[0.2em] text-[#737373]">
                          {shelf.category}
                        </span>
                        <h3 className="text-sm sm:text-base font-light tracking-wide text-white mt-1">
                          {shelf.title}
                        </h3>
                      </div>
                    </div>

                    <div className="flex items-center gap-6 shrink-0">
                      <span className="hidden lg:block text-xs font-light text-[#737373] max-w-[260px] truncate">
                        {shelf.summary}
                      </span>
                      <span className="w-7 h-7 rounded-full border border-[#222222] flex items-center justify-center text-[#A3A3A3]">
                        {expanded ? (
                          <Minus className="w-3.5 h-3.5" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                      </span>
                    </div>
                  </button>

                  <AnimatePresence initial={false}>
                    {expanded && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.45, ease: MUSEUM_EASE }}
                        className="overflow-hidden bg-[#060606] border-t border-[#161616]"
                      >
                        <div className="px-4 sm:px-14 py-7 space-y-4">
                          {shelf.details.map((paragraph, pIdx) => (
                            <p
                              key={pIdx}
                              className="text-xs sm:text-[13px] leading-[1.85] font-light text-[#CCCCCC] max-w-3xl"
                            >
                              {paragraph}
                            </p>
                          ))}

                          {shelf.externalLink && (
                            <div className="pt-2">
                              <a
                                href={shelf.externalLink.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-2 border border-[#333333] bg-black px-5 py-2.5 rounded-full text-xs tracking-wider uppercase text-white hover:bg-white hover:text-black transition-colors"
                              >
                                <span>{shelf.externalLink.label}</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )
            })}
          </div>

          <div className="mt-14 border border-[#222222] bg-[#060606] p-6 sm:p-7">
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#737373] mb-2">
              COMPLIANCE &amp; ROYALTY DISCLAIMER
            </p>
            <p className="text-xs leading-[1.8] font-light text-[#A3A3A3]">
              Tove Heritage operates as a fine art curation, custody, and provenance verification platform—not as a financial investment product. Acquisition of an artwork provides physical ownership and verifiable digital provenance without any guarantee of financial return, market price appreciation, or resale liquidity. Secondary market royalties are algorithmic platform entitlements applicable strictly to qualifying completed transfers executed within Tove Heritage’s settlement workflow and depend entirely on voluntary future market demand.
            </p>
          </div>
        </section>
      </div>
    </div>
  )
}
