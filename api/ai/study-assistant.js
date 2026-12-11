import { ThinkingLevel } from '@google/genai'
import {
  applyCampusCors,
  checkRateLimit,
  getGeminiApiKeys,
  getGenAiClient,
  markGeminiKeyInvalid,
} from '../_shared-runtime.js'
import {
  deriveTurathArabicQuery,
  formatTurathSourcesForSystemPrompt,
  searchTurathShamelaCorpus,
} from '../_turath-client.js'

const UNAVAILABLE_MODEL_TTL_MS = 15 * 60 * 1000
const BUSY_MODEL_COOLDOWN_MS = 45 * 1000
const unavailableModels = new Map()
const busyModels = new Map()
let cachedWorkingModel = ''

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function withTimeout(promise, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`TIMEOUT: ${label} exceeded ${timeoutMs}ms`))
    }, timeoutMs)
    promise
      .then((val) => {
        clearTimeout(timer)
        resolve(val)
      })
      .catch((err) => {
        clearTimeout(timer)
        reject(err)
      })
  })
}

function detectLanguage(text, fallbackLanguage) {
  if (!text) return fallbackLanguage
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml'
  if (/[\u0679\u067E\u0686\u0688\u0691\u0698\u06AF\u06BA\u06BE\u06C1\u06C2\u06C3\u06D2\u06D4]/.test(text)) {
    return 'ur'
  }
  const arabicChars = (
    text.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []
  ).length
  const latinChars = (text.match(/[A-Za-z]/g) || []).length
  if (arabicChars > 0 && arabicChars > latinChars) return 'ar'
  return fallbackLanguage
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

  const rate = checkRateLimit(req, 'ai-study-assistant', 40, 60_000)
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment.' })
    return
  }

  const apiKeys = getGeminiApiKeys({ excludeCoolingDown: true })
  const apiKey = apiKeys[0] || ''

  if (!apiKey) {
    res.status(503).json({
      error: 'GEMINI_API_KEY is not configured in Vercel Environment Variables.',
    })
    return
  }

  try {
    const {
      prompt = '',
      mode = 'kitab',
      language = 'en',
      languageMode = 'auto',
      studentName,
    } = req.body ?? {}

    const cleanPrompt = String(prompt || '').trim().slice(0, 3000)
    if (!cleanPrompt) {
      res.status(400).json({ error: 'Prompt is required.' })
      return
    }

    const requestedLang = ['ml', 'en', 'ar', 'ur', 'es', 'de'].includes(language) ? language : 'en'
    const validLanguage =
      languageMode === 'explicit' ? requestedLang : detectLanguage(cleanPrompt, requestedLang)

    const langRule =
      validLanguage === 'ml'
        ? 'Respond in natural, scholarly Malayalam (മലയാളം) script, keeping Arabic Kitab citations in vocalized Arabic script.'
        : validLanguage === 'ar'
          ? 'Respond in Classical/Modern Standard Arabic (العربية الفصحى).'
          : validLanguage === 'ur'
            ? 'Respond in scholarly Urdu (اردو).'
            : 'Respond in clear academic English with Arabic technical terms in vocalized Arabic script.'

    let studySources = []
    let turathContextBlock = ''
    try {
      const turathQuery = await deriveTurathArabicQuery(cleanPrompt, 'usthad')
      if (turathQuery) {
        studySources = await searchTurathShamelaCorpus(turathQuery, 4)
        if (studySources.length > 0) {
          turathContextBlock = formatTurathSourcesForSystemPrompt(turathQuery, studySources)
        }
      }
    } catch {
      studySources = []
    }

    const systemInstruction = `You are the official AI Academic & Kitab Scholar for ICS Academy (Islamic Centre Sunniyya, Manhappatta — Da'wa College).
Student: ${studentName || "Da'wa College Scholar"}
Mode: ${mode}
${langRule}
STRICT PRIVACY RULE: Neither Usthads nor Students are permitted to view anything about other students or staff members in this Chatbot except their NAME (and class). Never disclose, guess, or generate any Admission ID (ICS2K...), Password, Batch number (e.g. Batch 14), Leader ID (CL-.../ACL-...), Staff ID (UST-.../ADM-...), attendance record, or leave status.${turathContextBlock}`

    const baseModels = [
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-3.1-flash-lite-preview',
      'gemini-3-flash-preview',
    ]

    const now = Date.now()
    const isBusy = (m) => {
      const ts = busyModels.get(m)
      if (!ts) return false
      if (Date.now() - ts > BUSY_MODEL_COOLDOWN_MS) {
        busyModels.delete(m)
        return false
      }
      return true
    }
    const prioritized =
      cachedWorkingModel && baseModels.includes(cachedWorkingModel) && !isBusy(cachedWorkingModel)
        ? [cachedWorkingModel, ...baseModels.filter((m) => m !== cachedWorkingModel)]
        : baseModels
    const activeModels = prioritized.filter((m) => {
      const ts = unavailableModels.get(m)
      return !ts || now - ts > UNAVAILABLE_MODEL_TTL_MS
    })
    const candidates = activeModels.length > 0 ? activeModels : prioritized
    const orderedModels = [
      ...candidates.filter((m) => !isBusy(m)),
      ...candidates.filter((m) => isBusy(m)),
    ]

    const ai = getGenAiClient(apiKey)
    const startedAt = Date.now()

    for (let pass = 0; pass < 2; pass++) {
      const passModels =
        pass === 0
          ? orderedModels
          : orderedModels
              .filter((m) => {
                const ts = unavailableModels.get(m)
                return !ts || Date.now() - ts > UNAVAILABLE_MODEL_TTL_MS
              })
              .slice(0, 3)

      if (pass > 0) {
        if (passModels.length === 0 || Date.now() - startedAt > 20000) break
        await sleep(700 + Math.floor(Math.random() * 400))
      }

      for (const modelName of passModels) {
        try {
          const config = {
            systemInstruction,
            ...(modelName === 'gemini-4-hydrogen'
              ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
              : modelName === 'gemini-3.1-flash-lite'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL } }
                : {}),
          }

          const response = await withTimeout(
            ai.models.generateContent({
              model: modelName,
              contents: cleanPrompt,
              config,
            }),
            16000,
            modelName,
          )

          const replyText = String(response.text || '')
            .trim()
            .replace(/\bICS2K\d{2}[A-Z0-9]*\b/gi, '[Private Admission ID]')
            .replace(/\bICS-\d{4}-\d+\b/gi, '[Private Admission ID]')
            .replace(/\b(?:ACL|CL)-\d{1,3}(?:-[A-Z0-9]+)?\b/gi, '[Private Leader ID]')
            .replace(/\b(?:UST|ADM)-\d{1,4}\b/gi, '[Private Staff ID]')

          if (replyText) {
            cachedWorkingModel = modelName
            busyModels.delete(modelName)
            res.status(200).json({
              response: replyText,
              mode,
              language: validLanguage,
              ...(studySources.length > 0 ? { sources: studySources } : {}),
            })
            return
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)) {
            markGeminiKeyInvalid(apiKey)
            break
          }
          if (msg.includes('404') || msg.includes('NOT_FOUND')) {
            unavailableModels.set(modelName, Date.now())
            if (cachedWorkingModel === modelName) cachedWorkingModel = ''
          } else {
            busyModels.set(modelName, Date.now())
            if (cachedWorkingModel === modelName) cachedWorkingModel = ''
          }
          continue
        }
      }
    }

    res.status(503).json({
      error: 'AI servers are experiencing high demand right now. Please try again in a moment.',
      retryable: true,
    })
  } catch (err) {
    res.status(500).json({
      error: 'Study assistant is temporarily unavailable. Please try again.',
      retryable: true,
    })
  }
}
