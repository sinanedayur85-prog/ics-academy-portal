import { applyCampusCors, checkRateLimit } from '../_shared-runtime.js'
import { parseJamiaSyllabusDocument } from '../_jamia-syllabus-parser.js'

export const config = {
  maxDuration: 60,
  api: {
    bodyParser: {
      sizeLimit: '15mb',
    },
  },
}

export default async function handler(req, res) {
  const originAllowed = applyCampusCors(req, res)

  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  if (!originAllowed) {
    res.status(403).json({ error: 'Origin not allowed.' })
    return
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed.' })
    return
  }

  const rate = checkRateLimit(req, 'ai-parse-jamia-syllabus', 20, 60_000)
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many extraction requests. Please wait a moment.' })
    return
  }

  try {
    const {
      fileBase64 = '',
      mimeType = '',
      className = '',
      semester = 2,
      startYear = new Date().getFullYear(),
    } = req.body ?? {}

    const result = await parseJamiaSyllabusDocument({
      fileBase64,
      mimeType,
      className,
      semester,
      startYear,
    })

    res.status(200).json(result)
  } catch (error) {
    const status = Number(error?.statusCode) || 500
    const message =
      error instanceof Error
        ? error.message
        : 'Unable to parse Jamia syllabus document right now.'
    res.status(status).json({ error: message })
  }
}
