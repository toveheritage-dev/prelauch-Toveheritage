import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Menu, X } from 'lucide-react'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import ToveMonogram from './ToveMonogram'
import { FAST_MUSEUM_TRANSITION, MUSEUM_EASE } from '../utils/motion'

interface MobileDynamicIslandProps {
  brandLabel?: string
  activeLabel: string
  statusDot?: 'connected' | 'warning' | 'idle'
  statusText?: string | null
  ariaLabel?: string
  children: (close: () => void) => ReactNode
}

export default function MobileDynamicIsland({
  brandLabel = 'TOVE HERITAGE',
  activeLabel,
  statusDot = 'idle',
  statusText,
  ariaLabel = 'Toggle navigation menu',
  children,
}: MobileDynamicIslandProps) {
  const { pathname } = useLocation()
  const [openState, setOpenState] = useState<{ open: boolean; path: string }>({
    open: false,
    path: pathname,
  })

  const isOpen = openState.open && openState.path === pathname

  useBodyScrollLock(isOpen)

  const toggleOpen = () => {
    setOpenState((prev) => ({
      open: !(prev.open && prev.path === pathname),
      path: pathname,
    }))
  }

  const closeMenu = () => {
    setOpenState({ open: false, path: pathname })
  }

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenState({ open: false, path: pathname })
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, pathname])

  const dotColor =
    statusDot === 'connected'
      ? 'bg-emerald-400'
      : statusDot === 'warning'
        ? 'bg-amber-400'
        : 'bg-[#525252]'

  const islandTree = (
    <>
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: MUSEUM_EASE }}
            onClick={closeMenu}
            className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-[3px] overflow-hidden overscroll-none"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <div className="md:hidden fixed bottom-[max(1rem,env(safe-area-inset-bottom))] inset-x-0 z-50 px-4 flex justify-center pointer-events-none">
        <motion.div
          layout
          transition={{ duration: 0.45, ease: MUSEUM_EASE }}
          className={`pointer-events-auto border backdrop-blur-2xl overflow-hidden shadow-[0_18px_50px_rgba(0,0,0,0.92)] ${
            isOpen
              ? 'w-full max-w-[360px] rounded-[28px] bg-[#090909]/95 border-[#2E2E2E]'
              : 'rounded-full bg-[#0A0A0A]/92 border-[#2A2A2A]'
          }`}
        >
          <AnimatePresence initial={false}>
            {isOpen && (
              <motion.div
                key="island-panel"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={FAST_MUSEUM_TRANSITION}
                data-lenis-prevent
                className="px-5 pt-5 pb-3 max-h-[68vh] overflow-y-auto overscroll-contain"
              >
                {children(closeMenu)}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Anchored Bottom Dynamic Island Trigger Bar */}
          <div
            className={`flex items-center justify-between gap-3 ${
              isOpen
                ? 'px-4 py-3 border-t border-[#1A1A1A] bg-[#060606]/90'
                : 'pl-4 pr-2 py-2'
            }`}
          >
            <button
              type="button"
              onClick={toggleOpen}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
              aria-label={ariaLabel}
              aria-expanded={isOpen}
            >
              <ToveMonogram
                className="w-3.5 h-4 shrink-0"
                color={isOpen ? '#FFFFFF' : '#D4D4D4'}
              />
              <span className="text-[10px] uppercase tracking-[0.18em] text-white font-light truncate max-w-[140px]">
                {isOpen ? brandLabel : activeLabel}
              </span>

              {!isOpen && (
                <>
                  <span className="w-px h-3.5 bg-[#262626] shrink-0" />
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-mono text-[#A3A3A3] shrink-0">
                    <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
                    <span>{statusText || 'MENU'}</span>
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={toggleOpen}
              aria-label={isOpen ? 'Close navigation menu' : ariaLabel}
              aria-expanded={isOpen}
              className="w-8 h-8 rounded-full bg-white text-black flex items-center justify-center shrink-0 hover:bg-[#E5E5E5] active:scale-95 transition-all cursor-pointer"
            >
              {isOpen ? (
                <X className="w-4 h-4 stroke-[1.75]" />
              ) : (
                <Menu className="w-4 h-4 stroke-[1.75]" />
              )}
            </button>
          </div>
        </motion.div>
      </div>
    </>
  )

  return typeof document !== 'undefined' ? createPortal(islandTree, document.body) : islandTree
}
