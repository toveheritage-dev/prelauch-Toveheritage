import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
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
      className="th-pub-scope th-modal-backdrop fixed inset-0 z-[100] bg-[#0B0B0B]/90 grid place-items-center p-6 overflow-hidden overscroll-none"
    >
      <div
        data-lenis-prevent
        className="relative w-full max-w-[616px] max-h-[90dvh] overflow-y-auto overscroll-contain bg-[#000000] shadow-[0_24px_80px_rgba(0,0,0,0.45)] th-subtle-scrollbar"
      >
        <button
          ref={closeBtnRef}
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-[18px] left-[22px] z-20 bg-transparent border-0 p-0 text-[#FFFFFF] text-[18px] leading-none font-normal cursor-pointer hover:opacity-70 transition-opacity focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-white focus-visible:outline-offset-4"
        >
          ✕
        </button>

        {/* Top Full-Bleed Curatorial Photograph */}
        <div className="th-photo-scrim h-[min(410px,46vh)] w-full overflow-hidden">
          <img
            src={contactPortrait}
            alt="Tove Heritage Direct Curatorial Contact"
            loading="eager"
            decoding="async"
            className="w-full h-full object-cover object-top grayscale block"
          />
        </div>

        {/* Bottom Centered Pure White Panel */}
        <div className="th-keep-light bg-[#FFFFFF] text-[#000000] text-center px-7 pt-[44px] pb-[52px]">
          <h3
            id="contact-modal-title"
            className="font-normal text-[clamp(17px,2vw,22px)] leading-[1.5] tracking-[0.02em] text-[#000000] m-0 mb-[40px]"
          >
            CONTACT ME AND ASK ME
            <br />
            ANYTHING DIRECTLY.
          </h3>

          <a
            href="mailto:zufarromeo@toveheritage.org"
            className="block text-[#000000] no-underline text-[clamp(15px,1.4vw,17px)] mb-[24px] last:mb-0 hover:opacity-70 transition-opacity focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#000000] focus-visible:outline-offset-4"
          >
            zufarromeo@toveheritage.org
          </a>
          <a
            href="tel:+6288226332361"
            className="block text-[#000000] no-underline text-[clamp(15px,1.4vw,17px)] mb-[24px] last:mb-0 hover:opacity-70 transition-opacity focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#000000] focus-visible:outline-offset-4"
          >
            +62-882-2633-2361 (Telp.)
          </a>
          <a
            href="https://t.me/zufarromeo"
            target="_blank"
            rel="noopener noreferrer"
            className="block text-[#000000] no-underline text-[clamp(15px,1.4vw,17px)] mb-[24px] last:mb-0 hover:opacity-70 transition-opacity focus:outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#000000] focus-visible:outline-offset-4"
          >
            @zufarromeo (Telegram)
          </a>
        </div>
      </div>
    </div>,
    document.body
  )
}
