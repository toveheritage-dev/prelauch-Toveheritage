import { Link } from 'react-router-dom'
import ToveMonogram from './ToveMonogram'

export default function Footer() {
  return (
    <footer className="w-full bg-white text-black pt-10 pb-24 md:py-12 flex items-center justify-center border-t border-[#E5E5E5]">
      <Link
        to="/"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        className="hover:opacity-75 transition-opacity duration-200"
        aria-label="Tove Heritage Home"
      >
        <ToveMonogram className="w-8 h-10 md:w-10 md:h-12" color="#000000" />
      </Link>
    </footer>
  )
}
