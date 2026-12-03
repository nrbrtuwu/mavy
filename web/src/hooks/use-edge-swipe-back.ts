import { useEffect, useRef, type RefObject } from "react"

/** Touch must start this close to the left edge (px). */
const EDGE = 30
/** Sideways travel (px) before the swipe takes over from scrolling (hysteresis). */
const SLOP = 10
/** Commit when the projected resting point passes this share of the width. */
const COMMIT = 0.5
/** A finger still this long (ms) before lifting has no release velocity. */
const STILL = 60
/** iOS scroll deceleration rate, used to project where a flick would come to rest. */
const DECELERATION = 0.998

/**
 * Swipe right from the left edge = Back, like iOS. Only in the iPhone/iPad home-screen app
 * (navigator.standalone): iOS has no swipe-back there. In Safari itself and on Android the
 * browser or system already does Back via history, so this stays off to avoid going back twice.
 *
 * The screen's box (`target`) follows the finger 1:1. On release the finger's velocity is
 * projected forward: a short fast flick goes back as well as a long slow drag. The box then
 * springs out (Back) or home (cancel), starting at the finger's speed, and can be caught again
 * mid-flight. After Back the next screen fades in where the box was.
 */
export function useEdgeSwipeBack(
  target: RefObject<HTMLElement | null>,
  enabled: boolean,
  onBack: () => void,
) {
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled

  useEffect(() => {
    let tracking: {
      startX: number
      startY: number
      /** Box offset when the finger landed (non-zero when caught mid-spring). */
      from: number
      locked: boolean
      history: { x: number; t: number }[]
    } | null = null
    let x = 0 // current offset of the box (px)
    let spring: Spring | null = null

    const el = () => target.current
    const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches

    const paint = () => {
      const box = el()
      if (!box) return
      const w = box.clientWidth || 1
      box.style.transform = x === 0 ? "" : `translate3d(${x}px,0,0)`
      // A slight fade as it leaves, so the background shows through like a screen beneath.
      box.style.opacity = x === 0 ? "" : String(1 - 0.35 * Math.min(1, Math.max(0, x) / w))
    }

    const onStart = (e: TouchEvent) => {
      const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
      const t = e.touches[0]
      if (!standalone || !enabledRef.current || e.touches.length !== 1 || !t) return
      // Grab the box mid-flight anywhere on it; otherwise only from the very left edge.
      if (!spring && t.clientX > EDGE) return
      if (spring) {
        spring.stop()
        spring = null
      }
      tracking = { startX: t.clientX, startY: t.clientY, from: x, locked: x !== 0, history: [] }
    }

    const onMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (!tracking || !t) return
      const dx = t.clientX - tracking.startX
      const dy = t.clientY - tracking.startY
      if (!tracking.locked) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return
        // Mostly vertical: a scroll, not a swipe. Let it go.
        if (dx <= 0 || Math.abs(dy) > dx) {
          tracking = null
          return
        }
        tracking.locked = true
        // Start from here, so the box does not jump by the slop.
        tracking.startX = t.clientX
      }
      // The fade-in after a Back may still be running: no transition while the finger is down.
      const box = el()
      if (box && box.style.transition) box.style.transition = ""

      e.preventDefault() // no scrolling while the box is being dragged
      const raw = tracking.from + t.clientX - tracking.startX
      x = raw >= 0 ? raw : -rubberband(-raw, box?.clientWidth ?? window.innerWidth)
      const now = e.timeStamp
      tracking.history.push({ x: t.clientX, t: now })
      while (tracking.history.length > 2 && now - tracking.history[0]!.t > 100) tracking.history.shift()
      paint()
    }

    const onEnd = (e: TouchEvent) => {
      if (!tracking) return
      const wasLocked = tracking.locked
      // Finger held still before lifting: no fling, whatever it did before.
      const lastMove = tracking.history[tracking.history.length - 1]
      const v = lastMove && e.timeStamp - lastMove.t < STILL ? velocity(tracking.history) : 0
      tracking = null
      if (!wasLocked && x === 0) return
      const box = el()
      const w = box?.clientWidth ?? window.innerWidth
      const projected = x + project(v)
      settle(projected > w * COMMIT ? w : 0, v)
    }

    const settle = (to: number, v: number) => {
      const back = to > 0
      const done = () => {
        spring = null
        if (back) {
          onBackRef.current()
          fadeIn()
        }
      }
      if (reduced()) {
        x = to
        paint()
        done()
        return
      }
      // Cancel snaps home a little faster than Back leaves: a slow snap-back feels like arguing.
      spring = animateSpring(x, to, v, back ? 0.35 : 0.28, (value) => {
        x = value
        paint()
      }, done)
    }

    // The next screen is already in the box (same element, new content): bring it back in view.
    const fadeIn = () => {
      const box = el()
      x = 0
      if (!box) return
      box.style.transform = ""
      if (reduced()) {
        box.style.opacity = ""
        return
      }
      box.style.opacity = "0"
      box.style.transition = "opacity 180ms cubic-bezier(0.2, 0, 0, 1)"
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          box.style.opacity = ""
          window.setTimeout(() => (box.style.transition = ""), 200)
        })
      })
    }

    document.addEventListener("touchstart", onStart, { passive: true })
    document.addEventListener("touchmove", onMove, { passive: false })
    document.addEventListener("touchend", onEnd, { passive: true })
    document.addEventListener("touchcancel", onEnd, { passive: true })
    return () => {
      spring?.stop()
      document.removeEventListener("touchstart", onStart)
      document.removeEventListener("touchmove", onMove)
      document.removeEventListener("touchend", onEnd)
      document.removeEventListener("touchcancel", onEnd)
      x = 0
      paint()
    }
  }, [target])
}

/** Finger speed (px/s) over the last ~100 ms. */
function velocity(history: { x: number; t: number }[]): number {
  if (history.length < 2) return 0
  const a = history[0]!
  const b = history[history.length - 1]!
  const dt = b.t - a.t
  return dt > 0 ? ((b.x - a.x) / dt) * 1000 : 0
}

/** Past the edge the box follows less and less (iOS rubber-band), never stops dead. */
function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * overshoot)
}

/** Where a flick at this speed would come to rest (Apple's projection, scroll deceleration). */
function project(v: number): number {
  return ((v / 1000) * DECELERATION) / (1 - DECELERATION)
}

type Spring = { stop: () => void }

/**
 * Critically damped spring (no overshoot: it would push the box past the screen edge), starting at the finger's velocity
 * so there is no seam between dragging and animating.
 */
function animateSpring(
  from: number,
  to: number,
  v0: number,
  response: number,
  onFrame: (value: number) => void,
  onDone: () => void,
): Spring {
  const damping = 1
  const k = (2 * Math.PI / response) ** 2
  const c = (4 * Math.PI * damping) / response
  let x = from
  let v = v0
  let last = performance.now()
  let raf = 0
  const step = (now: number) => {
    // Fixed small substeps for stability, whatever the frame rate.
    let dt = Math.min(0.064, (now - last) / 1000)
    last = now
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240)
      const a = -k * (x - to) - c * v
      v += a * h
      x += v * h
      dt -= h
    }
    if (Math.abs(x - to) < 0.5 && Math.abs(v) < 10) {
      onFrame(to)
      onDone()
      return
    }
    onFrame(x)
    raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
  return { stop: () => cancelAnimationFrame(raf) }
}
