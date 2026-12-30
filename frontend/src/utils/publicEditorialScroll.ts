function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/**
 * Smoothly scrolls to a target element ID using a 1400ms ease-in-out cubic curve
 * with an 88px top offset matching the slim public header. Respects prefers-reduced-motion automatically.
 */
export function slowScrollToElementId(id: string, durationMs = 1400, offsetPx = 88): boolean {
  if (typeof window === 'undefined' || !id) return false
  const el = document.getElementById(id)
  if (!el) return false

  const targetY = Math.max(0, el.getBoundingClientRect().top + window.scrollY - offsetPx)

  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    window.scrollTo(0, targetY)
    return true
  }

  const startY = window.scrollY
  const distance = targetY - startY
  let startTime: number | null = null
  const prevBehavior = document.documentElement.style.scrollBehavior
  document.documentElement.style.scrollBehavior = 'auto'

  const step = (timestamp: number) => {
    if (startTime === null) startTime = timestamp
    const progress = Math.min((timestamp - startTime) / durationMs, 1)
    window.scrollTo(0, startY + distance * easeInOutCubic(progress))
    if (progress < 1) {
      window.requestAnimationFrame(step)
    } else {
      document.documentElement.style.scrollBehavior = prevBehavior
    }
  }

  window.requestAnimationFrame(step)
  return true
}

/**
 * Attaches an IntersectionObserver (threshold 0.04, trigger once) to `.th-pub-rv`
 * elements within `root` (or on `root` itself) and returns a cleanup callback.
 */
export function observeSlowRevealElements(elements: Array<HTMLElement | null>): () => void {
  const validElements = elements.filter((el): el is HTMLElement => Boolean(el))
  if (validElements.length === 0 || typeof window === 'undefined') {
    return () => {}
  }

  const prefersReduced =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
    typeof IntersectionObserver === 'undefined'

  if (prefersReduced) {
    validElements.forEach((el) => el.classList.add('th-pub-in'))
    return () => {}
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('th-pub-in')
          observer.unobserve(entry.target)
        }
      }
    },
    { threshold: 0.04 }
  )

  validElements.forEach((el) => {
    const rect = el.getBoundingClientRect()
    if (rect.top < window.innerHeight * 0.96) {
      el.classList.add('th-pub-in')
    } else {
      observer.observe(el)
    }
  })

  return () => observer.disconnect()
}
