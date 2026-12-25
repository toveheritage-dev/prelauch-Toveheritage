import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { useGSAP } from '@gsap/react'

let pluginsRegistered = false

export function registerMotionPlugins(): void {
  if (pluginsRegistered) return
  gsap.registerPlugin(ScrollTrigger, useGSAP)
  pluginsRegistered = true
}

export const MUSEUM_EASE = [0.22, 1, 0.36, 1] as const

export const MUSEUM_TRANSITION = {
  duration: 0.75,
  ease: MUSEUM_EASE,
} as const

export const FAST_MUSEUM_TRANSITION = {
  duration: 0.55,
  ease: MUSEUM_EASE,
} as const

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export { gsap, ScrollTrigger, useGSAP }
