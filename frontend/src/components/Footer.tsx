import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'
import toveFooterEye from '../assets/tove-footer-eye.jpg'
import toveFooterMask from '../assets/tove-footer-mask.png'
import { observeSlowRevealElements } from '../utils/publicEditorialScroll'
import '../styles/publicEditorial.css'

interface FooterProps {
  fullScreen?: boolean
}

export default function Footer({ fullScreen = false }: FooterProps) {
  const footerRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    return observeSlowRevealElements([footerRef.current])
  }, [])

  const footerLinkClass =
    'inline-flex items-center gap-3.5 text-white no-underline text-[18px] leading-none font-normal uppercase tracking-[0.04em] hover:opacity-70 transition-opacity focus-visible:outline focus-visible:outline-1 focus-visible:outline-white focus-visible:outline-offset-4'

  return (
    <footer
      ref={footerRef}
      className={`th-pub-scope th-pub-rv bg-[#0B0B0B] text-white border-t-0 px-[clamp(24px,4.6vw,60px)] ${
        fullScreen
          ? 'min-h-[100dvh] flex flex-col justify-center py-20 pb-[max(7rem,calc(6rem+env(safe-area-inset-bottom)))] md:py-24'
          : 'pt-[clamp(64px,7vw,96px)] pb-[max(clamp(96px,11vw,160px),calc(7rem+env(safe-area-inset-bottom)))] md:pb-[clamp(96px,11vw,160px)]'
      }`}
    >
      <div className="th-pub-foot-grid">
        {/* Left Column: Social & Official Vertical Links */}
        <div className="th-pub-foot-nav-wrap">
          <ul className="grid gap-[18px] m-0 p-0 list-none">
            <li>
              <a
                href="https://x.com/toveheritage"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Tove Heritage on X"
                className={footerLinkClass}
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="w-5 h-5 shrink-0 fill-current"
                >
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
                <span>X</span>
              </a>
            </li>
            <li>
              <a
                href="https://www.instagram.com/toveheritage/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Tove Heritage on Instagram"
                className={footerLinkClass}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="w-5 h-5 shrink-0"
                >
                  <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                  <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                  <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                </svg>
                <span>IG</span>
              </a>
            </li>
            <li>
              <Link
                to="/"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className={footerLinkClass}
              >
                <Compass className="w-5 h-5 shrink-0 stroke-[1.75]" aria-hidden="true" />
                <span>Official</span>
              </Link>
            </li>
          </ul>
        </div>

        {/* Center Column: Abstract Eye Photo Masked with Tove Heritage Cutout */}
        <div className="th-pub-foot-art">
          <div
            className="th-pub-eye-box"
            style={{ backgroundImage: `url(${toveFooterEye})` }}
            role="img"
            aria-label="Tove Heritage logo cut out over an abstract eye photograph"
          >
            <div
              className="th-pub-eye-veil"
              style={{
                maskImage: `url(${toveFooterMask})`,
                WebkitMaskImage: `url(${toveFooterMask})`,
              }}
            />
          </div>
        </div>

        {/* Right Column: Gallery Address & Lowercase Direct Email */}
        <div className="th-pub-foot-right grid gap-[18px] text-[clamp(14px,1.2vw,17px)] uppercase tracking-[0.02em] leading-[1.5]">
          <address className="not-italic m-0">
            Ship’s Cabin Gallery
            <br />
            Jakarta, Indonesia
          </address>
          <a
            href="mailto:zufarromeo@toveheritage.org"
            className="normal-case text-white no-underline hover:opacity-70 transition-opacity focus-visible:outline focus-visible:outline-1 focus-visible:outline-white focus-visible:outline-offset-4"
          >
            zufarromeo@toveheritage.org
          </a>
        </div>
      </div>
    </footer>
  )
}
