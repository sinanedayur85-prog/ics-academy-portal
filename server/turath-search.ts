import type { Express } from 'express'
import {
  deriveTurathArabicQuery as deriveTurathArabicQueryShared,
  deriveTurathSearchPlan as deriveTurathSearchPlanShared,
  formatTurathSourcesForSystemPrompt as formatTurathSourcesForSystemPromptShared,
  searchTurathShamelaCorpus as searchTurathShamelaCorpusShared,
  type TurathSearchOptions,
  type TurathSearchPlan,
  type TurathSourceReference,
} from '../api/_turath-client.js'
import type { ChatRole } from './types'

export type { TurathSearchOptions, TurathSearchPlan, TurathSourceReference }

export async function deriveTurathSearchPlan(
  userMessage: string,
  role: ChatRole,
): Promise<TurathSearchPlan | null> {
  return deriveTurathSearchPlanShared(userMessage, role)
}

export async function deriveTurathArabicQuery(
  userMessage: string,
  role: ChatRole,
): Promise<string | null> {
  return deriveTurathArabicQueryShared(userMessage, role)
}

export async function searchTurathShamelaCorpus(
  arabicQuery: string,
  maxResults = 4,
  options?: TurathSearchOptions,
): Promise<TurathSourceReference[]> {
  return searchTurathShamelaCorpusShared(arabicQuery, maxResults, options)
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
      const plan = await deriveTurathSearchPlan(q, 'usthad')
      const arabicQuery = plan?.query || q
      const sources = await searchTurathShamelaCorpus(arabicQuery, limit, {
        bookIds: plan?.bookIds,
        catId: plan?.catId,
      })
      res.json({ query: arabicQuery, count: sources.length, sources })
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Turath search failed',
        sources: [],
      })
    }
  })
}
