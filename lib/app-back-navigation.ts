'use client'

import { useEffect, useRef } from 'react'

export const BACK_PRIORITY = {
  /** Full-screen photo lightboxes, PDF viewers, image croppers, and video guides */
  LIGHTBOX: 120,
  /** Modals, sheets, drawers, confirmation dialogs, and selection/attach bars */
  MODAL: 100,
  /** Active Messenger conversation pane -> returns to Messenger chat list */
  CHAT_PANE: 70,
  /** In-tab sub-views, expanded cards, or sub-tab history stack */
  SUB_VIEW: 50,
  /** Bottom menu bar tab -> returns directly to Home tab */
  TAB_HOME: 30,
} as const

export type BackHandler = () => boolean

interface RegisteredHandler {
  id: number
  priority: number
  order: number
  handler: BackHandler
}

type ExitPromptListener = (visible: boolean) => void

const DOUBLE_BACK_WINDOW_MS = 2200

let nextHandlerId = 1
let nextOrder = 1
const handlers: RegisteredHandler[] = []
const exitPromptListeners = new Set<ExitPromptListener>()

let lastHomeBackTs = 0
let exitPromptTimer: number | null = null
let isPromptVisible = false
let allowNextWebExit = false

function emitExitPrompt(visible: boolean) {
  isPromptVisible = visible
  for (const listener of exitPromptListeners) {
    try {
      listener(visible)
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeExitPrompt(listener: ExitPromptListener): () => void {
  exitPromptListeners.add(listener)
  listener(isPromptVisible)
  return () => {
    exitPromptListeners.delete(listener)
  }
}

export function clearExitPrompt(): void {
  lastHomeBackTs = 0
  if (exitPromptTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(exitPromptTimer)
    exitPromptTimer = null
  }
  if (isPromptVisible) {
    emitExitPrompt(false)
  }
}

/**
 * Registers a prioritized back-button handler.
 * Higher priority runs first; within the same priority, the most recently registered handler runs first.
 * Return `true` from `handler` to consume the back press.
 */
export function registerBackHandler(priority: number, handler: BackHandler): () => void {
  const entry: RegisteredHandler = {
    id: nextHandlerId++,
    priority,
    order: nextOrder++,
    handler,
  }
  handlers.push(entry)
  return () => {
    const idx = handlers.findIndex((item) => item.id === entry.id)
    if (idx >= 0) {
      handlers.splice(idx, 1)
    }
  }
}

/**
 * React hook wrapper that keeps a prioritized back handler active while `enabled` is true.
 */
export function useBackHandler(priority: number, enabled: boolean, handler: BackHandler): void {
  const handlerRef = useRef<BackHandler>(handler)
  handlerRef.current = handler

  useEffect(() => {
    if (!enabled) return
    return registerBackHandler(priority, () => handlerRef.current())
  }, [priority, enabled])
}

/**
 * Executes the centralized in-app back navigation flow.
 * Returns `true` if the back press was handled inside the app (or blocked by the 1st Home tap),
 * or `false` if confirmed double-back exit was triggered.
 */
export function handleAppBackPress(
  source: 'native' | 'web' = 'native',
  poppedState?: unknown,
): boolean {
  if (typeof window === 'undefined') return true

  // Sort by highest priority first, then most recently registered (LIFO)
  const snapshot = [...handlers].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority
    return b.order - a.order
  })

  for (const entry of snapshot) {
    try {
      if (entry.handler()) {
        clearExitPrompt()
        return true
      }
    } catch {
      // Continue to next handler if one fails
    }
  }

  // User is on the Home screen with no overlays open -> double-back-to-exit check
  const now = Date.now()
  if (lastHomeBackTs > 0) {
    const elapsed = now - lastHomeBackTs
    // Ignore duplicate/bounced back dispatch from the same physical tap (< 280ms)
    if (elapsed < 280) {
      return true
    }
    if (elapsed <= DOUBLE_BACK_WINDOW_MS) {
      clearExitPrompt()
      const nativeBridge = (
        window as unknown as {
          ICSNativeBridge?: {
            exitApp?: () => void
          }
        }
      ).ICSNativeBridge

      if (typeof nativeBridge?.exitApp === 'function') {
        nativeBridge.exitApp()
        return false
      }

      if (source === 'web') {
        allowNextWebExit = true
        const st = poppedState as { icsBackGuard?: boolean; activated?: boolean } | null | undefined
        if (st?.icsBackGuard && !st?.activated) {
          window.history.go(-2)
        } else {
          window.history.back()
        }
        return false
      }

      return false
    }
  }

  // First back tap on Home -> keep app open and show "Tap again to exit" bar
  lastHomeBackTs = now
  emitExitPrompt(true)
  if (exitPromptTimer !== null) {
    window.clearTimeout(exitPromptTimer)
  }
  exitPromptTimer = window.setTimeout(() => {
    exitPromptTimer = null
    lastHomeBackTs = 0
    emitExitPrompt(false)
  }, DOUBLE_BACK_WINDOW_MS)

  return true
}

export function isAllowingWebExit(): boolean {
  if (allowNextWebExit) {
    allowNextWebExit = false
    return true
  }
  return false
}
