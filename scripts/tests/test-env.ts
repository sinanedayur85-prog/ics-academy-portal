/**
 * Lightweight isolated browser-API shim and suite runner for running
 * real frontend storage/sync tests cleanly in Node.js without external network calls.
 */

export interface MockFetchCall {
  url: string
  method: string
  body?: string
}

export interface DispatchedEventRecord {
  type: string
  detail: unknown
}

export interface BrowserTestHarness {
  storage: Map<string, string>
  events: DispatchedEventRecord[]
  fetchCalls: MockFetchCall[]
  setFetchResponder: (
    fn: (url: string, init?: RequestInit) => Promise<Response> | Response,
  ) => void
  reset: () => void
  restore: () => void
}

class MemoryStorage implements Storage {
  private map: Map<string, string>
  constructor(map: Map<string, string>) {
    this.map = map
  }
  get length(): number {
    return this.map.size
  }
  clear(): void {
    this.map.clear()
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value))
  }
}

export function installIsolatedBrowserHarness(): BrowserTestHarness {
  const storage = new Map<string, string>()
  const events: DispatchedEventRecord[] = []
  const fetchCalls: MockFetchCall[] = []
  const listeners = new Map<string, Set<(e: Event) => void>>()

  const originalWindow = (globalThis as Record<string, unknown>).window
  const originalLocalStorage = (globalThis as Record<string, unknown>).localStorage
  const originalDocument = (globalThis as Record<string, unknown>).document
  const originalFetch = globalThis.fetch
  const originalCustomEvent = (globalThis as Record<string, unknown>).CustomEvent

  let fetchResponder: (url: string, init?: RequestInit) => Promise<Response> | Response = async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })

  const memStorage = new MemoryStorage(storage)

  class ShimCustomEvent extends Event {
    detail: unknown
    constructor(type: string, params?: { detail?: unknown }) {
      super(type)
      this.detail = params?.detail
    }
  }

  const fakeWindow = {
    localStorage: memStorage,
    location: {
      protocol: 'https:',
      hostname: 'ics-academy-manhappatta.vercel.app',
      href: 'https://ics-academy-manhappatta.vercel.app/',
      hash: '',
    },
    addEventListener(type: string, listener: (e: Event) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(listener)
    },
    removeEventListener(type: string, listener: (e: Event) => void) {
      listeners.get(type)?.delete(listener)
    },
    dispatchEvent(ev: Event & { detail?: unknown }) {
      events.push({ type: ev.type, detail: ev.detail })
      const set = listeners.get(ev.type)
      if (set) {
        for (const fn of set) {
          try {
            fn(ev)
          } catch {
            // Ignore listener errors in tests
          }
        }
      }
      return true
    },
  }

  const fakeDocument = {
    visibilityState: 'visible',
    addEventListener() {},
    removeEventListener() {},
  }

  ;(globalThis as Record<string, unknown>).__ICS_TEST_DISABLE_CLOUD_SYNC__ = true
  ;(globalThis as Record<string, unknown>).CustomEvent = ShimCustomEvent
  ;(globalThis as Record<string, unknown>).window = fakeWindow
  ;(globalThis as Record<string, unknown>).localStorage = memStorage
  ;(globalThis as Record<string, unknown>).document = fakeDocument

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const method = (init?.method || 'GET').toUpperCase()
    const body = typeof init?.body === 'string' ? init.body : undefined
    fetchCalls.push({ url, method, body })
    return await fetchResponder(url, init)
  }) as typeof fetch

  return {
    storage,
    events,
    fetchCalls,
    setFetchResponder(fn) {
      fetchResponder = fn
    },
    reset() {
      storage.clear()
      events.length = 0
      fetchCalls.length = 0
      // Mark clean launch marker so ensureCleanLaunchStorage does not wipe seeded test keys mid-test
      storage.set('ics_official_launch_clean_v1', 'true')
      fetchResponder = async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    },
    restore() {
      if (originalWindow === undefined) delete (globalThis as Record<string, unknown>).window
      else (globalThis as Record<string, unknown>).window = originalWindow

      if (originalLocalStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage
      else (globalThis as Record<string, unknown>).localStorage = originalLocalStorage

      if (originalDocument === undefined) delete (globalThis as Record<string, unknown>).document
      else (globalThis as Record<string, unknown>).document = originalDocument

      if (originalCustomEvent === undefined) delete (globalThis as Record<string, unknown>).CustomEvent
      else (globalThis as Record<string, unknown>).CustomEvent = originalCustomEvent

      delete (globalThis as Record<string, unknown>).__ICS_TEST_DISABLE_CLOUD_SYNC__
      globalThis.fetch = originalFetch
    },
  }
}

export async function runTestSuite(
  suiteName: string,
  cases: Array<{ name: string; fn: () => void | Promise<void> }>,
): Promise<number> {
  console.log(`\n[${suiteName}]`)
  let passed = 0
  for (const tc of cases) {
    await tc.fn()
    passed += 1
    console.log(`  PASS  ${tc.name}`)
  }
  return passed
}
