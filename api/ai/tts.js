import {
  applyCampusCors,
  checkRateLimit,
  getGeminiApiKeys,
  getTtsAiClient,
  markGeminiKeyInvalid,
  wrapPcm24kToWavBuffer,
} from '../_shared-runtime.js'

const ORBIT_TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function synthesizeWithGeminiSdk(apiKey, modelName, language, text) {
  const ttsAi = getTtsAiClient(apiKey)
  const style =
    language === 'ar'
      ? 'Deep, warm, clear adult male Arabic announcer speaking respectfully and clearly'
      : language === 'en'
        ? 'Deep, warm, clear adult male English narrator speaking naturally'
        : 'Deep, warm, clear adult male Malayalam narrator explaining app features naturally step by step'

  const response = await ttsAi.models.generateContent({
    model: modelName,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text,
            speechMetadata: { style },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: 'Orbit' },
        },
      },
    },
  })

  const inlineData = response?.candidates?.[0]?.content?.parts?.[0]?.inlineData
  if (!inlineData?.data) {
    throw new Error('Gemini Orbit TTS returned empty audio')
  }

  const rawMime = String(inlineData.mimeType || 'audio/wav')
  const rawBuf = Buffer.from(inlineData.data, 'base64')

  if (
    rawMime.toLowerCase().includes('l16') ||
    rawMime.toLowerCase().includes('pcm') ||
    rawBuf.subarray(0, 4).toString('ascii') !== 'RIFF'
  ) {
    const wavBuf = wrapPcm24kToWavBuffer(rawBuf)
    return {
      audioBase64: wavBuf.toString('base64'),
      mimeType: 'audio/wav',
      voiceUsed: 'Orbit',
    }
  }

  return {
    audioBase64: inlineData.data,
    mimeType: 'audio/wav',
    voiceUsed: 'Orbit',
  }
}

const memoryCache = new Map()

export default async function handler(req, res) {
  const originAllowed = applyCampusCors(req, res, { permissionsPolicy: true })

  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  if (!originAllowed) {
    res.status(403).json({ error: 'Origin not allowed.' })
    return
  }

  const rate = checkRateLimit(req, 'ai-tts', 60, 60_000)
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many speech requests. Please wait a moment.' })
    return
  }

  try {
    const { text = '', language = 'ml' } = req.body ?? {}
    const cleanText = typeof text === 'string' ? text.trim().slice(0, 1800) : ''
    if (!cleanText) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' })
      return
    }

    // Strictly enforce Orbit male voice across the entire app (never fall back to female TTS)
    const selectedVoice = 'Orbit'
    const cacheKey = `orbit-only-v6:${selectedVoice}:${language}:${cleanText}`
    if (memoryCache.has(cacheKey)) {
      res.status(200).json(memoryCache.get(cacheKey))
      return
    }

    const apiKeys = getGeminiApiKeys({ excludeCoolingDown: true })
    let lastErrorMsg = 'Orbit voice service unavailable.'

    for (let pass = 0; pass < 2; pass++) {
      if (pass > 0) {
        await sleep(650)
      }
      for (const modelName of ORBIT_TTS_MODELS) {
        for (const apiKey of apiKeys) {
          try {
            const payload = await synthesizeWithGeminiSdk(
              apiKey,
              modelName,
              language,
              cleanText,
            )
            if (memoryCache.size > 100) {
              const firstKey = memoryCache.keys().next().value
              if (firstKey) memoryCache.delete(firstKey)
            }
            memoryCache.set(cacheKey, payload)
            res.status(200).json(payload)
            return
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err)
            lastErrorMsg = msg
            if (/API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(msg)) {
              markGeminiKeyInvalid(apiKey)
            }
            continue
          }
        }
      }
    }

    // Never fall back to Google Translate female TTS — return 503 so client retries Orbit cleanly
    res.status(503).json({
      error: 'Orbit voice is temporarily busy. Please try again in a moment.',
      detail: lastErrorMsg.slice(0, 140),
    })
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'TTS failed',
    })
  }
}
