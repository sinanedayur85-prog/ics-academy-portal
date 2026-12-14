import { applyCampusCors, checkRateLimit } from '../_shared-runtime.js'
import { deriveTurathSearchPlan, searchTurathShamelaCorpus } from '../_turath-client.js'

export default async function handler(req, res) {
  const originAllowed = applyCampusCors(req, res, { methods: 'GET, OPTIONS' })

  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  if (!originAllowed) {
    res.status(403).json({ error: 'Origin not allowed.' })
    return
  }

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed.' })
    return
  }

  const rate = checkRateLimit(req, 'turath-search', 40, 60_000)
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many search requests. Please wait a moment.', sources: [] })
    return
  }

  try {
    const rawQ = Array.isArray(req.query?.q) ? req.query.q[0] : req.query?.q
    const q = typeof rawQ === 'string' ? rawQ.trim() : ''
    const rawLimit = Array.isArray(req.query?.limit) ? req.query.limit[0] : req.query?.limit
    const limit = Math.min(8, Math.max(1, Number(rawLimit) || 5))

    if (!q) {
      res.status(400).json({ error: 'Query parameter q is required.', sources: [] })
      return
    }

    const plan = await deriveTurathSearchPlan(q, 'usthad')
    const arabicQuery = plan?.query || q
    const sources = await searchTurathShamelaCorpus(arabicQuery, limit, {
      bookIds: plan?.bookIds,
      catId: plan?.catId,
    })
    res.status(200).json({ query: arabicQuery, count: sources.length, sources })
  } catch (error) {
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Turath search failed',
      sources: [],
    })
  }
}
