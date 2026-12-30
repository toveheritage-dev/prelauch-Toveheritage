import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, X } from 'lucide-react'
import contactPortrait from '../assets/artist-dark-pattinson.jpg'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import '../styles/publicEditorial.css'

interface ContactModalProps {
  isOpen: boolean
  onClose: () => void
  returnFocusTo?: HTMLElement | null
}

export default function ContactModal({
  isOpen,
  onClose,
  returnFocusTo,
}: ContactModalProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)
  const wasOpenRef = useRef(false)

  useBodyScrollLock(isOpen)

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true
      const timer = window.setTimeout(() => {
        closeBtnRef.current?.focus()
      }, 0)
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          onClose()
        }
      }
      window.addEventListener('keydown', onKeyDown)
      return () => {
        window.clearTimeout(timer)
        window.removeEventListener('keydown', onKeyDown)
      }
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false
      returnFocusTo?.focus()
    }
    return undefined
  }, [isOpen, onClose, returnFocusTo])

  if (!isOpen || typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      id="modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="contact-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose()
        }
      }}
      className="th-pub-scope th-modal-backdrop fixed inset-0 z-[100] bg-black/80 backdrop-blur-md grid place-items-center p-4 sm:p-6 overflow-hidden overscroll-none"
    >
      {/* Double-Frame Gallery Mat ("Pigura") Outer Container */}
      <div className="th-contact-outer relative w-full max-w-[580px] max-h-[86dvh] flex flex-col overflow-hidden p-3 sm:p-4 shadow-2xl">
        {/* Inner Precision Gallery Mat */}
        <div className="th-contact-inner flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Fixed Pigura Header Rail (never scrolls with inner content) */}
          <div className="th-contact-hairline shrink-0 flex items-center justify-between gap-3 px-5 py-3.5 border-b z-20">
            <span className="font-mono text-[10px] uppercase tracking-[0.22em] opacity-60 truncate">
              TOVE HERITAGE · DIRECT CONTACT
            </span>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-7 h-7 rounded-full inline-flex items-center justify-center opacity-70 hover:opacity-100 hover:bg-white/10 transition-all focus-visible:outline focus-visible:outline-1 focus-visible:outline-current focus-visible:outline-offset-2 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4 stroke-[1.5]" />
            </button>
          </div>

          {/* Scrollable Editorial Portrait & Contact List */}
          <div
            data-lenis-prevent
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain th-subtle-scrollbar"
          >
            <div className="th-photo-scrim relative h-[200px] sm:h-[240px] w-full overflow-hidden">
              <img
                src={contactPortrait}
                alt="Tove Heritage Direct Curatorial Contact"
                loading="eager"
                decoding="async"
                className="w-full h-full object-cover object-top grayscale brightness-90 block"
              />
              <div
                aria-hidden="true"
                className="th-contact-photo-fade absolute inset-0 pointer-events-none"
              />
            </div>

            <div className="px-6 py-7 sm:px-8 sm:py-8">
              <h3
                id="contact-modal-title"
                className="font-light text-[20px] sm:text-[24px] leading-[1.35] tracking-[0.02em] m-0 mb-6"
              >
                CONTACT ME AND ASK ME
                <br />
                ANYTHING DIRECTLY.
              </h3>

              <div className="th-contact-hairline th-contact-divide divide-y border-y">
                <a
                  href="mailto:zufarromeo@toveheritage.org"
                  className="group flex items-center justify-between gap-4 py-3.5 text-inherit no-underline transition-opacity hover:opacity-75 focus-visible:outline focus-visible:outline-1 focus-visible:outline-current focus-visible:outline-offset-2"
                >
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] opacity-55 shrink-0">
                    EMAIL
                  </span>
                  <span className="inline-flex items-center gap-2 text-[14px] sm:text-[15px] font-normal tracking-[0.01em] truncate">
                    <span className="truncate">zufarromeo@toveheritage.org</span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-60 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </a>

                <a
                  href="tel:+6288226332361"
                  className="group flex items-center justify-between gap-4 py-3.5 text-inherit no-underline transition-opacity hover:opacity-75 focus-visible:outline focus-visible:outline-1 focus-visible:outline-current focus-visible:outline-offset-2"
                >
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] opacity-55 shrink-0">
                    TELEPHONE
                  </span>
                  <span className="inline-flex items-center gap-2 text-[14px] sm:text-[15px] font-normal tracking-[0.01em]">
                    <span>+62-882-2633-2361</span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-60 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </a>

                <a
                  href="https://t.me/zufarromeo"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-center justify-between gap-4 py-3.5 text-inherit no-underline transition-opacity hover:opacity-75 focus-visible:outline focus-visible:outline-1 focus-visible:outline-current focus-visible:outline-offset-2"
                >
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] opacity-55 shrink-0">
                    TELEGRAM
                  </span>
                  <span className="inline-flex items-center gap-2 text-[14px] sm:text-[15px] font-normal tracking-[0.01em]">
                    <span>@zufarromeo</span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-60 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </a>
              </div>

              <p className="mt-6 text-[11px] font-mono tracking-[0.14em] uppercase opacity-50 m-0">
                PRIVATE COLLECTOR &amp; ARTIST DESK
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
