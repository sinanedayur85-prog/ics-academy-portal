import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

const CHUNK_RELOAD_GUARD_KEY = 'ics_chunk_retry_reload_at'

function isDynamicImportError(error: unknown): boolean {
  const msg = String(
    error instanceof Error ? error.message : typeof error === 'string' ? error : '',
  ).toLowerCase()
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror') ||
    msg.includes('dynamically imported module')
  )
}

export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown
    const retryDelaysMs = [0, 350, 900]
    for (let attempt = 0; attempt < retryDelaysMs.length; attempt++) {
      if (retryDelaysMs[attempt] > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, retryDelaysMs[attempt]))
      }
      try {
        return await factory()
      } catch (err) {
        lastError = err
        if (!isDynamicImportError(err)) {
          throw err
        }
      }
    }

    // If all retries failed due to a stale deployed chunk hash, trigger a single guarded reload
    if (typeof window !== 'undefined' && isDynamicImportError(lastError)) {
      try {
        const lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) || '0')
        if (Date.now() - lastReload > 15_000) {
          window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()))
          window.location.reload()
          return new Promise<{ default: T }>(() => {})
        }
      } catch {
        // Ignore sessionStorage errors
      }
    }

    throw lastError
  })
}
