import { Link } from 'react-router-dom'

interface EditorialLinkProps {
  to: string
  children: string
  className?: string
  onMouseEnter?: () => void
  onFocus?: () => void
}

export default function EditorialLink({
  to,
  children,
  className = '',
  onMouseEnter,
  onFocus,
}: EditorialLinkProps) {
  return (
    <Link
      to={to}
      onMouseEnter={onMouseEnter}
      onFocus={onFocus}
      className={`editorial-underline text-xs md:text-[13px] font-light tracking-[0.14em] uppercase text-white hover:opacity-85 transition-opacity duration-300 ${className}`}
    >
      {children}
    </Link>
  )
}
