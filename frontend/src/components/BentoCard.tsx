import type { ReactNode } from 'react'

interface BentoCardProps {
  children: ReactNode
  className?: string
}

export default function BentoCard({ children, className = '' }: BentoCardProps) {
  return (
    <div
      className={`bg-[#0A0A0A] border border-[#222222] hover:border-[#555555] transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${className}`}
    >
      {children}
    </div>
  )
}
