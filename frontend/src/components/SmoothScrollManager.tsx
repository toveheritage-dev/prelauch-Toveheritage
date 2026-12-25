import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import Lenis from 'lenis'
import { registerSmoothScrollController } from '../hooks/useBodyScrollLock'
import {
  gsap,
  ScrollTrigger,
  prefersReducedMotion,
  registerMotionPlugins,
} from '../utils/motion'

registerMotionPlugins()

export default function SmoothScrollManager() {
  const { pathname } = useLocation()
  const lenisRef = useRef<Lenis | null>(null)

  useEffect(() => {
    if (prefersReducedMotion()) {
      return
    }

    const lenis = new Lenis({
      duration: 1.25,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      touchMultiplier: 1.2,
    })

    lenisRef.current = lenis

    registerSmoothScrollController({
      stop: () => {
        lenis.stop()
      },
      startAndSync: (scrollY: number) => {
        lenis.resize()
        lenis.start()
        lenis.scrollTo(scrollY, { immediate: true, force: true })
      },
    })

    const handleScroll = () => {
      ScrollTrigger.update()
    }
    lenis.on('scroll', handleScroll)

    const updateTicker = (time: number) => {
      lenis.raf(time * 1000)
    }

    gsap.ticker.add(updateTicker)
    gsap.ticker.lagSmoothing(0)

    return () => {
      registerSmoothScrollController(null)
      gsap.ticker.remove(updateTicker)
      lenis.off('scroll', handleScroll)
      lenis.destroy()
      lenisRef.current = null
    }
  }, [])

  useEffect(() => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true })
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }

    const rafId = window.requestAnimationFrame(() => {
      ScrollTrigger.refresh()
    })

    return () => {
      window.cancelAnimationFrame(rafId)
    }
  }, [pathname])

  return null
}
