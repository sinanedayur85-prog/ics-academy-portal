import {
  applyCampusCors,
  checkRateLimit,
  extractBearerSession,
  isValidPortalActorId,
  issuePortalSessionToken,
} from '../_shared-runtime.js'

export default async function handler(req, res) {
  const originAllowed = applyCampusCors(req, res, {
    methods: 'GET, POST, OPTIONS',
    jsonContentType: true,
  })

  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  if (!originAllowed) {
    res.status(403).json({ ok: false, error: 'Origin not allowed.' })
    return
  }

  if (req.method === 'GET') {
    const claims = extractBearerSession(req)
    if (!claims) {
      res.status(401).json({ ok: false, authenticated: false })
      return
    }
    res.status(200).json({
      ok: true,
      authenticated: true,
      actorId: claims.sub,
      role: claims.role,
      name: claims.name,
      expiresAt: claims.exp * 1000,
    })
    return
  }

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed.' })
    return
  }

  const rate = checkRateLimit(req, 'auth-session', 30, 60_000)
  if (!rate.allowed) {
    res.status(429).json({ ok: false, error: 'Too many requests. Please wait a moment.' })
    return
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}
    const actorId = typeof body.actorId === 'string' ? body.actorId.trim() : ''
    const role = typeof body.role === 'string' ? body.role.trim() : 'student'
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : ''

    if (!isValidPortalActorId(actorId)) {
      res.status(400).json({ ok: false, error: 'Valid portal actorId is required.' })
      return
    }

    const issued = issuePortalSessionToken({ actorId, role, name })
    res.status(200).json({
      ok: true,
      token: issued.token,
      expiresAt: issued.expiresAt,
      actorId: issued.claims.sub,
      role: issued.claims.role,
    })
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Session creation failed.',
    })
  }
}
