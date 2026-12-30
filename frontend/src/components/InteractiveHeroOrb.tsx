import { useRef, useState } from 'react'
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from 'framer-motion'

export default function InteractiveHeroOrb() {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const shouldReduceMotion = useReducedMotion()
  const [isHovered, setIsHovered] = useState(false)
  const [isPressed, setIsPressed] = useState(false)

  const targetX = useMotionValue(0)
  const targetY = useMotionValue(0)
  const spotTargetX = useMotionValue(42)
  const spotTargetY = useMotionValue(36)

  const springConfig = { stiffness: 120, damping: 22, mass: 0.75 }
  const orbX = useSpring(targetX, springConfig)
  const orbY = useSpring(targetY, springConfig)
  const ringX = useSpring(useMotionValue(0), { stiffness: 85, damping: 24, mass: 0.9 })
  const ringY = useSpring(useMotionValue(0), { stiffness: 85, damping: 24, mass: 0.9 })

  const spotX = useSpring(spotTargetX, { stiffness: 130, damping: 24 })
  const spotY = useSpring(spotTargetY, { stiffness: 130, damping: 24 })

  const specularOverlay = useMotionTemplate`radial-gradient(circle at ${spotX}% ${spotY}%, rgba(255, 255, 255, 0.24) 0%, rgba(255, 255, 255, 0.08) 28%, rgba(255, 255, 255, 0) 62%)`
  const auraGlow = useMotionTemplate`radial-gradient(circle at ${spotX}% ${spotY}%, var(--hero-aura-core) 0%, var(--hero-aura-mid) 44%, transparent 72%)`

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (shouldReduceMotion || !containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    if (!rect.width || !rect.height) return

    const normX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)
    const normY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)
    const clampedX = Math.max(-1, Math.min(1, normX))
    const clampedY = Math.max(-1, Math.min(1, normY))

    targetX.set(clampedX * 20)
    targetY.set(clampedY * 20)
    ringX.set(clampedX * 10)
    ringY.set(clampedY * 10)
    spotTargetX.set(42 + clampedX * 18)
    spotTargetY.set(36 + clampedY * 18)
  }

  const handlePointerLeave = () => {
    setIsHovered(false)
    setIsPressed(false)
    if (shouldReduceMotion) return
    targetX.set(0)
    targetY.set(0)
    ringX.set(0)
    ringY.set(0)
    spotTargetX.set(42)
    spotTargetY.set(36)
  }

  const targetScale = shouldReduceMotion
    ? 1
    : isPressed
      ? 0.965
      : isHovered
        ? 1.035
        : 1

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative w-full min-h-[100dvh] flex items-center justify-center overflow-hidden pt-[58px] md:pt-[76px] px-6 select-none"
    >
      {/* Ambient Radial Field adapting to Dark / Light Theme */}
      <motion.div
        aria-hidden="true"
        style={{ background: auraGlow }}
        className="pointer-events-none absolute inset-0 opacity-90 transition-opacity duration-500"
      />

      {/* Secondary Outer Concentric Orbit Hairline */}
      <motion.div
        aria-hidden="true"
        style={
          shouldReduceMotion
            ? undefined
            : { x: ringX, y: ringY }
        }
        animate={{
          scale: shouldReduceMotion ? 1 : isHovered ? 1.04 : 1,
          opacity: isHovered ? 0.65 : 0.35,
        }}
        transition={{ type: 'spring', stiffness: 120, damping: 20 }}
        className="pointer-events-none absolute w-[min(78vw,460px)] sm:w-[min(64vw,540px)] lg:w-[min(44vw,600px)] aspect-square rounded-full border border-[var(--hero-ring-border)]"
      />

      {/* Primary Interactive Black Monochrome Orb */}
      <motion.button
        type="button"
        aria-label="Tove Heritage interactive sculptural emblem"
        onPointerEnter={() => setIsHovered(true)}
        onPointerLeave={() => {
          setIsHovered(false)
          setIsPressed(false)
        }}
        onPointerDown={() => setIsPressed(true)}
        onPointerUp={() => setIsPressed(false)}
        onPointerCancel={() => setIsPressed(false)}
        style={
          shouldReduceMotion
            ? undefined
            : {
                x: orbX,
                y: orbY,
              }
        }
        animate={{ scale: targetScale }}
        transition={{ type: 'spring', stiffness: 190, damping: 22, mass: 0.7 }}
        className={`th-hero-orb-button relative z-[2] w-[min(62vw,340px)] sm:w-[min(48vw,400px)] lg:w-[min(32vw,440px)] aspect-square rounded-full cursor-pointer focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-8 focus-visible:outline-[var(--text-primary)] ${
          isHovered ? 'is-hovered' : ''
        } ${isPressed ? 'is-pressed' : ''}`}
      >
        {/* Sculptural Obsidian Sphere Core */}
        <span
          aria-hidden="true"
          className="th-hero-orb-core absolute inset-0 rounded-full block"
        />

        {/* Cursor-Tracking Specular Highlight */}
        <motion.span
          aria-hidden="true"
          style={{ background: specularOverlay }}
          className="absolute inset-0 rounded-full pointer-events-none block"
        />

        {/* Rim Light Specular Ring */}
        <span
          aria-hidden="true"
          className="th-hero-orb-rim absolute inset-0 rounded-full pointer-events-none block transition-opacity duration-300"
          style={{ opacity: isHovered || isPressed ? 1 : 0.65 }}
        />

        {/* Inner Architectural Latitude Hairline */}
        <span
          aria-hidden="true"
          className="absolute inset-[14%] rounded-full border border-white/[0.06] pointer-events-none block"
        />
      </motion.button>
    </div>
  )
}
