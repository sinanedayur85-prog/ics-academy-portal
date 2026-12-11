import type { Express } from 'express'
import {
  deriveTurathArabicQuery as deriveTurathArabicQueryShared,
  formatTurathSourcesForSystemPrompt as formatTurathSourcesForSystemPromptShared,
  searchTurathShamelaCorpus as searchTurathShamelaCorpusShared,
  type TurathSourceReference,
} from '../api/_turath-client.js'
import type { ChatRole } from './types'

export type { TurathSourceReference }

export async function deriveTurathArabicQuery(
  userMessage: string,
  role: ChatRole,
): Promise<string | null> {
  return deriveTurathArabicQueryShared(userMessage, role)
}

export async function searchTurathShamelaCorpus(
  arabicQuery: string,
  maxResults = 4,
): Promise<TurathSourceReference[]> {
  return searchTurathShamelaCorpusShared(arabicQuery, maxResults)
}

export function formatTurathSourcesForSystemPrompt(
  query: string,
  sources: TurathSourceReference[],
): string {
  return formatTurathSourcesForSystemPromptShared(query, sources)
}

export function registerTurathRoutes(app: Express) {
  app.get('/api/turath/search', async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
      const limit = Math.min(8, Math.max(1, Number(req.query.limit) || 5))
      if (!q) {
        res.status(400).json({ error: 'Query parameter q is required.' })
        return
      }
      const arabicQuery = (await deriveTurathArabicQuery(q, 'usthad')) || q
      const sources = await searchTurathShamelaCorpus(arabicQuery, limit)
      res.json({ query: arabicQuery, count: sources.length, sources })
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Turath search failed',
        sources: [],
      })
    }
  })
}
