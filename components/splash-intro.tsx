'use client'

import { useEffect, useRef, useState } from 'react'
import { peekPendingNotificationHref } from '@/lib/mobile-pdf'
import { cn } from '@/lib/utils'

const TITLE_TEXT = 'ICS ACADEMY'
const SUBTITLE_LETTERS = 'MANHAPPATTA'.split('')

// Crisp Model 4 choreography (petal sketch -> typewriter -> flowing subtitle -> sweep bar)
const PETAL_STEP_DELAY_SEC = 0.38
const TITLE_START_MS = 560
const TITLE_CHAR_MS = 95
const SUBTITLE_FLOW_START_SEC =
  (TITLE_START_MS + TITLE_TEXT.length * TITLE_CHAR_MS + 90) / 1000
// Moment when all visual motion finishes cleanly and rests on the finished brand lockup
const ANIMATION_COMPLETE_MS = 3450
const MAX_HOLD_MS = 9500
const FADE_OUT_MS = 320

// Exact vector paths from BrandLogoMark (Zero background shadow/glow)
const LOGO_PATHS = [
  {
    id: 'emerald-left',
    d: 'M 133.5 74.94 C 124.97 103.64, 125.17 118.9, 138.01 146.36 C 97.57 191.81, 51.69 233.52, 38.62 295.7 C 34.61 314.79, 34.97 331.51, 34.91 350.75 C 23.84 324.9, 13.26 303.78, 11.82 274.74 C 7.98 197.29, 85.2 128.03, 133.5 74.94 Z',
    color: '#009245',
    strokeColor: '#009245',
  },
  {
    id: 'lime-bottom',
    d: 'M 144.19 154.98 C 153.4 165.61, 162.66 177.78, 170.06 189.73 C 122.77 260.51, 57.3 361.05, 118.1 443.78 C 134.48 466.06, 159.95 484.38, 186.3 492.69 C 202.45 497.79, 217.34 497.23, 233.58 499.6 C 218.41 500.46, 205.5 502.1, 190.11 500.47 C 108.01 491.8, 70.95 427.16, 38.6 359.6 C 38.94 346.52, 38.61 335.2, 40.58 322.07 C 51.25 251.09, 96.35 204.26, 144.19 154.98 Z',
    color: '#89C53F',
    strokeColor: '#89C53F',
  },
  {
    id: 'cyan-main',
    d: 'M 192.26 11.05 C 208.8 38.99, 219.45 65.35, 238.74 93.05 C 276.74 147.62, 341.68 200.08, 358.45 266.29 C 363.81 287.43, 365.27 304.81, 362.54 326.51 C 356.13 377.52, 309.16 461.06, 258.1 478.21 C 202.98 496.71, 140.31 461.33, 119.39 408.9 C 110.51 386.66, 110.63 365.56, 113.2 342.22 C 118.16 297.25, 143.81 266.34, 161.48 227.52 C 159.47 246.69, 156.79 262.64, 159.01 282.2 C 166.04 344.17, 210.3 387.72, 271.68 396.48 C 288.23 398.85, 301.01 397.08, 317.26 396.33 C 314.82 386.74, 314.16 376.54, 311.46 366.74 C 305.22 344.06, 295.53 325.17, 282.88 305.49 C 266 279.24, 244.32 254.97, 223.83 231.49 C 194.36 197.72, 141.08 148.01, 145.78 99.68 C 148.14 75.41, 164.33 56.8, 176.76 37.01 C 182.13 28.46, 186.93 19.55, 192.26 11.05 Z',
    color: '#00AFD9',
    strokeColor: '#00AFD9',
  },
  {
    id: 'lime-inner',
    d: 'M 231.52 256.23 C 266.84 297.83, 295.46 330.73, 307.55 385.55 C 259.98 386.53, 230.11 375.7, 197.52 340.5 C 221.23 309.34, 224.7 293.91, 231.52 256.23 Z',
    color: '#89C53F',
    strokeColor: '#89C53F',
  },
]

interface SplashIntroProps {
  /** Signals that the underlying portal/dashboard has finished rendering and is ready to reveal */
  ready?: boolean
  /** True when replaying on explicit login / logout / role-switch transitions */
  isTransition?: boolean
  /** Fired once the visual Model 4 animation completes (or user skips) so heavy dashboard mounting never blocks the animation */
  onAnimationComplete?: () => void
}

export function SplashIntro({
  ready = true,
  isTransition = false,
  onAnimationComplete,
}: SplashIntroProps) {
  const [mounted, setMounted] = useState<boolean>(() => {
    if (isTransition) return true
    if (typeof window === 'undefined') return true
    const loggedIn = window.localStorage.getItem('isAuthenticated') === 'true'
    if (loggedIn && peekPendingNotificationHref()) {
      return false
    }
    return true
  })
  const [animDone, setAnimDone] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [typedTitleCount, setTypedTitleCount] = useState(0)
  const [isTypingTitle, setIsTypingTitle] = useState(false)
  const notifiedCompleteRef = useRef(false)
  const onAnimationCompleteRef = useRef(onAnimationComplete)
  onAnimationCompleteRef.current = onAnimationComplete

  function signalAnimComplete() {
    if (notifiedCompleteRef.current) return
    notifiedCompleteRef.current = true
    setAnimDone(true)
    onAnimationCompleteRef.current?.()
  }

  useEffect(() => {
    if (!mounted) {
      signalAnimComplete()
      return
    }
    const dismissOnNotif = () => {
      signalAnimComplete()
      setDismissed(true)
      setMounted(false)
    }
    window.addEventListener('ics-notification-open', dismissOnNotif)
    window.addEventListener('ics-notification-navigate', dismissOnNotif)

    const animTimer = window.setTimeout(() => {
      signalAnimComplete()
    }, ANIMATION_COMPLETE_MS)

    const maxTimer = window.setTimeout(() => {
      signalAnimComplete()
      setDismissed(true)
    }, MAX_HOLD_MS)

    return () => {
      window.clearTimeout(animTimer)
      window.clearTimeout(maxTimer)
      window.removeEventListener('ics-notification-open', dismissOnNotif)
      window.removeEventListener('ics-notification-navigate', dismissOnNotif)
    }
  }, [mounted])

  // Keyboard Typewriter animation ONLY for "ICS ACADEMY" using a single requestAnimationFrame loop (zero timer drift!)
  useEffect(() => {
    if (!mounted) return
    let rafId = 0
    const startTs = performance.now()
    const totalTitleMs = TITLE_TEXT.length * TITLE_CHAR_MS
    let lastCount = 0
    let lastTyping = false

    const tick = (now: number) => {
      const elapsed = now - startTs
      if (elapsed >= TITLE_START_MS) {
        const sinceStart = elapsed - TITLE_START_MS
        const nextCount = Math.min(TITLE_TEXT.length, Math.floor(sinceStart / TITLE_CHAR_MS) + 1)
        const nextTyping = sinceStart < totalTitleMs + 160
        if (nextCount !== lastCount) {
          lastCount = nextCount
          setTypedTitleCount(nextCount)
        }
        if (nextTyping !== lastTyping) {
          lastTyping = nextTyping
          setIsTypingTitle(nextTyping)
        }
        if (!nextTyping && nextCount >= TITLE_TEXT.length) {
          return
        }
      }
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [mounted])

  useEffect(() => {
    if (animDone && ready) {
      setDismissed(true)
    }
  }, [animDone, ready])

  useEffect(() => {
    if (!dismissed || !mounted) return
    const unmountTimer = window.setTimeout(() => setMounted(false), FADE_OUT_MS + 40)
    return () => window.clearTimeout(unmountTimer)
  }, [dismissed, mounted])

  if (!mounted) return null

  const visibleTitle = TITLE_TEXT.slice(0, typedTitleCount)

  return (
    <div
      onClick={() => {
        signalAnimComplete()
        if (ready) setDismissed(true)
      }}
      role="presentation"
      aria-hidden={dismissed}
      className={cn(
        'fixed inset-0 z-[120] flex flex-col items-center justify-center overflow-hidden bg-black text-white select-none transition-[opacity,transform] duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
        dismissed ? 'pointer-events-none scale-[1.01] opacity-0' : 'scale-100 opacity-100',
      )}
    >
      <div className="relative z-10 flex flex-col items-center px-6">
        {/* 1. Model 4 Step-by-Step Petal Sketch & Fill (Pure CSS GPU-smooth, zero Framer JS lock) */}
        <div className="relative flex h-24 w-24 items-center justify-center sm:h-28 sm:w-28">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 381 512"
            fill="none"
            shapeRendering="geometricPrecision"
            className="ics-logo-settle h-20 w-auto sm:h-24"
            aria-hidden="true"
          >
            {LOGO_PATHS.map((p, i) => {
              const stepDelay = `${(i * PETAL_STEP_DELAY_SEC).toFixed(2)}s`
              return (
                <g key={p.id}>
                  {/* Crisp Brand Color Fill */}
                  <path
                    d={p.d}
                    fill={p.color}
                    className="ics-petal-fill"
                    style={{ animationDelay: stepDelay }}
                  />
                  {/* Crisp Vector Sketch Outline (normalized pathLength=1 for pure CSS stroke-dashoffset) */}
                  <path
                    d={p.d}
                    pathLength={1}
                    stroke={p.strokeColor}
                    strokeWidth={8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                    className="ics-petal-stroke"
                    style={{ animationDelay: stepDelay }}
                  />
                </g>
              )
            })}
          </svg>
        </div>

        {/* 2. Exact Home Screen Header Wordmark Alignment (BrandWordmark layout + El Messiri font-brand) */}
        <div className="mt-4 inline-flex w-max flex-col font-brand antialiased">
          {/* Top Line: "ICS ACADEMY" with Keyboard Typewriter Animation */}
          <span className="relative -ml-[0.078em] block text-3xl leading-none font-bold text-white sm:text-5xl">
            <span className="invisible select-none" aria-hidden="true">
              {TITLE_TEXT}
            </span>
            <span className="absolute inset-y-0 left-0 flex items-center whitespace-pre">
              <span>{visibleTitle}</span>
              {isTypingTitle && (
                <span className="ics-cursor-blink ml-1 inline-block h-7 w-[2.5px] bg-[#89C53F] sm:h-10" />
              )}
            </span>
          </span>

          {/* Bottom Line: "MANHAPPATTA" edge-to-edge aligned with GPU-composited flowing letter reveal (zero blur lag) */}
          <span
            aria-label="MANHAPPATTA"
            className="mt-[2.4px] flex w-full justify-between text-[17px] leading-none font-semibold text-[#00AFD9] sm:text-[27px]"
          >
            {SUBTITLE_LETTERS.map((letter, index, letters) => (
              <span
                key={index}
                className={cn(
                  'ics-letter-flow',
                  index === 0 && '-ml-[0.078em]',
                  index === letters.length - 1 && 'mr-[0.03em]',
                )}
                style={{
                  animationDelay: `${(SUBTITLE_FLOW_START_SEC + index * 0.048).toFixed(3)}s`,
                }}
              >
                {letter}
              </span>
            ))}
          </span>
        </div>

        {/* 3. Clean Horizontal Sweep Line Underneath */}
        <div className="relative mt-6 h-[2px] w-48 overflow-hidden rounded-full bg-white/10 sm:w-64">
          <div className="ics-sweep-line relative h-full w-full rounded-full bg-gradient-to-r from-[#009245] via-[#89C53F] to-[#00AFD9]" />
        </div>
      </div>
    </div>
  )
}
