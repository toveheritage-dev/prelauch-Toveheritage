import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Menu, X, type LucideIcon } from 'lucide-react'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { FAST_MUSEUM_TRANSITION } from '../utils/motion'
import { useTheme } from '../context/useTheme'
import ThemeToggleSwitch from './ThemeToggleSwitch'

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
  layoutId?: string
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
  ariaLabel = 'Mobile bottom navigation',
  expandButtonLabel = 'Open navigation menu',
  hidden = false,
  renderExpanded,
}: MobileDynamicIslandProps) {
  const { pathname } = useLocation()
  const { theme } = useTheme()
  const isDark = theme === 'dark'
  const [expandedState, setExpandedState] = useState<{ open: boolean; path: string }>({
    open: false,
    path: pathname,
  })

  const isExpanded = !hidden && expandedState.open && expandedState.path === pathname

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

  if (hidden || items.length === 0) {
    return null
  }

  const activeItem = items.find((item) => item.active) ?? items[0]
  const ActiveIcon = activeItem.icon
  const totalUnreadBadges = items.reduce((sum, item) => sum + (item.badge || 0), 0)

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
            className="th-modal-backdrop md:hidden fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] overflow-hidden overscroll-none"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <nav
        aria-label={ariaLabel}
        style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
        className="md:hidden fixed left-1/2 -translate-x-1/2 z-50 w-max max-w-[calc(100vw-2rem)]"
      >
        <motion.div
          layout
          transition={ISLAND_SPRING}
          className={`th-island-surface bg-[#121212]/95 backdrop-blur-xl border border-white/15 shadow-2xl overflow-hidden ${
            isExpanded
              ? 'w-[min(calc(100vw-2rem),340px)] rounded-2xl p-2'
              : 'rounded-full h-[50px] px-2 flex items-center'
          }`}
        >
          <AnimatePresence initial={false}>
            {isExpanded && (
              <motion.div
                key="island-expanded-menu"
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={FAST_MUSEUM_TRANSITION}
                data-lenis-prevent
                className="pb-2.5 mb-2 border-b border-white/10 max-h-[62dvh] overflow-y-auto overscroll-contain space-y-1"
              >
                {items.map((item) => {
                  const Icon = item.icon
                  const rowClass = `w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                    item.active
                      ? 'bg-white/10 text-white font-medium'
                      : 'text-[#B5B5B5] hover:bg-white/5 hover:text-white font-light'
                  }`

                  const inner = (
                    <>
                      <span className="inline-flex items-center gap-3 min-w-0">
                        <Icon className="w-4 h-4 shrink-0 stroke-[1.75]" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.badge === 'number' && item.badge > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-white text-black text-[10px] font-mono font-semibold flex items-center justify-center leading-none shrink-0">
                          {item.badge > 9 ? '9+' : item.badge}
                        </span>
                      )}
                    </>
                  )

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
                        className={rowClass}
                        aria-current={item.active ? 'page' : undefined}
                      >
                        {inner}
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
                      className={rowClass}
                      aria-current={item.active ? 'page' : undefined}
                    >
                      {inner}
                    </button>
                  )
                })}

                {renderExpanded && (
                  <div className="pt-2 mt-2 border-t border-white/10">
                    {renderExpanded(closeExpanded)}
                  </div>
                )}

                <div className="pt-2 mt-2 border-t border-white/10">
                  <div className="w-full flex items-center justify-between gap-3 px-3.5 py-2">
                    <div className="flex items-center gap-2.5 font-mono text-[10.5px] uppercase tracking-[0.18em]">
                      <span style={{ color: isDark ? '#A0A0A0' : '#555555' }}>THEME</span>
                      <span className="opacity-35">·</span>
                      <span style={{ color: isDark ? '#F2F2F2' : '#0B0B0B' }}>
                        {isDark ? 'DARK' : 'LIGHT'}
                      </span>
                    </div>
                    <ThemeToggleSwitch />
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Collapsed Anchor Bar: Active Route Icon + Label | Divider | Burger / X */}
          <div className="flex items-center justify-between gap-2 w-full">
            <button
              type="button"
              onClick={toggleExpanded}
              aria-label={`Current page: ${activeItem.label}. ${
                isExpanded ? 'Close navigation menu' : expandButtonLabel
              }`}
              aria-expanded={isExpanded}
              className="flex items-center gap-2.5 pl-2.5 pr-1.5 py-1.5 text-white min-w-0 flex-1 text-left cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-white focus-visible:outline-offset-2 rounded-full"
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={activeItem.id}
                  initial={{ opacity: 0, y: 4, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.9 }}
                  transition={{ duration: 0.18 }}
                  className="inline-flex items-center gap-2.5 min-w-0"
                >
                  <span className="relative inline-flex shrink-0">
                    <ActiveIcon className="w-4 h-4 stroke-[1.75]" />
                    {totalUnreadBadges > 0 && !isExpanded && (
                      <span className="absolute -top-1 -right-1.5 w-2 h-2 rounded-full bg-white" />
                    )}
                  </span>
                  <span className="text-[11px] uppercase tracking-[0.1em] font-medium whitespace-nowrap truncate max-w-[140px]">
                    {activeItem.label}
                  </span>
                </motion.span>
              </AnimatePresence>
            </button>

            <span className="w-px h-5 bg-white/15 shrink-0" aria-hidden="true" />

            <button
              type="button"
              onClick={toggleExpanded}
              aria-label={isExpanded ? 'Close navigation menu' : expandButtonLabel}
              aria-expanded={isExpanded}
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-white hover:bg-white/10 transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-white focus-visible:outline-offset-2 cursor-pointer"
            >
              {isExpanded ? (
                <X className="w-4 h-4 stroke-[1.75]" />
              ) : (
                <Menu className="w-4 h-4 stroke-[1.75]" />
              )}
            </button>
          </div>
        </motion.div>
      </nav>
    </>
  )

  return typeof document !== 'undefined' ? createPortal(islandTree, document.body) : islandTree
}
