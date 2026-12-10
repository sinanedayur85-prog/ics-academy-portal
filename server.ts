import 'dotenv/config'
import express from 'express'
import { createServer as createHttpServer } from 'http'
import path from 'path'
import { fileURLToPath } from 'url'
import { createServer as createViteServer } from 'vite'
import { applyCampusCors } from './api/_shared-runtime.js'
import { registerAiRoutes } from './server/ai-routes'
import { registerAuthAndMetaRoutes } from './server/auth-and-meta-routes'
import { registerCampusSyncRoutes } from './server/campus-sync-routes'
import { registerPushRoutes } from './server/push-routes'
import { registerTurathRoutes } from './server/turath-search'
import type { ServerCampusState } from './server/types'
import { registerWorkspacePdfRoutes } from './server/workspace-pdf-routes'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

async function startServer() {
  const app = express()
  const httpServer = createHttpServer(app)
  const PORT = Number(process.env.PORT) || 3000

  app.use(express.json({ limit: '25mb' }))

  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'microphone=*, camera=*, geolocation=*, autoplay=*')
    next()
  })

  app.use('/api', (req, res, next) => {
    const originAllowed = applyCampusCors(req, res, {
      methods: 'GET, POST, PUT, DELETE, OPTIONS',
      headers: 'Content-Type, Authorization, Accept, X-Requested-With',
    })
    if (req.method === 'OPTIONS') {
      res.status(204).end()
      return
    }
    if (!originAllowed) {
      res.status(403).json({ ok: false, error: 'Origin not allowed.' })
      return
    }
    next()
  })

  const campusState: ServerCampusState = {
    updatedAtMs: Date.now(),
    customNotices: null,
    attendanceOverrides: null,
    periodSubmissions: null,
    deletedPeriodKeys: {},
    academyAdminConfig: null,
    notifications: [],
  }

  registerAuthAndMetaRoutes(app, __dirname)
  registerTurathRoutes(app)
  registerAiRoutes(app)
  registerWorkspacePdfRoutes(app)
  const pushDispatchers = registerPushRoutes(app, campusState, __dirname)
  registerCampusSyncRoutes(app, campusState, pushDispatchers)

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    const distPath = path.join(__dirname, 'dist')
    app.use(express.static(distPath))
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'))
    })
  }

  httpServer.on('error', (err) => {
    console.error('HTTP server error:', err)
  })

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ICS Academy server running on http://localhost:${PORT}`)
  })
}

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err)
})

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason)
})

startServer().catch((err) => {
  console.error('Failed to start server:', err)
})
