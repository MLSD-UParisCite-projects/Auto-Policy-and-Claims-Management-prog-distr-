import { useEffect, useRef, useState } from 'react'

const prefersReducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function useCountUp(target: number | undefined, duration = 450): number | undefined {
  const [shown, setShown] = useState(target)
  const current = useRef(target)

  useEffect(() => {
    if (target === undefined) return
    const from = current.current
    if (from === undefined || prefersReducedMotion() || from === target) {
      current.current = target
      setShown(target)
      return
    }
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration)
      const eased = 1 - (1 - progress) ** 3
      const value = from + (target - from) * eased
      current.current = value
      setShown(value)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])

  return shown
}
