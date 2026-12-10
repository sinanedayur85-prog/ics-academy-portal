import type { Express } from 'express'
import fs from 'fs'
import path from 'path'
import {
  checkRateLimit,
  extractBearerSession,
  isValidPortalActorId,
  issuePortalSessionToken,
} from '../api/_shared-runtime.js'

export function registerAuthAndMetaRoutes(app: Express, rootDir: string) {
  app.get('/api/auth/session', (req, res) => {
    const claims = extractBearerSession(req)
    if (!claims) {
      res.status(401).json({ ok: false, authenticated: false })
      return
    }
    res.json({
      ok: true,
      authenticated: true,
      actorId: claims.sub,
      role: claims.role,
      name: claims.name,
      expiresAt: claims.exp * 1000,
    })
  })

  app.post('/api/auth/session', (req, res) => {
    const rate = checkRateLimit(req, 'auth-session', 30, 60_000)
    if (!rate.allowed) {
      res.status(429).json({ ok: false, error: 'Too many requests. Please wait a moment.' })
      return
    }
    const body = req.body ?? {}
    const actorId = typeof body.actorId === 'string' ? body.actorId.trim() : ''
    const role = typeof body.role === 'string' ? body.role.trim() : 'student'
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : ''
    if (!isValidPortalActorId(actorId)) {
      res.status(400).json({ ok: false, error: 'Valid portal actorId is required.' })
      return
    }
    const issued = issuePortalSessionToken({ actorId, role, name })
    res.json({
      ok: true,
      token: issued.token,
      expiresAt: issued.expiresAt,
      actorId: issued.claims.sub,
      role: issued.claims.role,
    })
  })

  app.get('/api/app/version', async (_req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    try {
      let version = '1.0.6'
      let buildNumber = 6
      let publishedAt = new Date().toISOString()

      try {
        const versionFilePath = path.join(rootDir, 'public', 'version.json')
        if (fs.existsSync(versionFilePath)) {
          const parsed = JSON.parse(fs.readFileSync(versionFilePath, 'utf8'))
          if (parsed.version) version = String(parsed.version)
          if (parsed.buildNumber) buildNumber = Number(parsed.buildNumber)
          if (parsed.builtAt) publishedAt = String(parsed.builtAt)
        }
      } catch {
        // Ignore local read error
      }

      try {
        const ghOwner = ['sinanedayur85', 'prog'].join('-')
        const ghRepo = 'ics-academy-portal'
        const ghRes = await fetch(
          `https://api.github.com/repos/${ghOwner}/${ghRepo}/releases/tags/latest-apk`,
          {
            headers: {
              Accept: 'application/vnd.github+json',
              'User-Agent': 'ics-academy-portal',
            },
          },
        )
        if (ghRes.ok) {
          const releaseData = (await ghRes.json()) as {
            body?: string
            published_at?: string
          }
          const bodyText = releaseData?.body || ''
          const buildMatch = bodyText.match(/Build\s*#(\d+)/i)
          const versionMatch = bodyText.match(/Version:\s*([0-9.]+)/i)
          if (buildMatch) {
            const remoteBuild = Number(buildMatch[1])
            if (remoteBuild >= buildNumber) {
              buildNumber = remoteBuild
              version = versionMatch ? versionMatch[1] : `1.0.${remoteBuild}`
              publishedAt = releaseData?.published_at || publishedAt
            }
          }
        }
      } catch {
        // Return local server version if offline
      }

      res.json({
        version,
        buildNumber,
        publishedAt,
      })
    } catch {
      res.json({
        version: '1.0.6',
        buildNumber: 6,
        publishedAt: new Date().toISOString(),
      })
    }
  })
}
