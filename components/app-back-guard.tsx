'use client'

import { useEffect, useState } from 'react'
import {
  clearExitPrompt,
  handleAppBackPress,
  isAllowingWebExit,
  subscribeExitPrompt,
} from '@/lib/app-back-navigation'

declare global {
  interface Window {
    __icsHandleNativeBack?: () => boolean
  }
}

function isInsidePhotoZoomSurface(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest('[data-allow-photo-zoom="true"]') ||
      target.closest('[data-allow-crop-zoom="true"]'),
  )
}

function isInteractiveControl(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest(
      'button, a, input, textarea, select, label, [role="button"], [contenteditable="true"], [data-allow-photo-zoom="true"], [data-allow-crop-zoom="true"]',
    ),
  )
}

/**
 * Global mobile/PWA guard:
 * 1. Connects Android hardware Back (`window.__icsHandleNativeBack`) and iOS/PWA `popstate`
 *    to our centralized back-navigation stack so the app never closes accidentally.
 * 2. Prevents accidental pinch-zoom and double-tap zoom everywhere EXCEPT inside opened photos.
 * 3. Renders the subtle "Tap again to exit" bar cleanly above the bottom menu bar on Home.
 */
export function AppBackGuard() {
  const [showExitBar, setShowExitBar] = useState(false)

  useEffect(() => {
    const unsub = subscribeExitPrompt(setShowExitBar)
    return () => {
      unsub()
      clearExitPrompt()
    }
  }, [])

  // 1. Native Android Back hook + iOS PWA / Mobile Browser history sentinel
  useEffect(() => {
    if (typeof window === 'undefined') return

    window.__icsHandleNativeBack = () => handleAppBackPress('native')

    const isNativeBridge = Boolean(
      (window as unknown as { ICSNativeBridge?: unknown }).ICSNativeBridge,
    )

    const pushGuardState = () => {
      try {
        const current = window.history.state as { icsBackGuard?: boolean } | null
        if (!current || !current.icsBackGuard) {
          window.history.pushState(
            { ...(current && typeof current === 'object' ? current : {}), icsBackGuard: true },
            '',
            window.location.href,
          )
        }
      } catch {
        // Ignore history restrictions in sandboxed contexts
      }
    }

    // Seed sentinel entry for Web & iOS Add-to-Home-Screen PWA
    if (!isNativeBridge) {
      pushGuardState()
    }

    const handlePopState = () => {
      if (isNativeBridge) return
      if (isAllowingWebExit()) return

      const handledOrBlocked = handleAppBackPress('web')
      if (handledOrBlocked) {
        try {
          window.history.pushState({ icsBackGuard: true }, '', window.location.href)
        } catch {
          // Ignore
        }
      }
    }

    window.addEventListener('popstate', handlePopState)

    return () => {
      window.removeEventListener('popstate', handlePopState)
      if (window.__icsHandleNativeBack) {
        delete window.__icsHandleNativeBack
      }
    }
  }, [])

  // 2. Global zoom lock (iPhone Add-to-Home-Screen & Mobile Safari ignore user-scalable=no)
  // Allows pinch/double-tap zoom ONLY inside opened photo viewers (`data-allow-photo-zoom="true"`).
  useEffect(() => {
    if (typeof document === 'undefined') return

    let lastTapTs = 0
    let lastTapX = 0
    let lastTapY = 0

    const preventGesture = (event: Event) => {
      if (isInsidePhotoZoomSurface(event.target)) return
      event.preventDefault()
    }

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 1 && !isInsidePhotoZoomSurface(event.target)) {
        event.preventDefault()
      }
    }

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length > 0) return
      if (isInteractiveControl(event.target)) {
        lastTapTs = 0
        return
      }
      const touch = event.changedTouches[0]
      if (!touch) return
      const now = Date.now()
      const dx = Math.abs(touch.clientX - lastTapX)
      const dy = Math.abs(touch.clientY - lastTapY)
      if (now - lastTapTs < 320 && dx < 48 && dy < 48) {
        event.preventDefault()
        lastTapTs = 0
        return
      }
      lastTapTs = now
      lastTapX = touch.clientX
      lastTapY = touch.clientY
    }

    document.addEventListener('gesturestart', preventGesture, { passive: false })
    document.addEventListener('gesturechange', preventGesture, { passive: false })
    document.addEventListener('gestureend', preventGesture, { passive: false })
    document.addEventListener('touchstart', handleTouchStart, { passive: false })
    document.addEventListener('touchend', handleTouchEnd, { passive: false })

    return () => {
      document.removeEventListener('gesturestart', preventGesture)
      document.removeEventListener('gesturechange', preventGesture)
      document.removeEventListener('gestureend', preventGesture)
      document.removeEventListener('touchstart', handleTouchStart)
      document.removeEventListener('touchend', handleTouchEnd)
    }
  }, [])

  if (!showExitBar) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-[260] flex justify-center px-4 animate-in fade-in-0 slide-in-from-bottom-2 duration-200"
      style={{
        bottom: 'calc(var(--safe-bottom, 0px) + 84px)',
      }}
    >
      <div className="rounded-full border border-white/15 bg-zinc-950/92 px-5 py-2.5 text-[13px] font-medium tracking-wide text-white shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-md dark:border-white/20 dark:bg-zinc-900/95">
        Tap again to exit
      </div>
    </div>
  )
}
