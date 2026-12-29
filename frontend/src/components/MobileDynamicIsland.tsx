import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { MoreHorizontal, X, type LucideIcon } from 'lucide-react'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { FAST_MUSEUM_TRANSITION } from '../utils/motion'

export interface DynamicIslandNavItem {
  id: string
  label: string
  icon: LucideIcon
  to?: string
  active: boolean
  badge?: number
  onClick?: () => void
  onPrefetch?: () => void
}

interface MobileDynamicIslandProps {
  items: DynamicIslandNavItem[]
  layoutId: string
  ariaLabel?: string
  expandButtonLabel?: string
  hidden?: boolean
  renderExpanded?: (close: () => void) => ReactNode
}

const ISLAND_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.8,
}

export default function MobileDynamicIsland({
  items,
  layoutId,
  ariaLabel = 'Mobile bottom navigation',
  expandButtonLabel = 'More options',
  hidden = false,
  renderExpanded,
}: MobileDynamicIslandProps) {
  const { pathname } = useLocation()
  const [expandedState, setExpandedState] = useState<{ open: boolean; path: string }>({
    open: false,
    path: pathname,
  })

  const hasSecondaryMenu = Boolean(renderExpanded)
  const isExpanded =
    hasSecondaryMenu && !hidden && expandedState.open && expandedState.path === pathname

  useBodyScrollLock(isExpanded)

  const toggleExpanded = () => {
    setExpandedState((prev) => ({
      open: !(prev.open && prev.path === pathname),
      path: pathname,
    }))
  }

  const closeExpanded = () => {
    setExpandedState({ open: false, path: pathname })
  }

  useEffect(() => {
    if (!isExpanded) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpandedState({ open: false, path: pathname })
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isExpanded, pathname])

  if (hidden) {
    return null
  }

  const islandTree = (
    <>
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={closeExpanded}
            className="md:hidden fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] overflow-hidden overscroll-none"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <nav
        aria-label={ariaLabel}
        className="md:hidden fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 w-max max-w-[calc(100vw-2rem)]"
      >
        <motion.div
          layout
          transition={ISLAND_SPRING}
          className={`bg-neutral-950/85 backdrop-blur-xl border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.88)] overflow-hidden ${
            isExpanded
              ? 'w-[min(calc(100vw-2rem),360px)] rounded-3xl p-2'
              : 'rounded-full p-1.5'
          }`}
        >
          <AnimatePresence initial={false}>
            {isExpanded && renderExpanded && (
              <motion.div
                key="island-expanded-drawer"
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={FAST_MUSEUM_TRANSITION}
                data-lenis-prevent
                className="px-2 pt-1.5 pb-3 mb-2 border-b border-white/10 max-h-[60dvh] overflow-y-auto overscroll-contain"
              >
                {renderExpanded(closeExpanded)}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex items-center justify-between gap-0.5 sm:gap-1">
            <div className="flex items-center gap-0.5 sm:gap-1 min-w-0">
              {items.map((item) => {
                const Icon = item.icon
                const content = (
                  <>
                    {item.active && (
                      <motion.span
                        layoutId={layoutId}
                        transition={{
                          type: 'spring',
                          stiffness: 440,
                          damping: 32,
                          mass: 0.7,
                        }}
                        className="absolute inset-0 rounded-full bg-white shadow-sm"
                      />
                    )}
                    <span
                      className={`relative z-10 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                        item.active
                          ? 'text-black font-medium'
                          : 'text-[#A3A3A3] hover:text-white font-light'
                      }`}
                    >
                      <span className="relative inline-flex">
                        <Icon className="w-4 h-4 stroke-[1.75]" />
                        {typeof item.badge === 'number' && item.badge > 0 && (
                          <span
                            className={`absolute -top-1 -right-2 min-w-[14px] h-[14px] px-0.5 rounded-full text-[8px] font-mono font-semibold flex items-center justify-center leading-none ${
                              item.active
                                ? 'bg-black text-white'
                                : 'bg-white text-black'
                            }`}
                          >
                            {item.badge > 9 ? '9+' : item.badge}
                          </span>
                        )}
                      </span>
                      <span className="text-[9px] leading-none tracking-normal sm:tracking-[0.03em] whitespace-nowrap">
                        {item.label}
                      </span>
                    </span>
                  </>
                )

                const baseClass =
                  'relative flex items-center justify-center rounded-full px-2 sm:px-3.5 py-2 min-w-[48px] sm:min-w-[60px] cursor-pointer select-none'

                if (item.to) {
                  return (
                    <Link
                      key={item.id}
                      to={item.to}
                      onMouseEnter={item.onPrefetch}
                      onFocus={item.onPrefetch}
                      onClick={() => {
                        item.onClick?.()
                        closeExpanded()
                      }}
                      className={baseClass}
                      aria-current={item.active ? 'page' : undefined}
                    >
                      {content}
                    </Link>
                  )
                }

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      item.onClick?.()
                      closeExpanded()
                    }}
                    className={baseClass}
                    aria-current={item.active ? 'page' : undefined}
                  >
                    {content}
                  </button>
                )
              })}
            </div>

            {hasSecondaryMenu && (
              <>
                <span className="w-px h-6 bg-white/15 mx-0.5 shrink-0" aria-hidden="true" />
                <button
                  type="button"
                  onClick={toggleExpanded}
                  aria-label={isExpanded ? 'Close extra options' : expandButtonLabel}
                  aria-expanded={isExpanded}
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    isExpanded
                      ? 'bg-white text-black'
                      : 'bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  {isExpanded ? (
                    <X className="w-4 h-4 stroke-[1.75]" />
                  ) : (
                    <MoreHorizontal className="w-4 h-4 stroke-[1.75]" />
                  )}
                </button>
              </>
            )}
          </div>
        </motion.div>
      </nav>
    </>
  )

  return typeof document !== 'undefined' ? createPortal(islandTree, document.body) : islandTree
}
