import { useEffect } from 'react'

interface SmoothScrollController {
  stop: () => void
  startAndSync: (scrollY: number) => void
}

let smoothController: SmoothScrollController | null = null
let activeLockCount = 0
let lockedScrollY = 0
let savedStyles: {
  htmlOverflow: string
  htmlOverscrollBehavior: string
  htmlScrollBehavior: string
  bodyOverflow: string
  bodyOverscrollBehavior: string
  bodyPosition: string
  bodyTop: string
  bodyLeft: string
  bodyRight: string
  bodyWidth: string
  bodyPaddingRight: string
} | null = null

export function registerSmoothScrollController(
  controller: SmoothScrollController | null
): void {
  smoothController = controller
}

function acquireScrollLock(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return

  if (activeLockCount === 0) {
    const html = document.documentElement
    const body = document.body

    lockedScrollY =
      window.scrollY || window.pageYOffset || html.scrollTop || body.scrollTop || 0

    // Stop Lenis before fixing body so wheel/touch listeners do not fight the lock
    smoothController?.stop()

    const scrollbarWidth = window.innerWidth - html.clientWidth

    savedStyles = {
      htmlOverflow: html.style.overflow,
      htmlOverscrollBehavior: html.style.overscrollBehavior,
      htmlScrollBehavior: html.style.scrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscrollBehavior: body.style.overscrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      bodyPaddingRight: body.style.paddingRight,
    }

    if (scrollbarWidth > 0) {
      const computedPadRight =
        parseFloat(window.getComputedStyle(body).paddingRight || '0') || 0
      body.style.paddingRight = `${computedPadRight + scrollbarWidth}px`
      html.style.setProperty('--scrollbar-comp', `${scrollbarWidth}px`)
    }

    html.style.overflow = 'hidden'
    html.style.overscrollBehavior = 'none'

    body.classList.add('modal-open')
    body.style.position = 'fixed'
    body.style.top = `-${lockedScrollY}px`
    body.style.left = '0'
    body.style.right = '0'
    body.style.width = '100%'
    body.style.overflow = 'hidden'
    body.style.overscrollBehavior = 'none'
  }

  activeLockCount += 1
}

function releaseScrollLock(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  if (activeLockCount <= 0) return

  activeLockCount -= 1
  if (activeLockCount === 0 && savedStyles) {
    const html = document.documentElement
    const body = document.body
    const restoreY = lockedScrollY

    body.classList.remove('modal-open')
    html.style.overflow = savedStyles.htmlOverflow
    html.style.overscrollBehavior = savedStyles.htmlOverscrollBehavior
    html.style.scrollBehavior = 'auto'

    body.style.overflow = savedStyles.bodyOverflow
    body.style.overscrollBehavior = savedStyles.bodyOverscrollBehavior
    body.style.position = savedStyles.bodyPosition
    body.style.top = savedStyles.bodyTop
    body.style.left = savedStyles.bodyLeft
    body.style.right = savedStyles.bodyRight
    body.style.width = savedStyles.bodyWidth
    body.style.paddingRight = savedStyles.bodyPaddingRight
    html.style.removeProperty('--scrollbar-comp')

    // Force synchronous reflow so document.documentElement.scrollHeight & Lenis limit update before scroll restoration
    void html.offsetHeight

    window.scrollTo({ top: restoreY, left: 0, behavior: 'auto' })
    html.style.scrollBehavior = savedStyles.htmlScrollBehavior
    savedStyles = null

    smoothController?.startAndSync(restoreY)
  }
}

/**
 * Locks background viewport & alternate scroll containers while `isOpen` is true
 * using a reference counter so stacked modals/drawers stay fixed and closing
 * restores exact scroll position without page jump or layout shift.
 */
export function useBodyScrollLock(isOpen: boolean): void {
  useEffect(() => {
    if (!isOpen) return
    acquireScrollLock()
    return () => {
      releaseScrollLock()
    }
  }, [isOpen])
}
