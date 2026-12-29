import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Maximize2, X } from 'lucide-react'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { preloadImage } from '../services/galleryCache'
import { resolveMediaUrl } from '../utils/media'

interface StoryCarouselProps {
  images: string[]
  title: string
}

export default function StoryCarousel({ images, title }: StoryCarouselProps) {
  const cleanImages = images.filter(Boolean)
  const total = cleanImages.length
  const [activeIndex, setActiveIndex] = useState(0)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const touchStartX = useRef<number | null>(null)

  useBodyScrollLock(lightboxIndex !== null)

  const clampedIndex = total > 0 ? Math.min(activeIndex, total - 1) : 0

  // Preload adjacent slides upfront for zero-flicker horizontal transitions
  useEffect(() => {
    cleanImages.forEach((src) => preloadImage(src))
  }, [cleanImages])

  // Keyboard navigation in lightbox
  useEffect(() => {
    if (lightboxIndex === null || total === 0) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIndex(null)
      } else if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % total))
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev - 1 + total) % total
        )
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [lightboxIndex, total])

  if (total === 0) return null

  const maxDesktopOffset = Math.max(0, total - 2)
  const handlePrev = () => {
    setActiveIndex((prev) => (prev <= 0 ? Math.max(0, total - 1) : prev - 1))
  }
  const handleNext = () => {
    setActiveIndex((prev) => (prev >= total - 1 ? 0 : prev + 1))
  }

  // On desktop (>=md), keep 2 side-by-side slides visible and shift smoothly step-by-step
  const trackShiftIndex = total <= 2 ? 0 : Math.min(clampedIndex, maxDesktopOffset)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-[0.18em] text-[#737373]">
          CURATORIAL DETAIL ARCHIVE · {String(clampedIndex + 1).padStart(2, '0')} /{' '}
          {String(total).padStart(2, '0')}
        </span>

        {total > 1 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Previous story image"
              className="w-10 h-10 md:w-8 md:h-8 border border-[#2A2A2A] bg-[#0A0A0A] flex items-center justify-center text-[#CCCCCC] hover:text-white hover:border-white transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 stroke-[1.5]" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Next story image"
              className="w-10 h-10 md:w-8 md:h-8 border border-[#2A2A2A] bg-[#0A0A0A] flex items-center justify-center text-[#CCCCCC] hover:text-white hover:border-white transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4 stroke-[1.5]" />
            </button>
          </div>
        )}
      </div>

      {/* Interactive Carousel Viewport (2 thumbnails desktop / ~1.15 mobile swipe) */}
      <div
        className="overflow-hidden relative touch-pan-y select-none"
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null || total <= 1) return
          const endX = e.changedTouches[0]?.clientX ?? touchStartX.current
          const delta = touchStartX.current - endX
          touchStartX.current = null
          if (delta > 36) handleNext()
          else if (delta < -36) handlePrev()
        }}
      >
        <div
          className="hidden md:flex gap-4 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            transform: `translateX(calc(-${trackShiftIndex} * (50% + 8px)))`,
          }}
        >
          {cleanImages.map((src, idx) => (
            <button
              key={`${src}-${idx}`}
              type="button"
              onClick={() => {
                setActiveIndex(idx)
                setLightboxIndex(idx)
              }}
              className="w-[calc(50%-8px)] shrink-0 border border-[#222222] bg-[#070707] group overflow-hidden relative text-left cursor-pointer hover:border-white/60 transition-colors"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-[#111111]">
                <img
                  src={resolveMediaUrl(src)}
                  alt={`${title} story study ${idx + 1}`}
                  loading="eager"
                  decoding="async"
                  className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
                />
              </div>
              <div className="px-3 py-2 flex items-center justify-between text-[10px] font-mono text-[#888888] border-t border-[#181818] bg-[#0A0A0A]">
                <span>PLATE {String(idx + 1).padStart(2, '0')}</span>
                <span className="inline-flex items-center gap-1 text-[#CCCCCC] group-hover:text-white">
                  <Maximize2 className="w-3 h-3" />
                  <span>Expand</span>
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Mobile Track (1 crisp full-width slide with smooth swipe) */}
        <div
          className="flex md:hidden transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            transform: `translateX(-${clampedIndex * 100}%)`,
          }}
        >
          {cleanImages.map((src, idx) => (
            <button
              key={`mob-${src}-${idx}`}
              type="button"
              onClick={() => {
                setActiveIndex(idx)
                setLightboxIndex(idx)
              }}
              className="w-full shrink-0 border border-[#222222] bg-[#070707] overflow-hidden relative text-left cursor-pointer"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-[#111111]">
                <img
                  src={resolveMediaUrl(src)}
                  alt={`${title} story detail ${idx + 1}`}
                  loading="eager"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="px-3 py-2 flex items-center justify-between text-[10px] font-mono text-[#888888] border-t border-[#181818] bg-[#0A0A0A]">
                <span>PLATE {String(idx + 1).padStart(2, '0')}</span>
                <Maximize2 className="w-3 h-3 text-[#CCCCCC]" />
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Minimal Dot Indicators */}
      {total > 1 && (
        <div className="flex items-center justify-center gap-2 pt-1">
          {cleanImages.map((_, idx) => {
            const isActive = idx === clampedIndex
            return (
              <button
                key={`dot-${idx}`}
                type="button"
                aria-label={`Go to story slide ${idx + 1}`}
                onClick={() => setActiveIndex(idx)}
                className={`h-[2px] transition-all duration-300 cursor-pointer ${
                  isActive ? 'w-7 bg-white' : 'w-3 bg-[#333333] hover:bg-[#737373]'
                }`}
              />
            )
          })}
        </div>
      )}

      {/* Minimalist Dark Lightbox */}
      {lightboxIndex !== null &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center p-4 sm:p-8 overflow-hidden overscroll-none"
            onClick={() => setLightboxIndex(null)}
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              aria-label="Close lightbox"
              className="absolute top-4 right-4 sm:top-5 sm:right-5 z-10 w-11 h-11 sm:w-10 sm:h-10 border border-[#333333] bg-[#0A0A0A] flex items-center justify-center text-white hover:border-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {total > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setLightboxIndex((lightboxIndex - 1 + total) % total)
                }}
                aria-label="Previous lightbox image"
                className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 z-10 w-11 h-11 sm:w-10 sm:h-10 border border-[#333333] bg-[#0A0A0A]/90 flex items-center justify-center text-white hover:border-white cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <div
              data-lenis-prevent
              className="max-w-4xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain flex flex-col items-center gap-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-white p-3 sm:p-5 w-full flex items-center justify-center">
                <img
                  src={resolveMediaUrl(cleanImages[lightboxIndex])}
                  alt={`${title} plate ${lightboxIndex + 1}`}
                  loading="eager"
                  decoding="async"
                  className="max-h-[74vh] w-auto object-contain"
                />
              </div>
              <div className="flex items-center justify-between w-full text-[11px] font-mono text-[#A3A3A3] px-1">
                <span>{title}</span>
                <span>
                  PLATE {String(lightboxIndex + 1).padStart(2, '0')} /{' '}
                  {String(total).padStart(2, '0')}
                </span>
              </div>
            </div>

            {total > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setLightboxIndex((lightboxIndex + 1) % total)
                }}
                aria-label="Next lightbox image"
                className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 z-10 w-11 h-11 sm:w-10 sm:h-10 border border-[#333333] bg-[#0A0A0A]/90 flex items-center justify-center text-white hover:border-white cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>,
          document.body
        )}
    </div>
  )
}
