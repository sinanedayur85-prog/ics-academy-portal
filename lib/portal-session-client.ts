'use client'

function resolveSessionEndpoint(): string {
  if (typeof window !== 'undefined') {
    const isNativeApk =
      Boolean((window as unknown as { ICSNativeBridge?: unknown }).ICSNativeBridge) ||
      window.location.protocol === 'capacitor:'
    if (isNativeApk) {
      return 'https://ics-academy-manhappatta.vercel.app/api/auth/session'
    }
  }
  return '/api/auth/session'
}

// Keep server-signed portal bearer token strictly in JS memory (never localStorage/sessionStorage).
let activeSessionToken: string | null = null
let activeSessionActorId: string | null = null
let activeSessionExpiresAt = 0
let inflightSessionRequest: Promise<string | null> | null = null

export function clearPortalSessionToken(): void {
  activeSessionToken = null
  activeSessionActorId = null
  activeSessionExpiresAt = 0
}

export function getCachedPortalSessionToken(): string | null {
  if (!activeSessionToken) return null
  if (Date.now() > activeSessionExpiresAt - 60_000) {
    clearPortalSessionToken()
    return null
  }
  return activeSessionToken
}

export function getPortalAuthHeaders(): Record<string, string> {
  const token = getCachedPortalSessionToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function ensurePortalSessionToken(params: {
  actorId: string
  role: 'student' | 'class-leader' | 'usthad' | 'principal' | 'institution'
  name?: string
}): Promise<string | null> {
  const actorId = (params.actorId || '').trim()
  if (!actorId) return null

  const cached = getCachedPortalSessionToken()
  if (cached && activeSessionActorId === actorId) {
    return cached
  }

  if (inflightSessionRequest) {
    return inflightSessionRequest
  }

  inflightSessionRequest = (async () => {
    try {
      const res = await fetch(resolveSessionEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorId,
          role: params.role,
          name: params.name || '',
        }),
      })
      if (!res.ok) return null
      const data = await res.json()
      if (data?.ok && typeof data.token === 'string') {
        activeSessionToken = data.token
        activeSessionActorId = actorId
        activeSessionExpiresAt =
          typeof data.expiresAt === 'number' ? data.expiresAt : Date.now() + 11 * 3600 * 1000
        return activeSessionToken
      }
      return null
    } catch {
      return null
    } finally {
      inflightSessionRequest = null
    }
  })()

  return inflightSessionRequest
}
